import { Router } from 'express';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  inventoryItems,
  menuItemRecipes,
  menuItems,
  payments,
  posOrderItems,
  posOrders,
  restaurantTables,
  stockMovements,
} from '../../db/schema.ts';
import {
  requireEmployee,
  requirePermission,
  type StaffRequest,
} from '../../middleware/auth.ts';
import { containsSensitiveCardData, generateReferenceCode } from '../crypto.ts';
import { recordAuditLog } from '../domain/audit.ts';
import { calculatePosTotals, getBusinessSettingsMap } from '../domain/pricing.ts';

export const posRouter = Router();
posRouter.use(requireEmployee);

posRouter.get(
  '/orders',
  requirePermission('pos.read', 'kitchen.read'),
  async (_req, res) => {
    try {
      const [orders, items, tables, orderPayments] = await Promise.all([
        db.select().from(posOrders).orderBy(desc(posOrders.createdAt)),
        db.select().from(posOrderItems),
        db.select().from(restaurantTables),
        db
          .select()
          .from(payments)
          .where(eq(payments.targetType, 'pos_order'))
          .orderBy(desc(payments.createdAt)),
      ]);

      const tableMap = new Map(tables.map((t) => [t.id, t]));
      res.json({
        orders: orders.map((o) => ({
          ...o,
          tableNumber: o.tableId ? tableMap.get(o.tableId)?.tableNumber ?? null : null,
          items: items.filter((i) => i.orderId === o.id),
          payments: orderPayments.filter((p) => p.targetId === o.id),
        })),
        tables,
      });
    } catch (err) {
      console.error('Fetch POS orders failed:', err);
      res.status(500).json({ error: 'Unable to load POS orders.' });
    }
  }
);

posRouter.post(
  '/orders',
  requirePermission('pos.write'),
  async (req: StaffRequest, res) => {
    try {
      const {
        orderType,
        tableId,
        customerName,
        notes,
        discountPaisa,
        discountReason,
        items,
      } = req.body as {
        orderType?: string;
        tableId?: number | null;
        customerName?: string;
        notes?: string;
        discountPaisa?: number;
        discountReason?: string;
        items?: Array<{
          menuItemId: number;
          quantity: number;
          selectedModifiers?: string[];
          notes?: string;
        }>;
      };

      if (!items || items.length === 0) {
        res.status(400).json({ error: 'At least one menu item is required.' });
        return;
      }

      const menuIds = items.map((i) => Number(i.menuItemId));
      const dbMenuItems = await db
        .select()
        .from(menuItems)
        .where(inArray(menuItems.id, menuIds));
      const menuMap = new Map(dbMenuItems.map((m) => [m.id, m]));

      let subtotalPaisa = 0;
      const preparedItems: Array<{
        menuItemId: number;
        itemNameSnapshot: string;
        unitPricePaisa: number;
        quantity: number;
        modifiersSnapshot: Array<{ name: string; pricePaisa: number }>;
        lineTotalPaisa: number;
        notes: string | null;
      }> = [];

      for (const line of items) {
        const dish = menuMap.get(Number(line.menuItemId));
        if (!dish || !dish.isAvailable) {
          res.status(400).json({
            error: `Menu item #${line.menuItemId} is unavailable or does not exist.`,
          });
          return;
        }
        const qty = Math.max(1, Math.round(Number(line.quantity)));
        const configuredMods = dish.modifiersJson ?? [];
        const pickedMods = (line.selectedModifiers ?? [])
          .map((name) => configuredMods.find((m) => m.name === name))
          .filter((m): m is { name: string; pricePaisa: number } => Boolean(m));

        const modSum = pickedMods.reduce((sum, m) => sum + m.pricePaisa, 0);
        const unitTotal = dish.pricePaisa + modSum;
        const lineTotal = unitTotal * qty;
        subtotalPaisa += lineTotal;

        preparedItems.push({
          menuItemId: dish.id,
          itemNameSnapshot: dish.name,
          unitPricePaisa: dish.pricePaisa,
          quantity: qty,
          modifiersSnapshot: pickedMods,
          lineTotalPaisa: lineTotal,
          notes: line.notes?.trim() || null,
        });
      }

      const requestedDiscount = Math.max(0, Math.round(Number(discountPaisa || 0)));
      if (requestedDiscount > 0) {
        const canDiscount =
          req.employee!.role === 'owner_admin' ||
          req.employee!.permissions.includes('discount.override');
        if (!canDiscount) {
          res.status(403).json({
            error: 'Forbidden: applying manual POS discounts requires override permission.',
          });
          return;
        }
        if (!discountReason || !discountReason.trim()) {
          res.status(400).json({ error: 'A discount reason is required.' });
          return;
        }
      }

      const totals = await calculatePosTotals(subtotalPaisa, requestedDiscount);
      const orderNumber = generateReferenceCode('MP-ORD');

      const created = await db.transaction(async (tx) => {
        const ordRows = await tx
          .insert(posOrders)
          .values({
            orderNumber,
            orderType: orderType === 'takeaway' ? 'takeaway' : 'dine_in',
            tableId: tableId ? Number(tableId) : null,
            customerName: customerName?.trim() || null,
            status: 'pending',
            paymentStatus: 'unpaid',
            subtotalPaisa: totals.subtotalPaisa,
            discountPaisa: totals.discountPaisa,
            discountReason: discountReason?.trim() || null,
            taxPaisa: totals.taxPaisa,
            serviceChargePaisa: totals.serviceChargePaisa,
            totalPaisa: totals.totalPaisa,
            paidPaisa: 0,
            notes: notes?.trim() || null,
            createdByEmployeeId: req.employee!.id,
          })
          .returning();

        const order = ordRows[0];
        for (const item of preparedItems) {
          await tx.insert(posOrderItems).values({
            orderId: order.id,
            ...item,
            kitchenStatus: 'queued',
          });
        }

        if (order.tableId) {
          await tx
            .update(restaurantTables)
            .set({ status: 'occupied' })
            .where(eq(restaurantTables.id, order.tableId));
        }

        return order;
      });

      if (requestedDiscount > 0) {
        await recordAuditLog({
          actorEmployeeId: req.employee!.id,
          actorEmail: req.employee!.email,
          action: 'pos.discount_applied',
          entityType: 'pos_order',
          entityId: created.id,
          details: { orderNumber, discountPaisa: requestedDiscount },
          reason: discountReason ?? null,
        });
      }

      res.status(201).json({ order: created, totals });
    } catch (err) {
      console.error('Create POS order failed:', err);
      res.status(500).json({ error: 'Unable to create POS order.' });
    }
  }
);

