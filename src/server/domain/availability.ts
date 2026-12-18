import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  diningZones,
  eventBookings,
  restaurantTables,
  tableReservations,
} from '../../db/schema.ts';
import { getBusinessSettingsMap } from './pricing.ts';

function timeToMinutes(hhmm: string): number {
  const parts = hhmm.split(':');
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

export interface TableAvailabilityResult {
  available: boolean;
  reason?: string;
  redirectToEventEnquiry?: boolean;
  suggestedZoneId?: number;
  suggestedTableId?: number;
  durationMinutesUsed: number | null;
  warnings: string[];
}

export async function checkTableAvailability(params: {
  reservationDate: string;
  reservationTime: string;
  guestCount: number;
  zoneId?: number | null;
  preferredTableId?: number | null;
  excludeReservationId?: number;
}): Promise<TableAvailabilityResult> {
  const warnings: string[] = [];
  const settings = await getBusinessSettingsMap();

  const reqStartMins = timeToMinutes(params.reservationTime);
  if (reqStartMins < 0 || reqStartMins >= 24 * 60) {
    return {
      available: false,
      reason: 'Please enter a valid reservation time in HH:MM format.',
      durationMinutesUsed: null,
      warnings,
    };
  }

  // 1. Check operating_hours if configured
  const hoursRow = settings.get('operating_hours');
  if (hoursRow?.isConfigured && hoursRow.valueJson && typeof hoursRow.valueJson === 'object') {
    const val = hoursRow.valueJson as { openTime?: string; closeTime?: string };
    if (val.openTime && val.closeTime) {
      const openM = timeToMinutes(val.openTime);
      const closeM = timeToMinutes(val.closeTime);
      if (openM >= 0 && closeM > openM) {
        if (reqStartMins < openM || reqStartMins >= closeM) {
          return {
            available: false,
            reason: `Requested time (${params.reservationTime}) is outside configured operating hours (${val.openTime} - ${val.closeTime}).`,
            durationMinutesUsed: null,
            warnings,
          };
        }
      }
    }
  } else {
    warnings.push('Restaurant operating hours are not yet configured by Administrator.');
  }

  // 2. Check max_online_party_size if configured
  const maxPartyRow = settings.get('max_online_party_size');
  if (
    maxPartyRow?.isConfigured &&
    maxPartyRow.valueJson &&
    typeof maxPartyRow.valueJson === 'object'
  ) {
    const maxGuests = (maxPartyRow.valueJson as { maxGuests?: number }).maxGuests;
    if (typeof maxGuests === 'number' && params.guestCount > maxGuests) {
      return {
        available: false,
        redirectToEventEnquiry: true,
        reason: `Parties above ${maxGuests} guests require an Event Booking Enquiry for tailored seating and catering.`,
        durationMinutesUsed: null,
        warnings,
      };
    }
  }

  // 3. Duration for overlap check
  const durationRow = settings.get('default_reservation_duration_mins');
  let durationMinutesUsed: number | null = null;
  if (
    durationRow?.isConfigured &&
    durationRow.valueJson &&
    typeof durationRow.valueJson === 'object'
  ) {
    const mins = (durationRow.valueJson as { minutes?: number }).minutes;
    if (typeof mins === 'number' && mins > 0) {
      durationMinutesUsed = mins;
    }
  }
  if (!durationMinutesUsed) {
    warnings.push(
      'Default reservation duration is not configured; exact time-slot and table capacity overlap checks apply.'
    );
  }
  const effectiveWindowMins = durationMinutesUsed ?? 90;
  const reqEndMins = reqStartMins + effectiveWindowMins;

  // 4. Find eligible dining zones & tables
  const zones = await db
    .select()
    .from(diningZones)
    .where(eq(diningZones.isActive, true));
  const diningEligibleZones = zones.filter(
    (z) => z.zoneType === 'dining' || z.zoneType === 'both'
  );

  const tables = await db
    .select()
    .from(restaurantTables)
    .where(eq(restaurantTables.isActive, true));

  const candidateTables = tables.filter((t) => {
    if (t.status === 'maintenance') return false;
    if (params.preferredTableId && t.id !== params.preferredTableId) return false;
    if (params.zoneId && t.zoneId !== params.zoneId) return false;
    return t.seats >= params.guestCount;
  });

  // Load existing active reservations for that date
  const existing = await db
    .select()
    .from(tableReservations)
    .where(
      and(
        eq(tableReservations.reservationDate, params.reservationDate),
        inArray(tableReservations.status, ['pending', 'confirmed', 'seated', 'rescheduled']),
        params.excludeReservationId
          ? ne(tableReservations.id, params.excludeReservationId)
          : undefined
      )
    );

  const overlapping = existing.filter((r) => {
    const rStart = timeToMinutes(r.reservationTime);
    const rDur = r.durationMinutes ?? effectiveWindowMins;
    const rEnd = rStart + rDur;
    return reqStartMins < rEnd && reqEndMins > rStart;
  });

  if (candidateTables.length > 0) {
    const busyTableIds = new Set(
      overlapping.map((r) => r.tableId).filter((id): id is number => id !== null)
    );
    const freeTable = candidateTables
      .sort((a, b) => a.seats - b.seats)
      .find((t) => !busyTableIds.has(t.id));

    if (!freeTable) {
      return {
        available: false,
        reason:
          'All matching tables for that party size are already reserved during the requested time slot.',
        durationMinutesUsed,
        warnings,
      };
    }

    // Also check aggregate zone guest capacity
    const zone = diningEligibleZones.find((z) => z.id === freeTable.zoneId);
    if (zone) {
      const zoneGuests = overlapping
        .filter((r) => r.zoneId === zone.id)
        .reduce((acc, r) => acc + r.guestCount, 0);
      if (zoneGuests + params.guestCount > zone.capacity) {
        return {
          available: false,
          reason: `${zone.name} has reached seating capacity for that time window.`,
          durationMinutesUsed,
          warnings,
        };
      }
    }

    return {
      available: true,
      suggestedZoneId: freeTable.zoneId,
      suggestedTableId: freeTable.id,
      durationMinutesUsed,
      warnings,
    };
  }

  // Fallback to zone capacity check if tables aren't configured for large dining groups
  const matchingZone = params.zoneId
    ? diningEligibleZones.find((z) => z.id === params.zoneId)
    : diningEligibleZones.find((z) => z.capacity >= params.guestCount);

  if (!matchingZone) {
    return {
      available: false,
      redirectToEventEnquiry: true,
      reason:
        'No standard dining table accommodates this party size. Please submit an Event Booking Enquiry for private group arrangements.',
      durationMinutesUsed,
      warnings,
    };
  }

  const zoneBookedGuests = overlapping
    .filter((r) => r.zoneId === matchingZone.id)
    .reduce((sum, r) => sum + r.guestCount, 0);

  if (zoneBookedGuests + params.guestCount > matchingZone.capacity) {
    return {
      available: false,
      reason: `${matchingZone.name} does not have sufficient remaining capacity for ${params.guestCount} guests at ${params.reservationTime}.`,
      durationMinutesUsed,
      warnings,
    };
  }

  return {
    available: true,
    suggestedZoneId: matchingZone.id,
    durationMinutesUsed,
    warnings,
  };
}

export async function checkEventVenueAvailability(params: {
  venueId: number | null | undefined;
  eventDate: string;
  startTime: string;
  durationHours: number;
  guestCount: number;
  excludeBookingId?: number;
}): Promise<{ available: boolean; reason?: string }> {
  if (!params.venueId) {
    return { available: true };
  }

  const venues = await db
    .select()
    .from(diningZones)
    .where(eq(diningZones.id, params.venueId))
    .limit(1);
  const venue = venues[0];
  if (!venue || !venue.isActive) {
    return { available: false, reason: 'Selected event venue is not active.' };
  }
  if (params.guestCount > venue.capacity) {
    return {
      available: false,
      reason: `${venue.name} has a maximum capacity of ${venue.capacity} guests.`,
    };
  }

  const reqStart = timeToMinutes(params.startTime);
  if (reqStart < 0) {
    return { available: false, reason: 'Invalid event start time.' };
  }
  const reqEnd = reqStart + Math.max(1, params.durationHours) * 60;

  const sameDayBookings = await db
    .select()
    .from(eventBookings)
    .where(
      and(
        eq(eventBookings.eventDate, params.eventDate),
        eq(eventBookings.venueId, params.venueId),
        inArray(eventBookings.status, ['deposit_recorded', 'confirmed']),
        params.excludeBookingId ? ne(eventBookings.id, params.excludeBookingId) : undefined
      )
    );

  const conflict = sameDayBookings.find((b) => {
    const bStart = timeToMinutes(b.startTime);
    const bEnd = bStart + Math.max(1, b.durationHours) * 60;
    return reqStart < bEnd && reqEnd > bStart;
  });

  if (conflict) {
    return {
      available: false,
      reason: `Venue conflict with confirmed booking ${conflict.referenceCode} (${conflict.startTime} for ${conflict.durationHours}h).`,
    };
  }

  return { available: true };
}
