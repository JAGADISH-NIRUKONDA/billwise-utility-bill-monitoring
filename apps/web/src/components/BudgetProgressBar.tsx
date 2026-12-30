export interface BudgetProgressBarProps {
  allocatedAmount: number;
  spentAmount: number;
  currency?: string;
}

function formatMoney(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export default function BudgetProgressBar({
  allocatedAmount,
  spentAmount,
  currency = 'USD',
}: BudgetProgressBarProps) {
  const safeAllocated = Number.isFinite(allocatedAmount) && allocatedAmount > 0 ? allocatedAmount : 0;
  const safeSpent = Number.isFinite(spentAmount) && spentAmount > 0 ? spentAmount : 0;

  const rawPercentage = safeAllocated > 0 ? (safeSpent / safeAllocated) * 100 : 0;
  const displayPercentage = Math.round(rawPercentage * 100) / 100;
  const clampedWidth = Math.min(Math.max(rawPercentage, 0), 100);

  const isExceeded = safeAllocated > 0 && safeSpent > safeAllocated;
  const exceededAmount = isExceeded ? Math.round((safeSpent - safeAllocated) * 100) / 100 : 0;
  const remainingAmount = safeAllocated > safeSpent ? Math.round((safeAllocated - safeSpent) * 100) / 100 : 0;

  let barColor = 'bg-emerald-500';
  let labelColor = 'text-emerald-300';
  let statusText = 'On track';

  if (isExceeded || rawPercentage >= 100) {
    barColor = 'bg-rose-500';
    labelColor = 'text-rose-300';
    statusText = 'Exceeded';
  } else if (rawPercentage >= 90) {
    barColor = 'bg-orange-500';
    labelColor = 'text-orange-300';
    statusText = 'Nearly exhausted';
  } else if (rawPercentage >= 75) {
    barColor = 'bg-amber-400';
    labelColor = 'text-amber-300';
    statusText = 'Near limit';
  } else if (safeAllocated === 0) {
    barColor = 'bg-slate-600';
    labelColor = 'text-slate-400';
    statusText = 'No budget allocated';
  }

  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
        <span>
          {formatMoney(safeSpent, currency)} / {formatMoney(safeAllocated, currency)}
        </span>
        <span className={`font-medium ${labelColor}`}>
          {displayPercentage}% • {statusText}
        </span>
      </div>

      <div
        role="progressbar"
        aria-label="Budget utilization"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clampedWidth)}
        className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800"
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${clampedWidth}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
        {isExceeded ? (
          <span className="font-medium text-rose-400">
            Exceeded by {formatMoney(exceededAmount, currency)}
          </span>
        ) : (
          <span>Remaining: {formatMoney(remainingAmount, currency)}</span>
        )}
        <span>{displayPercentage}% used</span>
      </div>
    </div>
  );
}
