import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  customers,
  eventBookings,
  eventQuotations,
  expenses,
  inventoryItems,
  payments,
  posOrderItems,
  posOrders,
  purchases,
  stockMovements,
  tableReservations,
} from '../../db/schema.ts';
import {
  requireEmployee,
  requirePermission,
  type StaffRequest,
} from '../../middleware/auth.ts';
import { containsSensitiveCardData, generateReferenceCode } from '../crypto.ts';
import { recordAuditLog } from '../domain/audit.ts';
import { getBusinessSettingsMap } from '../domain/pricing.ts';

export const financeRouter = Router();
financeRouter.use(requireEmployee);

// Expenses
financeRouter.get('/expenses', requirePermission('expenses.read'), async (_req, res) => {
  try {
    const rows = await db.select().from(expenses).orderBy(desc(expenses.expenseDate));
    res.json({ expenses: rows });
  } catch (err) {
    console.error('Fetch expenses failed:', err);
    res.status(500).json({ error: 'Unable to load expenses.' });
  }
});

financeRouter.post(
  '/expenses',
  requirePermission('expenses.write'),
  async (req: StaffRequest, res) => {
    try {
      const { category, description, amountPaisa, expenseDate, vendor, receiptRef } =
        req.body as {
          category?: string;
          description?: string;
          amountPaisa?: number;
          expenseDate?: string;
          vendor?: string;
          receiptRef?: string;
        };

      if (!category?.trim() || !description?.trim() || !amountPaisa || amountPaisa <= 0 || !expenseDate) {
        res.status(400).json({
          error: 'Category, description, date, and positive PKR amount are required.',
        });
        return;
      }

      const inserted = await db
        .insert(expenses)
        .values({
          category: category.trim(),
          description: description.trim(),
          amountPaisa: Math.round(amountPaisa),
          expenseDate,
          vendor: vendor?.trim() || null,
          receiptRef: receiptRef?.trim() || null,
          recordedByEmployeeId: req.employee!.id,
        })
        .returning();

      res.status(201).json({ expense: inserted[0] });
    } catch (err) {
      console.error('Create expense failed:', err);
      res.status(500).json({ error: 'Unable to record expense.' });
    }
  }
);

// Payments & Refunds ledger
financeRouter.get('/payments', requirePermission('payments.read'), async (_req, res) => {
  try {
    const rows = await db.select().from(payments).orderBy(desc(payments.createdAt));
    res.json({ payments: rows });
  } catch (err) {
    console.error('Fetch payments failed:', err);
    res.status(500).json({ error: 'Unable to load payment transactions.' });
  }
});

financeRouter.post(
  '/refunds',
  requirePermission('refunds.write'),
  async (req: StaffRequest, res) => {
    try {
      const { targetType, targetId, amountPaisa, paymentMethod, reason, externalReference } =
        req.body as {
          targetType?: string;
          targetId?: number;
          amountPaisa?: number;
          paymentMethod?: string;
          reason?: string;
          externalReference?: string;
        };

      if (
        !['event_booking', 'pos_order', 'table_reservation'].includes(targetType ?? '') ||
        !targetId ||
        !amountPaisa ||
        amountPaisa <= 0 ||
        !reason?.trim()
      ) {
        res.status(400).json({
          error: 'Target booking/order, positive refund amount, and audit reason are required.',
        });
        return;
      }

      if (containsSensitiveCardData(externalReference) || containsSensitiveCardData(reason)) {
        res.status(400).json({
          error: 'Never enter card numbers or CVVs in refund notes or references.',
        });
        return;
      }

      const settings = await getBusinessSettingsMap();
      const refundPolicyConfigured = settings.get('refund_policy')?.isConfigured;

      const receiptNumber = generateReferenceCode('MP-RFD');
      const refundAmt = Math.round(amountPaisa);

      const created = await db.transaction(async (tx) => {
        const refRows = await tx
          .insert(payments)
          .values({
            receiptNumber,
            targetType: targetType!,
            targetId: Number(targetId),
            transactionType: 'refund',
            amountPaisa: refundAmt,
            paymentMethod: paymentMethod || 'cash',
            externalReference: externalReference?.trim() || null,
            notes: reason.trim(),
            recordedByEmployeeId: req.employee!.id,
          })
          .returning();

        if (targetType === 'pos_order') {
          const orderRows = await tx
            .select()
            .from(posOrders)
            .where(eq(posOrders.id, Number(targetId)))
            .limit(1);
          if (orderRows[0]) {
            const newPaid = Math.max(0, orderRows[0].paidPaisa - refundAmt);
            await tx
              .update(posOrders)
              .set({
                paidPaisa: newPaid,
                paymentStatus: newPaid === 0 ? 'refunded' : 'partially_paid',
                updatedAt: new Date(),
              })
              .where(eq(posOrders.id, Number(targetId)));
          }
        }

        return refRows[0];
      });

      await recordAuditLog({
        actorEmployeeId: req.employee!.id,
        actorEmail: req.employee!.email,
        action: 'payment.refund_issued',
        entityType: targetType!,
        entityId: targetId,
        details: { receiptNumber, amountPaisa: refundAmt },
        reason: reason.trim(),
      });

      res.status(201).json({
        refund: created,
        policyWarning: refundPolicyConfigured
          ? null
          : 'Refund policy guidelines are not yet configured in Business Settings.',
      });
    } catch (err) {
      console.error('Refund failed:', err);
      res.status(500).json({ error: 'Unable to process refund.' });
    }
  }
);

