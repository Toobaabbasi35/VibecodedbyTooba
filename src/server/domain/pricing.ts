import { db } from '../../db/index.ts';
import { businessSettings } from '../../db/schema.ts';
import { todayPktDate } from '../../shared/types.ts';

export interface DiscountRuleConfig {
  eligibleBookingTypes: string[];
  thresholdPaisa: number;
  discountPercent: number;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  overridePermission: string;
}

export interface QuotationCalculationInput {
  bookingType: 'event_booking' | 'table_reservation' | 'pos_order';
  bookingDate: string; // YYYY-MM-DD
  basePackagePaisa: number;
  addOnServicesPaisa: number;
  manualOverrideDiscountPaisa?: number | null;
  overrideReason?: string | null;
}

export interface QuotationCalculationResult {
  basePackagePaisa: number;
  addOnServicesPaisa: number;
  qualifyingValuePaisa: number;
  discountPaisa: number;
  discountRuleApplied: boolean;
  manualOverride: boolean;
  overrideReason: string | null;
  taxRateBps: number | null;
  taxPaisa: number;
  serviceChargeRateBps: number | null;
  serviceChargePaisa: number;
  finalTotalPaisa: number;
  isProvisional: boolean;
  unconfiguredPolicies: string[];
  policySnapshot: Record<string, unknown>;
}

export async function getBusinessSettingsMap() {
  const rows = await db.select().from(businessSettings);
  const map = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    map.set(row.key, row);
  }
  return map;
}

export async function calculateEventQuotation(
  input: QuotationCalculationInput
): Promise<QuotationCalculationResult> {
  const settings = await getBusinessSettingsMap();

  const ruleRow = settings.get('booking_discount_rule');
  const ruleVal = (ruleRow?.valueJson ?? {
    eligibleBookingTypes: ['event_booking'],
    thresholdPaisa: 10000000,
    discountPercent: 10,
    effectiveFrom: null,
    effectiveTo: null,
    overridePermission: 'discount.override',
  }) as DiscountRuleConfig;

  const basisRow = settings.get('discount_calculation_basis');
  const taxRow = settings.get('tax_rate_bps');
  const serviceRow = settings.get('service_charge_bps');
  const depositRow = settings.get('event_deposit_policy');

  const unconfiguredPolicies: string[] = [];

  // Do not assume add-on services qualify unless discount_calculation_basis is explicitly configured
  let basisMode: 'base_only' | 'base_plus_addons' = 'base_only';
  if (basisRow?.isConfigured && basisRow.valueJson && typeof basisRow.valueJson === 'object') {
    const val = basisRow.valueJson as { basis?: string };
    if (val.basis === 'base_plus_addons') {
      basisMode = 'base_plus_addons';
    }
  } else {
    unconfiguredPolicies.push('discount_calculation_basis');
  }

  const basePackagePaisa = Math.max(0, Math.round(input.basePackagePaisa));
  const addOnServicesPaisa = Math.max(0, Math.round(input.addOnServicesPaisa));
  const qualifyingValuePaisa =
    basisMode === 'base_plus_addons'
      ? basePackagePaisa + addOnServicesPaisa
      : basePackagePaisa;

  const checkDate = input.bookingDate || todayPktDate();
  const withinEffectiveDates =
    (!ruleVal.effectiveFrom || checkDate >= ruleVal.effectiveFrom) &&
    (!ruleVal.effectiveTo || checkDate <= ruleVal.effectiveTo);

  const isEligibleType = (ruleVal.eligibleBookingTypes ?? ['event_booking']).includes(
    input.bookingType
  );

  // STRICT greater-than comparison per Mandatory Business Rule:
  // PKR 80,000 -> 0; PKR 100,000 -> 0; PKR 120,000 -> 12,000; PKR 150,000 -> 15,000.
  const qualifiesForAutoDiscount =
    isEligibleType &&
    withinEffectiveDates &&
    qualifyingValuePaisa > ruleVal.thresholdPaisa;

  let discountPaisa = 0;
  let discountRuleApplied = false;
  let manualOverride = false;
  let overrideReason: string | null = null;

  if (
    typeof input.manualOverrideDiscountPaisa === 'number' &&
    Number.isFinite(input.manualOverrideDiscountPaisa)
  ) {
    manualOverride = true;
    discountPaisa = Math.max(
      0,
      Math.min(basePackagePaisa + addOnServicesPaisa, Math.round(input.manualOverrideDiscountPaisa))
    );
    overrideReason = input.overrideReason?.trim() || null;
  } else if (qualifiesForAutoDiscount) {
    discountRuleApplied = true;
    discountPaisa = Math.round(
      (qualifyingValuePaisa * (ruleVal.discountPercent ?? 10)) / 100
    );
  }

  const discountedSubtotalPaisa = Math.max(
    0,
    basePackagePaisa + addOnServicesPaisa - discountPaisa
  );

  let taxRateBps: number | null = null;
  let taxPaisa = 0;
  if (taxRow?.isConfigured && taxRow.valueJson && typeof taxRow.valueJson === 'object') {
    const val = taxRow.valueJson as { rateBps?: number };
    if (typeof val.rateBps === 'number' && Number.isFinite(val.rateBps) && val.rateBps >= 0) {
      taxRateBps = Math.round(val.rateBps);
      taxPaisa = Math.round((discountedSubtotalPaisa * taxRateBps) / 10000);
    } else {
      unconfiguredPolicies.push('tax_rate_bps');
    }
  } else {
    unconfiguredPolicies.push('tax_rate_bps');
  }

  let serviceChargeRateBps: number | null = null;
  let serviceChargePaisa = 0;
  if (
    serviceRow?.isConfigured &&
    serviceRow.valueJson &&
    typeof serviceRow.valueJson === 'object'
  ) {
    const val = serviceRow.valueJson as { rateBps?: number };
    if (typeof val.rateBps === 'number' && Number.isFinite(val.rateBps) && val.rateBps >= 0) {
      serviceChargeRateBps = Math.round(val.rateBps);
      serviceChargePaisa = Math.round(
        (discountedSubtotalPaisa * serviceChargeRateBps) / 10000
      );
    } else {
      unconfiguredPolicies.push('service_charge_bps');
    }
  } else {
    unconfiguredPolicies.push('service_charge_bps');
  }

  if (!depositRow?.isConfigured) {
    unconfiguredPolicies.push('event_deposit_policy');
  }

  const finalTotalPaisa = discountedSubtotalPaisa + taxPaisa + serviceChargePaisa;
  const isProvisional = unconfiguredPolicies.length > 0;

  return {
    basePackagePaisa,
    addOnServicesPaisa,
    qualifyingValuePaisa,
    discountPaisa,
    discountRuleApplied,
    manualOverride,
    overrideReason,
    taxRateBps,
    taxPaisa,
    serviceChargeRateBps,
    serviceChargePaisa,
    finalTotalPaisa,
    isProvisional,
    unconfiguredPolicies,
    policySnapshot: {
      discountRule: ruleVal,
      basisMode,
      taxRateBps,
      serviceChargeRateBps,
      unconfiguredPolicies,
    },
  };
}

