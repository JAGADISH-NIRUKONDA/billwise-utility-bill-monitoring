import type {
  CarbonTrendPoint,
  MonthlyEnvironmentalImpact,
  UtilityImpactItem,
} from '../services/carbonApi';

const UTILITY_COLORS: Record<string, string> = {
  electricity: '#38bdf8',
  water: '#2dd4bf',
  gas: '#f59e0b',
};

export function CarbonTrendChart({ points }: { points: CarbonTrendPoint[] }) {
  const valid = points.filter((p) => p.estimatedKgCo2e !== null);
  if (points.length === 0 || valid.length === 0) {
    return (
      <div className="cs-chart-empty" role="status">
        No calculated emission trend points in this window. Ensure consumption records and emission factors exist.
      </div>
    );
  }

  const maxVal = Math.max(1, ...valid.map((p) => p.estimatedKgCo2e ?? 0));
  const width = 460;
  const height = 165;
  const stepX = width / Math.max(1, points.length);

  return (
    <div className="cs-chart-card" aria-label="Carbon emission trend chart">
      <div className="cs-chart-head">
        <h4>Carbon Emission Trend (Estimated kg CO2e)</h4>
        <span>Max {maxVal.toFixed(1)} kg</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="cs-svg" role="img" aria-label="Carbon emission trend bars">
        {points.map((point, idx) => {
          const val = point.estimatedKgCo2e;
          const barW = Math.min(30, stepX * 0.62);
          const x = idx * stepX + (stepX - barW) / 2;
          const barH = val === null ? 3 : Math.max(6, (val / maxVal) * (height - 34));
          const y = height - 22 - barH;
          const fill = val === null ? '#475569' : '#10b981';
          const tip = val === null
            ? `${point.label}: Unavailable`
            : `${point.label}: ${val} kg CO2e (estimated)`;
          return (
            <g key={point.key}>
              <rect x={x} y={y} width={barW} height={barH} rx={4} fill={fill}>
                <title>{tip}</title>
              </rect>
              {points.length <= 14 && (
                <text x={x + barW / 2} y={height - 6} textAnchor="middle" fill="#94a3b8" fontSize="10">
                  {point.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function CarbonUtilityBreakdownChart({ items }: { items: UtilityImpactItem[] }) {
  const maxKg = Math.max(
    1,
    ...items.map((i) => i.estimatedKgCo2e ?? 0),
  );

  return (
    <div className="cs-chart-card" aria-label="Utility-wise carbon emission breakdown chart">
      <div className="cs-chart-head">
        <h4>Utility-Wise Emission Breakdown</h4>
        <span>Estimated kg CO2e</span>
      </div>
      <div className="cs-bars-list">
        {items.map((item) => {
          const pct = item.estimatedKgCo2e !== null ? Math.min(100, (item.estimatedKgCo2e / maxKg) * 100) : 0;
          return (
            <div key={item.utility} className="cs-bar-row">
              <div className="cs-bar-meta">
                <span className="cs-cap">{item.utility}</span>
                <span>
                  {item.estimatedKgCo2e !== null
                    ? `${item.estimatedKgCo2e} kg (${item.sharePercentage ?? 0}%)`
                    : 'Unavailable (no factor)'}
                </span>
              </div>
              <div className="cs-track">
                <div
                  className="cs-fill"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: UTILITY_COLORS[item.utility] ?? '#64748b',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MonthlyCarbonComparisonChart({ months }: { months: MonthlyEnvironmentalImpact[] }) {
  const available = months.filter((m) => m.totalKgCo2e !== null);
  if (available.length === 0) {
    return (
      <div className="cs-chart-empty" role="status">
        Monthly emission comparison unavailable until factor-backed consumption records exist.
      </div>
    );
  }

  const maxKg = Math.max(1, ...available.map((m) => m.totalKgCo2e ?? 0));

  return (
    <div className="cs-chart-card" aria-label="Monthly emission comparison chart">
      <div className="cs-chart-head">
        <h4>Monthly Emission Comparison</h4>
        <span>Last 6 months (estimated)</span>
      </div>
      <div className="cs-bars-list">
        {months.map((m) => {
          const pct = m.totalKgCo2e !== null ? Math.min(100, (m.totalKgCo2e / maxKg) * 100) : 0;
          return (
            <div key={m.month} className="cs-bar-row">
              <div className="cs-bar-meta">
                <span>{m.label}</span>
                <span>
                  {m.totalKgCo2e !== null ? `${m.totalKgCo2e} kg` : 'Unavailable'}
                  {m.reductionPercentage !== null
                    ? ` (${m.reductionPercentage > 0 ? '-' : '+'}${Math.abs(m.reductionPercentage)}%)`
                    : ''}
                </span>
              </div>
              <div className="cs-track">
                <div
                  className="cs-fill"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: m.totalKgCo2e !== null ? '#2dd4bf' : '#475569',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