// Printable receipt lookup
financeRouter.get(
  '/receipts/:receiptNumber',
  requirePermission('payments.read'),
  async (req, res) => {
    try {
      const receiptNumber = String(req.params['receiptNumber'] ?? '').trim();
      const payRows = await db
        .select()
        .from(payments)
        .where(eq(payments.receiptNumber, receiptNumber))
        .limit(1);
      const payment = payRows[0];
      if (!payment) {
        res.status(404).json({ error: 'Receipt not found.' });
        return;
      }

      let referenceCode = `#${payment.targetId}`;
      let customerName = 'Walk-In Guest';
      let totalDuePaisa = payment.amountPaisa;
      let totalPaidPaisa = payment.amountPaisa;
      let lineItems: Array<{ label: string; qty: number; amountPaisa: number }> = [];

      if (payment.targetType === 'pos_order') {
        const ordRows = await db
          .select()
          .from(posOrders)
          .where(eq(posOrders.id, payment.targetId))
          .limit(1);
        const order = ordRows[0];
        if (order) {
          referenceCode = order.orderNumber;
          customerName = order.customerName || 'Dine-In Guest';
          totalDuePaisa = order.totalPaisa;
          totalPaidPaisa = order.paidPaisa;
          const items = await db
            .select()
            .from(posOrderItems)
            .where(eq(posOrderItems.orderId, order.id));
          lineItems = items.map((i) => ({
            label: i.itemNameSnapshot,
            qty: i.quantity,
            amountPaisa: i.lineTotalPaisa,
          }));
        }
      } else if (payment.targetType === 'event_booking') {
        const evtRows = await db
          .select({
            booking: eventBookings,
            customer: customers,
          })
          .from(eventBookings)
          .innerJoin(customers, eq(eventBookings.customerId, customers.id))
          .where(eq(eventBookings.id, payment.targetId))
          .limit(1);
        const evt = evtRows[0];
        if (evt) {
          referenceCode = evt.booking.referenceCode;
          customerName = evt.customer.fullName;
          const quotes = await db
            .select()
            .from(eventQuotations)
            .where(eq(eventQuotations.eventBookingId, evt.booking.id))
            .orderBy(desc(eventQuotations.version));
          const activeQuote =
            quotes.find((q) => q.id === evt.booking.activeQuotationId) ?? quotes[0];
          totalDuePaisa = activeQuote?.finalTotalPaisa ?? 0;

          const allPay = await db
            .select()
            .from(payments)
            .where(eq(payments.targetId, evt.booking.id));
          totalPaidPaisa = allPay
            .filter((p) => p.targetType === 'event_booking')
            .reduce(
              (acc, p) =>
                p.transactionType === 'refund' ? acc - p.amountPaisa : acc + p.amountPaisa,
              0
            );
        }
      }

      res.json({
        receipt: {
          ...payment,
          referenceCode,
          customerName,
          totalDuePaisa,
          totalPaidPaisa,
          outstandingBalancePaisa: Math.max(0, totalDuePaisa - totalPaidPaisa),
          lineItems,
        },
      });
    } catch (err) {
      console.error('Receipt fetch failed:', err);
      res.status(500).json({ error: 'Unable to load printable receipt.' });
    }
  }
);