export async function calculatePosTotals(
  subtotalPaisa: number,
  discountPaisa = 0
): Promise<{
  subtotalPaisa: number;
  discountPaisa: number;
  taxPaisa: number;
  serviceChargePaisa: number;
  totalPaisa: number;
  taxConfigured: boolean;
  serviceChargeConfigured: boolean;
}> {
  const settings = await getBusinessSettingsMap();
  const taxRow = settings.get('tax_rate_bps');
  const serviceRow = settings.get('service_charge_bps');

  const safeSub = Math.max(0, Math.round(subtotalPaisa));
  const safeDisc = Math.max(0, Math.min(safeSub, Math.round(discountPaisa)));
  const net = safeSub - safeDisc;

  let taxPaisa = 0;
  let taxConfigured = false;
  if (taxRow?.isConfigured && taxRow.valueJson && typeof taxRow.valueJson === 'object') {
    const rateBps = (taxRow.valueJson as { rateBps?: number }).rateBps;
    if (typeof rateBps === 'number' && Number.isFinite(rateBps) && rateBps >= 0) {
      taxConfigured = true;
      taxPaisa = Math.round((net * rateBps) / 10000);
    }
  }

  let serviceChargePaisa = 0;
  let serviceChargeConfigured = false;
  if (
    serviceRow?.isConfigured &&
    serviceRow.valueJson &&
    typeof serviceRow.valueJson === 'object'
  ) {
    const rateBps = (serviceRow.valueJson as { rateBps?: number }).rateBps;
    if (typeof rateBps === 'number' && Number.isFinite(rateBps) && rateBps >= 0) {
      serviceChargeConfigured = true;
      serviceChargePaisa = Math.round((net * rateBps) / 10000);
    }
  }

  return {
    subtotalPaisa: safeSub,
    discountPaisa: safeDisc,
    taxPaisa,
    serviceChargePaisa,
    totalPaisa: net + taxPaisa + serviceChargePaisa,
    taxConfigured,
    serviceChargeConfigured,
  };
}
