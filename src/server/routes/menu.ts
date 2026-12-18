import { Router } from 'express';
import { asc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { menuCategories, menuItems } from '../../db/schema.ts';
import { requireEmployee, requirePermission } from '../../middleware/auth.ts';

export const menuRouter = Router();
menuRouter.use(requireEmployee);

menuRouter.get('/', requirePermission('menu.read'), async (_req, res) => {
  try {
    const [categories, items] = await Promise.all([
      db
        .select()
        .from(menuCategories)
        .orderBy(asc(menuCategories.sortOrder), asc(menuCategories.id)),
      db.select().from(menuItems).orderBy(asc(menuItems.id)),
    ]);
    res.json({ categories, items });
  } catch (err) {
    console.error('Staff menu fetch failed:', err);
    res.status(500).json({ error: 'Unable to load menu catalog.' });
  }
});

menuRouter.post(
  '/categories',
  requirePermission('menu.write'),
  async (req, res) => {
    try {
      const { name, description, sortOrder } = req.body as {
        name?: string;
        description?: string;
        sortOrder?: number;
      };
      if (!name || !name.trim()) {
        res.status(400).json({ error: 'Category name is required.' });
        return;
      }
      const inserted = await db
        .insert(menuCategories)
        .values({
          name: name.trim(),
          description: description?.trim() || null,
          sortOrder: Number(sortOrder || 0),
          isActive: true,
        })
        .returning();
      res.status(201).json({ category: inserted[0] });
    } catch (err) {
      console.error('Create category failed:', err);
      res.status(500).json({ error: 'Unable to create menu category.' });
    }
  }
);

menuRouter.post('/items', requirePermission('menu.write'), async (req, res) => {
  try {
    const {
      categoryId,
      name,
      description,
      pricePaisa,
      imageUrl,
      dietaryTags,
      modifiersJson,
      isAvailable,
      isFeatured,
    } = req.body as {
      categoryId?: number;
      name?: string;
      description?: string;
      pricePaisa?: number;
      imageUrl?: string;
      dietaryTags?: string;
      modifiersJson?: Array<{ name: string; pricePaisa: number }>;
      isAvailable?: boolean;
      isFeatured?: boolean;
    };

    if (!categoryId || !name?.trim() || !description?.trim() || !pricePaisa || pricePaisa <= 0) {
      res.status(400).json({
        error: 'Category, dish name, description, and positive PKR price are required.',
      });
      return;
    }

    const inserted = await db
      .insert(menuItems)
      .values({
        categoryId: Number(categoryId),
        name: name.trim(),
        description: description.trim(),
        pricePaisa: Math.round(pricePaisa),
        imageUrl: imageUrl?.trim() || null,
        dietaryTags: dietaryTags?.trim() || null,
        modifiersJson: Array.isArray(modifiersJson) ? modifiersJson : [],
        isAvailable: isAvailable !== false,
        isFeatured: Boolean(isFeatured),
      })
      .returning();

    res.status(201).json({ item: inserted[0] });
  } catch (err) {
    console.error('Create menu item failed:', err);
    res.status(500).json({ error: 'Unable to create menu item.' });
  }
});

menuRouter.patch(
  '/items/:id',
  requirePermission('menu.write'),
  async (req, res) => {
    try {
      const id = Number(req.params['id']);
      const {
        categoryId,
        name,
        description,
        pricePaisa,
        imageUrl,
        dietaryTags,
        modifiersJson,
        isAvailable,
        isFeatured,
      } = req.body as {
        categoryId?: number;
        name?: string;
        description?: string;
        pricePaisa?: number;
        imageUrl?: string | null;
        dietaryTags?: string | null;
        modifiersJson?: Array<{ name: string; pricePaisa: number }>;
        isAvailable?: boolean;
        isFeatured?: boolean;
      };

      const existing = await db
        .select()
        .from(menuItems)
        .where(eq(menuItems.id, id))
        .limit(1);
      if (!existing[0]) {
        res.status(404).json({ error: 'Menu item not found.' });
        return;
      }

      const updated = await db
        .update(menuItems)
        .set({
          categoryId: categoryId !== undefined ? Number(categoryId) : existing[0].categoryId,
          name: name !== undefined ? name.trim() : existing[0].name,
          description:
            description !== undefined ? description.trim() : existing[0].description,
          pricePaisa:
            pricePaisa !== undefined ? Math.round(pricePaisa) : existing[0].pricePaisa,
          imageUrl: imageUrl !== undefined ? imageUrl : existing[0].imageUrl,
          dietaryTags:
            dietaryTags !== undefined ? dietaryTags : existing[0].dietaryTags,
          modifiersJson:
            modifiersJson !== undefined ? modifiersJson : existing[0].modifiersJson,
          isAvailable:
            isAvailable !== undefined ? isAvailable : existing[0].isAvailable,
          isFeatured:
            isFeatured !== undefined ? isFeatured : existing[0].isFeatured,
          updatedAt: new Date(),
        })
        .where(eq(menuItems.id, id))
        .returning();

      res.json({ item: updated[0] });
    } catch (err) {
      console.error('Update menu item failed:', err);
      res.status(500).json({ error: 'Unable to update menu item.' });
    }
  }
);
