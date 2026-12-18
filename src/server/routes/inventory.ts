import { Router } from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  inventoryItems,
  menuItemRecipes,
  menuItems,
  purchases,
  stockMovements,
  suppliers,
} from '../../db/schema.ts';
import {
  requireEmployee,
  requirePermission,
  type StaffRequest,
} from '../../middleware/auth.ts';
import { todayPktDate } from '../../shared/types.ts';

export const inventoryRouter = Router();
inventoryRouter.use(requireEmployee);

inventoryRouter.get('/', requirePermission('inventory.read'), async (_req, res) => {
  try {
    const [items, recipes, dishes, supplierRows, purchaseRows, movements] =
      await Promise.all([
        db.select().from(inventoryItems).orderBy(asc(inventoryItems.name)),
        db.select().from(menuItemRecipes),
        db.select().from(menuItems).orderBy(asc(menuItems.name)),
        db.select().from(suppliers).orderBy(asc(suppliers.name)),
        db.select().from(purchases).orderBy(desc(purchases.createdAt)).limit(100),
        db
          .select()
          .from(stockMovements)
          .orderBy(desc(stockMovements.createdAt))
          .limit(150),
      ]);

    const itemMap = new Map(items.map((i) => [i.id, i]));
    const dishMap = new Map(dishes.map((d) => [d.id, d]));
    const supMap = new Map(supplierRows.map((s) => [s.id, s]));

    res.json({
      items: items.map((i) => ({
        ...i,
        isLowStock: i.currentMilliUnits <= i.minStockMilliUnits,
      })),
      recipes: recipes.map((r) => ({
        ...r,
        menuItemName: dishMap.get(r.menuItemId)?.name ?? `#${r.menuItemId}`,
        ingredientName: itemMap.get(r.inventoryItemId)?.name ?? `#${r.inventoryItemId}`,
        unit: itemMap.get(r.inventoryItemId)?.unit ?? '',
      })),
      menuItems: dishes,
      suppliers: supplierRows,
      purchases: purchaseRows.map((p) => ({
        ...p,
        supplierName: supMap.get(p.supplierId)?.name ?? '',
        ingredientName: itemMap.get(p.inventoryItemId)?.name ?? '',
        unit: itemMap.get(p.inventoryItemId)?.unit ?? '',
      })),
      movements: movements.map((m) => ({
        ...m,
        ingredientName: itemMap.get(m.inventoryItemId)?.name ?? '',
        unit: itemMap.get(m.inventoryItemId)?.unit ?? '',
      })),
    });
  } catch (err) {
    console.error('Inventory overview failed:', err);
    res.status(500).json({ error: 'Unable to load inventory workspace.' });
  }
});

inventoryRouter.post(
  '/items',
  requirePermission('inventory.write'),
  async (req, res) => {
    try {
      const { sku, name, unit, currentMilliUnits, minStockMilliUnits, unitCostPaisa } =
        req.body as {
          sku?: string;
          name?: string;
          unit?: string;
          currentMilliUnits?: number;
          minStockMilliUnits?: number;
          unitCostPaisa?: number;
        };

      if (!sku?.trim() || !name?.trim() || !unit?.trim()) {
        res.status(400).json({ error: 'SKU, ingredient name, and unit are required.' });
        return;
      }

      const inserted = await db
        .insert(inventoryItems)
        .values({
          sku: sku.trim().toUpperCase(),
          name: name.trim(),
          unit: unit.trim(),
          currentMilliUnits: Math.max(0, Math.round(Number(currentMilliUnits || 0))),
          minStockMilliUnits: Math.max(0, Math.round(Number(minStockMilliUnits || 0))),
          unitCostPaisa: Math.max(0, Math.round(Number(unitCostPaisa || 0))),
        })
        .returning();

      res.status(201).json({ item: inserted[0] });
    } catch (err) {
      console.error('Create inventory item failed:', err);
      res.status(500).json({ error: 'Unable to create inventory ingredient.' });
    }
  }
);

// Explicit recipe mapping (never invented automatically)
inventoryRouter.post(
  '/recipes',
  requirePermission('inventory.write'),
  async (req, res) => {
    try {
      const { menuItemId, inventoryItemId, quantityMilliUnits } = req.body as {
        menuItemId?: number;
        inventoryItemId?: number;
        quantityMilliUnits?: number;
      };

      if (
        !menuItemId ||
        !inventoryItemId ||
        !quantityMilliUnits ||
        quantityMilliUnits <= 0
      ) {
        res.status(400).json({
          error: 'Menu item, ingredient, and positive quantity are required.',
        });
        return;
      }

      const upserted = await db
        .insert(menuItemRecipes)
        .values({
          menuItemId: Number(menuItemId),
          inventoryItemId: Number(inventoryItemId),
          quantityMilliUnits: Math.round(Number(quantityMilliUnits)),
        })
        .onConflictDoUpdate({
          target: [menuItemRecipes.menuItemId, menuItemRecipes.inventoryItemId],
          set: { quantityMilliUnits: Math.round(Number(quantityMilliUnits)) },
        })
        .returning();

      res.status(201).json({ recipe: upserted[0] });
    } catch (err) {
      console.error('Save recipe failed:', err);
      res.status(500).json({ error: 'Unable to save recipe ingredient mapping.' });
    }
  }
);

inventoryRouter.delete(
  '/recipes/:id',
  requirePermission('inventory.write'),
  async (req, res) => {
    try {
      const id = Number(req.params['id']);
      await db.delete(menuItemRecipes).where(eq(menuItemRecipes.id, id));
      res.json({ deleted: true });
    } catch (err) {
      console.error('Delete recipe failed:', err);
      res.status(500).json({ error: 'Unable to remove recipe line.' });
    }
  }
);

