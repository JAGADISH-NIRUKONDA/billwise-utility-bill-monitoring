import type { MeterStatus } from '../services/smartMeterApi';

const STATUS_STYLES: Record<MeterStatus | 'archived', { label: string; className: string }> = {
  active: { label: 'Active', className: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/35' },
  inactive: { label: 'Inactive', className: 'bg-slate-500/15 text-slate-300 ring-slate-500/35' },
  faulty: { label: 'Faulty', className: 'bg-rose-500/15 text-rose-300 ring-rose-500/35' },
  maintenance: { label: 'Maintenance', className: 'bg-amber-500/15 text-amber-300 ring-amber-500/35' },
  archived: { label: 'Archived', className: 'bg-zinc-600/20 text-zinc-400 ring-zinc-600/40' },
};

export function MeterStatusBadge({
  status,
  isArchived = false,
}: {
  status: MeterStatus;
  isArchived?: boolean;
}) {
  const entry = isArchived ? STATUS_STYLES.archived : STATUS_STYLES[status] ?? STATUS_STYLES.inactive;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${entry.className}`}
    >
      {entry.label}
    </span>
  );
}
