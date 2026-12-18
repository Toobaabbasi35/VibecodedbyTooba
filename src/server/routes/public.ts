import { Router } from 'express';
import { asc, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  bookingStatusHistory,
  customers,
  diningZones,
  eventBookings,
  eventQuotations,
  menuCategories,
  menuItems,
  tableReservations,
} from '../../db/schema.ts';
import { ensureStructuralDefaults } from '../bootstrap.ts';
import { generateReferenceCode } from '../crypto.ts';
import {
  checkEventVenueAvailability,
  checkTableAvailability,
} from '../domain/availability.ts';
import { getBusinessSettingsMap } from '../domain/pricing.ts';
import { pkrToPaisa } from '../../shared/types.ts';

export const publicRouter = Router();

publicRouter.get('/overview', async (_req, res) => {
  try {
    await ensureStructuralDefaults();

    const [zones, featuredDishes, settings] = await Promise.all([
      db
        .select()
        .from(diningZones)
        .where(eq(diningZones.isActive, true))
        .orderBy(asc(diningZones.id)),
      db
        .select()
        .from(menuItems)
        .where(eq(menuItems.isFeatured, true))
        .orderBy(asc(menuItems.id)),
      getBusinessSettingsMap(),
    ]);

    const policySummary = {
      operatingHours: settings.get('operating_hours')?.isConfigured
        ? settings.get('operating_hours')?.valueJson
        : null,
      maxOnlinePartySize: settings.get('max_online_party_size')?.isConfigured
        ? (settings.get('max_online_party_size')?.valueJson as { maxGuests?: number })
            ?.maxGuests ?? null
        : null,
      defaultDurationMins: settings.get('default_reservation_duration_mins')?.isConfigured
        ? (
            settings.get('default_reservation_duration_mins')?.valueJson as {
              minutes?: number;
            }
          )?.minutes ?? null
        : null,
      cancellationPolicy: settings.get('cancellation_policy')?.isConfigured
        ? settings.get('cancellation_policy')?.valueJson
        : null,
      depositPolicy: settings.get('event_deposit_policy')?.isConfigured
        ? settings.get('event_deposit_policy')?.valueJson
        : null,
      discountRule: settings.get('booking_discount_rule')?.valueJson ?? null,
    };

    res.json({
      zones,
      featuredDishes: featuredDishes.filter((d) => d.isAvailable),
      policies: policySummary,
    });
  } catch (err) {
    console.error('Public overview error:', err);
    res.status(500).json({ error: 'Unable to load restaurant information.' });
  }
});

publicRouter.get('/menu', async (_req, res) => {
  try {
    await ensureStructuralDefaults();
    const [categories, items] = await Promise.all([
      db
        .select()
        .from(menuCategories)
        .where(eq(menuCategories.isActive, true))
        .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.id)),
      db.select().from(menuItems).orderBy(asc(menuItems.id)),
    ]);
    res.json({ categories, items });
  } catch (err) {
    console.error('Public menu error:', err);
    res.status(500).json({ error: 'Unable to load menu.' });
  }
});

publicRouter.post('/reservations/check', async (req, res) => {
  try {
    await ensureStructuralDefaults();
    const { reservationDate, reservationTime, guestCount, zoneId } = req.body as {
      reservationDate?: string;
      reservationTime?: string;
      guestCount?: number;
      zoneId?: number | null;
    };

    if (!reservationDate || !reservationTime || !guestCount || guestCount < 1) {
      res.status(400).json({
        error: 'Reservation date, time, and guest count are required.',
      });
      return;
    }

    const result = await checkTableAvailability({
      reservationDate,
      reservationTime,
      guestCount: Number(guestCount),
      zoneId: zoneId ? Number(zoneId) : null,
    });

    res.json(result);
  } catch (err) {
    console.error('Availability check error:', err);
    res.status(500).json({ error: 'Unable to check table availability.' });
  }
});

