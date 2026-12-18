import React, { useEffect, useState } from 'react';
import { Minus, Plus, Receipt, RefreshCw, Trash2 } from 'lucide-react';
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

interface MenuItemRow {
  id: number;
  categoryId: number;
  name: string;
  pricePaisa: number;
  modifiersJson: Array<{ name: string; pricePaisa: number }>;
  isAvailable: boolean;
}

interface PosOrderRow {
  id: number;
  orderNumber: string;
  orderType: string;
  tableId: number | null;
  tableNumber: string | null;
  customerName: string | null;
  status: string;
  paymentStatus: string;
  subtotalPaisa: number;
  discountPaisa: number;
  taxPaisa: number;
  serviceChargePaisa: number;
  totalPaisa: number;
  paidPaisa: number;
  notes: string | null;
  inventoryDeducted: boolean;
  createdAt: string;
  items: Array<{
    id: number;
    itemNameSnapshot: string;
    quantity: number;
    lineTotalPaisa: number;
    modifiersSnapshot: Array<{ name: string; pricePaisa: number }>;
    notes: string | null;
  }>;
  payments: Array<{
    id: number;
    receiptNumber: string;
    transactionType: string;
    amountPaisa: number;
    paymentMethod: string;
  }>;
}

export function PosAndKitchenPanel({
  employee,
  mode,
  onOpenReceipt,
}: {
  employee: AuthenticatedEmployee;
  mode: 'pos' | 'kitchen';
  onOpenReceipt: (receiptNumber: string) => void;
}) {
  const [orders, setOrders] = useState<PosOrderRow[]>([]);
  const [tables, setTables] = useState<
    Array<{ id: number; tableNumber: string; seats: number; status: string }>
  >([]);
  const [menuItems, setMenuItems] = useState<MenuItemRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // POS Cart
  const [orderType, setOrderType] = useState<'dine_in' | 'takeaway'>('dine_in');
  const [tableId, setTableId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [discountPkr, setDiscountPkr] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [cart, setCart] = useState<
    Array<{
      menuItem: MenuItemRow;
      quantity: number;
      selectedModifiers: string[];
    }>
  >([]);

  // Payment Drawer
  const [payingOrderId, setPayingOrderId] = useState<number | null>(null);
  const [payForm, setPayForm] = useState({
    amountPkr: '',
    paymentMethod: 'cash',
    externalReference: '',
    notes: '',
  });

  const canWritePos =
    employee.role === 'owner_admin' || employee.permissions.includes('pos.write');
  const canDiscount =
    employee.role === 'owner_admin' ||
    employee.permissions.includes('discount.override');
  const canCollectPay =
    employee.role === 'owner_admin' ||
    employee.permissions.includes('payments.write');

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [ordRes, menuRes] = await Promise.all([
        apiFetch<{
          orders: PosOrderRow[];
          tables: Array<{ id: number; tableNumber: string; seats: number; status: string }>;
        }>('/api/pos/orders', { requireAuth: true }),
        apiFetch<{ items: MenuItemRow[] }>('/api/menu', { requireAuth: true }),
      ]);
      setOrders(ordRes.orders);
      setTables(ordRes.tables);
      setMenuItems(menuRes.items.filter((i) => i.isAvailable));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load POS & Kitchen queue.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function addToCart(item: MenuItemRow) {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.menuItem.id === item.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { menuItem: item, quantity: 1, selectedModifiers: [] }];
    });
  }

  function toggleModifier(menuItemId: number, modName: string) {
    setCart((prev) =>
      prev.map((c) => {
        if (c.menuItem.id !== menuItemId) return c;
        const exists = c.selectedModifiers.includes(modName);
        return {
          ...c,
          selectedModifiers: exists
            ? c.selectedModifiers.filter((m) => m !== modName)
            : [...c.selectedModifiers, modName],
        };
      })
    );
  }

  const cartSubtotalPaisa = cart.reduce((sum, c) => {
    const modSum = c.selectedModifiers.reduce((ms, name) => {
      const found = c.menuItem.modifiersJson?.find((m) => m.name === name);
      return ms + (found?.pricePaisa ?? 0);
    }, 0);
    return sum + (c.menuItem.pricePaisa + modSum) * c.quantity;
  }, 0);

  async function submitPosOrder(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{ order: { orderNumber: string; totalPaisa: number } }>(
        '/api/pos/orders',
        {
          method: 'POST',
          requireAuth: true,
          body: JSON.stringify({
            orderType,
            tableId: orderType === 'dine_in' && tableId ? Number(tableId) : null,
            customerName,
            notes: orderNotes,
            discountPaisa: discountPkr ? pkrToPaisa(discountPkr) : 0,
            discountReason,
            items: cart.map((c) => ({
              menuItemId: c.menuItem.id,
              quantity: c.quantity,
              selectedModifiers: c.selectedModifiers,
            })),
          }),
        }
      );
      setCart([]);
      setCustomerName('');
      setOrderNotes('');
      setDiscountPkr('');
      setDiscountReason('');
      setSuccess(
        `Order ${res.order.orderNumber} sent to Kitchen (${formatPkr(
          res.order.totalPaisa
        )}).`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place POS order.');
    }
  }

  async function transitionStatus(orderId: number, status: string) {
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{
        order: { orderNumber: string; status: string };
        deductedIngredients: Array<{ name: string; deductedMilliUnits: number }>;
      }>(`/api/pos/orders/${orderId}/status`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ status }),
      });
      const deductedMsg =
        res.deductedIngredients && res.deductedIngredients.length > 0
          ? ` Recipe inventory deducted for ${res.deductedIngredients.length} ingredient(s).`
          : '';
      setSuccess(`Order ${res.order.orderNumber} updated to ${status}.${deductedMsg}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  }

  async function submitPosPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payingOrderId) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await apiFetch<{
        payment: { receiptNumber: string; amountPaisa: number };
      }>(`/api/pos/orders/${payingOrderId}/payments`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          amountPaisa: pkrToPaisa(payForm.amountPkr),
          paymentMethod: payForm.paymentMethod,
          externalReference: payForm.externalReference,
          notes: payForm.notes,
        }),
      });
      setPayingOrderId(null);
      setPayForm({
        amountPkr: '',
        paymentMethod: 'cash',
        externalReference: '',
        notes: '',
      });
      setSuccess(`Payment recorded (${res.payment.receiptNumber}).`);
      await loadData();
      onOpenReceipt(res.payment.receiptNumber);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment failed.');
    }
  }

  const kitchenOrders = orders.filter((o) =>
    ['pending', 'preparing', 'ready'].includes(o.status)
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#231F20]">
            {mode === 'pos' ? 'POS & Order Billing' : 'Kitchen Order Display (KDS)'}
          </h1>
          <p className="text-xs text-[#5C5450] mt-0.5">
            {mode === 'pos'
              ? 'Create dine-in or takeaway bills, settle payments, and print receipts.'
              : 'Live kitchen preparation queue. Serving an order deducts configured recipes only.'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#D8CFC0] bg-white rounded hover:border-[#6E1E2B]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <LoadingRows rows={6} />
      ) : mode === 'kitchen' ? (
        kitchenOrders.length === 0 ? (
          <EmptyState
            title="Kitchen Queue Clear"
            description="No pending, preparing, or ready orders right now."
          />
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            {kitchenOrders.map((ord) => (
              <div
                key={ord.id}
                className="bg-white border border-[#E5DDD0] rounded-md p-5 flex flex-col justify-between space-y-4"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-mono text-xs font-semibold text-[#6E1E2B]">
                      {ord.orderNumber}
                    </span>
                    <StatusLabel status={ord.status} />
                  </div>
                  <div className="text-xs text-[#5C5450] mb-3">
                    {ord.orderType === 'dine_in'
                      ? `Dine-In · ${ord.tableNumber ? `Table ${ord.tableNumber}` : 'No Table'}`
                      : 'Takeaway'}{' '}
                    · {ord.customerName || 'Guest'}
                  </div>

                  <div className="divide-y divide-[#EFE8DC] border-t border-b border-[#EFE8DC]">
                    {ord.items.map((item) => (
                      <div key={item.id} className="py-2 text-sm">
                        <div className="font-medium">
                          <span className="tabular-nums font-semibold mr-1.5">
                            {item.quantity}x
                          </span>
                          {item.itemNameSnapshot}
                        </div>
                        {item.modifiersSnapshot && item.modifiersSnapshot.length > 0 && (
                          <div className="text-xs text-[#5C5450]">
                            + {item.modifiersSnapshot.map((m) => m.name).join(', ')}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  {ord.notes && (
                    <p className="text-xs text-[#6E1E2B] mt-2">Note: {ord.notes}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  {ord.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => transitionStatus(ord.id, 'preparing')}
                      className="flex-1 py-2 text-xs font-medium bg-amber-700 text-white rounded hover:bg-amber-800"
                    >
                      Start Preparing
                    </button>
                  )}
                  {ord.status === 'preparing' && (
                    <button
                      type="button"
                      onClick={() => transitionStatus(ord.id, 'ready')}
                      className="flex-1 py-2 text-xs font-medium bg-sky-700 text-white rounded hover:bg-sky-800"
                    >
                      Mark Ready
                    </button>
                  )}
                  {ord.status === 'ready' && (
                    <button
                      type="button"
                      onClick={() => transitionStatus(ord.id, 'served')}
                      className="flex-1 py-2 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800"
                    >
                      Mark Served
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        /* POS VIEW */
        <div className="grid lg:grid-cols-12 gap-6">
          {canWritePos && (
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-4">
                <h2 className="font-serif text-xl font-semibold">New Order</h2>

                <div className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                  {menuItems.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => addToCart(m)}
                      className="text-left p-2.5 border border-[#E5DDD0] rounded hover:border-[#6E1E2B] bg-[#FAF7F2] transition-colors"
                    >
                      <div className="text-xs font-semibold text-[#231F20] truncate">
                        {m.name}
                      </div>
                      <div className="text-xs text-[#6E1E2B] tabular-nums mt-0.5">
                        {formatPkr(m.pricePaisa)}
                      </div>
                    </button>
                  ))}
                </div>

                <form onSubmit={submitPosOrder} className="space-y-3 pt-3 border-t border-[#EFE8DC]">
                  {cart.length > 0 && (
                    <div className="space-y-2">
                      {cart.map((line) => (
                        <div
                          key={line.menuItem.id}
                          className="p-2.5 bg-[#FAF7F2] border border-[#E5DDD0] rounded text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-medium">{line.menuItem.name}</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev
                                      .map((c) =>
                                        c.menuItem.id === line.menuItem.id
                                          ? { ...c, quantity: c.quantity - 1 }
                                          : c
                                      )
                                      .filter((c) => c.quantity > 0)
                                  )
                                }
                                className="p-1 border border-[#D8CFC0] rounded bg-white"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="tabular-nums font-semibold w-5 text-center">
                                {line.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => addToCart(line.menuItem)}
                                className="p-1 border border-[#D8CFC0] rounded bg-white"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev.filter((c) => c.menuItem.id !== line.menuItem.id)
                                  )
                                }
                                className="p-1 text-rose-700"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                          {line.menuItem.modifiersJson &&
                            line.menuItem.modifiersJson.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {line.menuItem.modifiersJson.map((mod) => (
                                  <label
                                    key={mod.name}
                                    className="inline-flex items-center gap-1 text-[11px] text-[#5C5450]"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={line.selectedModifiers.includes(mod.name)}
                                      onChange={() =>
                                        toggleModifier(line.menuItem.id, mod.name)
                                      }
                                    />
                                    {mod.name} (+{formatPkr(mod.pricePaisa)})
                                  </label>
                                ))}
                              </div>
                            )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={orderType}
                      onChange={(e) =>
                        setOrderType(e.target.value as 'dine_in' | 'takeaway')
                      }
                      className="px-2.5 py-2 text-xs border border-[#D8CFC0] rounded bg-white"
                    >
                      <option value="dine_in">Dine-In</option>
                      <option value="takeaway">Takeaway</option>
                    </select>
                    {orderType === 'dine_in' && (
                      <select
                        value={tableId}
                        onChange={(e) => setTableId(e.target.value)}
                        className="px-2.5 py-2 text-xs border border-[#D8CFC0] rounded bg-white"
                      >
                        <option value="">Select Table</option>
                        {tables.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.tableNumber} ({t.seats}s · {t.status})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Guest Name (Optional)"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                    />
                    <input
                      type="text"
                      placeholder="Kitchen Notes"
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                    />
                  </div>

                  {canDiscount && (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min={0}
                        placeholder="Authorized Discount (PKR)"
                        value={discountPkr}
                        onChange={(e) => setDiscountPkr(e.target.value)}
                        className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                      />
                      <input
                        type="text"
                        placeholder="Discount Reason"
                        value={discountReason}
                        onChange={(e) => setDiscountReason(e.target.value)}
                        className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between text-sm font-semibold pt-2">
                    <span>Items Subtotal</span>
                    <span className="tabular-nums text-[#6E1E2B]">
                      {formatPkr(cartSubtotalPaisa)}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={cart.length === 0}
                    className="w-full py-2.5 text-xs font-medium bg-[#6E1E2B] text-white rounded hover:bg-[#54141F] disabled:opacity-50"
                  >
                    Create POS Order & Send to Kitchen
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* Active & Recent Orders */}
          <div className={canWritePos ? 'lg:col-span-7 space-y-4' : 'lg:col-span-12 space-y-4'}>
            {payingOrderId && (
              <form
                onSubmit={submitPosPayment}
                className="bg-white border border-[#6E1E2B] rounded-md p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-serif text-xl font-semibold">
                    Record Payment for Order #{payingOrderId}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setPayingOrderId(null)}
                    className="text-xs text-[#5C5450]"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <input
                    type="number"
                    required
                    min={1}
                    placeholder="Amount PKR"
                    value={payForm.amountPkr}
                    onChange={(e) =>
                      setPayForm({ ...payForm, amountPkr: e.target.value })
                    }
                    className="px-3 py-2 text-xs border border-[#D8CFC0] rounded tabular-nums"
                  />
                  <select
                    value={payForm.paymentMethod}
                    onChange={(e) =>
                      setPayForm({ ...payForm, paymentMethod: e.target.value })
                    }
                    className="px-3 py-2 text-xs border border-[#D8CFC0] rounded bg-white"
                  >
                    <option value="cash">Cash</option>
                    <option value="card_terminal">Card Terminal</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Auth Code / IBFT Ref (No PAN/CVV)"
                    value={payForm.externalReference}
                    onChange={(e) =>
                      setPayForm({ ...payForm, externalReference: e.target.value })
                    }
                    className="px-3 py-2 text-xs border border-[#D8CFC0] rounded"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-medium bg-[#6E1E2B] text-white rounded"
                >
                  Confirm Payment & View Receipt
                </button>
              </form>
            )}

            {orders.length === 0 ? (
              <EmptyState
                title="No POS Orders"
                description="Create an order from the terminal to begin tracking kitchen and billing statuses."
              />
            ) : (
              <div className="space-y-3">
                {orders.map((ord) => {
                  const balance = Math.max(0, ord.totalPaisa - ord.paidPaisa);
                  return (
                    <div
                      key={ord.id}
                      className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs font-semibold text-[#6E1E2B]">
                            {ord.orderNumber}
                          </span>
                          <span className="mx-2 text-xs text-[#5C5450]">·</span>
                          <span className="text-xs text-[#5C5450]">
                            {ord.orderType === 'dine_in'
                              ? ord.tableNumber
                                ? `Table ${ord.tableNumber}`
                                : 'Dine-In'
                              : 'Takeaway'}
                            {ord.customerName ? ` · ${ord.customerName}` : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusLabel status={ord.status} />
                          <StatusLabel status={ord.paymentStatus} />
                        </div>
                      </div>

                      <div className="text-xs text-[#5C5450]">
                        {ord.items
                          .map((i) => `${i.quantity}x ${i.itemNameSnapshot}`)
                          .join(' · ')}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFE8DC] text-xs">
                        <div className="space-x-3 tabular-nums">
                          <span>
                            Total: <strong>{formatPkr(ord.totalPaisa)}</strong>
                          </span>
                          <span>
                            Paid: <strong>{formatPkr(ord.paidPaisa)}</strong>
                          </span>
                          <span className="text-[#6E1E2B]">
                            Balance: <strong>{formatPkr(balance)}</strong>
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {canCollectPay && balance > 0 && ord.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayingOrderId(ord.id);
                                setPayForm((f) => ({
                                  ...f,
                                  amountPkr: String(balance / 100),
                                }));
                              }}
                              className="px-2.5 py-1 text-xs font-medium bg-[#6E1E2B] text-white rounded"
                            >
                              Collect Payment
                            </button>
                          )}
                          {ord.status !== 'completed' &&
                            ord.status !== 'cancelled' &&
                            canWritePos && (
                              <button
                                type="button"
                                onClick={() => transitionStatus(ord.id, 'completed')}
                                className="px-2.5 py-1 text-xs font-medium border border-[#D8CFC0] rounded hover:border-[#231F20]"
                              >
                                Complete Order
                              </button>
                            )}
                          {ord.payments.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => onOpenReceipt(p.receiptNumber)}
                              className="inline-flex items-center gap-1 text-[#6E1E2B] hover:underline"
                            >
                              <Receipt className="w-3 h-3" />
                              {p.receiptNumber}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
