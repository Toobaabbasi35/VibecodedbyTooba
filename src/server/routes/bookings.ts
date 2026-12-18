import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  bookingStatusHistory,
  customers,
  diningZones,
  eventBookings,
  eventQuotations,
  payments,
  restaurantTables,
  tableReservations,
} from '../../db/schema.ts';
import {
  requireEmployee,
  requirePermission,
  type StaffRequest,
} from '../../middleware/auth.ts';
import { containsSensitiveCardData, generateReferenceCode } from '../crypto.ts';
import { recordAuditLog } from '../domain/audit.ts';
import {
  checkEventVenueAvailability,
  checkTableAvailability,
} from '../domain/availability.ts';
import {
  calculateEventQuotation,
  getBusinessSettingsMap,
} from '../domain/pricing.ts';

export const bookingsRouter = Router();
bookingsRouter.use(requireEmployee);

// --- TABLE RESERVATIONS ---
bookingsRouter.get(
  '/reservations',
  requirePermission('bookings.read'),
  async (_req, res) => {
    try {
      const [rows, zones, tables, history] = await Promise.all([
        db
          .select({
            reservation: tableReservations,
            customer: customers,
          })
          .from(tableReservations)
          .innerJoin(customers, eq(tableReservations.customerId, customers.id))
          .orderBy(desc(tableReservations.createdAt)),
        db.select().from(diningZones),
        db.select().from(restaurantTables),
        db
          .select()
          .from(bookingStatusHistory)
          .where(eq(bookingStatusHistory.entityType, 'table_reservation'))
          .orderBy(desc(bookingStatusHistory.createdAt)),
      ]);

      const zoneMap = new Map(zones.map((z) => [z.id, z]));
      const tableMap = new Map(tables.map((t) => [t.id, t]));

      res.json({
        reservations: rows.map((r) => ({
          ...r.reservation,
          customerName: r.customer.fullName,
          customerPhone: r.customer.phone,
          customerEmail: r.customer.email,
          zoneName: r.reservation.zoneId
            ? zoneMap.get(r.reservation.zoneId)?.name ?? null
            : null,
          tableNumber: r.reservation.tableId
            ? tableMap.get(r.reservation.tableId)?.tableNumber ?? null
            : null,
          history: history.filter((h) => h.entityId === r.reservation.id),
        })),
        zones,
        tables,
      });
    } catch (err) {
      console.error('Fetch reservations failed:', err);
      res.status(500).json({ error: 'Unable to load table reservations.' });
    }
  }
);

bookingsRouter.patch(
  '/reservations/:id',
  requirePermission('bookings.write'),
  async (req: StaffRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const {
        status,
        reservationDate,
        reservationTime,
        guestCount,
        zoneId,
        tableId,
        note,
      } = req.body as {
        status?: string;
        reservationDate?: string;
        reservationTime?: string;
        guestCount?: number;
        zoneId?: number | null;
        tableId?: number | null;
        note?: string;
      };

      const existingRows = await db
        .select()
        .from(tableReservations)
        .where(eq(tableReservations.id, id))
        .limit(1);
      const current = existingRows[0];
      if (!current) {
        res.status(404).json({ error: 'Reservation not found.' });
        return;
      }

      const nextDate = reservationDate ?? current.reservationDate;
      const nextTime = reservationTime ?? current.reservationTime;
      const nextGuests = guestCount ? Number(guestCount) : current.guestCount;
      const nextStatus = status ?? current.status;
      const nextZoneId = zoneId !== undefined ? zoneId : current.zoneId;
      const nextTableId = tableId !== undefined ? tableId : current.tableId;

      if (['confirmed', 'rescheduled', 'seated'].includes(nextStatus)) {
        const avail = await checkTableAvailability({
          reservationDate: nextDate,
          reservationTime: nextTime,
          guestCount: nextGuests,
          zoneId: nextZoneId,
          preferredTableId: nextTableId,
          excludeReservationId: id,
        });
        if (!avail.available) {
          res.status(409).json({
            error: avail.reason || 'Scheduling conflict for requested table/slot.',
          });
          return;
        }
      }

      const updated = await db.transaction(async (tx) => {
        const resRows = await tx
          .update(tableReservations)
          .set({
            status: nextStatus,
            reservationDate: nextDate,
            reservationTime: nextTime,
            guestCount: nextGuests,
            zoneId: nextZoneId,
            tableId: nextTableId,
            assignedStaffId: req.employee!.id,
            updatedAt: new Date(),
          })
          .where(eq(tableReservations.id, id))
          .returning();

        await tx.insert(bookingStatusHistory).values({
          entityType: 'table_reservation',
          entityId: id,
          previousStatus: current.status,
          newStatus: nextStatus,
          note: note?.trim() || `Updated by ${req.employee!.fullName}`,
          changedByEmployeeId: req.employee!.id,
        });

        return resRows[0];
      });

      await recordAuditLog({
        actorEmployeeId: req.employee!.id,
        actorEmail: req.employee!.email,
        action: 'reservation.updated',
        entityType: 'table_reservation',
        entityId: id,
        details: {
          previousStatus: current.status,
          newStatus: nextStatus,
          reservationDate: nextDate,
          reservationTime: nextTime,
        },
        reason: note ?? null,
      });

      res.json({ reservation: updated });
    } catch (err) {
      console.error('Update reservation failed:', err);
      res.status(500).json({ error: 'Unable to update table reservation.' });
    }
  }
);