publicRouter.post('/reservations', async (req, res) => {
  try {
    await ensureStructuralDefaults();
    const {
      customerName,
      phone,
      email,
      reservationDate,
      reservationTime,
      guestCount,
      zoneId,
      seatingPreference,
      specialRequests,
      idempotencyKey,
    } = req.body as {
      customerName?: string;
      phone?: string;
      email?: string;
      reservationDate?: string;
      reservationTime?: string;
      guestCount?: number;
      zoneId?: number | null;
      seatingPreference?: string;
      specialRequests?: string;
      idempotencyKey?: string;
    };

    const cleanName = (customerName ?? '').trim();
    const cleanPhone = (phone ?? '').trim();
    const cleanEmail = (email ?? '').trim() || null;
    const guests = Number(guestCount);

    if (!cleanName || !cleanPhone || !reservationDate || !reservationTime || !guests || guests < 1) {
      res.status(400).json({
        error: 'Name, contact number, date, time, and valid guest count are required.',
      });
      return;
    }

    // Duplicate submission protection
    if (idempotencyKey) {
      const existing = await db
        .select()
        .from(tableReservations)
        .where(eq(tableReservations.idempotencyKey, idempotencyKey))
        .limit(1);
      if (existing[0]) {
        res.status(200).json({ reservation: existing[0], duplicatePrevented: true });
        return;
      }
    }

    const availability = await checkTableAvailability({
      reservationDate,
      reservationTime,
      guestCount: guests,
      zoneId: zoneId ? Number(zoneId) : null,
    });

    if (!availability.available) {
      res.status(409).json({
        error: availability.reason || 'Selected time slot is unavailable.',
        redirectToEventEnquiry: Boolean(availability.redirectToEventEnquiry),
      });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const existingCustomer = await tx
        .select()
        .from(customers)
        .where(eq(customers.phone, cleanPhone))
        .limit(1);

      let customerId = existingCustomer[0]?.id;
      if (!customerId) {
        const custRes = await tx
          .insert(customers)
          .values({
            fullName: cleanName,
            phone: cleanPhone,
            email: cleanEmail,
          })
          .returning();
        customerId = custRes[0].id;
      }

      const referenceCode = generateReferenceCode('MP-RES');
      const resRows = await tx
        .insert(tableReservations)
        .values({
          referenceCode,
          customerId,
          zoneId: availability.suggestedZoneId ?? (zoneId ? Number(zoneId) : null),
          tableId: availability.suggestedTableId ?? null,
          reservationDate,
          reservationTime,
          durationMinutes: availability.durationMinutesUsed,
          guestCount: guests,
          seatingPreference: (seatingPreference ?? '').trim() || null,
          specialRequests: (specialRequests ?? '').trim() || null,
          status: 'pending',
          idempotencyKey: idempotencyKey || null,
        })
        .returning();

      const reservation = resRows[0];
      await tx.insert(bookingStatusHistory).values({
        entityType: 'table_reservation',
        entityId: reservation.id,
        previousStatus: null,
        newStatus: 'pending',
        note: 'Submitted by customer via public reservation form.',
      });

      return reservation;
    });

    res.status(201).json({
      reservation: created,
      warnings: availability.warnings,
    });
  } catch (err) {
    console.error('Create reservation error:', err);
    res.status(500).json({ error: 'Unable to submit table reservation request.' });
  }
});

publicRouter.post('/events', async (req, res) => {
  try {
    await ensureStructuralDefaults();
    const {
      customerName,
      phone,
      email,
      eventType,
      eventDate,
      startTime,
      durationHours,
      guestCount,
      venueId,
      cateringRequirements,
      packagePreference,
      additionalServices,
      estimatedBudgetPkr,
      specialRequests,
      idempotencyKey,
    } = req.body as {
      customerName?: string;
      phone?: string;
      email?: string;
      eventType?: string;
      eventDate?: string;
      startTime?: string;
      durationHours?: number;
      guestCount?: number;
      venueId?: number | null;
      cateringRequirements?: string;
      packagePreference?: string;
      additionalServices?: string;
      estimatedBudgetPkr?: number | string;
      specialRequests?: string;
      idempotencyKey?: string;
    };

    const cleanName = (customerName ?? '').trim();
    const cleanPhone = (phone ?? '').trim();
    const cleanEmail = (email ?? '').trim() || null;
    const guests = Number(guestCount);
    const hours = Number(durationHours || 4);

    if (
      !cleanName ||
      !cleanPhone ||
      !eventType ||
      !eventDate ||
      !startTime ||
      !guests ||
      guests < 1
    ) {
      res.status(400).json({
        error:
          'Contact name, phone, event type, date, start time, and guest count are required.',
      });
      return;
    }

    if (idempotencyKey) {
      const existing = await db
        .select()
        .from(eventBookings)
        .where(eq(eventBookings.idempotencyKey, idempotencyKey))
        .limit(1);
      if (existing[0]) {
        res.status(200).json({ eventBooking: existing[0], duplicatePrevented: true });
        return;
      }
    }

    const venueCheck = await checkEventVenueAvailability({
      venueId: venueId ? Number(venueId) : null,
      eventDate,
      startTime,
      durationHours: hours,
      guestCount: guests,
    });

    if (!venueCheck.available) {
      res.status(409).json({
        error: venueCheck.reason || 'Requested event venue is unavailable.',
      });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const existingCustomer = await tx
        .select()
        .from(customers)
        .where(eq(customers.phone, cleanPhone))
        .limit(1);

      let customerId = existingCustomer[0]?.id;
      if (!customerId) {
        const custRes = await tx
          .insert(customers)
          .values({
            fullName: cleanName,
            phone: cleanPhone,
            email: cleanEmail,
          })
          .returning();
        customerId = custRes[0].id;
      }

      const referenceCode = generateReferenceCode('MP-EVT');
      const budgetPaisa =
        estimatedBudgetPkr !== undefined &&
        estimatedBudgetPkr !== null &&
        String(estimatedBudgetPkr).trim() !== ''
          ? pkrToPaisa(estimatedBudgetPkr)
          : null;

      const evtRows = await tx
        .insert(eventBookings)
        .values({
          referenceCode,
          customerId,
          venueId: venueId ? Number(venueId) : null,
          eventType,
          eventDate,
          startTime,
          durationHours: hours,
          guestCount: guests,
          cateringRequirements: (cateringRequirements ?? '').trim() || null,
          packagePreference: (packagePreference ?? '').trim() || null,
          additionalServices: (additionalServices ?? '').trim() || null,
          estimatedBudgetPaisa: budgetPaisa,
          specialRequests: (specialRequests ?? '').trim() || null,
          status: 'pending_review',
          idempotencyKey: idempotencyKey || null,
        })
        .returning();

      const evt = evtRows[0];
      await tx.insert(bookingStatusHistory).values({
        entityType: 'event_booking',
        entityId: evt.id,
        previousStatus: null,
        newStatus: 'pending_review',
        note: 'Event enquiry submitted by customer.',
      });

      return evt;
    });

    res.status(201).json({ eventBooking: created });
  } catch (err) {
    console.error('Create event enquiry error:', err);
    res.status(500).json({ error: 'Unable to submit event booking enquiry.' });
  }
});

