import React, { useEffect, useState } from 'react';
import { Receipt } from 'lucide-react';
import { apiFetch } from '../api.ts';
import {
  ErrorBanner,
  LoadingRows,
  StatusLabel,
  SuccessBanner,
} from '../components/UiPrimitives.tsx';
import {
  ALL_PERMISSIONS,
  formatPkr,
  pkrToPaisa,
  ROLE_LABELS,
  todayPktDate,
  type AuthenticatedEmployee,
  type StaffRole,
} from '../../shared/types.ts';

export function FinanceAndAdminPanel({
  employee,
  mode,
  onOpenReceipt,
}: {
  employee: AuthenticatedEmployee;
  mode: 'expenses' | 'payments' | 'employees' | 'settings';
  onOpenReceipt: (receiptNumber: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Expenses
  const [expensesList, setExpensesList] = useState<
    Array<{
      id: number;
      category: string;
      description: string;
      amountPaisa: number;
      expenseDate: string;
      vendor: string | null;
    }>
  >([]);
  const [expForm, setExpForm] = useState({
    category: 'utilities',
    description: '',
    amountPkr: '',
    expenseDate: todayPktDate(),
    vendor: '',
  });

  // Payments & Refunds
  const [paymentsList, setPaymentsList] = useState<
    Array<{
      id: number;
      receiptNumber: string;
      targetType: string;
      targetId: number;
      transactionType: string;
      amountPaisa: number;
      paymentMethod: string;
      externalReference: string | null;
      createdAt: string;
    }>
  >([]);
  const [refundForm, setRefundForm] = useState({
    targetType: 'pos_order',
    targetId: '',
    amountPkr: '',
    paymentMethod: 'cash',
    reason: '',
  });

  // Employees & Roles
  const [employeesList, setEmployeesList] = useState<
    Array<{
      id: number;
      email: string;
      fullName: string;
      phone: string | null;
      role: StaffRole;
      isActive: boolean;
    }>
  >([]);
  const [rolesList, setRolesList] = useState<
    Array<{ role: string; displayName: string; permissions: string[] }>
  >([]);
  const [empForm, setEmpForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    role: 'receptionist' as StaffRole,
    password: '',
  });

  // Settings & Audit
  const [settingsList, setSettingsList] = useState<
    Array<{
      id: number;
      key: string;
      label: string;
      category: string;
      valueJson: unknown;
      isConfigured: boolean;
      description: string;
    }>
  >([]);
  const [auditList, setAuditList] = useState<
    Array<{
      id: number;
      actorEmail: string | null;
      action: string;
      entityType: string;
      entityId: string | null;
      reason: string | null;
      createdAt: string;
    }>
  >([]);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [settingInput, setSettingInput] = useState('');

  const isOwner = employee.role === 'owner_admin';
  const canWriteSettings =
    isOwner || employee.permissions.includes('settings.write');
  const canWriteEmployees =
    isOwner || employee.permissions.includes('employees.write');
  const canRefund = isOwner || employee.permissions.includes('refunds.write');

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'expenses') {
        const res = await apiFetch<{ expenses: typeof expensesList }>(
          '/api/finance/expenses',
          { requireAuth: true }
        );
        setExpensesList(res.expenses);
      } else if (mode === 'payments') {
        const res = await apiFetch<{ payments: typeof paymentsList }>(
          '/api/finance/payments',
          { requireAuth: true }
        );
        setPaymentsList(res.payments);
      } else if (mode === 'employees') {
        const [eRes, rRes] = await Promise.all([
          apiFetch<{ employees: typeof employeesList }>('/api/admin/employees', {
            requireAuth: true,
          }),
          apiFetch<{ roles: typeof rolesList }>('/api/admin/roles', {
            requireAuth: true,
          }),
        ]);
        setEmployeesList(eRes.employees);
        setRolesList(rRes.roles);
      } else if (mode === 'settings') {
        const sRes = await apiFetch<{ settings: typeof settingsList }>(
          '/api/admin/settings',
          { requireAuth: true }
        );
        setSettingsList(sRes.settings);
        if (isOwner || employee.permissions.includes('audit.read')) {
          const aRes = await apiFetch<{ logs: typeof auditList }>(
            '/api/admin/audit-logs',
            { requireAuth: true }
          );
          setAuditList(aRes.logs);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [mode]);

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/finance/expenses', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          ...expForm,
          amountPaisa: pkrToPaisa(expForm.amountPkr),
        }),
      });
      setExpForm({
        category: 'utilities',
        description: '',
        amountPkr: '',
        expenseDate: todayPktDate(),
        vendor: '',
      });
      setSuccess('Operating expense recorded.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save expense.');
    }
  }

  async function submitRefund(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{
        refund: { receiptNumber: string };
        policyWarning: string | null;
      }>('/api/finance/refunds', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          targetType: refundForm.targetType,
          targetId: Number(refundForm.targetId),
          amountPaisa: pkrToPaisa(refundForm.amountPkr),
          paymentMethod: refundForm.paymentMethod,
          reason: refundForm.reason,
        }),
      });
      setRefundForm({
        targetType: 'pos_order',
        targetId: '',
        amountPkr: '',
        paymentMethod: 'cash',
        reason: '',
      });
      setSuccess(
        `Refund issued (${res.refund.receiptNumber}).${
          res.policyWarning ? ` ${res.policyWarning}` : ''
        }`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refund failed.');
    }
  }

  async function submitEmployee(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/admin/employees', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify(empForm),
      });
      setEmpForm({
        fullName: '',
        email: '',
        phone: '',
        role: 'receptionist',
        password: '',
      });
      setSuccess('Staff account created.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create employee.');
    }
  }

  async function toggleEmployeeActive(id: number, current: boolean) {
    setError(null);
    try {
      await apiFetch(`/api/admin/employees/${id}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ isActive: !current }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update employee.');
    }
  }

  async function toggleRolePermission(roleName: string, perm: string, current: string[]) {
    const next = current.includes(perm)
      ? current.filter((p) => p !== perm)
      : [...current, perm];
    try {
      await apiFetch(`/api/admin/roles/${roleName}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ permissions: next }),
      });
      setSuccess(`Updated permissions for ${roleName}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update permissions.');
    }
  }

  async function saveSetting(e: React.FormEvent) {
    e.preventDefault();
    if (!editingKey) return;
    setError(null);
    try {
      const parsed = JSON.parse(settingInput);
      await apiFetch(`/api/admin/settings/${editingKey}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ valueJson: parsed, isConfigured: true }),
      });
      setEditingKey(null);
      setSuccess(`Business setting "${editingKey}" updated.`);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Invalid JSON configuration format.'
      );
    }
  }

  async function handleSeedDemo() {
    setError(null);
    try {
      const res = await apiFetch<{ summary: string }>('/api/admin/seed-demo', {
        method: 'POST',
        requireAuth: true,
      });
      setSuccess(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo seed failed.');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-3xl font-semibold text-[#231F20]">
        {mode === 'expenses'
          ? 'Expenses Management'
          : mode === 'payments'
          ? 'Payments, Receipts & Refunds'
          : mode === 'employees'
          ? 'Employees & Access Permissions'
          : 'Business Settings, Policies & Audit Logs'}
      </h1>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <LoadingRows rows={6} />
      ) : mode === 'expenses' ? (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={submitExpense}
            className="lg:col-span-4 bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3 self-start"
          >
            <h2 className="font-serif text-xl font-semibold">Record Expense</h2>
            <select
              value={expForm.category}
              onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#D8CFC0] rounded bg-white"
            >
              <option value="utilities">Utilities</option>
              <option value="rent">Rent & Lease</option>
              <option value="payroll">Payroll</option>
              <option value="maintenance">Maintenance</option>
              <option value="marketing">Marketing</option>
              <option value="supplies">Supplies</option>
              <option value="other">Other</option>
            </select>
            <input
              type="text"
              required
              placeholder="Expense description"
              value={expForm.description}
              onChange={(e) =>
                setExpForm({ ...expForm, description: e.target.value })
              }
              className="w-full px-3 py-2 text-xs border border-[#D8CFC0] rounded"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                required
                min={1}
                placeholder="Amount (PKR)"
                value={expForm.amountPkr}
                onChange={(e) =>
                  setExpForm({ ...expForm, amountPkr: e.target.value })
                }
                className="px-3 py-2 text-xs border border-[#D8CFC0] rounded tabular-nums"
              />
              <input
                type="date"
                required
                value={expForm.expenseDate}
                onChange={(e) =>
                  setExpForm({ ...expForm, expenseDate: e.target.value })
                }
                className="px-3 py-2 text-xs border border-[#D8CFC0] rounded"
              />
            </div>
            <input
              type="text"
              placeholder="Vendor (Optional)"
              value={expForm.vendor}
              onChange={(e) => setExpForm({ ...expForm, vendor: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-[#D8CFC0] rounded"
            />
            <button
              type="submit"
              className="w-full py-2 text-xs font-medium bg-[#6E1E2B] text-white rounded"
            >
              Save Expense
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-[#E5DDD0] rounded-md overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#E5DDD0] text-left text-[#5C5450] bg-[#FAF7F2]">
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium">Description</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC]">
                {expensesList.map((ex) => (
                  <tr key={ex.id}>
                    <td className="py-3 px-4 tabular-nums">{ex.expenseDate}</td>
                    <td className="py-3 px-4 capitalize">{ex.category}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium">{ex.description}</div>
                      {ex.vendor && (
                        <div className="text-[#5C5450]">{ex.vendor}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold">
                      {formatPkr(ex.amountPaisa)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : mode === 'payments' ? (
        <div className="space-y-6">
          {canRefund && (
            <form
              onSubmit={submitRefund}
              className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3"
            >
              <h2 className="font-serif text-lg font-semibold">
                Issue Authorized Refund (Audited)
              </h2>
              <div className="grid sm:grid-cols-5 gap-2">
                <select
                  value={refundForm.targetType}
                  onChange={(e) =>
                    setRefundForm({ ...refundForm, targetType: e.target.value })
                  }
                  className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                >
                  <option value="pos_order">POS Order ID</option>
                  <option value="event_booking">Event Booking ID</option>
                </select>
                <input
                  type="number"
                  required
                  min={1}
                  placeholder="Target ID"
                  value={refundForm.targetId}
                  onChange={(e) =>
                    setRefundForm({ ...refundForm, targetId: e.target.value })
                  }
                  className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded tabular-nums"
                />
                <input
                  type="number"
                  required
                  min={1}
                  placeholder="Refund PKR"
                  value={refundForm.amountPkr}
                  onChange={(e) =>
                    setRefundForm({ ...refundForm, amountPkr: e.target.value })
                  }
                  className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded tabular-nums"
                />
                <select
                  value={refundForm.paymentMethod}
                  onChange={(e) =>
                    setRefundForm({ ...refundForm, paymentMethod: e.target.value })
                  }
                  className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded bg-white"
                >
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="card_terminal">Card Terminal</option>
                </select>
                <input
                  type="text"
                  required
                  placeholder="Audit Reason *"
                  value={refundForm.reason}
                  onChange={(e) =>
                    setRefundForm({ ...refundForm, reason: e.target.value })
                  }
                  className="px-2.5 py-1.5 text-xs border border-[#D8CFC0] rounded"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-[#6E1E2B] text-white rounded"
              >
                Record Refund
              </button>
            </form>
          )}

          <div className="bg-white border border-[#E5DDD0] rounded-md overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#E5DDD0] text-left text-[#5C5450] bg-[#FAF7F2]">
                  <th className="py-3 px-4 font-medium">Receipt #</th>
                  <th className="py-3 px-4 font-medium">Target</th>
                  <th className="py-3 px-4 font-medium">Type & Method</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium text-right">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC]">
                {paymentsList.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-mono font-semibold text-[#6E1E2B]">
                      {p.receiptNumber}
                    </td>
                    <td className="py-3 px-4">
                      {p.targetType.replace(/_/g, ' ')} #{p.targetId}
                    </td>
                    <td className="py-3 px-4 capitalize">
                      {p.transactionType} · {p.paymentMethod.replace(/_/g, ' ')}
                    </td>
                    <td
                      className={`py-3 px-4 text-right tabular-nums font-semibold ${
                        p.transactionType === 'refund'
                          ? 'text-rose-700'
                          : 'text-emerald-800'
                      }`}
                    >
                      {p.transactionType === 'refund' ? '-' : ''}
                      {formatPkr(p.amountPaisa)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenReceipt(p.receiptNumber)}
                        className="inline-flex items-center gap-1 text-[#6E1E2B] hover:underline"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        Receipt
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : mode === 'employees' ? (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-12 gap-6">
            {canWriteEmployees && (
              <form
                onSubmit={submitEmployee}
                className="lg:col-span-4 bg-white border border-[#E5DDD0] rounded-md p-5 space-y-3 self-start"
              >
                <h2 className="font-serif text-lg font-semibold">
                  Create Staff Account
                </h2>
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  value={empForm.fullName}
                  onChange={(e) =>
                    setEmpForm({ ...empForm, fullName: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-[#D8CFC0] rounded"
                />
                <input
                  type="email"
                  required
                  placeholder="Staff Email"
                  value={empForm.email}
                  onChange={(e) =>
                    setEmpForm({ ...empForm, email: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-[#D8CFC0] rounded"
                />
                <select
                  value={empForm.role}
                  onChange={(e) =>
                    setEmpForm({ ...empForm, role: e.target.value as StaffRole })
                  }
                  className="w-full px-3 py-2 text-xs border border-[#D8CFC0] rounded bg-white"
                >
                  {(Object.keys(ROLE_LABELS) as StaffRole[]).map((rk) => (
                    <option key={rk} value={rk}>
                      {ROLE_LABELS[rk]}
                    </option>
                  ))}
                </select>
                <input
                  type="password"
                  minLength={8}
                  placeholder="Password (min 8 chars, optional if Google SSO)"
                  value={empForm.password}
                  onChange={(e) =>
                    setEmpForm({ ...empForm, password: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-[#D8CFC0] rounded"
                />
                <button
                  type="submit"
                  className="w-full py-2 text-xs font-medium bg-[#6E1E2B] text-white rounded"
                >
                  Create Employee
                </button>
              </form>
            )}

            <div
              className={`${
                canWriteEmployees ? 'lg:col-span-8' : 'lg:col-span-12'
              } bg-white border border-[#E5DDD0] rounded-md overflow-x-auto`}
            >
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#E5DDD0] text-left text-[#5C5450] bg-[#FAF7F2]">
                    <th className="py-3 px-4 font-medium">Employee</th>
                    <th className="py-3 px-4 font-medium">Role</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    {canWriteEmployees && (
                      <th className="py-3 px-4 font-medium text-right">Action</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8DC]">
                  {employeesList.map((emp) => (
                    <tr key={emp.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium">{emp.fullName}</div>
                        <div className="text-[#5C5450]">{emp.email}</div>
                      </td>
                      <td className="py-3 px-4">{ROLE_LABELS[emp.role]}</td>
                      <td className="py-3 px-4">
                        <StatusLabel status={emp.isActive ? 'confirmed' : 'cancelled'} />
                      </td>
                      {canWriteEmployees && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              toggleEmployeeActive(emp.id, emp.isActive)
                            }
                            className="px-2.5 py-1 border border-[#D8CFC0] rounded"
                          >
                            {emp.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {isOwner && (
            <div className="bg-white border border-[#E5DDD0] rounded-md p-5 space-y-4">
              <h2 className="font-serif text-xl font-semibold">
                Role Permissions Matrix (Server-Enforced)
              </h2>
              <div className="space-y-4">
                {rolesList
                  .filter((r) => r.role !== 'owner_admin')
                  .map((r) => (
                    <div
                      key={r.role}
                      className="pb-4 border-b border-[#EFE8DC] last:border-b-0"
                    >
                      <div className="font-medium text-sm mb-2">
                        {r.displayName}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {ALL_PERMISSIONS.map((perm) => (
                          <label
                            key={perm}
                            className="inline-flex items-center gap-1.5 text-[11px] border border-[#E5DDD0] px-2 py-1 rounded bg-[#FAF7F2]"
                          >
                            <input
                              type="checkbox"
                              checked={r.permissions.includes(perm)}
                              onChange={() =>
                                toggleRolePermission(r.role, perm, r.permissions)
                              }
                            />
                            {perm}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* SETTINGS & AUDIT LOGS */
        <div className="space-y-6">
          {canWriteSettings && (
            <div className="bg-white border border-[#E5DDD0] rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-serif text-lg font-semibold">
                  Isolated Demonstration Culinary Catalog
                </h2>
                <p className="text-xs text-[#5C5450]">
                  Loads sample dining zones, tables, menu dishes, suppliers, and base
                  inventory items (kept separate from migrations; never invents recipes
                  or policies).
                </p>
              </div>
              <button
                type="button"
                onClick={handleSeedDemo}
                className="px-4 py-2 text-xs font-medium bg-[#231F20] text-white rounded hover:bg-black"
              >
                Load Sample Catalog
              </button>
            </div>
          )}

          {editingKey && (
            <form
              onSubmit={saveSetting}
              className="bg-white border border-[#6E1E2B] rounded-md p-5 space-y-3"
            >
              <h3 className="font-serif text-lg font-semibold">
                Configure Policy: {editingKey}
              </h3>
              <p className="text-xs text-[#5C5450]">
                Enter valid JSON (e.g., <code>{`{"rateBps": 1600}`}</code> for 16% tax,{' '}
                <code>{`{"openTime": "12:00", "closeTime": "23:30"}`}</code> for hours,{' '}
                <code>{`{"minutes": 120}`}</code> for duration,{' '}
                <code>{`{"basis": "base_plus_addons"}`}</code> for discount basis,{' '}
                <code>{`{"maxGuests": 12}`}</code> for online party size).
              </p>
              <textarea
                rows={4}
                required
                value={settingInput}
                onChange={(e) => setSettingInput(e.target.value)}
                className="w-full p-2.5 text-xs font-mono border border-[#D8CFC0] rounded"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-medium bg-[#6E1E2B] text-white rounded"
                >
                  Save Setting
                </button>
                <button
                  type="button"
                  onClick={() => setEditingKey(null)}
                  className="px-4 py-1.5 text-xs border border-[#D8CFC0] rounded"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#E5DDD0] rounded-md divide-y divide-[#EFE8DC]">
            {settingsList.map((s) => (
              <div
                key={s.key}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 max-w-2xl">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm">{s.label}</span>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 border rounded ${
                        s.isConfigured
                          ? 'text-emerald-800 border-emerald-300 bg-emerald-50'
                          : 'text-amber-800 border-amber-300 bg-amber-50'
                      }`}
                    >
                      {s.isConfigured ? 'Configured' : 'Unconfigured Policy'}
                    </span>
                  </div>
                  <p className="text-xs text-[#5C5450]">{s.description}</p>
                  {s.valueJson !== null && (
                    <pre className="text-[11px] font-mono bg-[#FAF7F2] px-2.5 py-1.5 rounded border border-[#E5DDD0] overflow-x-auto">
                      {JSON.stringify(s.valueJson)}
                    </pre>
                  )}
                </div>
                {canWriteSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingKey(s.key);
                      setSettingInput(
                        s.valueJson !== null
                          ? JSON.stringify(s.valueJson, null, 2)
                          : '{}'
                      );
                    }}
                    className="px-3 py-1.5 text-xs font-medium border border-[#D8CFC0] rounded hover:border-[#6E1E2B] shrink-0 self-start"
                  >
                    Configure
                  </button>
                )}
              </div>
            ))}
          </div>

          {auditList.length > 0 && (
            <div className="bg-white border border-[#E5DDD0] rounded-md p-5 overflow-x-auto">
              <h2 className="font-serif text-xl font-semibold mb-3">
                Security & Financial Audit Trail
              </h2>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#E5DDD0] text-left text-[#5C5450]">
                    <th className="py-2 font-medium">Timestamp</th>
                    <th className="py-2 font-medium">Actor</th>
                    <th className="py-2 font-medium">Action</th>
                    <th className="py-2 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8DC]">
                  {auditList.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 tabular-nums">
                        {new Date(a.createdAt).toLocaleString('en-PK', {
                          timeZone: 'Asia/Karachi',
                        })}
                      </td>
                      <td className="py-2">{a.actorEmail || 'System'}</td>
                      <td className="py-2 font-mono">{a.action}</td>
                      <td className="py-2 text-[#5C5450]">{a.reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
