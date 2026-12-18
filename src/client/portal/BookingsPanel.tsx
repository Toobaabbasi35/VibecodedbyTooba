import React, { useEffect, useState } from 'react';
import { Receipt } from 'lucide-react';
import { apiFetch } from '../api.ts';
import {
  EmptyState,
  ErrorBanner,
  LoadingRows,
  StatusLabel,
  SuccessBanner,
} from '../components/UiPrimitives.tsx';
import {
  formatPkr,
  pkrToPaisa,
  type AuthenticatedEmployee,
} from '../../shared/types.ts';

interface ReservationRow {
  id: number;
  referenceCode: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  reservationDate: string;
  reservationTime: string;
  guestCount: number;
  zoneId: number | null;
  zoneName: string | null;
  tableId: number | null;
  tableNumber: string | null;
  seatingPreference: string | null;
  specialRequests: string | null;
  status: string;
  history: Array<{
    id: number;
    previousStatus: string | null;
    newStatus: string;
    note: string | null;
    createdAt: string;
  }>;
}

interface EventBookingRow {
  id: number;
  referenceCode: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  eventType: string;
  eventDate: string;
  startTime: string;
  durationHours: number;
  guestCount: number;
  venueId: number | null;
  venueName: string | null;
  cateringRequirements: string | null;
  packagePreference: string | null;
  additionalServices: string | null;
  estimatedBudgetPaisa: number | null;
  specialRequests: string | null;
  status: string;
  activeQuotation: {
    id: number;
    version: number;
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
    policySnapshot: { unconfiguredPolicies?: string[] } | null;
  } | null;
  quotations: Array<{
    id: number;
    version: number;
    finalTotalPaisa: number;
    discountPaisa: number;
    isProvisional: boolean;
    createdAt: string;
  }>;
  payments: Array<{
    id: number;
    receiptNumber: string;
    transactionType: string;
    amountPaisa: number;
    paymentMethod: string;
    createdAt: string;
  }>;
  totalPaidPaisa: number;
  outstandingBalancePaisa: number;
}