// --- EVENT BOOKINGS, QUOTATIONS & DEPOSITS ---
bookingsRouter.get(
  '/events',
  requirePermission('bookings.read'),
  async (_req, res) => {
    try {
      const [rows, zones, quotations, allPayments, history] = await Promise.all([
        db
          .select({
            booking: eventBookings,
            customer: customers,
          })
          .from(eventBookings)
          .innerJoin(customers, eq(eventBookings.customerId, customers.id))
          .orderBy(desc(eventBookings.createdAt)),
        db.select().from(diningZones),
        db
          .select()
          .from(eventQuotations)
          .orderBy(desc(eventQuotations.version)),
        db
          .select()
          .from(payments)
          .where(eq(payments.targetType, 'event_booking'))
          .orderBy(desc(payments.createdAt)),
        db
          .select()
          .from(bookingStatusHistory)
          .where(eq(bookingStatusHistory.entityType, 'event_booking'))
          .orderBy(desc(bookingStatusHistory.createdAt)),
      ]);

      const zoneMap = new Map(zones.map((z) => [z.id, z]));

      const enriched = rows.map((r) => {
        const bookingQuotes = quotations.filter(
          (q) => q.eventBookingId === r.booking.id
        );
        const activeQuote =
          bookingQuotes.find((q) => q.id === r.booking.activeQuotationId) ??
          bookingQuotes[0] ??
          null;
        const bookingPayments = allPayments.filter(
          (p) => p.targetId === r.booking.id
        );
        const totalPaidPaisa = bookingPayments.reduce(
          (acc, p) =>
            p.transactionType === 'refund' ? acc - p.amountPaisa : acc + p.amountPaisa,
          0
        );
        const quotedTotalPaisa = activeQuote?.finalTotalPaisa ?? 0;
        const outstandingBalancePaisa = activeQuote
          ? Math.max(0, quotedTotalPaisa - totalPaidPaisa)
          : 0;

        return {
          ...r.booking,
          customerName: r.customer.fullName,
          customerPhone: r.customer.phone,
          customerEmail: r.customer.email,
          venueName: r.booking.venueId
            ? zoneMap.get(r.booking.venueId)?.name ?? null
            : null,
          quotations: bookingQuotes,
          activeQuotation: activeQuote,
          payments: bookingPayments,
          totalPaidPaisa,
          outstandingBalancePaisa,
          history: history.filter((h) => h.entityId === r.booking.id),
        };
      });

      res.json({
        events: enriched,
        venues: zones.filter(
          (z) => z.zoneType === 'event_venue' || z.zoneType === 'both'
        ),
      });
    } catch (err) {
      console.error('Fetch event bookings failed:', err);
      res.status(500).json({ error: 'Unable to load event bookings.' });
    }
  }
);