// Kitchen & POS fulfillment status transitions + automatic recipe-only inventory deduction
posRouter.patch(
  '/orders/:id/status',
  requirePermission('kitchen.write', 'pos.write'),
  async (req: StaffRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const { status } = req.body as { status?: string };
      const allowed = ['pending', 'preparing', 'ready', 'served', 'completed', 'cancelled'];
      if (!status || !allowed.includes(status)) {
        res.status(400).json({ error: 'Invalid order status.' });
        return;
      }

      const rows = await db
        .select()
        .from(posOrders)
        .where(eq(posOrders.id, id))
        .limit(1);
      const order = rows[0];
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      // Prevent unauthorized edits to completed or fully paid orders
      if (
        (order.status === 'completed' || order.paymentStatus === 'paid') &&
        status === 'cancelled'
      ) {
        res.status(409).json({
          error:
            'Paid or completed orders cannot be cancelled. Process an authorized refund instead.',
        });
        return;
      }

      const settings = await getBusinessSettingsMap();
      const triggerVal = settings.get('inventory_deduction_trigger')?.valueJson as
        | { triggerStatus?: string }
        | undefined;
      const triggerStatus = triggerVal?.triggerStatus ?? 'served';

      const result = await db.transaction(async (tx) => {
        let inventoryDeductedNow = false;
        const deductedIngredients: Array<{ name: string; deductedMilliUnits: number }> = [];

        const shouldDeduct =
          !order.inventoryDeducted &&
          (status === triggerStatus || status === 'completed');

        if (shouldDeduct) {
          const orderItems = await tx
            .select()
            .from(posOrderItems)
            .where(eq(posOrderItems.orderId, id));

          for (const oi of orderItems) {
            // ONLY deduct if recipe rows have been explicitly configured for this menu item
            const recipes = await tx
              .select()
              .from(menuItemRecipes)
              .where(eq(menuItemRecipes.menuItemId, oi.menuItemId));

            for (const r of recipes) {
              const delta = r.quantityMilliUnits * oi.quantity;
              if (delta <= 0) continue;

              const updatedInv = await tx
                .update(inventoryItems)
                .set({
                  currentMilliUnits: sql`${inventoryItems.currentMilliUnits} - ${delta}`,
                  updatedAt: new Date(),
                })
                .where(eq(inventoryItems.id, r.inventoryItemId))
                .returning();

              if (updatedInv[0]) {
                deductedIngredients.push({
                  name: updatedInv[0].name,
                  deductedMilliUnits: delta,
                });
                await tx.insert(stockMovements).values({
                  inventoryItemId: r.inventoryItemId,
                  movementType: 'recipe_deduction',
                  deltaMilliUnits: -delta,
                  reason: `Auto-deducted for ${order.orderNumber} (${oi.itemNameSnapshot} x${oi.quantity})`,
                  referenceType: 'pos_order',
                  referenceId: id,
                  recordedByEmployeeId: req.employee!.id,
                });
              }
            }
          }
          inventoryDeductedNow = true;
        }

        const itemKitchenStatus =
          status === 'preparing'
            ? 'preparing'
            : status === 'ready'
            ? 'ready'
            : status === 'served' || status === 'completed'
            ? 'served'
            : 'queued';

        await tx
          .update(posOrderItems)
          .set({ kitchenStatus: itemKitchenStatus })
          .where(eq(posOrderItems.orderId, id));

        const updatedOrders = await tx
          .update(posOrders)
          .set({
            status,
            inventoryDeducted: order.inventoryDeducted || inventoryDeductedNow,
            updatedAt: new Date(),
          })
          .where(eq(posOrders.id, id))
          .returning();

        if (order.tableId && (status === 'completed' || status === 'cancelled')) {
          await tx
            .update(restaurantTables)
            .set({ status: 'available' })
            .where(eq(restaurantTables.id, order.tableId));
        }

        return { order: updatedOrders[0], deductedIngredients };
      });

      res.json(result);
    } catch (err) {
      console.error('Update order status failed:', err);
      res.status(500).json({ error: 'Unable to update order status.' });
    }
  }
);

