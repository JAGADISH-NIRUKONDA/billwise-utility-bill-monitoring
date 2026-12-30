import {
  escapeCsvCell, type ChartPoint, type ChartSeries, type ComparisonItem,
  type PeakUsageItem, type Utility,
} from './analyticsApi';

export type UtilityBreakdownItem = {
  utility: Utility;
  unit: string;
  total: number;
  averageDaily: number;
  recordedDays: number;
  percentageChange: number | null;
  trend: 'increase' | 'decrease' | 'unchanged' | null;
};

export type HeatmapCell = {
  date: string;
  label: string;
  value: number | null;
  unit: string;
  level: 0 | 1 | 2 | 3 | 4;
};

export type EnergyRecommendation = {
  id: string;
  utility: Utility;
  title: string;
  detail: string;
  impact: 'high' | 'medium' | 'positive';
};

const qtyFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const utilityNames: Record<Utility, string> = { electricity: 'Electricity', water: 'Water', gas: 'Gas' };

export function computeUtilityBreakdown(
  series: ChartSeries[],
  comparisonItems: ComparisonItem[],
): UtilityBreakdownItem[] {
  const out: UtilityBreakdownItem[] = [];
  for (const s of series) {
    const recorded = s.points.filter((p): p is ChartPoint & { total: number } =>
      p.total !== null && Number.isFinite(p.total));
    if (!recorded.length) continue;

    const total = Number(recorded.reduce((sum, p) => sum + p.total, 0).toPrecision(15));
    const averageDaily = Number((total / recorded.length).toPrecision(15));
    const comp = comparisonItems.find(c => c.utility === s.utility && c.unit === s.unit);

    out.push({
      utility: s.utility,
      unit: s.unit,
      total,
      averageDaily,
      recordedDays: recorded.length,
      percentageChange: comp?.percentageChange ?? null,
      trend: comp?.trend ?? null,
    });
  }
  return out;
}

export function buildConsumptionHeatmap(series: ChartSeries | undefined): HeatmapCell[] {
  if (!series || !series.points.length) return [];
  const maxVal = series.points.reduce(
    (max, p) => (p.total !== null && p.total > max ? p.total : max),
    0,
  );

  return series.points.map(point => {
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (point.total !== null) {
      if (point.total === 0 || maxVal <= 0) level = 1;
      else {
        const ratio = point.total / maxVal;
        level = ratio >= 0.85 ? 4 : ratio >= 0.55 ? 3 : ratio >= 0.25 ? 2 : 1;
      }
    }
    return {
      date: point.key,
      label: point.tooltipLabel,
      value: point.total,
      unit: series.unit,
      level,
    };
  });
}

export function generateSavingRecommendations(input: {
  comparisonItems: ComparisonItem[];
  peakItems: PeakUsageItem[];
  breakdown: UtilityBreakdownItem[];
}): EnergyRecommendation[] {
  const recommendations: EnergyRecommendation[] = [];

  for (const item of input.comparisonItems) {
    if (item.percentageChange !== null && Number.isFinite(item.percentageChange)) {
      if (item.percentageChange >= 10) {
        const tip = item.utility === 'electricity'
          ? 'Shift heavy appliance cycles to off-peak hours and audit standby loads.'
          : item.utility === 'water'
            ? 'Inspect fixtures for slow leaks and optimize irrigation or wash cycles.'
            : 'Review thermostat schedules and heating/cooking efficiency.';
        recommendations.push({
          id: `increase:${item.utility}:${item.unit}`,
          utility: item.utility,
          title: `Reduce ${utilityNames[item.utility].toLowerCase()} spike (+${qtyFormat.format(item.percentageChange)}%)`,
          detail: `${utilityNames[item.utility]} usage rose vs the prior period. ${tip}`,
          impact: item.percentageChange >= 25 ? 'high' : 'medium',
        });
      } else if (item.percentageChange <= -5) {
        recommendations.push({
          id: `saving:${item.utility}:${item.unit}`,
          utility: item.utility,
          title: `Maintain ${utilityNames[item.utility].toLowerCase()} savings (${qtyFormat.format(item.percentageChange)}%)`,
          detail: `${utilityNames[item.utility]} consumption dropped by ${qtyFormat.format(Math.abs(item.percentageChange))}% vs the prior period.`,
          impact: 'positive',
        });
      }
    }
  }

  for (const peak of input.peakItems) {
    if (peak.percentageAboveAverage !== null && peak.percentageAboveAverage >= 40) {
      recommendations.push({
        id: `peak:${peak.utility}:${peak.peakDate}`,
        utility: peak.utility,
        title: `Smooth ${utilityNames[peak.utility].toLowerCase()} peak demand`,
        detail: `Peak on ${peak.peakDate} reached ${qtyFormat.format(peak.peakTotal)} ${peak.unit} (+${qtyFormat.format(peak.percentageAboveAverage)}% above daily average).`,
        impact: peak.percentageAboveAverage >= 75 ? 'high' : 'medium',
      });
    }
  }

  if (!recommendations.length && input.breakdown.length > 0) {
    const first = input.breakdown[0];
    recommendations.push({
      id: `baseline:${first.utility}:${first.unit}`,
      utility: first.utility,
      title: `Track ${utilityNames[first.utility].toLowerCase()} daily baseline`,
      detail: `Average daily ${utilityNames[first.utility].toLowerCase()} usage is ${qtyFormat.format(first.averageDaily)} ${first.unit} across ${first.recordedDays} recorded periods.`,
      impact: 'positive',
    });
  }

  return recommendations;
}

export function buildAnalyticsSummaryCsv(input: {
  startDate: string;
  endDate: string;
  breakdown: UtilityBreakdownItem[];
  peaks: PeakUsageItem[];
}): string {
  const header = ['Utility', 'Unit', 'Period Start', 'Period End', 'Period Total', 'Daily Average', 'MoM Change %', 'Peak Date', 'Peak Value']
    .map(escapeCsvCell)
    .join(',');

  const rows = input.breakdown.map(item => {
    const peak = input.peaks.find(p => p.utility === item.utility && p.unit === item.unit);
    return [
      utilityNames[item.utility],
      item.unit,
      input.startDate,
      input.endDate,
      item.total,
      item.averageDaily,
      item.percentageChange !== null ? `${item.percentageChange}%` : 'N/A',
      peak?.peakDate ?? 'N/A',
      peak ? peak.peakTotal : 'N/A',
    ].map(escapeCsvCell).join(',');
  });

  return [header, ...rows].join('\r\n');
}
