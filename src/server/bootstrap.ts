import { db } from '../db/index.ts';
import { businessSettings, rolesPermissions } from '../db/schema.ts';
import {
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_LABELS,
  type StaffRole,
} from '../shared/types.ts';

let structuralBootstrapPromise: Promise<void> | null = null;

const INITIAL_SETTINGS: Array<{
  key: string;
  label: string;
  category: string;
  valueJson: unknown;
  isConfigured: boolean;
  description: string;
}> = [
  {
    key: 'booking_discount_rule',
    label: 'High-Value Event Booking Discount Rule',
    category: 'discount_rule',
    valueJson: {
      eligibleBookingTypes: ['event_booking'],
      thresholdPaisa: 10000000, // strictly greater than PKR 100,000
      discountPercent: 10,
      effectiveFrom: null,
      effectiveTo: null,
      overridePermission: 'discount.override',
    },
    isConfigured: true,
    description:
      'Eligible bookings strictly greater than PKR 100,000 receive a 10% discount. Applies to Event Bookings by default; does not apply automatically to ordinary table reservations or POS orders.',
  },
  {
    key: 'discount_calculation_basis',
    label: 'Discount Calculation Basis (Add-On Services)',
    category: 'discount_rule',
    valueJson: null,
    isConfigured: false,
    description:
      'UNCONFIGURED: Specify whether the 10% discount applies only to base package/catering ("base_only") or also includes add-on services ("base_plus_addons"). Until confirmed, quotations evaluate base package only and remain marked provisional.',
  },
  {
    key: 'tax_rate_bps',
    label: 'GST / Sales Tax Rate (Basis Points)',
    category: 'tax_and_charges',
    valueJson: null,
    isConfigured: false,
    description:
      'UNCONFIGURED: Applicable GST or provincial sales tax rate in basis points (e.g., 1600 = 16%). No tax rate is assumed until configured by Owner/Administrator.',
  },
  {
    key: 'service_charge_bps',
    label: 'Service Charge Percentage (Basis Points)',
    category: 'tax_and_charges',
    valueJson: null,
    isConfigured: false,
    description:
      'UNCONFIGURED: Optional restaurant or banquet service charge rate in basis points (e.g., 500 = 5%).',
  },
  {
    key: 'event_deposit_policy',
    label: 'Event Booking Deposit Requirement',
    category: 'booking_policy',
    valueJson: null,
    isConfigured: false,
    description:
      'UNCONFIGURED: Minimum deposit percentage or fixed PKR amount required to confirm an event booking.',
  },
  {
    key: 'event_balance_deadline_days',
    label: 'Remaining Balance Payment Deadline',
    category: 'booking_policy',
    valueJson: null,
    isConfigured: false,
    description:
      'UNCONFIGURED: Number of days prior to the event date when the remaining balance becomes due.',
  },
  {
    key: 'cancellation_policy',
    label: 'Cancellation Cutoff & Fee Policy',
    category: 'booking_policy',
    valueJson: null,
    isConfigured: false,
    description:
      'UNCONFIGURED: Cutoff hours/days before reservation or event date and applicable cancellation fee rules.',
  },
  {
    key: 'refund_policy',
    label: 'Deposit Refund & Transfer Policy',
    category: 'booking_policy',
    valueJson: null,
    isConfigured: false,
    description:
      'UNCONFIGURED: Rules governing deposit refunds, partial refunds, or date rescheduling transfers.',
  },
  {
    key: 'operating_hours',
    label: 'Restaurant Operating Hours',
    category: 'operations',
    valueJson: null,
    isConfigured: false,
    description:
      'UNCONFIGURED: Daily opening and closing times (24h HH:MM format, PKT). Used to validate reservation slots.',
  },
  {
    key: 'default_reservation_duration_mins',
    label: 'Default Table Reservation Duration (Minutes)',
    category: 'operations',
    valueJson: null,
    isConfigured: false,
    description:
      'UNCONFIGURED: Standard dining duration per table booking (in minutes) used for overlap checks.',
  },
  {
    key: 'max_online_party_size',
    label: 'Maximum Online Table Reservation Guest Count',
    category: 'operations',
    valueJson: null,
    isConfigured: false,
    description:
      'UNCONFIGURED: Party size above which public customers are directed to submit an Event Booking Enquiry instead.',
  },
  {
    key: 'inventory_deduction_trigger',
    label: 'Automatic Recipe Inventory Deduction Trigger',
    category: 'inventory',
    valueJson: { triggerStatus: 'served' },
    isConfigured: true,
    description:
      'POS order status that automatically triggers ingredient deduction for menu items with configured recipes.',
  },
];

export async function ensureStructuralDefaults(): Promise<void> {
  if (!structuralBootstrapPromise) {
    structuralBootstrapPromise = (async () => {
      try {
        const roles = Object.keys(DEFAULT_ROLE_PERMISSIONS) as StaffRole[];
        for (const role of roles) {
          await db
            .insert(rolesPermissions)
            .values({
              role,
              displayName: ROLE_LABELS[role],
              permissions: DEFAULT_ROLE_PERMISSIONS[role],
            })
            .onConflictDoNothing({ target: rolesPermissions.role });
        }

        for (const setting of INITIAL_SETTINGS) {
          await db
            .insert(businessSettings)
            .values({
              key: setting.key,
              label: setting.label,
              category: setting.category,
              valueJson: setting.valueJson,
              isConfigured: setting.isConfigured,
              description: setting.description,
            })
            .onConflictDoNothing({ target: businessSettings.key });
        }
      } catch (err) {
        structuralBootstrapPromise = null;
        throw err;
      }
    })();
  }
  return structuralBootstrapPromise;
}
