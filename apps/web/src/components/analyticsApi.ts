export const utilities = ['electricity', 'water', 'gas'] as const;
export type Utility = typeof utilities[number];
export type Filter = Utility | 'all';
export const intervals = ['daily', 'weekly', 'monthly'] as const;
export type ChartInterval = typeof intervals[number];
export type ChartPoint = {
  key: string; label: string; tooltipLabel: string;
  total: number | null; percentageChange: number | null;
};
export type ChartSeries = { utility: Utility; unit: string; points: ChartPoint[] };
export type AnalyticsChart = {
  interval: ChartInterval; startDate: string; endDate: string; series: ChartSeries[];
};
type Change = { percentageChange: number | null; trend: 'increase' | 'decrease' | 'unchanged' | null };
export type Metric = Change & { unit: string; total: number | null; average: number | null };
type GasUsage = Change & { currentMonth: number | null; averageDaily: number | null };
export type Reading = {
  _id: string; utility: Utility; periodStart: string; periodEnd: string;
  quantity: number | string | { $numberDecimal: string }; unit: string; notes?: string;
};
export type RecordsPage = { data: Reading[]; pagination: { totalRecords: number; totalPages: number } };

const shortDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fullDay = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const fullMonth = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const utcDate = (value: string) => new Date(value.length === 7 ? value + '-01T00:00:00Z' : value + 'T00:00:00Z');

async function request<T>(base: string, path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(base.replace(/\/$/, '') + '/api/consumption' + path, {
    credentials: 'include', signal, cache: 'no-store',
  });
  if (response.status === 401) throw new Error('An authenticated BillWise session is required to view consumption.');
  if (!response.ok) throw new Error('Consumption data is unavailable. Please try again.');
  return response.json();
}

export async function loadSummary(base: string, utility: Utility, signal: AbortSignal): Promise<Metric[]> {
  const path = '/' + utility + '/summary';
  if (utility === 'gas') {
    const { data } = await request<{ data: { byUnit: Record<string, GasUsage> } }>(base, path, signal);
    return Object.entries(data.byUnit).map(([unit, usage]) => ({
      unit, total: usage.currentMonth, average: usage.averageDaily,
      percentageChange: usage.percentageChange, trend: usage.trend,
    }));
  }
  const { data } = await request<{ data: Change & {
    currentMonthKWh: number | null; averageDailyKWh: number | null;
    currentMonthLitres: number | null; averageDailyLitres: number | null;
  } }>(base, path, signal);
  const water = utility === 'water';
  return [{
    unit: water ? 'L' : 'kWh',
    total: water ? data.currentMonthLitres : data.currentMonthKWh,
    average: water ? data.averageDailyLitres : data.averageDailyKWh,
    percentageChange: data.percentageChange, trend: data.trend,
  }];
}

type RawPoint = {
  date?: string; weekStart?: string; weekEnd?: string; month?: string;
  total: number | null; percentageChange?: number | null;
};

export async function loadAnalytics(
  base: string, interval: ChartInterval, utility: Utility, signal: AbortSignal,
): Promise<AnalyticsChart> {
  const { data } = await request<{
    data: {
      startDate: string; endDate: string;
      series: Array<{ utility: Utility; unit: string; points: RawPoint[] }>;
    };
  }>(base, `/analytics/${interval}?utility=${utility}`, signal);

  const series: ChartSeries[] = data.series.map(item => ({
    utility: item.utility,
    unit: item.unit,
    points: item.points.map(point => {
      if (interval === 'weekly' && point.weekStart && point.weekEnd) {
        return {
          key: point.weekStart,
          label: shortDay.format(utcDate(point.weekStart)),
          tooltipLabel: `${fullDay.format(utcDate(point.weekStart))} – ${fullDay.format(utcDate(point.weekEnd))}`,
          total: point.total,
          percentageChange: point.percentageChange ?? null,
        };
      }
      if (interval === 'monthly' && point.month) {
        const parsed = utcDate(point.month);
        return {
          key: point.month,
          label: shortMonth.format(parsed),
          tooltipLabel: fullMonth.format(parsed),
          total: point.total,
          percentageChange: point.percentageChange ?? null,
        };
      }
      const key = point.date ?? point.weekStart ?? point.month ?? '';
      const parsed = utcDate(key);
      return {
        key,
        label: shortDay.format(parsed),
        tooltipLabel: fullDay.format(parsed),
        total: point.total,
        percentageChange: point.percentageChange ?? null,
      };
    }),
  }));

  return { interval, startDate: data.startDate, endDate: data.endDate, series };
}

export function loadRecords(base: string, filter: Filter, search: string, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ sort: 'newest', limit: '6', page: String(page) });
  if (filter !== 'all') params.set('utility', filter);
  if (search.trim()) params.set('search', search.trim());
  return request<RecordsPage>(base, '?' + params, signal);
}