// Record POS Payment
posRouter.post(
  '/orders/:id/payments',
  requirePermission('payments.write'),
  async (req: StaffRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const { amountPaisa, paymentMethod, externalReference, notes } = req.body as {
        amountPaisa?: number;
        paymentMethod?: string;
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
            'Security policy violation: never store card numbers or CVVs. Enter terminal approval reference only.',
        });
        return;
      }

      const rows = await db
        .select()
        .from(posOrders)
        .where(eq(posOrders.id, id))
        .limit(1);
      const order = rows[0];
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (order.status === 'cancelled') {
        res.status(409).json({ error: 'Cannot record payment on a cancelled order.' });
        return;
      }

      const receiptNumber = generateReferenceCode('MP-RCP');
      const result = await db.transaction(async (tx) => {
        const payRows = await tx
          .insert(payments)
          .values({
            receiptNumber,
            targetType: 'pos_order',
            targetId: id,
            transactionType: 'payment',
            amountPaisa: Math.round(amountPaisa),
            paymentMethod: paymentMethod!,
            externalReference: externalReference?.trim() || null,
            notes: notes?.trim() || null,
            recordedByEmployeeId: req.employee!.id,
          })
          .returning();

        const newPaid = order.paidPaisa + Math.round(amountPaisa);
        const paymentStatus =
          newPaid >= order.totalPaisa ? 'paid' : 'partially_paid';

        const updatedOrders = await tx
          .update(posOrders)
          .set({
            paidPaisa: newPaid,
            paymentStatus,
            updatedAt: new Date(),
          })
          .where(eq(posOrders.id, id))
          .returning();

        return { payment: payRows[0], order: updatedOrders[0] };
      });

      res.status(201).json(result);
    } catch (err) {
      console.error('POS payment failed:', err);
      res.status(500).json({ error: 'Unable to record POS payment.' });
    }
  }
);
