import type { HistoricalBudgetRow, UtilityBudgetBreakdown } from '../services/budgetApi';

function formatMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

const UTILITY_COLORS: Record<string, string> = {
  electricity: '#38bdf8',
  water: '#2dd4bf',
  gas: '#f59e0b',
};

export function BudgetAllocationChart({
  breakdown,
  currency,
}: {
  breakdown: UtilityBudgetBreakdown[];
  currency: string;
}) {
  const totalAllocated = breakdown.reduce((sum, item) => sum + item.allocatedBudget, 0);

  if (totalAllocated <= 0) {
    return (
      <div className="bo-chart-empty" role="status">
        No monthly utility budget allocations configured for this period.
      </div>
    );
  }

  return (
    <div className="bo-chart-card" aria-label="Utility budget allocation chart">
      <div className="bo-chart-head">
        <h4>Utility-Wise Budget Allocation</h4>
        <span>{formatMoney(totalAllocated, currency)}</span>
      </div>
      <div className="bo-stacked-bar" role="img" aria-label="Proportional budget allocation bar">
        {breakdown.map((item) => {
          const share = totalAllocated > 0 ? (item.allocatedBudget / totalAllocated) * 100 : 0;
          if (share <= 0) return null;
          return (
            <div
              key={item.utility}
              className="bo-stacked-seg"
              style={{
                width: `${share}%`,
                backgroundColor: UTILITY_COLORS[item.utility] ?? '#64748b',
              }}
              title={`${item.utility}: ${formatMoney(item.allocatedBudget, currency)} (${share.toFixed(1)}%)`}
            />
          );
        })}
      </div>
      <div className="bo-legend-grid">
        {breakdown.map((item) => {
          const share = totalAllocated > 0 ? (item.allocatedBudget / totalAllocated) * 100 : 0;
          return (
            <div key={item.utility} className="bo-legend-item">
              <span className="bo-legend-label">
                <i style={{ backgroundColor: UTILITY_COLORS[item.utility] ?? '#64748b' }} />
                {item.utility}
              </span>
              <strong>
                {formatMoney(item.allocatedBudget, currency)} ({share.toFixed(1)}%)
              </strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BudgetVsActualChart({
  breakdown,
  currency,
}: {
  breakdown: UtilityBudgetBreakdown[];
  currency: string;
}) {
  const maxVal = Math.max(
    1,
    ...breakdown.flatMap((u) => [u.allocatedBudget, u.actualSpent, u.projectedMonthEnd]),
  );

  return (
    <div className="bo-chart-card" aria-label="Budget versus actual spending chart">
      <div className="bo-chart-head">
        <h4>Budget vs. Actual Spending</h4>
        <span>Actual vs. Projected</span>
      </div>
      <div className="bo-compare-bars">
        {breakdown.map((item) => {
          const allocPct = Math.min(100, (item.allocatedBudget / maxVal) * 100);
          const actualPct = Math.min(100, (item.actualSpent / maxVal) * 100);
          const projPct = Math.min(100, (item.projectedMonthEnd / maxVal) * 100);
          return (
            <div key={item.utility} className="bo-compare-row">
              <div className="bo-compare-meta">
                <span className="bo-util-title">{item.utility}</span>
                <span>
                  {formatMoney(item.actualSpent, currency)} / {formatMoney(item.allocatedBudget, currency)}
                </span>
              </div>
              <div className="bo-bar-track">
                <div
                  className="bo-bar-budget"
                  style={{ width: `${allocPct}%` }}
                  title={`Budgeted: ${formatMoney(item.allocatedBudget, currency)}`}
                />
                <div
                  className={`bo-bar-actual ${item.actualSpent > item.allocatedBudget && item.allocatedBudget > 0 ? 'is-over' : ''}`}
                  style={{ width: `${actualPct}%` }}
                  title={`Actual spent: ${formatMoney(item.actualSpent, currency)}`}
                />
                <div
                  className="bo-bar-projected"
                  style={{ left: `${Math.min(98, projPct)}%` }}
                  title={`Projected month-end: ${formatMoney(item.projectedMonthEnd, currency)}`}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="bo-mini-legend">
        <span><i className="is-budget" /> Allocated</span>
        <span><i className="is-actual" /> Actual</span>
        <span><i className="is-proj" /> Projected marker</span>
      </div>
    </div>
  );
}

export function MonthlySavingsTrendChart({
  history,
  currency,
}: {
  history: HistoricalBudgetRow[];
  currency: string;
}) {
  if (history.length === 0) {
    return (
      <div className="bo-chart-empty" role="status">
        No monthly history available for savings trend.
      </div>
    );
  }

  const values = history.map((h) => h.monthOverMonthSavings ?? 0);
  const maxAbs = Math.max(10, ...values.map((v) => Math.abs(v)));
  const width = 460;
  const height = 160;
  const baselineY = height / 2;
  const stepX = width / Math.max(1, history.length);

  return (
    <div className="bo-chart-card" aria-label="Monthly savings trend chart">
      <div className="bo-chart-head">
        <h4>Monthly Savings Trend (MoM)</h4>
        <span>Positive = lower spend vs prior month</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="bo-savings-svg" role="img" aria-label="Monthly savings bar trend">
        <line x1={0} y1={baselineY} x2={width} y2={baselineY} stroke="#334155" strokeDasharray="3 3" />
        {history.map((row, idx) => {
          const val = row.monthOverMonthSavings;
          const barW = Math.min(34, stepX * 0.56);
          const x = idx * stepX + (stepX - barW) / 2;
          const barH = val === null ? 2 : Math.max(4, (Math.abs(val) / maxAbs) * (height * 0.38));
          const y = val !== null && val < 0 ? baselineY : baselineY - barH;
          const fill = val === null ? '#475569' : val >= 0 ? '#10b981' : '#f43f5e';
          return (
            <g key={row.month}>
              <rect x={x} y={y} width={barW} height={barH} rx={4} fill={fill}>
                <title>
                  {`${row.label}: ${val === null ? 'No prior comparison' : formatMoney(val, currency)}`}
                </title>
              </rect>
              <text x={x + barW / 2} y={height - 6} textAnchor="middle" fill="#94a3b8" fontSize="10">
                {row.month.slice(5)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