bookingsRouter.patch(
  '/events/:id',
  requirePermission('bookings.write'),
  async (req: StaffRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const { status, venueId, eventDate, startTime, durationHours, guestCount, note } =
        req.body as {
          status?: string;
          venueId?: number | null;
          eventDate?: string;
          startTime?: string;
          durationHours?: number;
          guestCount?: number;
          note?: string;
        };

      const rows = await db
        .select()
        .from(eventBookings)
        .where(eq(eventBookings.id, id))
        .limit(1);
      const current = rows[0];
      if (!current) {
        res.status(404).json({ error: 'Event booking not found.' });
        return;
      }

      const nextStatus = status ?? current.status;
      const nextVenue = venueId !== undefined ? venueId : current.venueId;
      const nextDate = eventDate ?? current.eventDate;
      const nextTime = startTime ?? current.startTime;
      const nextHours = durationHours ? Number(durationHours) : current.durationHours;
      const nextGuests = guestCount ? Number(guestCount) : current.guestCount;

      if (['deposit_recorded', 'confirmed'].includes(nextStatus)) {
        const venueAvail = await checkEventVenueAvailability({
          venueId: nextVenue,
          eventDate: nextDate,
          startTime: nextTime,
          durationHours: nextHours,
          guestCount: nextGuests,
          excludeBookingId: id,
        });
        if (!venueAvail.available) {
          res.status(409).json({
            error: venueAvail.reason || 'Venue conflict detected for this event.',
          });
          return;
        }
      }

      const updated = await db.transaction(async (tx) => {
        const resRows = await tx
          .update(eventBookings)
          .set({
            status: nextStatus,
            venueId: nextVenue,
            eventDate: nextDate,
            startTime: nextTime,
            durationHours: nextHours,
            guestCount: nextGuests,
            assignedStaffId: req.employee!.id,
            updatedAt: new Date(),
          })
          .where(eq(eventBookings.id, id))
          .returning();

        await tx.insert(bookingStatusHistory).values({
          entityType: 'event_booking',
          entityId: id,
          previousStatus: current.status,
          newStatus: nextStatus,
          note: note?.trim() || `Updated by ${req.employee!.fullName}`,
          changedByEmployeeId: req.employee!.id,
        });

        return resRows[0];
      });

      res.json({ eventBooking: updated });
    } catch (err) {
      console.error('Update event booking failed:', err);
      res.status(500).json({ error: 'Unable to update event booking.' });
    }
  }
);

// Create or revise Event Quotation using mandatory server-side pricing rules
bookingsRouter.post(
  '/events/:id/quotations',
  requirePermission('bookings.write'),
  async (req: StaffRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const {
        basePackagePaisa,
        addOnServicesPaisa,
        manualOverrideDiscountPaisa,
        overrideReason,
        notes,
      } = req.body as {
        basePackagePaisa?: number;
        addOnServicesPaisa?: number;
        manualOverrideDiscountPaisa?: number | null;
        overrideReason?: string;
        notes?: string;
      };

      if (typeof basePackagePaisa !== 'number' || basePackagePaisa <= 0) {
        res.status(400).json({
          error: 'Base package amount (in PKR) must be greater than zero.',
        });
        return;
      }

      const hasOverride =
        typeof manualOverrideDiscountPaisa === 'number' &&
        Number.isFinite(manualOverrideDiscountPaisa);

      if (hasOverride) {
        const canOverride =
          req.employee!.role === 'owner_admin' ||
          req.employee!.permissions.includes('discount.override');
        if (!canOverride) {
          res.status(403).json({
            error: 'Forbidden: your role is not authorized to override discounts.',
          });
          return;
        }
        if (!overrideReason || !overrideReason.trim()) {
          res.status(400).json({
            error: 'An audit reason is required when manually overriding a discount.',
          });
          return;
        }
      }

      const rows = await db
        .select()
        .from(eventBookings)
        .where(eq(eventBookings.id, id))
        .limit(1);
      const booking = rows[0];
      if (!booking) {
        res.status(404).json({ error: 'Event booking not found.' });
        return;
      }

      const calc = await calculateEventQuotation({
        bookingType: 'event_booking',
        bookingDate: booking.eventDate,
        basePackagePaisa,
        addOnServicesPaisa: Number(addOnServicesPaisa || 0),
        manualOverrideDiscountPaisa: hasOverride ? manualOverrideDiscountPaisa : null,
        overrideReason,
      });

      const existingQuotes = await db
        .select()
        .from(eventQuotations)
        .where(eq(eventQuotations.eventBookingId, id))
        .orderBy(desc(eventQuotations.version));
      const nextVersion = (existingQuotes[0]?.version ?? 0) + 1;

      const quotation = await db.transaction(async (tx) => {
        const inserted = await tx
          .insert(eventQuotations)
          .values({
            eventBookingId: id,
            version: nextVersion,
            basePackagePaisa: calc.basePackagePaisa,
            addOnServicesPaisa: calc.addOnServicesPaisa,
            qualifyingValuePaisa: calc.qualifyingValuePaisa,
            discountPaisa: calc.discountPaisa,
            discountRuleApplied: calc.discountRuleApplied,
            manualOverride: calc.manualOverride,
            overrideReason: calc.overrideReason,
            overrideByEmployeeId: calc.manualOverride ? req.employee!.id : null,
            taxRateBps: calc.taxRateBps,
            taxPaisa: calc.taxPaisa,
            serviceChargeRateBps: calc.serviceChargeRateBps,
            serviceChargePaisa: calc.serviceChargePaisa,
            finalTotalPaisa: calc.finalTotalPaisa,
            isProvisional: calc.isProvisional,
            policySnapshot: calc.policySnapshot,
            notes: notes?.trim() || null,
            createdByEmployeeId: req.employee!.id,
          })
          .returning();

        const q = inserted[0];

        const nextStatus =
          booking.status === 'pending_review' ? 'quoted' : booking.status;

        await tx
          .update(eventBookings)
          .set({
            activeQuotationId: q.id,
            status: nextStatus,
            updatedAt: new Date(),
          })
          .where(eq(eventBookings.id, id));

        if (nextStatus !== booking.status) {
          await tx.insert(bookingStatusHistory).values({
            entityType: 'event_booking',
            entityId: id,
            previousStatus: booking.status,
            newStatus: nextStatus,
            note: `Quotation v${nextVersion} prepared.`,
            changedByEmployeeId: req.employee!.id,
          });
        }

        return q;
      });

      if (calc.manualOverride) {
        await recordAuditLog({
          actorEmployeeId: req.employee!.id,
          actorEmail: req.employee!.email,
          action: 'quotation.discount_override',
          entityType: 'event_quotation',
          entityId: quotation.id,
          details: {
            eventBookingId: id,
            version: nextVersion,
            basePackagePaisa: calc.basePackagePaisa,
            overrideDiscountPaisa: calc.discountPaisa,
          },
          reason: calc.overrideReason,
        });
      }

      res.status(201).json({
        quotation,
        unconfiguredPolicies: calc.unconfiguredPolicies,
      });
    } catch (err) {
      console.error('Create quotation failed:', err);
      res.status(500).json({ error: 'Unable to save event quotation.' });
    }
  }
);

