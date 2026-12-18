import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Printer, UtensilsCrossed, X } from 'lucide-react';
import { apiFetch } from '../api.ts';
import { formatPkr } from '../../shared/types.ts';

export function ImageWithFallback({
  src,
  alt,
  className = '',
  fallbackTitle,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F3EDE3] text-[#6E1E2B]/70 border border-[#E5DDD0] p-6 text-center ${className}`}
      >
        <UtensilsCrossed className="w-7 h-7 mb-2 stroke-[1.5]" />
        <span className="font-serif text-base font-medium text-[#231F20]">
          {fallbackTitle || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

const STATUS_STYLE_MAP: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Pending', tone: 'text-amber-800 border-amber-300 bg-amber-50' },
  pending_review: { label: 'Pending Review', tone: 'text-amber-800 border-amber-300 bg-amber-50' },
  quoted: { label: 'Quoted', tone: 'text-sky-800 border-sky-300 bg-sky-50' },
  deposit_recorded: { label: 'Deposit Recorded', tone: 'text-indigo-800 border-indigo-300 bg-indigo-50' },
  confirmed: { label: 'Confirmed', tone: 'text-emerald-800 border-emerald-300 bg-emerald-50' },
  seated: { label: 'Seated', tone: 'text-emerald-800 border-emerald-300 bg-emerald-50' },
  preparing: { label: 'Preparing', tone: 'text-amber-800 border-amber-300 bg-amber-50' },
  ready: { label: 'Ready', tone: 'text-sky-800 border-sky-300 bg-sky-50' },
  served: { label: 'Served', tone: 'text-emerald-800 border-emerald-300 bg-emerald-50' },
  completed: { label: 'Completed', tone: 'text-neutral-700 border-neutral-300 bg-neutral-100' },
  rescheduled: { label: 'Rescheduled', tone: 'text-indigo-800 border-indigo-300 bg-indigo-50' },
  rejected: { label: 'Rejected', tone: 'text-rose-800 border-rose-300 bg-rose-50' },
  cancelled: { label: 'Cancelled', tone: 'text-rose-800 border-rose-300 bg-rose-50' },
  unpaid: { label: 'Unpaid', tone: 'text-amber-800 border-amber-300 bg-amber-50' },
  partially_paid: { label: 'Partial Payment', tone: 'text-sky-800 border-sky-300 bg-sky-50' },
  paid: { label: 'Paid', tone: 'text-emerald-800 border-emerald-300 bg-emerald-50' },
  refunded: { label: 'Refunded', tone: 'text-rose-800 border-rose-300 bg-rose-50' },
};

export function StatusLabel({ status }: { status: string }) {
  const info = STATUS_STYLE_MAP[status] ?? {
    label: status.replace(/_/g, ' '),
    tone: 'text-neutral-700 border-neutral-300 bg-neutral-100',
  };
  return (
    <span
      className={`inline-block px-2 py-0.5 text-xs font-medium border rounded whitespace-nowrap ${info.tone}`}
    >
      {info.label}
    </span>
  );
}

export function ErrorBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 p-3.5 rounded-md border border-rose-300 bg-rose-50 text-rose-900 text-sm"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-700" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-rose-700 hover:text-rose-900"
          aria-label="Dismiss error"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function SuccessBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div className="flex items-start justify-between gap-3 p-3.5 rounded-md border border-emerald-300 bg-emerald-50 text-emerald-900 text-sm">
      <div className="flex items-start gap-2.5">
        <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-emerald-700 hover:text-emerald-900"
          aria-label="Dismiss notice"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="border border-[#E5DDD0] bg-white rounded-md p-8 text-center">
      <h3 className="font-serif text-xl font-semibold text-[#231F20] mb-1.5">
        {title}
      </h3>
      <p className="text-sm text-[#5C5450] max-w-md mx-auto mb-4">{description}</p>
      {action}
    </div>
  );
}

export function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-11 bg-[#EFE8DC] rounded border border-[#E5DDD0]"
        />
      ))}
    </div>
  );
}

interface ReceiptDetails {
  receiptNumber: string;
  referenceCode: string;
  customerName: string;
  transactionType: string;
  amountPaisa: number;
  paymentMethod: string;
  externalReference: string | null;
  notes: string | null;
  createdAt: string;
  totalDuePaisa: number;
  totalPaidPaisa: number;
  outstandingBalancePaisa: number;
  lineItems: Array<{ label: string; qty: number; amountPaisa: number }>;
}

