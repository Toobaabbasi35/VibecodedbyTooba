import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarCheck,
  ChefHat,
  CreditCard,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Sparkles,
  Truck,
  Users,
  Utensils,
} from 'lucide-react';
import { setStaffBearerToken } from '../api.ts';
import { logOutFirebase } from '../../lib/firebase.ts';
import { ROLE_LABELS, type AuthenticatedEmployee } from '../../shared/types.ts';
import { ReceiptModal } from '../components/UiPrimitives.tsx';
import { BookingsPanel } from './BookingsPanel.tsx';
import { DashboardAndReportsPanel } from './DashboardAndReportsPanel.tsx';
import { FinanceAndAdminPanel } from './FinanceAndAdminPanel.tsx';
import { MenuAndInventoryPanel } from './MenuAndInventoryPanel.tsx';
import { PosAndKitchenPanel } from './PosAndKitchenPanel.tsx';

type PortalSection =
  | 'dashboard'
  | 'reservations'
  | 'events'
  | 'pos'
  | 'kitchen'
  | 'menu'
  | 'inventory'
  | 'suppliers'
  | 'expenses'
  | 'payments'
  | 'reports'
  | 'employees'
  | 'settings';

export function StaffPortal({
  employee,
  onSignedOut,
  onViewPublic,
}: {
  employee: AuthenticatedEmployee;
  onSignedOut: () => void;
  onViewPublic: () => void;
}) {
  const hasPerm = (perm: string) =>
    employee.role === 'owner_admin' || employee.permissions.includes(perm);

  const navItems = useMemo(() => {
    const items: Array<{
      key: PortalSection;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      visible: boolean;
    }> = [
      {
        key: 'dashboard',
        label: 'Dashboard',
        icon: LayoutDashboard,
        visible: true,
      },
      {
        key: 'reservations',
        label: 'Table Reservations',
        icon: CalendarCheck,
        visible: hasPerm('bookings.read'),
      },
      {
        key: 'events',
        label: 'Event Bookings',
        icon: Sparkles,
        visible: hasPerm('bookings.read'),
      },
      {
        key: 'pos',
        label: 'POS & Orders',
        icon: ShoppingBag,
        visible: hasPerm('pos.read'),
      },
      {
        key: 'kitchen',
        label: 'Kitchen Display',
        icon: ChefHat,
        visible: hasPerm('kitchen.read'),
      },
      {
        key: 'menu',
        label: 'Menu Catalog',
        icon: Utensils,
        visible: hasPerm('menu.read'),
      },
      {
        key: 'inventory',
        label: 'Inventory & Recipes',
        icon: Package,
        visible: hasPerm('inventory.read'),
      },
      {
        key: 'suppliers',
        label: 'Suppliers & Purchases',
        icon: Truck,
        visible: hasPerm('suppliers.read') || hasPerm('purchases.read'),
      },
      {
        key: 'expenses',
        label: 'Expenses',
        icon: CreditCard,
        visible: hasPerm('expenses.read'),
      },
      {
        key: 'payments',
        label: 'Payments & Refunds',
        icon: Receipt,
        visible: hasPerm('payments.read'),
      },
      {
        key: 'reports',
        label: 'Reports & Analytics',
        icon: BarChart3,
        visible: hasPerm('reports.read'),
      },
      {
        key: 'employees',
        label: 'Employees & Roles',
        icon: Users,
        visible: hasPerm('employees.read'),
      },
      {
        key: 'settings',
        label: 'Settings & Audit',
        icon: Settings,
        visible: hasPerm('settings.read') || hasPerm('audit.read'),
      },
    ];
    return items.filter((i) => i.visible);
  }, [employee]);

  const defaultSection: PortalSection =
    employee.role === 'kitchen_staff'
      ? 'kitchen'
      : employee.role === 'inventory_manager'
      ? 'inventory'
      : 'dashboard';

  const [section, setSection] = useState<PortalSection>(defaultSection);
  const [receiptNumber, setReceiptNumber] = useState<string | null>(null);

  async function handleLogout() {
    setStaffBearerToken(null);
    await logOutFirebase().catch(() => {});
    onSignedOut();
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#FAF7F2] text-[#231F20]">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 shrink-0 bg-[#231F20] text-[#FAF7F2] flex flex-col justify-between no-print">
        <div>
          <div className="px-5 py-5 border-b border-white/10">
            <div className="font-serif text-2xl font-semibold tracking-tight text-white">
              Mövenpick
            </div>
            <div className="text-xs text-[#C7BDB1] mt-1 truncate">
              {employee.fullName}
            </div>
            <div className="text-[11px] text-[#B8965A] mt-0.5">
              {ROLE_LABELS[employee.role]}
            </div>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSection(item.key)}
                  className={`flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 text-left ${
                    active
                      ? 'bg-[#6E1E2B] text-white'
                      : 'text-[#D8CFC0] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-white/10 flex lg:flex-col gap-2">
          <button
            type="button"
            onClick={onViewPublic}
            className="flex items-center justify-center lg:justify-start gap-2 px-3 py-2 text-xs text-[#D8CFC0] hover:text-white rounded hover:bg-white/5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Public Website
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center justify-center lg:justify-start gap-2 px-3 py-2 text-xs text-rose-300 hover:text-rose-200 rounded hover:bg-white/5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 sm:p-8 max-w-[1360px] w-full">
        {(section === 'dashboard' || section === 'reports') && (
          <DashboardAndReportsPanel employee={employee} mode={section} />
        )}
        {(section === 'reservations' || section === 'events') && (
          <BookingsPanel
            employee={employee}
            initialTab={section}
            onOpenReceipt={(r) => setReceiptNumber(r)}
          />
        )}
        {(section === 'pos' || section === 'kitchen') && (
          <PosAndKitchenPanel
            employee={employee}
            mode={section}
            onOpenReceipt={(r) => setReceiptNumber(r)}
          />
        )}
        {(section === 'menu' || section === 'inventory' || section === 'suppliers') && (
          <MenuAndInventoryPanel employee={employee} mode={section} />
        )}
        {(section === 'expenses' ||
          section === 'payments' ||
          section === 'employees' ||
          section === 'settings') && (
          <FinanceAndAdminPanel
            employee={employee}
            mode={section}
            onOpenReceipt={(r) => setReceiptNumber(r)}
          />
        )}
      </main>

      <ReceiptModal
        receiptNumber={receiptNumber}
        onClose={() => setReceiptNumber(null)}
      />
    </div>
  );
}
