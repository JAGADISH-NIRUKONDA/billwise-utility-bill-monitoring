import type { BudgetRecord, BudgetUtilizationData } from '../services/budgetApi';

export interface BudgetDetailsModalProps {
  budget: BudgetRecord;
  utilization?: BudgetUtilizationData;
  onClose: () => void;
}

function formatMoney(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function formatDate(isoDate?: string): string {
  if (!isoDate) return '—';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toISOString().split('T')[0];
}

export default function BudgetDetailsModal({
  budget,
  utilization,
  onClose,
}: BudgetDetailsModalProps) {
  const spent = utilization?.totalSpent ?? 0;
  const remaining = utilization?.remainingBudget ?? budget.amount - spent;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="budget-details-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
    >
      <div className="w-full max-w-lg space-y-5 rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="budget-details-title" className="text-lg font-semibold text-slate-100">
              {budget.name}
            </h2>
            {budget.description && (
              <p className="mt-1 text-xs text-slate-400">{budget.description}</p>
            )}
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
              budget.isActive
                ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'
                : 'bg-slate-600/20 text-slate-300 ring-slate-500/30'
            }`}
          >
            {budget.isActive ? 'Active' : 'Inactive'}
          </span>
        </div>

        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
            <dt className="text-xs text-slate-400">Allocated Amount</dt>
            <dd className="mt-1 font-semibold text-slate-100">
              {formatMoney(budget.amount, budget.currency)}
            </dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
            <dt className="text-xs text-slate-400">Spent Amount</dt>
            <dd className="mt-1 font-semibold text-amber-300">
              {formatMoney(spent, budget.currency)}
            </dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
            <dt className="text-xs text-slate-400">Remaining Amount</dt>
            <dd
              className={`mt-1 font-semibold ${
                remaining < 0 ? 'text-rose-400' : 'text-emerald-300'
              }`}
            >
              {formatMoney(remaining, budget.currency)}
            </dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
            <dt className="text-xs text-slate-400">Budget Period</dt>
            <dd className="mt-1 font-medium capitalize text-slate-100">
              {budget.period}
              <span className="mt-0.5 block text-xs font-normal text-slate-400">
                {formatDate(budget.startDate)} → {formatDate(budget.endDate)}
              </span>
            </dd>
          </div>
        </dl>

        {budget.allocations.length > 0 && (
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Utility-wise Allocations
            </h3>
            <ul className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-slate-950/70 text-sm">
              {budget.allocations.map((item) => (
                <li
                  key={item.utilityType}
                  className="flex items-center justify-between px-3 py-2 text-slate-200"
                >
                  <span className="capitalize">{item.utilityType}</span>
                  <span className="font-medium">
                    {formatMoney(item.allocatedAmount, budget.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex justify-end pt-2">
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
