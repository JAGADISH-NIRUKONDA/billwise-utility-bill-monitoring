export const utilities = ['electricity', 'water', 'gas'] as const;
export type Utility = typeof utilities[number];
export type Filter = Utility | 'all';
type Change = { percentageChange: number | null; trend: 'increase' | 'decrease' | 'unchanged' | null };
export type Metric = Change & { unit: string; total: number | null; average: number | null };
type GasUsage = Change & { currentMonth: number | null; averageDaily: number | null };
export type Reading = {
  _id: string; utility: Utility; periodStart: string; periodEnd: string;
  quantity: number | string | { $numberDecimal: string }; unit: string; notes?: string;
};
export type RecordsPage = { data: Reading[]; pagination: { totalRecords: number; totalPages: number } };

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

export function loadRecords(base: string, filter: Filter, search: string, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ sort: 'newest', limit: '6', page: String(page) });
  if (filter !== 'all') params.set('utility', filter);
  if (search.trim()) params.set('search', search.trim());
  return request<RecordsPage>(base, '?' + params, signal);
}
