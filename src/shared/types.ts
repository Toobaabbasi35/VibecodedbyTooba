export type StaffRole =
  | 'owner_admin'
  | 'restaurant_manager'
  | 'receptionist'
  | 'cashier'
  | 'kitchen_staff'
  | 'inventory_manager';

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner_admin: 'Owner / Administrator',
  restaurant_manager: 'Restaurant Manager',
  receptionist: 'Receptionist / Booking Staff',
  cashier: 'Cashier',
  kitchen_staff: 'Kitchen Staff',
  inventory_manager: 'Inventory Manager',
};

export const ALL_PERMISSIONS = [
  'bookings.read',
  'bookings.write',
  'customers.read',
  'customers.write',
  'pos.read',
  'pos.write',
  'kitchen.read',
  'kitchen.write',
  'menu.read',
  'menu.write',
  'inventory.read',
  'inventory.write',
  'suppliers.read',
  'suppliers.write',
  'purchases.read',
  'purchases.write',
  'expenses.read',
  'expenses.write',
  'payments.read',
  'payments.deposit',
  'payments.write',
  'refunds.write',
  'discount.override',
  'reports.read',
  'employees.read',
  'employees.write',
  'settings.read',
  'settings.write',
  'audit.read',
] as const;

export type PermissionKey = (typeof ALL_PERMISSIONS)[number];

export const DEFAULT_ROLE_PERMISSIONS: Record<StaffRole, PermissionKey[]> = {
  owner_admin: [...ALL_PERMISSIONS],
  restaurant_manager: [
    'bookings.read',
    'bookings.write',
    'customers.read',
    'customers.write',
    'pos.read',
    'pos.write',
    'kitchen.read',
    'kitchen.write',
    'menu.read',
    'menu.write',
    'inventory.read',
    'inventory.write',
    'suppliers.read',
    'suppliers.write',
    'purchases.read',
    'purchases.write',
    'expenses.read',
    'expenses.write',
    'payments.read',
    'payments.deposit',
    'payments.write',
    'refunds.write',
    'discount.override',
    'reports.read',
    'employees.read',
    'settings.read',
  ],
  receptionist: [
    'bookings.read',
    'bookings.write',
    'customers.read',
    'customers.write',
    'payments.read',
    'payments.deposit',
    'menu.read',
    'settings.read',
  ],
  cashier: [
    'pos.read',
    'pos.write',
    'payments.read',
    'payments.write',
    'refunds.write',
    'menu.read',
    'bookings.read',
    'settings.read',
  ],
  kitchen_staff: ['kitchen.read', 'kitchen.write', 'menu.read'],
  inventory_manager: [
    'inventory.read',
    'inventory.write',
    'suppliers.read',
    'suppliers.write',
    'purchases.read',
    'purchases.write',
    'menu.read',
  ],
};

export function formatPkr(paisa: number | null | undefined): string {
  const safe = typeof paisa === 'number' && Number.isFinite(paisa) ? paisa : 0;
  const rupees = safe / 100;
  return `PKR ${rupees.toLocaleString('en-PK', {
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function pkrToPaisa(pkrAmount: number | string): number {
  const num = typeof pkrAmount === 'string' ? Number(pkrAmount) : pkrAmount;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function formatQuantity(milliUnits: number, unit: string): string {
  const val = milliUnits / 1000;
  return `${val.toLocaleString('en-PK', {
    minimumFractionDigits: milliUnits % 1000 === 0 ? 0 : 2,
    maximumFractionDigits: 3,
  })} ${unit}`;
}

export function todayPktDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export interface AuthenticatedEmployee {
  id: number;
  email: string;
  fullName: string;
  role: StaffRole;
  permissions: string[];
  isActive: boolean;
}
