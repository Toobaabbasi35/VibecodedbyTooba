import { sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  diningZones,
  inventoryItems,
  menuCategories,
  menuItems,
  restaurantTables,
  suppliers,
} from './schema.ts';

export async function runDemoSeed(): Promise<{ seeded: boolean; summary: string }> {
  const existingMenuCount = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(menuItems);

  if ((existingMenuCount[0]?.count ?? 0) > 0) {
    return {
      seeded: false,
      summary: 'Menu items already exist; demonstration catalog seed skipped.',
    };
  }

  // 1. Dining zones & event venues
  const zoneDefs = [
    {
      name: 'Main Dining Room',
      zoneType: 'dining',
      capacity: 64,
      description:
        'Velvet banquettes, limestone columns, and warm chandelier seating for classic à la carte dining.',
    },
    {
      name: 'Terrace & Lounge',
      zoneType: 'dining',
      capacity: 32,
      description:
        'Open-air evening seating overlooking the courtyard for relaxed dining and Swiss desserts.',
    },
    {
      name: 'Walnut Private Salon',
      zoneType: 'both',
      capacity: 24,
      description:
        'Intimate oak-paneled dining room suited for executive dinners, board lunches, and family milestones.',
    },
    {
      name: 'Grand Mövenpick Banquet Hall',
      zoneType: 'event_venue',
      capacity: 280,
      description:
        'Chandelier-lit ballroom configured for weddings, corporate summits, and gala banquets.',
    },
  ];

  const insertedZones: Array<{ id: number; name: string }> = [];
  for (const z of zoneDefs) {
    const res = await db
      .insert(diningZones)
      .values(z)
      .onConflictDoUpdate({
        target: diningZones.name,
        set: { capacity: z.capacity, description: z.description },
      })
      .returning({ id: diningZones.id, name: diningZones.name });
    if (res[0]) insertedZones.push(res[0]);
  }

  const mainId = insertedZones.find((z) => z.name === 'Main Dining Room')?.id;
  const terraceId = insertedZones.find((z) => z.name === 'Terrace & Lounge')?.id;
  const salonId = insertedZones.find((z) => z.name === 'Walnut Private Salon')?.id;

  const tableDefs = [
    ...(mainId
      ? [
          { zoneId: mainId, tableNumber: 'M-01', seats: 2 },
          { zoneId: mainId, tableNumber: 'M-02', seats: 4 },
          { zoneId: mainId, tableNumber: 'M-03', seats: 4 },
          { zoneId: mainId, tableNumber: 'M-04', seats: 6 },
          { zoneId: mainId, tableNumber: 'M-05', seats: 8 },
        ]
      : []),
    ...(terraceId
      ? [
          { zoneId: terraceId, tableNumber: 'T-01', seats: 2 },
          { zoneId: terraceId, tableNumber: 'T-02', seats: 4 },
          { zoneId: terraceId, tableNumber: 'T-03', seats: 6 },
        ]
      : []),
    ...(salonId
      ? [
          { zoneId: salonId, tableNumber: 'S-01', seats: 12 },
          { zoneId: salonId, tableNumber: 'S-02', seats: 12 },
        ]
      : []),
  ];

  for (const t of tableDefs) {
    await db
      .insert(restaurantTables)
      .values(t)
      .onConflictDoNothing({ target: restaurantTables.tableNumber });
  }

  // 2. Menu categories & signature dishes
  const catDefs = [
    {
      name: 'Appetizers & Soups',
      description: 'Light starters and alpine-inspired broths prepared fresh to order.',
      sortOrder: 1,
    },
    {
      name: 'Swiss & Grill Mains',
      description: 'Prime cuts, heritage Zürich specialties, and coastal seafood.',
      sortOrder: 2,
    },
    {
      name: 'Signature Risotto & Pasta',
      description: 'Artisanal grains and slow-simmered sauces.',
      sortOrder: 3,
    },
    {
      name: 'Mövenpick Patisserie & Desserts',
      description: 'Warm chocolate creations and iconic Swiss ice cream pairings.',
      sortOrder: 4,
    },
    {
      name: 'Artisanal Beverages',
      description: 'Mocktails, Swiss roast espresso, and cold-pressed infusions.',
      sortOrder: 5,
    },
  ];

  const catMap = new Map<string, number>();
  for (const c of catDefs) {
    const res = await db
      .insert(menuCategories)
      .values(c)
      .onConflictDoUpdate({
        target: menuCategories.name,
        set: { sortOrder: c.sortOrder, description: c.description },
      })
      .returning();
    if (res[0]) catMap.set(c.name, res[0].id);
  }

  const dishDefs = [
    {
      category: 'Appetizers & Soups',
      name: 'Roasted Wild Mushroom Velouté',
      description:
        'Creamy forest mushroom soup finished with truffle oil, toasted brioche soldiers, and fresh thyme.',
      pricePaisa: 165000,
      imageUrl: '/src/assets/images/hero_movenpick_dining_1797608989207.jpg',
      dietaryTags: 'Vegetarian · Halal',
      isFeatured: false,
      modifiersJson: [{ name: 'Extra Truffle Brioche', pricePaisa: 35000 }],
    },
    {
      category: 'Appetizers & Soups',
      name: 'Seared Beef Carpaccio & Parmesan',
      description:
        'Thinly sliced prime tenderloin drizzled with aged balsamic, capers, wild rocket, and shaved Grana.',
      pricePaisa: 245000,
      imageUrl: '/src/assets/images/dish_swiss_steak_1797608991760.jpg',
      dietaryTags: 'Halal · Gluten-Free',
      isFeatured: false,
      modifiersJson: [],
    },
    {
      category: 'Swiss & Grill Mains',
      name: 'Chargrilled Beef Tenderloin Medallions',
      description:
        '220g prime tenderloin with burgundy jus reduction, charred green asparagus, and velvety herb potato purée.',
      pricePaisa: 585000,
      imageUrl: '/src/assets/images/dish_swiss_steak_1797608991760.jpg',
      dietaryTags: 'Chef Signature · Halal',
      isFeatured: true,
      modifiersJson: [
        { name: 'Peppercorn Cream Sauce', pricePaisa: 45000 },
        { name: 'Sautéed Morel Mushrooms', pricePaisa: 75000 },
      ],
    },
    {
      category: 'Swiss & Grill Mains',
      name: 'Zürich-Style Veal & Rösti',
      description:
        'Traditional Swiss pan-seared veal strips in creamy mushroom reduction paired with crisp golden potato rösti.',
      pricePaisa: 495000,
      imageUrl: '/src/assets/images/dish_swiss_steak_1797608991760.jpg',
      dietaryTags: 'Heritage Swiss · Halal',
      isFeatured: true,
      modifiersJson: [],
    },
    {
      category: 'Swiss & Grill Mains',
      name: 'Herb-Crusted Norwegian Salmon',
      description:
        'Pan-roasted fillet over wilted baby spinach, lemon beurre blanc, and roasted heirloom carrots.',
      pricePaisa: 465000,
      imageUrl: '/src/assets/images/dish_saffron_risotto_1797608992576.jpg',
      dietaryTags: 'Seafood · Halal',
      isFeatured: false,
      modifiersJson: [],
    },
    {
      category: 'Signature Risotto & Pasta',
      name: 'Saffron & King Prawn Risotto',
      description:
        'Carnaroli rice infused with Kashmiri saffron, butter-basted tiger prawns, and citrus micro-herbs.',
      pricePaisa: 425000,
      imageUrl: '/src/assets/images/dish_saffron_risotto_1797608992576.jpg',
      dietaryTags: 'Chef Signature · Halal',
      isFeatured: true,
      modifiersJson: [{ name: 'Extra Tiger Prawns (2 pcs)', pricePaisa: 110000 }],
    },
    {
      category: 'Signature Risotto & Pasta',
      name: 'Truffle & Porcini Tagliatelle',
      description:
        'Hand-cut egg ribbon pasta tossed in aged parmesan emulsion and roasted porcini.',
      pricePaisa: 345000,
      imageUrl: '/src/assets/images/dish_saffron_risotto_1797608992576.jpg',
      dietaryTags: 'Vegetarian · Halal',
      isFeatured: false,
      modifiersJson: [],
    },
    {
      category: 'Mövenpick Patisserie & Desserts',
      name: 'Warm Swiss Chocolate Fondant',
      description:
        '70% dark Swiss chocolate molten cake paired with Mövenpick Madagascar vanilla bean gelato and raspberry coulis.',
      pricePaisa: 195000,
      imageUrl: '/src/assets/images/dish_chocolate_fondant_1797608990121.jpg',
      dietaryTags: 'Signature Dessert · Halal',
      isFeatured: true,
      modifiersJson: [{ name: 'Extra Scoop Swiss Gelato', pricePaisa: 55000 }],
    },
    {
      category: 'Mövenpick Patisserie & Desserts',
      name: 'Classic Alpine Mille-Feuille',
      description:
        'Caramelized puff pastry layered with light vanilla diplomat cream and toasted almond praline.',
      pricePaisa: 175000,
      imageUrl: '/src/assets/images/dish_chocolate_fondant_1797608990121.jpg',
      dietaryTags: 'Vegetarian · Halal',
      isFeatured: false,
      modifiersJson: [],
    },
    {
      category: 'Artisanal Beverages',
      name: 'Pomegranate & Rosemary Spritz',
      description:
        'Pressed ruby pomegranate, steeped rosemary syrup, and chilled sparkling botanical water.',
      pricePaisa: 85000,
      imageUrl: '/src/assets/images/terrace_private_dining_1797608992046.jpg',
      dietaryTags: 'Zero-Proof · Halal',
      isFeatured: false,
      modifiersJson: [],
    },
    {
      category: 'Artisanal Beverages',
      name: 'Mövenpick Swiss Roast Espresso',
      description:
        'Double-shot highland Arabica espresso served with a square of dark Swiss chocolate.',
      pricePaisa: 65000,
      imageUrl: '/src/assets/images/terrace_private_dining_1797608992046.jpg',
      dietaryTags: 'Halal',
      isFeatured: false,
      modifiersJson: [{ name: 'Oat Milk Cortado Style', pricePaisa: 15000 }],
    },
  ];

  for (const d of dishDefs) {
    const categoryId = catMap.get(d.category);
    if (!categoryId) continue;
    await db.insert(menuItems).values({
      categoryId,
      name: d.name,
      description: d.description,
      pricePaisa: d.pricePaisa,
      imageUrl: d.imageUrl,
      dietaryTags: d.dietaryTags,
      modifiersJson: d.modifiersJson,
      isFeatured: d.isFeatured,
      isAvailable: true,
    });
  }

  // 3. Demonstration suppliers & raw inventory items (NO invented recipes!)
  const supDefs = [
    {
      name: 'Alpine Prime Meats & Poultry',
      contactPerson: 'Tariq Mahmood',
      phone: '+92-300-5550142',
      email: 'orders@alpineprime.example',
      address: 'Korangi Industrial Supply Hub, Karachi',
    },
    {
      name: 'Helvetia Dairy & Patisserie Imports',
      contactPerson: 'Sanaullah Khan',
      phone: '+92-321-5550198',
      email: 'supply@helvetiadairy.example',
      address: 'Clifton Commercial Block 4, Karachi',
    },
    {
      name: 'Indus Coastal Seafoods',
      contactPerson: 'Kamran Siddiqui',
      phone: '+92-333-5550174',
      email: 'dispatch@indusseafood.example',
      address: 'West Wharf Cold Storage, Karachi',
    },
  ];

  for (const s of supDefs) {
    await db
      .insert(suppliers)
      .values(s)
      .onConflictDoNothing({ target: suppliers.name });
  }

  const invDefs = [
    {
      sku: 'ING-BEEF-TND',
      name: 'Prime Beef Tenderloin',
      unit: 'kg',
      currentMilliUnits: 24000, // 24.0 kg
      minStockMilliUnits: 8000,
      unitCostPaisa: 340000,
    },
    {
      sku: 'ING-PRWN-TGR',
      name: 'Wild Tiger Prawns',
      unit: 'kg',
      currentMilliUnits: 12000,
      minStockMilliUnits: 5000,
      unitCostPaisa: 290000,
    },
    {
      sku: 'ING-RICE-CRN',
      name: 'Carnaroli Risotto Rice',
      unit: 'kg',
      currentMilliUnits: 18000,
      minStockMilliUnits: 6000,
      unitCostPaisa: 125000,
    },
    {
      sku: 'ING-CHOC-70',
      name: 'Swiss Dark Couverture Chocolate 70%',
      unit: 'kg',
      currentMilliUnits: 9000,
      minStockMilliUnits: 4000,
      unitCostPaisa: 410000,
    },
    {
      sku: 'ING-SAFF-KSH',
      name: 'Saffron Threads',
      unit: 'g',
      currentMilliUnits: 120000, // 120 g
      minStockMilliUnits: 30000,
      unitCostPaisa: 180000,
    },
    {
      sku: 'ING-GEL-VAN',
      name: 'Madagascar Vanilla Gelato Tub',
      unit: 'L',
      currentMilliUnits: 15000,
      minStockMilliUnits: 5000,
      unitCostPaisa: 220000,
    },
  ];

  for (const i of invDefs) {
    await db
      .insert(inventoryItems)
      .values(i)
      .onConflictDoNothing({ target: inventoryItems.sku });
  }

  return {
    seeded: true,
    summary:
      'Demonstration dining zones, tables, culinary menu, suppliers, and base inventory items loaded (no recipes invented).',
  };
}
