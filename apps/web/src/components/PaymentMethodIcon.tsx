import type { PaymentMethodValue } from '../services/paymentApi';

export interface PaymentMethodIconProps {
  method: PaymentMethodValue;
  label?: string;
}

const DEFAULT_LABELS: Readonly<Record<PaymentMethodValue, string>> = {
  card: 'Card',
  bank_transfer: 'Bank Transfer',
  upi: 'UPI',
  cash: 'Cash',
  wallet: 'Wallet',
  other: 'Other',
};

export default function PaymentMethodIcon({ method, label }: PaymentMethodIconProps) {
  const displayLabel = label ?? DEFAULT_LABELS[method] ?? method;

  return (
    <span className="inline-flex items-center gap-1.5" title={displayLabel}>
      {method === 'card' && (
        <svg
          className="h-4 w-4 shrink-0 text-sky-400"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <path d="M2 10h20" />
        </svg>
      )}
      {method === 'upi' && (
        <svg
          className="h-4 w-4 shrink-0 text-emerald-400"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="7" y="2" width="10" height="20" rx="2" />
          <path d="M12 18h.01" />
        </svg>
      )}
      {method === 'bank_transfer' && (
        <svg
          className="h-4 w-4 shrink-0 text-indigo-400"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 10h18" />
          <path d="M5 10v8" />
          <path d="M9 10v8" />
          <path d="M15 10v8" />
          <path d="M19 10v8" />
          <path d="M2 18h20" />
          <path d="M12 3l10 5H2l10-5z" />
        </svg>
      )}
      {method === 'cash' && (
        <svg
          className="h-4 w-4 shrink-0 text-amber-400"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="2" y="6" width="20" height="12" rx="2" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
      )}
      {method === 'wallet' && (
        <svg
          className="h-4 w-4 shrink-0 text-purple-400"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3" />
          <path d="M16 12h5" />
        </svg>
      )}
      {method === 'other' && (
        <svg
          className="h-4 w-4 shrink-0 text-slate-400"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8h.01" />
          <path d="M12 12v4" />
        </svg>
      )}
      <span>{displayLabel}</span>
    </span>
  );
}