export function ReceiptModal({
  receiptNumber,
  onClose,
}: {
  receiptNumber: string | null;
  onClose: () => void;
}) {
  const [receipt, setReceipt] = useState<ReceiptDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!receiptNumber) {
      setReceipt(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<{ receipt: ReceiptDetails }>(
      `/api/finance/receipts/${encodeURIComponent(receiptNumber)}`,
      { requireAuth: true }
    )
      .then((res) => {
        if (active) setReceipt(res.receipt);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load receipt');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [receiptNumber]);

  if (!receiptNumber) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white border border-[#E5DDD0] rounded-md max-w-lg w-full p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E5DDD0] pb-3 mb-4 no-print">
          <h3 className="font-serif text-xl font-semibold text-[#231F20]">
            Official Transaction Receipt
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#6E1E2B] text-white rounded hover:bg-[#54141F]"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#5C5450] hover:text-[#231F20]"
              aria-label="Close receipt"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {loading && <LoadingRows rows={5} />}
        <ErrorBanner message={error} />

        {receipt && (
          <div className="space-y-4 text-sm">
            <div className="text-center border-b border-[#E5DDD0] pb-4">
              <div className="font-serif text-2xl font-semibold tracking-wide text-[#6E1E2B]">
                MÖVENPICK
              </div>
              <div className="text-xs text-[#5C5450] mt-0.5">
                Hospitality & Fine Dining · Official Receipt
              </div>
            </div>

            <div className="grid grid-cols-2 gap-y-2 text-xs">
              <div className="text-[#5C5450]">Receipt Number</div>
              <div className="text-right font-mono font-medium">
                {receipt.receiptNumber}
              </div>
              <div className="text-[#5C5450]">Booking / Order Ref</div>
              <div className="text-right font-mono">{receipt.referenceCode}</div>
              <div className="text-[#5C5450]">Guest / Client</div>
              <div className="text-right font-medium">{receipt.customerName}</div>
              <div className="text-[#5C5450]">Date & Time (PKT)</div>
              <div className="text-right tabular-nums">
                {new Date(receipt.createdAt).toLocaleString('en-PK', {
                  timeZone: 'Asia/Karachi',
                })}
              </div>
              <div className="text-[#5C5450]">Method & Type</div>
              <div className="text-right capitalize">
                {receipt.paymentMethod.replace(/_/g, ' ')} · {receipt.transactionType}
              </div>
              {receipt.externalReference && (
                <>
                  <div className="text-[#5C5450]">Reference Code</div>
                  <div className="text-right font-mono">{receipt.externalReference}</div>
                </>
              )}
            </div>

            {receipt.lineItems.length > 0 && (
              <div className="border-t border-[#E5DDD0] pt-3">
                <div className="text-xs font-semibold text-[#5C5450] mb-2">
                  Order Items
                </div>
                <div className="space-y-1 text-xs">
                  {receipt.lineItems.map((item, idx) => (
                    <div key={idx} className="flex justify-between">
                      <span>
                        {item.qty}x {item.label}
                      </span>
                      <span className="tabular-nums font-medium">
                        {formatPkr(item.amountPaisa)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-[#E5DDD0] pt-3 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#5C5450]">Total Billed / Quoted</span>
                <span className="tabular-nums">{formatPkr(receipt.totalDuePaisa)}</span>
              </div>
              <div className="flex justify-between text-sm font-semibold text-[#231F20]">
                <span>
                  {receipt.transactionType === 'refund'
                    ? 'Refund Issued'
                    : 'This Payment Amount'}
                </span>
                <span className="tabular-nums">{formatPkr(receipt.amountPaisa)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5C5450]">Cumulative Paid</span>
                <span className="tabular-nums">{formatPkr(receipt.totalPaidPaisa)}</span>
              </div>
              <div className="flex justify-between font-medium text-[#6E1E2B]">
                <span>Outstanding Balance</span>
                <span className="tabular-nums">
                  {formatPkr(receipt.outstandingBalancePaisa)}
                </span>
              </div>
            </div>

            {receipt.notes && (
              <div className="text-xs text-[#5C5450] border-t border-[#E5DDD0] pt-2">
                Note: {receipt.notes}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