// Customer booking lookup using Reference Code + Phone verification
publicRouter.get('/lookup', async (req, res) => {
  try {
    const ref = String(req.query['reference'] ?? '').trim().toUpperCase();
    const phone = String(req.query['phone'] ?? '').trim();

    if (!ref || !phone) {
      res.status(400).json({
        error: 'Both booking reference code and contact phone number are required.',
      });
      return;
    }

    if (ref.startsWith('MP-RES-')) {
      const rows = await db
        .select({
          reservation: tableReservations,
          customerPhone: customers.phone,
          customerName: customers.fullName,
        })
        .from(tableReservations)
        .innerJoin(customers, eq(tableReservations.customerId, customers.id))
        .where(eq(tableReservations.referenceCode, ref))
        .limit(1);

      const match = rows[0];
      if (!match || match.customerPhone.replace(/\D/g, '') !== phone.replace(/\D/g, '')) {
        res.status(404).json({ error: 'No matching reservation found.' });
        return;
      }

      res.json({
        type: 'table_reservation',
        referenceCode: match.reservation.referenceCode,
        customerName: match.customerName,
        date: match.reservation.reservationDate,
        time: match.reservation.reservationTime,
        guestCount: match.reservation.guestCount,
        status: match.reservation.status,
      });
      return;
    }

    if (ref.startsWith('MP-EVT-')) {
      const rows = await db
        .select({
          booking: eventBookings,
          customerPhone: customers.phone,
          customerName: customers.fullName,
        })
        .from(eventBookings)
        .innerJoin(customers, eq(eventBookings.customerId, customers.id))
        .where(eq(eventBookings.referenceCode, ref))
        .limit(1);

      const match = rows[0];
      if (!match || match.customerPhone.replace(/\D/g, '') !== phone.replace(/\D/g, '')) {
        res.status(404).json({ error: 'No matching event booking found.' });
        return;
      }

      const quotes = await db
        .select()
        .from(eventQuotations)
        .where(eq(eventQuotations.eventBookingId, match.booking.id))
        .orderBy(desc(eventQuotations.version))
        .limit(1);

      res.json({
        type: 'event_booking',
        referenceCode: match.booking.referenceCode,
        customerName: match.customerName,
        eventType: match.booking.eventType,
        date: match.booking.eventDate,
        time: match.booking.startTime,
        guestCount: match.booking.guestCount,
        status: match.booking.status,
        latestQuotation: quotes[0] ?? null,
      });
      return;
    }

    res.status(404).json({ error: 'Invalid booking reference prefix.' });
  } catch (err) {
    console.error('Public lookup failed:', err);
    res.status(500).json({ error: 'Unable to verify booking reference.' });
  }
});