// Record event deposit or payment
bookingsRouter.post(
  '/events/:id/payments',
  requirePermission('payments.deposit', 'payments.write'),
  async (req: StaffRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const { amountPaisa, paymentMethod, transactionType, externalReference, notes } =
        req.body as {
          amountPaisa?: number;
          paymentMethod?: string;
          transactionType?: string;
          externalReference?: string;
          notes?: string;
        };

      if (!amountPaisa || amountPaisa <= 0) {
        res.status(400).json({ error: 'Payment amount must be greater than zero.' });
        return;
      }
      if (!['cash', 'card_terminal', 'bank_transfer'].includes(paymentMethod ?? '')) {
        res.status(400).json({ error: 'Invalid payment method.' });
        return;
      }
      if (
        containsSensitiveCardData(externalReference) ||
        containsSensitiveCardData(notes)
      ) {
        res.status(400).json({
          error:
            'Security policy violation: never enter full card numbers or CVVs. Enter terminal approval codes only.',
        });
        return;
      }

      const rows = await db
        .select()
        .from(eventBookings)
        .where(eq(eventBookings.id, id))
        .limit(1);
      const booking = rows[0];
      if (!booking) {
        res.status(404).json({ error: 'Event booking not found.' });
        return;
      }

      const settings = await getBusinessSettingsMap();
      const depositPolicyConfigured = settings.get('event_deposit_policy')?.isConfigured;

      const receiptNumber = generateReferenceCode('MP-RCP');
      const txType =
        transactionType === 'deposit' ? 'deposit' : 'payment';

      const payment = await db.transaction(async (tx) => {
        const inserted = await tx
          .insert(payments)
          .values({
            receiptNumber,
            targetType: 'event_booking',
            targetId: id,
            transactionType: txType,
            amountPaisa: Math.round(amountPaisa),
            paymentMethod: paymentMethod!,
            externalReference: externalReference?.trim() || null,
            notes: notes?.trim() || null,
            recordedByEmployeeId: req.employee!.id,
          })
          .returning();

        const nextStatus =
          txType === 'deposit' &&
          ['pending_review', 'quoted'].includes(booking.status)
            ? 'deposit_recorded'
            : booking.status;

        if (nextStatus !== booking.status) {
          await tx
            .update(eventBookings)
            .set({ status: nextStatus, updatedAt: new Date() })
            .where(eq(eventBookings.id, id));

          await tx.insert(bookingStatusHistory).values({
            entityType: 'event_booking',
            entityId: id,
            previousStatus: booking.status,
            newStatus: nextStatus,
            note: `Deposit recorded (${receiptNumber}).`,
            changedByEmployeeId: req.employee!.id,
          });
        }

        return inserted[0];
      });

      res.status(201).json({
        payment,
        policyWarning: depositPolicyConfigured
          ? null
          : 'Event deposit policy threshold is not yet configured in Business Settings.',
      });
    } catch (err) {
      console.error('Event payment failed:', err);
      res.status(500).json({ error: 'Unable to record event payment.' });
    }
  }
);
