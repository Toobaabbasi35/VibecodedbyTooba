import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../api.ts';
import {
  ErrorBanner,
  LoadingRows,
} from '../components/UiPrimitives.tsx';
import {
  formatPkr,
  formatQuantity,
  ROLE_LABELS,
  type AuthenticatedEmployee,
} from '../../shared/types.ts';

interface ReportPayload {
  reservationsSummary: {
    total: number;
    pending: number;
    confirmed: number;
    completed: number;
    cancelledOrRejected: number;
  };
  eventsSummary: {
    totalEnquiries: number;
    pendingReview: number;
    quoted: number;
    confirmedOrDeposit: number;
  };
  financials: {
    actualCollected: {
      grossPaymentsPaisa: number;
      refundsPaisa: number;
      netCollectedRevenuePaisa: number;
    };
    projectedAndBalances: {
      activeEventQuotationsPaisa: number;
      eventOutstandingBalancePaisa: number;
      posOutstandingBalancePaisa: number;
      totalOutstandingPaisa: number;
    };
    posSalesTotalPaisa: number;
    posOrderCount: number;
    expensesTotalPaisa: number;
    purchasesTotalPaisa: number;
  };
  popularItems: Array<{ name: string; quantity: number; revenuePaisa: number }>;
  inventorySummary: {
    totalIngredients: number;
    lowStockCount: number;
    lowStockItems: Array<{
      id: number;
      sku: string;
      name: string;
      unit: string;
      currentMilliUnits: number;
      minStockMilliUnits: number;
    }>;
    wastageEntriesCount: number;
  };
}