// Comprehensive Operational & Financial Reports (Actuals vs Quotations separated!)
financeRouter.get('/reports', requirePermission('reports.read', 'bookings.read', 'pos.read'), async (req, res) => {
  try {
    const from = String(req.query['from'] ?? '');
    const to = String(req.query['to'] ?? '');

    const inRange = (dateStr: string) => {
      if (from && dateStr < from) return false;
      if (to && dateStr > to) return false;
      return true;
    };

    const [
      allReservations,
      allEvents,
      allQuotes,
      allOrders,
      allOrderItems,
      allPayments,
      allExpenses,
      allPurchases,
      allInventory,
      allMovements,
    ] = await Promise.all([
      db.select().from(tableReservations),
      db.select().from(eventBookings),
      db.select().from(eventQuotations),
      db.select().from(posOrders),
      db.select().from(posOrderItems),
      db.select().from(payments),
      db.select().from(expenses),
      db.select().from(purchases),
      db.select().from(inventoryItems),
      db.select().from(stockMovements),
    ]);

    const reservations = allReservations.filter((r) => inRange(r.reservationDate));
    const events = allEvents.filter((e) => inRange(e.eventDate));
    const orders = allOrders.filter((o) =>
      inRange(o.createdAt.toISOString().slice(0, 10))
    );
    const filteredPayments = allPayments.filter((p) =>
      inRange(p.createdAt.toISOString().slice(0, 10))
    );
    const filteredExpenses = allExpenses.filter((e) => inRange(e.expenseDate));
    const filteredPurchases = allPurchases.filter((p) => inRange(p.purchasedAt));
    const filteredWastage = allMovements.filter(
      (m) =>
        m.movementType === 'wastage' &&
        inRange(m.createdAt.toISOString().slice(0, 10))
    );

    // Actual recorded payments vs refunds
    const grossPaymentsPaisa = filteredPayments
      .filter((p) => p.transactionType !== 'refund')
      .reduce((acc, p) => acc + p.amountPaisa, 0);
    const refundsPaisa = filteredPayments
      .filter((p) => p.transactionType === 'refund')
      .reduce((acc, p) => acc + p.amountPaisa, 0);
    const netCollectedRevenuePaisa = grossPaymentsPaisa - refundsPaisa;

    // Projected / Quoted revenue (kept strictly separate from actual collected cash!)
    const activeEventQuotesPaisa = events.reduce((acc, evt) => {
      if (evt.status === 'rejected' || evt.status === 'cancelled') return acc;
      const q =
        allQuotes.find((q) => q.id === evt.activeQuotationId) ??
        allQuotes.find((q) => q.eventBookingId === evt.id);
      return acc + (q?.finalTotalPaisa ?? 0);
    }, 0);

    const eventPaidTotalPaisa = events.reduce((acc, evt) => {
      const evtPays = allPayments.filter(
        (p) => p.targetType === 'event_booking' && p.targetId === evt.id
      );
      return (
        acc +
        evtPays.reduce(
          (s, p) => (p.transactionType === 'refund' ? s - p.amountPaisa : s + p.amountPaisa),
          0
        )
      );
    }, 0);

    const eventOutstandingPaisa = Math.max(
      0,
      activeEventQuotesPaisa - eventPaidTotalPaisa
    );
    const posOutstandingPaisa = orders
      .filter((o) => o.status !== 'cancelled')
      .reduce((acc, o) => acc + Math.max(0, o.totalPaisa - o.paidPaisa), 0);

    // Popular menu items
    const orderIdSet = new Set(orders.map((o) => o.id));
    const itemStats = new Map<
      string,
      { name: string; quantity: number; revenuePaisa: number }
    >();
    for (const oi of allOrderItems) {
      if (!orderIdSet.has(oi.orderId)) continue;
      const prev = itemStats.get(oi.itemNameSnapshot) ?? {
        name: oi.itemNameSnapshot,
        quantity: 0,
        revenuePaisa: 0,
      };
      prev.quantity += oi.quantity;
      prev.revenuePaisa += oi.lineTotalPaisa;
      itemStats.set(oi.itemNameSnapshot, prev);
    }

    const popularItems = Array.from(itemStats.values())
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 8);

    res.json({
      dateRange: { from: from || null, to: to || null },
      reservationsSummary: {
        total: reservations.length,
        pending: reservations.filter((r) => r.status === 'pending').length,
        confirmed: reservations.filter((r) => r.status === 'confirmed').length,
        completed: reservations.filter((r) => r.status === 'completed').length,
        cancelledOrRejected: reservations.filter((r) =>
          ['cancelled', 'rejected'].includes(r.status)
        ).length,
      },
      eventsSummary: {
        totalEnquiries: events.length,
        pendingReview: events.filter((e) => e.status === 'pending_review').length,
        quoted: events.filter((e) => e.status === 'quoted').length,
        confirmedOrDeposit: events.filter((e) =>
          ['deposit_recorded', 'confirmed'].includes(e.status)
        ).length,
      },
      financials: {
        actualCollected: {
          grossPaymentsPaisa,
          refundsPaisa,
          netCollectedRevenuePaisa,
        },
        projectedAndBalances: {
          activeEventQuotationsPaisa: activeEventQuotesPaisa,
          eventOutstandingBalancePaisa: eventOutstandingPaisa,
          posOutstandingBalancePaisa: posOutstandingPaisa,
          totalOutstandingPaisa: eventOutstandingPaisa + posOutstandingPaisa,
        },
        posSalesTotalPaisa: orders
          .filter((o) => o.status !== 'cancelled')
          .reduce((acc, o) => acc + o.totalPaisa, 0),
        posOrderCount: orders.length,
        expensesTotalPaisa: filteredExpenses.reduce(
          (acc, e) => acc + e.amountPaisa,
          0
        ),
        purchasesTotalPaisa: filteredPurchases.reduce(
          (acc, p) => acc + p.totalCostPaisa,
          0
        ),
      },
      popularItems,
      inventorySummary: {
        totalIngredients: allInventory.length,
        lowStockCount: allInventory.filter(
          (i) => i.currentMilliUnits <= i.minStockMilliUnits
        ).length,
        lowStockItems: allInventory.filter(
          (i) => i.currentMilliUnits <= i.minStockMilliUnits
        ),
        wastageEntriesCount: filteredWastage.length,
      },
    });
  } catch (err) {
    console.error('Report generation failed:', err);
    res.status(500).json({ error: 'Unable to generate operational report.' });
  }
});
