import type { PaymentStatus } from '../services/paymentApi';

export interface PaymentStatusBadgeProps {
  status: PaymentStatus;
}

const STATUS_STYLES: Readonly<Record<PaymentStatus, { label: string; className: string }>> = {
  successful: {
    label: 'Successful',
    className: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  },
  pending: {
    label: 'Pending',
    className: 'bg-amber-500/15 text-amber-300 ring-amber-500/30',
  },
  failed: {
    label: 'Failed',
    className: 'bg-rose-500/15 text-rose-300 ring-rose-500/30',
  },
  refunded: {
    label: 'Refunded',
    className: 'bg-slate-500/20 text-slate-300 ring-slate-500/30',
  },
};

export default function PaymentStatusBadge({ status }: PaymentStatusBadgeProps) {
  const config = STATUS_STYLES[status] ?? {
    label: status,
    className: 'bg-slate-500/20 text-slate-300 ring-slate-500/30',
  };

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${config.className}`}
    >
      {config.label}
    </span>
  );
}