export function DashboardAndReportsPanel({
  employee,
  mode,
}: {
  employee: AuthenticatedEmployee;
  mode: 'dashboard' | 'reports';
}) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [data, setData] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canViewFinance =
    employee.role === 'owner_admin' ||
    employee.permissions.includes('reports.read') ||
    employee.permissions.includes('pos.read');

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const res = await apiFetch<ReportPayload>(
        `/api/finance/reports?${qs.toString()}`,
        { requireAuth: true }
      );
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load operational metrics.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#5C5450]">
            {ROLE_LABELS[employee.role]} · Signed in as {employee.fullName}
          </p>
          <h1 className="font-serif text-3xl font-semibold text-[#231F20]">
            {mode === 'dashboard' ? 'Operational Overview' : 'Analytics & Financial Reports'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From date"
            className="px-2.5 py-1.5 text-xs bg-white border border-[#D8CFC0] rounded"
          />
          <span className="text-xs text-[#5C5450]">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To date"
            className="px-2.5 py-1.5 text-xs bg-white border border-[#D8CFC0] rounded"
          />
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#6E1E2B] text-white rounded hover:bg-[#54141F]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Apply Range
          </button>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {loading ? (
        <LoadingRows rows={6} />
      ) : (
        data && (
          <div className="space-y-6">
            {/* Primary KPI Strip */}
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-[#E5DDD0] rounded-md p-5">
                <div className="text-xs text-[#5C5450]">Table Reservations</div>
                <div className="text-2xl font-semibold text-[#231F20] mt-1 tabular-nums">
                  {data.reservationsSummary.total}
                </div>
                <div className="text-xs text-[#5C5450] mt-1 tabular-nums">
                  {data.reservationsSummary.pending} pending ·{' '}
                  {data.reservationsSummary.confirmed} confirmed
                </div>
              </div>

              <div className="bg-white border border-[#E5DDD0] rounded-md p-5">
                <div className="text-xs text-[#5C5450]">Event Enquiries</div>
                <div className="text-2xl font-semibold text-[#231F20] mt-1 tabular-nums">
                  {data.eventsSummary.totalEnquiries}
                </div>
                <div className="text-xs text-[#5C5450] mt-1 tabular-nums">
                  {data.eventsSummary.pendingReview} review ·{' '}
                  {data.eventsSummary.confirmedOrDeposit} confirmed/deposit
                </div>
              </div>

              {canViewFinance ? (
                <>
                  <div className="bg-white border border-[#E5DDD0] rounded-md p-5">
                    <div className="text-xs text-[#5C5450]">
                      Actual Net Collected (Cash/Bank/Card)
                    </div>
                    <div className="text-2xl font-semibold text-emerald-800 mt-1 tabular-nums">
                      {formatPkr(data.financials.actualCollected.netCollectedRevenuePaisa)}
                    </div>
                    <div className="text-xs text-[#5C5450] mt-1 tabular-nums">
                      Refunds: {formatPkr(data.financials.actualCollected.refundsPaisa)}
                    </div>
                  </div>

                  <div className="bg-white border border-[#E5DDD0] rounded-md p-5">
                    <div className="text-xs text-[#5C5450]">
                      Outstanding Balances (Unpaid)
                    </div>
                    <div className="text-2xl font-semibold text-[#6E1E2B] mt-1 tabular-nums">
                      {formatPkr(data.financials.projectedAndBalances.totalOutstandingPaisa)}
                    </div>
                    <div className="text-xs text-[#5C5450] mt-1 tabular-nums">
                      Events:{' '}
                      {formatPkr(
                        data.financials.projectedAndBalances.eventOutstandingBalancePaisa
                      )}{' '}
                      · POS:{' '}
                      {formatPkr(
                        data.financials.projectedAndBalances.posOutstandingBalancePaisa
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="bg-white border border-[#E5DDD0] rounded-md p-5">
                    <div className="text-xs text-[#5C5450]">Low-Stock Alerts</div>
                    <div className="text-2xl font-semibold text-[#6E1E2B] mt-1 tabular-nums">
                      {data.inventorySummary.lowStockCount}
                    </div>
                    <div className="text-xs text-[#5C5450] mt-1 tabular-nums">
                      Out of {data.inventorySummary.totalIngredients} tracked items
                    </div>
                  </div>

                  <div className="bg-white border border-[#E5DDD0] rounded-md p-5">
                    <div className="text-xs text-[#5C5450]">POS Orders</div>
                    <div className="text-2xl font-semibold text-[#231F20] mt-1 tabular-nums">
                      {data.financials.posOrderCount}
                    </div>
                    <div className="text-xs text-[#5C5450] mt-1">
                      Kitchen & floor throughput
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Financial Distinction: Actual Collected vs Quoted/Projected */}
            {canViewFinance && (
              <div className="grid lg:grid-cols-2 gap-6">
                <div className="bg-white border border-[#E5DDD0] rounded-md p-6">
                  <h2 className="font-serif text-xl font-semibold text-[#231F20] mb-4">
                    Actual Cashflow vs. Quoted Commitments
                  </h2>
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between py-2 border-b border-[#EFE8DC]">
                      <span className="text-[#5C5450]">
                        Actual Gross Payments Received
                      </span>
                      <span className="font-medium tabular-nums">
                        {formatPkr(data.financials.actualCollected.grossPaymentsPaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2 border-b border-[#EFE8DC]">
                      <span className="text-[#5C5450]">Actual Refunds Issued</span>
                      <span className="font-medium text-rose-700 tabular-nums">
                        -{formatPkr(data.financials.actualCollected.refundsPaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2 border-b border-[#EFE8DC]">
                      <span className="text-[#5C5450]">
                        Active Event Quotations (Projected Total)
                      </span>
                      <span className="font-medium text-sky-800 tabular-nums">
                        {formatPkr(
                          data.financials.projectedAndBalances.activeEventQuotationsPaisa
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between py-2 border-b border-[#EFE8DC]">
                      <span className="text-[#5C5450]">
                        POS Billed Sales ({data.financials.posOrderCount} orders)
                      </span>
                      <span className="font-medium tabular-nums">
                        {formatPkr(data.financials.posSalesTotalPaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2 border-b border-[#EFE8DC]">
                      <span className="text-[#5C5450]">Recorded Purchases (Stock)</span>
                      <span className="font-medium tabular-nums">
                        {formatPkr(data.financials.purchasesTotalPaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-[#5C5450]">Recorded Operating Expenses</span>
                      <span className="font-medium text-rose-800 tabular-nums">
                        {formatPkr(data.financials.expensesTotalPaisa)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Popular Menu Items */}
                <div className="bg-white border border-[#E5DDD0] rounded-md p-6">
                  <h2 className="font-serif text-xl font-semibold text-[#231F20] mb-4">
                    Popular Menu Items (POS)
                  </h2>
                  {data.popularItems.length === 0 ? (
                    <p className="text-sm text-[#5C5450]">
                      No POS orders recorded in the selected date window.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-[#E5DDD0] text-left text-xs text-[#5C5450]">
                            <th className="py-2 font-medium">Dish</th>
                            <th className="py-2 font-medium text-right">Qty</th>
                            <th className="py-2 font-medium text-right">Sales</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFE8DC]">
                          {data.popularItems.map((item) => (
                            <tr key={item.name}>
                              <td className="py-2.5 font-medium">{item.name}</td>
                              <td className="py-2.5 text-right tabular-nums">
                                {item.quantity}
                              </td>
                              <td className="py-2.5 text-right tabular-nums">
                                {formatPkr(item.revenuePaisa)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Low-Stock Alerts */}
            <div className="bg-white border border-[#E5DDD0] rounded-md p-6">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-serif text-xl font-semibold text-[#231F20]">
                  Inventory & Low-Stock Alerts
                </h2>
                <span className="text-xs text-[#5C5450] tabular-nums">
                  Wastage entries in range: {data.inventorySummary.wastageEntriesCount}
                </span>
              </div>
              {data.inventorySummary.lowStockItems.length === 0 ? (
                <p className="text-sm text-[#5C5450]">
                  All tracked ingredients are above minimum threshold quantities.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E5DDD0] text-left text-xs text-[#5C5450]">
                        <th className="py-2 font-medium">SKU</th>
                        <th className="py-2 font-medium">Ingredient</th>
                        <th className="py-2 font-medium text-right">Current Stock</th>
                        <th className="py-2 font-medium text-right">Min Threshold</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE8DC]">
                      {data.inventorySummary.lowStockItems.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2.5 font-mono text-xs">{item.sku}</td>
                          <td className="py-2.5 font-medium text-rose-800">
                            {item.name}
                          </td>
                          <td className="py-2.5 text-right tabular-nums font-medium">
                            {formatQuantity(item.currentMilliUnits, item.unit)}
                          </td>
                          <td className="py-2.5 text-right tabular-nums text-[#5C5450]">
                            {formatQuantity(item.minStockMilliUnits, item.unit)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )
      )}
    </div>
  );
}
