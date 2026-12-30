import PaymentMethodIcon from './PaymentMethodIcon';
import PaymentStatusBadge from './PaymentStatusBadge';
import type { PaymentRecord, RelatedBill } from '../services/paymentApi';

export interface PaymentDetailsModalProps {
  payment: PaymentRecord | null;
  loading: boolean;
  error: string | null;
  methodLabel?: string;
  onClose: () => void;
}

function formatMoney(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function formatDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getBillObject(bill: PaymentRecord['billId']): RelatedBill | null {
  if (bill && typeof bill === 'object') return bill;
  return null;
}

export default function PaymentDetailsModal({
  payment,
  loading,
  error,
  methodLabel,
  onClose,
}: PaymentDetailsModalProps) {
  const bill = payment ? getBillObject(payment.billId) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-details-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-xl">
        <div className="flex items-center justify-between gap-4">
          <h2 id="payment-details-title" className="text-lg font-semibold text-slate-100">
            Payment Details
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2.5 py-1 text-sm text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            Close
          </button>
        </div>

        {loading ? (
          <p className="mt-4 text-sm text-slate-400">Loading details...</p>
        ) : error ? (
          <p className="mt-4 text-sm text-rose-400">{error}</p>
        ) : payment ? (
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Transaction ID</dt>
              <dd className="break-all font-mono text-slate-100">{payment.transactionId}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Amount</dt>
              <dd className="font-medium text-slate-100">
                {formatMoney(payment.amount, payment.currency)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Payment Method</dt>
              <dd className="text-slate-100">
                <PaymentMethodIcon
                  method={payment.paymentMethod}
                  label={methodLabel ?? payment.paymentMethod}
                />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Date</dt>
              <dd className="text-slate-100">{formatDate(payment.paymentDate)}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Status</dt>
              <dd>
                <PaymentStatusBadge status={payment.status} />
              </dd>
            </div>
            {bill?.utilityType && (
              <div className="flex items-center justify-between gap-4">
                <dt className="text-slate-400">Utility</dt>
                <dd className="capitalize text-slate-100">{bill.utilityType}</dd>
              </div>
            )}
            {payment.notes && (
              <div>
                <dt className="text-slate-400">Notes</dt>
                <dd className="mt-1 text-slate-200">{payment.notes}</dd>
              </div>
            )}
          </dl>
        ) : null}

        <div className="mt-6 flex justify-end border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
