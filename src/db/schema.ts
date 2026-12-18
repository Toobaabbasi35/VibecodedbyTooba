import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const rolesPermissions = pgTable('roles_permissions', {
  role: text('role').primaryKey(),
  displayName: text('display_name').notNull(),
  permissions: jsonb('permissions').$type<string[]>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const employees = pgTable(
  'employees',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    role: text('role')
      .notNull()
      .references(() => rolesPermissions.role),
    passwordHash: text('password_hash'),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('employees_role_idx').on(t.role)]
);

export const customers = pgTable(
  'customers',
  {
    id: serial('id').primaryKey(),
    fullName: text('full_name').notNull(),
    phone: text('phone').notNull(),
    email: text('email'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('customers_phone_idx').on(t.phone),
    index('customers_email_idx').on(t.email),
  ]
);

export const diningZones = pgTable('dining_zones', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  zoneType: text('zone_type').notNull(), // 'dining' | 'event_venue' | 'both'
  capacity: integer('capacity').notNull(),
  description: text('description'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const restaurantTables = pgTable(
  'restaurant_tables',
  {
    id: serial('id').primaryKey(),
    zoneId: integer('zone_id')
      .notNull()
      .references(() => diningZones.id),
    tableNumber: text('table_number').notNull().unique(),
    seats: integer('seats').notNull(),
    status: text('status').default('available').notNull(), // 'available' | 'occupied' | 'reserved' | 'maintenance'
    isActive: boolean('is_active').default(true).notNull(),
  },
  (t) => [index('tables_zone_idx').on(t.zoneId)]
);

export const tableReservations = pgTable(
  'table_reservations',
  {
    id: serial('id').primaryKey(),
    referenceCode: text('reference_code').notNull().unique(),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customers.id),
    zoneId: integer('zone_id').references(() => diningZones.id),
    tableId: integer('table_id').references(() => restaurantTables.id),
    reservationDate: text('reservation_date').notNull(), // YYYY-MM-DD
    reservationTime: text('reservation_time').notNull(), // HH:MM
    durationMinutes: integer('duration_minutes'), // null if policy unconfigured
    guestCount: integer('guest_count').notNull(),
    seatingPreference: text('seating_preference'),
    specialRequests: text('special_requests'),
    status: text('status').default('pending').notNull(), // pending | confirmed | seated | completed | rejected | rescheduled | cancelled
    idempotencyKey: text('idempotency_key').unique(),
    assignedStaffId: integer('assigned_staff_id').references(() => employees.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('res_date_time_idx').on(t.reservationDate, t.reservationTime),
    index('res_status_idx').on(t.status),
  ]
);

export const eventBookings = pgTable(
  'event_bookings',
  {
    id: serial('id').primaryKey(),
    referenceCode: text('reference_code').notNull().unique(),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customers.id),
    venueId: integer('venue_id').references(() => diningZones.id),
    eventType: text('event_type').notNull(), // wedding | corporate | private_party | other
    eventDate: text('event_date').notNull(), // YYYY-MM-DD
    startTime: text('start_time').notNull(), // HH:MM
    durationHours: integer('duration_hours').notNull(),
    guestCount: integer('guest_count').notNull(),
    cateringRequirements: text('catering_requirements'),
    packagePreference: text('package_preference'),
    additionalServices: text('additional_services'),
    estimatedBudgetPaisa: bigint('estimated_budget_paisa', { mode: 'number' }),
    specialRequests: text('special_requests'),
    status: text('status').default('pending_review').notNull(), // pending_review | quoted | deposit_recorded | confirmed | completed | rejected | cancelled
    activeQuotationId: integer('active_quotation_id'),
    idempotencyKey: text('idempotency_key').unique(),
    assignedStaffId: integer('assigned_staff_id').references(() => employees.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('evt_date_venue_idx').on(t.eventDate, t.venueId),
    index('evt_status_idx').on(t.status),
  ]
);

export const eventQuotations = pgTable(
  'event_quotations',
  {
    id: serial('id').primaryKey(),
    eventBookingId: integer('event_booking_id')
      .notNull()
      .references(() => eventBookings.id),
    version: integer('version').default(1).notNull(),
    basePackagePaisa: bigint('base_package_paisa', { mode: 'number' }).notNull(),
    addOnServicesPaisa: bigint('add_on_services_paisa', { mode: 'number' })
      .default(0)
      .notNull(),
    qualifyingValuePaisa: bigint('qualifying_value_paisa', { mode: 'number' }).notNull(),
    discountPaisa: bigint('discount_paisa', { mode: 'number' }).default(0).notNull(),
    discountRuleApplied: boolean('discount_rule_applied').default(false).notNull(),
    manualOverride: boolean('manual_override').default(false).notNull(),
    overrideReason: text('override_reason'),
    overrideByEmployeeId: integer('override_by_employee_id').references(() => employees.id),
    taxRateBps: integer('tax_rate_bps'),
    taxPaisa: bigint('tax_paisa', { mode: 'number' }).default(0).notNull(),
    serviceChargeRateBps: integer('service_charge_rate_bps'),
    serviceChargePaisa: bigint('service_charge_paisa', { mode: 'number' })
      .default(0)
      .notNull(),
    finalTotalPaisa: bigint('final_total_paisa', { mode: 'number' }).notNull(),
    isProvisional: boolean('is_provisional').default(true).notNull(),
    policySnapshot: jsonb('policy_snapshot').$type<Record<string, unknown>>(),
    notes: text('notes'),
    createdByEmployeeId: integer('created_by_employee_id').references(() => employees.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('quot_booking_idx').on(t.eventBookingId)]
);

export const bookingStatusHistory = pgTable(
  'booking_status_history',
  {
    id: serial('id').primaryKey(),
    entityType: text('entity_type').notNull(), // 'table_reservation' | 'event_booking'
    entityId: integer('entity_id').notNull(),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    note: text('note'),
    changedByEmployeeId: integer('changed_by_employee_id').references(() => employees.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('bsh_entity_idx').on(t.entityType, t.entityId)]
);

export const menuCategories = pgTable('menu_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),
  sortOrder: integer('sort_order').default(0).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
});

export const menuItems = pgTable(
  'menu_items',
  {
    id: serial('id').primaryKey(),
    categoryId: integer('category_id')
      .notNull()
      .references(() => menuCategories.id),
    name: text('name').notNull(),
    description: text('description').notNull(),
    pricePaisa: bigint('price_paisa', { mode: 'number' }).notNull(),
    imageUrl: text('image_url'),
    dietaryTags: text('dietary_tags'),
    modifiersJson: jsonb('modifiers_json')
      .$type<Array<{ name: string; pricePaisa: number }>>()
      .default([]),
    isAvailable: boolean('is_available').default(true).notNull(),
    isFeatured: boolean('is_featured').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('menu_items_cat_idx').on(t.categoryId)]
);

export const posOrders = pgTable(
  'pos_orders',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    orderType: text('order_type').default('dine_in').notNull(), // 'dine_in' | 'takeaway'
    tableId: integer('table_id').references(() => restaurantTables.id),
    reservationId: integer('reservation_id').references(() => tableReservations.id),
    customerName: text('customer_name'),
    status: text('status').default('pending').notNull(), // pending | preparing | ready | served | completed | cancelled
    paymentStatus: text('payment_status').default('unpaid').notNull(), // unpaid | partially_paid | paid | refunded
    subtotalPaisa: bigint('subtotal_paisa', { mode: 'number' }).default(0).notNull(),
    discountPaisa: bigint('discount_paisa', { mode: 'number' }).default(0).notNull(),
    discountReason: text('discount_reason'),
    taxPaisa: bigint('tax_paisa', { mode: 'number' }).default(0).notNull(),
    serviceChargePaisa: bigint('service_charge_paisa', { mode: 'number' })
      .default(0)
      .notNull(),
    totalPaisa: bigint('total_paisa', { mode: 'number' }).default(0).notNull(),
    paidPaisa: bigint('paid_paisa', { mode: 'number' }).default(0).notNull(),
    notes: text('notes'),
    inventoryDeducted: boolean('inventory_deducted').default(false).notNull(),
    createdByEmployeeId: integer('created_by_employee_id').references(() => employees.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('pos_orders_status_idx').on(t.status, t.paymentStatus)]
);

export const posOrderItems = pgTable(
  'pos_order_items',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .references(() => posOrders.id),
    menuItemId: integer('menu_item_id')
      .notNull()
      .references(() => menuItems.id),
    itemNameSnapshot: text('item_name_snapshot').notNull(),
    unitPricePaisa: bigint('unit_price_paisa', { mode: 'number' }).notNull(),
    quantity: integer('quantity').notNull(),
    modifiersSnapshot: jsonb('modifiers_snapshot')
      .$type<Array<{ name: string; pricePaisa: number }>>()
      .default([]),
    lineTotalPaisa: bigint('line_total_paisa', { mode: 'number' }).notNull(),
    notes: text('notes'),
    kitchenStatus: text('kitchen_status').default('queued').notNull(), // queued | preparing | ready | served
  },
  (t) => [index('order_items_order_idx').on(t.orderId)]
);

export const inventoryItems = pgTable('inventory_items', {
  id: serial('id').primaryKey(),
  sku: text('sku').notNull().unique(),
  name: text('name').notNull().unique(),
  unit: text('unit').notNull(),
  currentMilliUnits: bigint('current_milli_units', { mode: 'number' })
    .default(0)
    .notNull(),
  minStockMilliUnits: bigint('min_stock_milli_units', { mode: 'number' })
    .default(0)
    .notNull(),
  unitCostPaisa: bigint('unit_cost_paisa', { mode: 'number' }).default(0).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const menuItemRecipes = pgTable(
  'menu_item_recipes',
  {
    id: serial('id').primaryKey(),
    menuItemId: integer('menu_item_id')
      .notNull()
      .references(() => menuItems.id),
    inventoryItemId: integer('inventory_item_id')
      .notNull()
      .references(() => inventoryItems.id),
    quantityMilliUnits: bigint('quantity_milli_units', { mode: 'number' }).notNull(),
  },
  (t) => [
    uniqueIndex('recipe_item_ingredient_uniq').on(t.menuItemId, t.inventoryItemId),
  ]
);

export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  contactPerson: text('contact_person'),
  phone: text('phone').notNull(),
  email: text('email'),
  address: text('address'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const purchases = pgTable(
  'purchases',
  {
    id: serial('id').primaryKey(),
    supplierId: integer('supplier_id')
      .notNull()
      .references(() => suppliers.id),
    inventoryItemId: integer('inventory_item_id')
      .notNull()
      .references(() => inventoryItems.id),
    quantityMilliUnits: bigint('quantity_milli_units', { mode: 'number' }).notNull(),
    totalCostPaisa: bigint('total_cost_paisa', { mode: 'number' }).notNull(),
    invoiceNumber: text('invoice_number'),
    purchasedAt: text('purchased_at').notNull(),
    notes: text('notes'),
    recordedByEmployeeId: integer('recorded_by_employee_id').references(() => employees.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('purchases_supplier_idx').on(t.supplierId)]
);

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: serial('id').primaryKey(),
    inventoryItemId: integer('inventory_item_id')
      .notNull()
      .references(() => inventoryItems.id),
    movementType: text('movement_type').notNull(), // purchase | recipe_deduction | wastage | adjustment
    deltaMilliUnits: bigint('delta_milli_units', { mode: 'number' }).notNull(),
    reason: text('reason').notNull(),
    referenceType: text('reference_type'),
    referenceId: integer('reference_id'),
    recordedByEmployeeId: integer('recorded_by_employee_id').references(() => employees.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('stock_mv_item_idx').on(t.inventoryItemId)]
);

export const expenses = pgTable(
  'expenses',
  {
    id: serial('id').primaryKey(),
    category: text('category').notNull(),
    description: text('description').notNull(),
    amountPaisa: bigint('amount_paisa', { mode: 'number' }).notNull(),
    expenseDate: text('expense_date').notNull(),
    vendor: text('vendor'),
    receiptRef: text('receipt_ref'),
    recordedByEmployeeId: integer('recorded_by_employee_id').references(() => employees.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('expenses_date_idx').on(t.expenseDate)]
);

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    receiptNumber: text('receipt_number').notNull().unique(),
    targetType: text('target_type').notNull(), // event_booking | pos_order | table_reservation
    targetId: integer('target_id').notNull(),
    transactionType: text('transaction_type').default('payment').notNull(), // deposit | payment | refund
    amountPaisa: bigint('amount_paisa', { mode: 'number' }).notNull(),
    paymentMethod: text('payment_method').notNull(), // cash | card_terminal | bank_transfer
    externalReference: text('external_reference'),
    notes: text('notes'),
    recordedByEmployeeId: integer('recorded_by_employee_id').references(() => employees.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('payments_target_idx').on(t.targetType, t.targetId)]
);

export const businessSettings = pgTable('business_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  label: text('label').notNull(),
  category: text('category').notNull(),
  valueJson: jsonb('value_json').$type<unknown>(),
  isConfigured: boolean('is_configured').default(false).notNull(),
  description: text('description').notNull(),
  updatedByEmployeeId: integer('updated_by_employee_id').references(() => employees.id),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorEmployeeId: integer('actor_employee_id').references(() => employees.id),
    actorEmail: text('actor_email'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    detailsJson: jsonb('details_json').$type<Record<string, unknown>>(),
    reason: text('reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('audit_action_idx').on(t.action, t.createdAt)]
);