// Stock adjustment or wastage
inventoryRouter.post(
  '/movements',
  requirePermission('inventory.write'),
  async (req: StaffRequest, res) => {
    try {
      const { inventoryItemId, movementType, quantityMilliUnits, reason } = req.body as {
        inventoryItemId?: number;
        movementType?: string;
        quantityMilliUnits?: number;
        reason?: string;
      };

      if (
        !inventoryItemId ||
        !['wastage', 'adjustment'].includes(movementType ?? '') ||
        typeof quantityMilliUnits !== 'number' ||
        quantityMilliUnits === 0 ||
        !reason?.trim()
      ) {
        res.status(400).json({
          error:
            'Ingredient, movement type (wastage/adjustment), non-zero quantity, and reason are required.',
        });
        return;
      }

      const delta =
        movementType === 'wastage'
          ? -Math.abs(Math.round(quantityMilliUnits))
          : Math.round(quantityMilliUnits);

      const updated = await db.transaction(async (tx) => {
        const rows = await tx
          .update(inventoryItems)
          .set({
            currentMilliUnits: sql`${inventoryItems.currentMilliUnits} + ${delta}`,
            updatedAt: new Date(),
          })
          .where(eq(inventoryItems.id, Number(inventoryItemId)))
          .returning();

        if (!rows[0]) return null;

        await tx.insert(stockMovements).values({
          inventoryItemId: Number(inventoryItemId),
          movementType: movementType!,
          deltaMilliUnits: delta,
          reason: reason.trim(),
          recordedByEmployeeId: req.employee!.id,
        });

        return rows[0];
      });

      if (!updated) {
        res.status(404).json({ error: 'Ingredient not found.' });
        return;
      }
      res.status(201).json({ item: updated });
    } catch (err) {
      console.error('Stock movement failed:', err);
      res.status(500).json({ error: 'Unable to record stock movement.' });
    }
  }
);

inventoryRouter.post(
  '/suppliers',
  requirePermission('suppliers.write'),
  async (req, res) => {
    try {
      const { name, contactPerson, phone, email, address } = req.body as {
        name?: string;
        contactPerson?: string;
        phone?: string;
        email?: string;
        address?: string;
      };
      if (!name?.trim() || !phone?.trim()) {
        res.status(400).json({ error: 'Supplier name and phone are required.' });
        return;
      }

      const inserted = await db
        .insert(suppliers)
        .values({
          name: name.trim(),
          contactPerson: contactPerson?.trim() || null,
          phone: phone.trim(),
          email: email?.trim() || null,
          address: address?.trim() || null,
          isActive: true,
        })
        .returning();

      res.status(201).json({ supplier: inserted[0] });
    } catch (err) {
      console.error('Create supplier failed:', err);
      res.status(500).json({ error: 'Unable to add supplier.' });
    }
  }
);

inventoryRouter.post(
  '/purchases',
  requirePermission('purchases.write'),
  async (req: StaffRequest, res) => {
    try {
      const {
        supplierId,
        inventoryItemId,
        quantityMilliUnits,
        totalCostPaisa,
        invoiceNumber,
        purchasedAt,
        notes,
      } = req.body as {
        supplierId?: number;
        inventoryItemId?: number;
        quantityMilliUnits?: number;
        totalCostPaisa?: number;
        invoiceNumber?: string;
        purchasedAt?: string;
        notes?: string;
      };

      if (
        !supplierId ||
        !inventoryItemId ||
        !quantityMilliUnits ||
        quantityMilliUnits <= 0 ||
        !totalCostPaisa ||
        totalCostPaisa < 0
      ) {
        res.status(400).json({
          error: 'Supplier, ingredient, positive quantity, and total cost are required.',
        });
        return;
      }

      const qty = Math.round(quantityMilliUnits);
      const cost = Math.round(totalCostPaisa);
      const unitCost = qty > 0 ? Math.round((cost * 1000) / qty) : 0;

      const created = await db.transaction(async (tx) => {
        const purRows = await tx
          .insert(purchases)
          .values({
            supplierId: Number(supplierId),
            inventoryItemId: Number(inventoryItemId),
            quantityMilliUnits: qty,
            totalCostPaisa: cost,
            invoiceNumber: invoiceNumber?.trim() || null,
            purchasedAt: purchasedAt || todayPktDate(),
            notes: notes?.trim() || null,
            recordedByEmployeeId: req.employee!.id,
          })
          .returning();

        await tx
          .update(inventoryItems)
          .set({
            currentMilliUnits: sql`${inventoryItems.currentMilliUnits} + ${qty}`,
            unitCostPaisa: unitCost > 0 ? unitCost : undefined,
            updatedAt: new Date(),
          })
          .where(and(eq(inventoryItems.id, Number(inventoryItemId))));

        await tx.insert(stockMovements).values({
          inventoryItemId: Number(inventoryItemId),
          movementType: 'purchase',
          deltaMilliUnits: qty,
          reason: `Purchase recorded${invoiceNumber ? ` (Inv: ${invoiceNumber})` : ''}`,
          referenceType: 'purchase',
          referenceId: purRows[0].id,
          recordedByEmployeeId: req.employee!.id,
        });

        return purRows[0];
      });

      res.status(201).json({ purchase: created });
    } catch (err) {
      console.error('Record purchase failed:', err);
      res.status(500).json({ error: 'Unable to record inventory purchase.' });
    }
  }
);
