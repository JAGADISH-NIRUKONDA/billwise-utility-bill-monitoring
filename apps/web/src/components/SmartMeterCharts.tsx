import type { MeterSummaryMetrics } from '../services/smartMeterApi';

const UTILITY_COLORS: Record<string, string> = {
  electricity: '#38bdf8',
  water: '#2dd4bf',
  gas: '#f59e0b',
};

export function SmartMeterConsumptionChart({
  meters,
}: {
  meters: MeterSummaryMetrics['meters'];
}) {
  if (meters.length === 0) {
    return (
      <div className="sm-chart-empty" role="status">
        No smart meter consumption readings recorded for the selected filters.
      </div>
    );
  }

  const maxVal = Math.max(1, ...meters.map((m) => m.totalConsumption));
  const width = 480;
  const height = 165;
  const stepX = width / Math.max(1, meters.length);

  return (
    <div className="sm-section-card" aria-label="Meter-wise consumption chart">
      <div className="sm-card-head">
        <h4>Meter-Wise Consumption Summary</h4>
        <span>Calculated from validated reading deltas</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="sm-svg" role="img" aria-label="Meter consumption bar chart">
        {meters.map((m, idx) => {
          const barW = Math.min(44, stepX * 0.56);
          const x = idx * stepX + (stepX - barW) / 2;
          const barH = Math.max(6, (m.totalConsumption / maxVal) * (height - 38));
          const y = height - 24 - barH;
          const fill = UTILITY_COLORS[m.utility] ?? '#64748b';
          const tip = `${m.name} (${m.internalMeterId}): ${m.totalConsumption} ${m.unit}`;
          return (
            <g key={m.meterId}>
              <rect x={x} y={y} width={barW} height={barH} rx={5} fill={fill}>
                <title>{tip}</title>
              </rect>
              <text x={x + barW / 2} y={height - 6} textAnchor="middle" fill="#94a3b8" fontSize="10">
                {m.name.slice(0, 12)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