export function BookingsPanel({
  employee,
  initialTab,
  onOpenReceipt,
}: {
  employee: AuthenticatedEmployee;
  initialTab: 'reservations' | 'events';
  onOpenReceipt: (receiptNumber: string) => void;
}) {
  const [tab, setTab] = useState<'reservations' | 'events'>(initialTab);
  const [reservations, setReservations] = useState<ReservationRow[]>([]);
  const [tables, setTables] = useState<
    Array<{ id: number; tableNumber: string; seats: number; zoneId: number }>
  >([]);
  const [events, setEvents] = useState<EventBookingRow[]>([]);
  const [venues, setVenues] = useState<
    Array<{ id: number; name: string; capacity: number }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Selected reservation for rescheduling/table assignment
  const [editingResId, setEditingResId] = useState<number | null>(null);
  const [resEdit, setResEdit] = useState({
    reservationDate: '',
    reservationTime: '',
    tableId: '',
    note: '',
  });

  // Selected event for quotation or deposit
  const [activeEventId, setActiveEventId] = useState<number | null>(null);
  const [quoteForm, setQuoteForm] = useState({
    basePackagePkr: '',
    addOnServicesPkr: '0',
    enableOverride: false,
    overrideDiscountPkr: '',
    overrideReason: '',
    notes: '',
  });
  const [depositForm, setDepositForm] = useState({
    amountPkr: '',
    transactionType: 'deposit',
    paymentMethod: 'bank_transfer',
    externalReference: '',
    notes: '',
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [resData, evtData] = await Promise.all([
        apiFetch<{
          reservations: ReservationRow[];
          tables: Array<{ id: number; tableNumber: string; seats: number; zoneId: number }>;
        }>('/api/bookings/reservations', { requireAuth: true }),
        apiFetch<{
          events: EventBookingRow[];
          venues: Array<{ id: number; name: string; capacity: number }>;
        }>('/api/bookings/events', { requireAuth: true }),
      ]);
      setReservations(resData.reservations);
      setTables(resData.tables);
      setEvents(evtData.events);
      setVenues(evtData.venues);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load bookings.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const canOverrideDiscount =
    employee.role === 'owner_admin' ||
    employee.permissions.includes('discount.override');

  async function updateReservationStatus(id: number, status: string, note?: string) {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/bookings/reservations/${id}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ status, note }),
      });
      setSuccess(`Reservation updated to ${status}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function submitReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!editingResId) return;
    setError(null);
    try {
      await apiFetch(`/api/bookings/reservations/${editingResId}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({
          status: 'rescheduled',
          reservationDate: resEdit.reservationDate,
          reservationTime: resEdit.reservationTime,
          tableId: resEdit.tableId ? Number(resEdit.tableId) : null,
          note: resEdit.note || 'Rescheduled by staff',
        }),
      });
      setEditingResId(null);
      setSuccess('Reservation rescheduled and verified against table availability.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reschedule failed.');
    }
  }

  async function updateEventStatus(id: number, status: string, venueId?: number | null) {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/bookings/events/${id}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ status, venueId }),
      });
      setSuccess(`Event booking marked as ${status.replace(/_/g, ' ')}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Event update failed.');
    }
  }

  async function submitQuotation(e: React.FormEvent) {
    e.preventDefault();
    if (!activeEventId) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{
        quotation: { version: number; finalTotalPaisa: number; discountPaisa: number };
        unconfiguredPolicies: string[];
      }>(`/api/bookings/events/${activeEventId}/quotations`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          basePackagePaisa: pkrToPaisa(quoteForm.basePackagePkr),
          addOnServicesPaisa: pkrToPaisa(quoteForm.addOnServicesPkr || '0'),
          manualOverrideDiscountPaisa: quoteForm.enableOverride
            ? pkrToPaisa(quoteForm.overrideDiscountPkr || '0')
            : null,
          overrideReason: quoteForm.enableOverride ? quoteForm.overrideReason : null,
          notes: quoteForm.notes,
        }),
      });
      setSuccess(
        `Quotation v${res.quotation.version} saved: Total ${formatPkr(
          res.quotation.finalTotalPaisa
        )} (Discount applied: ${formatPkr(res.quotation.discountPaisa)}).`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quotation save failed.');
    }
  }

  async function submitEventPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeEventId) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{
        payment: { receiptNumber: string; amountPaisa: number };
        policyWarning: string | null;
      }>(`/api/bookings/events/${activeEventId}/payments`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          amountPaisa: pkrToPaisa(depositForm.amountPkr),
          transactionType: depositForm.transactionType,
          paymentMethod: depositForm.paymentMethod,
          externalReference: depositForm.externalReference,
          notes: depositForm.notes,
        }),
      });
      setDepositForm({
        amountPkr: '',
        transactionType: 'deposit',
        paymentMethod: 'bank_transfer',
        externalReference: '',
        notes: '',
      });
      setSuccess(
        `Payment recorded (${res.payment.receiptNumber}: ${formatPkr(
          res.payment.amountPaisa
        )}).${res.policyWarning ? ` Note: ${res.policyWarning}` : ''}`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment recording failed.');
    }
  }

  const activeEvent = events.find((ev) => ev.id === activeEventId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="font-serif text-3xl font-semibold text-[#231F20]">
          Bookings & Hospitality Desk
        </h1>
        <div className="flex items-center gap-1 p-1 bg-[#EFE8DC] rounded-md self-start">
          <button
            type="button"
            onClick={() => setTab('reservations')}
            className={`px-4 py-1.5 text-xs font-medium rounded transition-colors ${
              tab === 'reservations'
                ? 'bg-white text-[#6E1E2B] shadow-sm'
                : 'text-[#5C5450]'
            }`}
          >
            Table Reservations ({reservations.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('events')}
            className={`px-4 py-1.5 text-xs font-medium rounded transition-colors ${
              tab === 'events' ? 'bg-white text-[#6E1E2B] shadow-sm' : 'text-[#5C5450]'
            }`}
          >
            Event Bookings ({events.length})
          </button>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <LoadingRows rows={6} />
      ) : tab === 'reservations' ? (
        <div className="space-y-4">
          {reservations.length === 0 ? (
            <EmptyState
              title="No Table Reservations Yet"
              description="Customer submissions from the public reservation form will appear here for confirmation."
            />
          ) : (
            <div className="bg-white border border-[#E5DDD0] rounded-md overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E5DDD0] text-left text-xs text-[#5C5450] bg-[#FAF7F2]">
                    <th className="py-3 px-4 font-medium">Reference</th>
                    <th className="py-3 px-4 font-medium">Guest</th>
                    <th className="py-3 px-4 font-medium">Slot & Party</th>
                    <th className="py-3 px-4 font-medium">Zone / Table</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8DC]">
                  {reservations.map((r) => (
                    <tr key={r.id} className="hover:bg-[#FAF7F2]/60">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-[#6E1E2B]">
                        {r.referenceCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium">{r.customerName}</div>
                        <div className="text-xs text-[#5C5450]">{r.customerPhone}</div>
                        {r.specialRequests && (
                          <div className="text-xs text-[#5C5450] mt-0.5 italic">
                            {r.specialRequests}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs">
                        <div className="font-medium">
                          {r.reservationDate} · {r.reservationTime}
                        </div>
                        <div className="text-[#5C5450]">{r.guestCount} guests</div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div>{r.zoneName || 'Auto Zone'}</div>
                        <div className="text-[#5C5450]">
                          {r.tableNumber ? `Table ${r.tableNumber}` : 'Unassigned'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={r.status} />
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        {r.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => updateReservationStatus(r.id, 'confirmed')}
                              className="px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => updateReservationStatus(r.id, 'rejected')}
                              className="px-2.5 py-1 text-xs font-medium border border-rose-300 text-rose-700 rounded hover:bg-rose-50"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {['confirmed', 'rescheduled'].includes(r.status) && (
                          <button
                            type="button"
                            onClick={() => updateReservationStatus(r.id, 'seated')}
                            className="px-2.5 py-1 text-xs font-medium bg-[#6E1E2B] text-white rounded hover:bg-[#54141F]"
                          >
                            Seat Guest
                          </button>
                        )}
                        {r.status === 'seated' && (
                          <button
                            type="button"
                            onClick={() => updateReservationStatus(r.id, 'completed')}
                            className="px-2.5 py-1 text-xs font-medium bg-[#231F20] text-white rounded"
                          >
                            Complete
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingResId(r.id);
                            setResEdit({
                              reservationDate: r.reservationDate,
                              reservationTime: r.reservationTime,
                              tableId: r.tableId ? String(r.tableId) : '',
                              note: '',
                            });
                          }}
                          className="px-2.5 py-1 text-xs font-medium border border-[#D8CFC0] rounded hover:border-[#6E1E2B]"
                        >
                          Edit / Reschedule
                        </button>
                        {!['cancelled', 'rejected', 'completed'].includes(r.status) && (
                          <button
                            type="button"
                            onClick={() => updateReservationStatus(r.id, 'cancelled')}
                            className="px-2.5 py-1 text-xs text-[#5C5450] hover:text-rose-700"
                          >
                            Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {editingResId && (
            <form
              onSubmit={submitReschedule}
              className="bg-white border border-[#E5DDD0] rounded-md p-6 space-y-4 max-w-2xl"
            >
              <h3 className="font-serif text-xl font-semibold">
                Reschedule & Assign Table
              </h3>
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={resEdit.reservationDate}
                    onChange={(e) =>
                      setResEdit({ ...resEdit, reservationDate: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Time</label>
                  <input
                    type="time"
                    required
                    value={resEdit.reservationTime}
                    onChange={(e) =>
                      setResEdit({ ...resEdit, reservationTime: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Assign Table</label>
                  <select
                    value={resEdit.tableId}
                    onChange={(e) =>
                      setResEdit({ ...resEdit, tableId: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded bg-white"
                  >
                    <option value="">Auto / Unassigned</option>
                    {tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.tableNumber} ({t.seats} seats)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <input
                type="text"
                placeholder="Reason / status history note"
                value={resEdit.note}
                onChange={(e) => setResEdit({ ...resEdit, note: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium bg-[#6E1E2B] text-white rounded"
                >
                  Save & Re-check Availability
                </button>
                <button
                  type="button"
                  onClick={() => setEditingResId(null)}
                  className="px-4 py-2 text-xs border border-[#D8CFC0] rounded"
                >
                  Close
                </button>
              </div>
            </form>
          )}
        </div>
      ) : (
        /* EVENT BOOKINGS TAB */
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            {events.length === 0 ? (
              <EmptyState
                title="No Event Enquiries Yet"
                description="Wedding, corporate, and private event enquiries will appear here."
              />
            ) : (
              events.map((ev) => (
                <div
                  key={ev.id}
                  onClick={() => setActiveEventId(ev.id)}
                  className={`bg-white border rounded-md p-5 cursor-pointer transition-colors ${
                    activeEventId === ev.id
                      ? 'border-[#6E1E2B] ring-1 ring-[#6E1E2B]/20'
                      : 'border-[#E5DDD0] hover:border-[#B8965A]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-[#5C5450]">
                        <span className="font-mono font-semibold text-[#6E1E2B]">
                          {ev.referenceCode}
                        </span>
                        <span>·</span>
                        <span className="capitalize">
                          {ev.eventType.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <h3 className="font-serif text-xl font-semibold text-[#231F20] mt-0.5">
                        {ev.customerName}
                      </h3>
                      <p className="text-xs text-[#5C5450] tabular-nums">
                        {ev.eventDate} at {ev.startTime} ({ev.durationHours}h) ·{' '}
                        {ev.guestCount} guests · {ev.venueName || 'Venue TBD'}
                      </p>
                    </div>
                    <StatusLabel status={ev.status} />
                  </div>

                  {ev.activeQuotation && (
                    <div className="mt-3 pt-3 border-t border-[#EFE8DC] grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="text-[#5C5450] block">Quoted Total</span>
                        <span className="font-semibold tabular-nums">
                          {formatPkr(ev.activeQuotation.finalTotalPaisa)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#5C5450] block">Paid / Deposit</span>
                        <span className="font-semibold text-emerald-800 tabular-nums">
                          {formatPkr(ev.totalPaidPaisa)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#5C5450] block">Balance Due</span>
                        <span className="font-semibold text-[#6E1E2B] tabular-nums">
                          {formatPkr(ev.outstandingBalancePaisa)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-5">
            {!activeEvent ? (
              <EmptyState
                title="Select an Event Booking"
                description="Choose an event enquiry on the left to review details, calculate a quotation (with automatic > PKR 100,000 10% rule), or record deposits."
              />
            ) : (
              <div className="bg-white border border-[#E5DDD0] rounded-md p-6 space-y-6">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-[#6E1E2B]">
                      {activeEvent.referenceCode}
                    </span>
                    <StatusLabel status={activeEvent.status} />
                  </div>
                  <h2 className="font-serif text-2xl font-semibold mt-1">
                    {activeEvent.customerName}
                  </h2>
                  <p className="text-xs text-[#5C5450]">
                    {activeEvent.customerPhone}
                    {activeEvent.customerEmail ? ` · ${activeEvent.customerEmail}` : ''}
                  </p>
                  {activeEvent.cateringRequirements && (
                    <p className="text-xs text-[#231F20] mt-2">
                      <strong>Catering:</strong> {activeEvent.cateringRequirements}
                    </p>
                  )}
                  {activeEvent.additionalServices && (
                    <p className="text-xs text-[#231F20] mt-1">
                      <strong>Add-ons:</strong> {activeEvent.additionalServices}
                    </p>
                  )}
                  {activeEvent.estimatedBudgetPaisa !== null && (
                    <p className="text-xs text-[#5C5450] mt-1 tabular-nums">
                      Client Budget: {formatPkr(activeEvent.estimatedBudgetPaisa)}
                    </p>
                  )}
                </div>

                {/* Venue assignment & status actions */}
                <div className="space-y-2 pt-3 border-t border-[#EFE8DC]">
                  <label className="block text-xs font-medium text-[#231F20]">
                    Venue Assignment & Status
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={activeEvent.venueId ? String(activeEvent.venueId) : ''}
                      onChange={(e) =>
                        updateEventStatus(
                          activeEvent.id,
                          activeEvent.status,
                          e.target.value ? Number(e.target.value) : null
                        )
                      }
                      className="flex-1 px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                    >
                      <option value="">Unassigned Venue</option>
                      {venues.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} (Cap {v.capacity})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        updateEventStatus(activeEvent.id, 'confirmed', activeEvent.venueId)
                      }
                      className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800"
                    >
                      Confirm Event
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateEventStatus(activeEvent.id, 'rejected', activeEvent.venueId)
                      }
                      className="px-3 py-1.5 text-xs border border-rose-300 text-rose-700 rounded hover:bg-rose-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>

                {/* Active Quotation Breakdown */}
                {activeEvent.activeQuotation && (
                  <div className="bg-[#FAF7F2] border border-[#E5DDD0] rounded p-4 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between font-semibold text-sm mb-2">
                      <span>Quotation v{activeEvent.activeQuotation.version}</span>
                      {activeEvent.activeQuotation.isProvisional && (
                        <span className="text-amber-800 font-medium text-xs">
                          Provisional (Unconfigured Policies)
                        </span>
                      )}
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5C5450]">Base Package</span>
                      <span className="tabular-nums">
                        {formatPkr(activeEvent.activeQuotation.basePackagePaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5C5450]">Add-On Services</span>
                      <span className="tabular-nums">
                        {formatPkr(activeEvent.activeQuotation.addOnServicesPaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between text-emerald-800">
                      <span>
                        Discount{' '}
                        {activeEvent.activeQuotation.manualOverride
                          ? '(Manual Override)'
                          : activeEvent.activeQuotation.discountRuleApplied
                          ? '(10% > PKR 100,000 Rule)'
                          : '(Below threshold)'}
                      </span>
                      <span className="tabular-nums">
                        -{formatPkr(activeEvent.activeQuotation.discountPaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5C5450]">
                        Tax{' '}
                        {activeEvent.activeQuotation.taxRateBps === null
                          ? '(Unconfigured)'
                          : `(${(activeEvent.activeQuotation.taxRateBps / 100).toFixed(2)}%)`}
                      </span>
                      <span className="tabular-nums">
                        {formatPkr(activeEvent.activeQuotation.taxPaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#5C5450]">
                        Service Charge{' '}
                        {activeEvent.activeQuotation.serviceChargeRateBps === null
                          ? '(Unconfigured)'
                          : `(${(
                              activeEvent.activeQuotation.serviceChargeRateBps / 100
                            ).toFixed(2)}%)`}
                      </span>
                      <span className="tabular-nums">
                        {formatPkr(activeEvent.activeQuotation.serviceChargePaisa)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-[#E5DDD0] font-semibold text-sm">
                      <span>Final Quoted Total</span>
                      <span className="tabular-nums text-[#6E1E2B]">
                        {formatPkr(activeEvent.activeQuotation.finalTotalPaisa)}
                      </span>
                    </div>
                  </div>
                )}

                {/* Quotation Builder Form */}
                <form
                  onSubmit={submitQuotation}
                  className="space-y-3 pt-3 border-t border-[#EFE8DC]"
                >
                  <h3 className="text-sm font-semibold text-[#231F20]">
                    Prepare / Revise Quotation
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[#5C5450] mb-1">
                        Base Package (PKR) *
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        value={quoteForm.basePackagePkr}
                        onChange={(e) =>
                          setQuoteForm({
                            ...quoteForm,
                            basePackagePkr: e.target.value,
                          })
                        }
                        placeholder="e.g., 120000"
                        className="w-full px-3 py-1.5 text-sm border border-[#D8CFC0] rounded tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#5C5450] mb-1">
                        Add-On Services (PKR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={quoteForm.addOnServicesPkr}
                        onChange={(e) =>
                          setQuoteForm({
                            ...quoteForm,
                            addOnServicesPkr: e.target.value,
                          })
                        }
                        className="w-full px-3 py-1.5 text-sm border border-[#D8CFC0] rounded tabular-nums"
                      />
                    </div>
                  </div>

                  {canOverrideDiscount && (
                    <div className="space-y-2">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-[#231F20]">
                        <input
                          type="checkbox"
                          checked={quoteForm.enableOverride}
                          onChange={(e) =>
                            setQuoteForm({
                              ...quoteForm,
                              enableOverride: e.target.checked,
                            })
                          }
                        />
                        Authorized Manual Discount Override (Audited)
                      </label>
                      {quoteForm.enableOverride && (
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            min={0}
                            required
                            placeholder="Override Discount PKR"
                            value={quoteForm.overrideDiscountPkr}
                            onChange={(e) =>
                              setQuoteForm({
                                ...quoteForm,
                                overrideDiscountPkr: e.target.value,
                              })
                            }
                            className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                          />
                          <input
                            type="text"
                            required
                            placeholder="Required audit reason"
                            value={quoteForm.overrideReason}
                            onChange={(e) =>
                              setQuoteForm({
                                ...quoteForm,
                                overrideReason: e.target.value,
                              })
                            }
                            className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-2 text-xs font-medium bg-[#6E1E2B] text-white rounded hover:bg-[#54141F]"
                  >
                    Calculate & Save Quotation
                  </button>
                </form>

                {/* Record Deposit / Payment */}
                <form
                  onSubmit={submitEventPayment}
                  className="space-y-3 pt-3 border-t border-[#EFE8DC]"
                >
                  <h3 className="text-sm font-semibold text-[#231F20]">
                    Record Deposit or Payment
                  </h3>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      required
                      min={1}
                      placeholder="Amount PKR"
                      value={depositForm.amountPkr}
                      onChange={(e) =>
                        setDepositForm({ ...depositForm, amountPkr: e.target.value })
                      }
                      className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded tabular-nums"
                    />
                    <select
                      value={depositForm.transactionType}
                      onChange={(e) =>
                        setDepositForm({
                          ...depositForm,
                          transactionType: e.target.value,
                        })
                      }
                      className="px-2 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                    >
                      <option value="deposit">Deposit</option>
                      <option value="payment">Installment / Balance</option>
                    </select>
                    <select
                      value={depositForm.paymentMethod}
                      onChange={(e) =>
                        setDepositForm({
                          ...depositForm,
                          paymentMethod: e.target.value,
                        })
                      }
                      className="px-2 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                    >
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="cash">Cash</option>
                      <option value="card_terminal">Card Terminal</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    placeholder="Terminal Auth Code / IBFT Ref (No card numbers)"
                    value={depositForm.externalReference}
                    onChange={(e) =>
                      setDepositForm({
                        ...depositForm,
                        externalReference: e.target.value,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 text-xs font-medium bg-[#231F20] text-white rounded hover:bg-black"
                  >
                    Record Payment & Issue Receipt
                  </button>
                </form>

                {activeEvent.payments.length > 0 && (
                  <div className="pt-3 border-t border-[#EFE8DC] space-y-1.5">
                    <div className="text-xs font-semibold text-[#5C5450]">
                      Recorded Receipts
                    </div>
                    {activeEvent.payments.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between text-xs py-1"
                      >
                        <span>
                          <span className="font-mono">{p.receiptNumber}</span> ·{' '}
                          {p.transactionType} ({p.paymentMethod.replace(/_/g, ' ')})
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-medium tabular-nums">
                            {formatPkr(p.amountPaisa)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onOpenReceipt(p.receiptNumber)}
                            className="text-[#6E1E2B] hover:underline inline-flex items-center gap-1"
                          >
                            <Receipt className="w-3 h-3" />
                            Receipt
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
