import { apiFetch, authHeaders } from '../../services/api';

export const units = { electricity: ['kWh'], water: ['m³', 'L', 'kL'], gas: ['m³', 'kg', 'kWh'] };
export type Scope = { utility: keyof typeof units; unit: string; currency: string; month: string };
export type Page<T> = { items: T[]; total: number; page: number };
export type Plan = Omit<Scope, 'month'> & {
  planId: string; name: string; revision: number; effectiveFrom: string; expiresBefore?: string | null;
  fixed: string; taxPercent: string; slabs: { upTo: string | null; rate: string }[];
  timeOfUse?: { startHour: number; endHour: number; peakRate: string; offPeakRate: string };
};
export type Sources = {
  bills: { _id: string; title: string; amount: number; dueDate: string }[];
  meters: { _id: string; name: string }[];
  rates: { provider: string; ratePerUsageUnit: number }[];
};
export type Preference = { planId: string; alertLimit?: string | null };
export type Point = { month: string; total: string | null };
export type Row = Pick<Plan, 'planId' | 'name' | 'revision' | 'effectiveFrom'> & {
  current: boolean; unavailable: string | null; annual: string | null; schedule: Point[];
  charges: null | { fixed: string; variable: string; tax: string; total: string;
    breakdown: { label: string; rate: string; usage: string; charge: string }[] };
};
export type Report = Scope & {
  detail: string; quantity: string; source: string; rows: Row[]; cheapestId: string | null;
  savings: string | null; annualSavings: string | null; annualCheapestId: string | null;
  recommendation: string; pricingHistory: Point[];
  impact: { name: string; amount: string; remaining: string | null }[];
};
export type Snapshot = { _id: string; month: string; createdAt: string;
  report: Pick<Report, 'source' | 'quantity' | 'savings'> };

export function tariffApi(base: string) {
  return async function request<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
    const result = await apiFetch<{ data: T }>(base.replace(/\/$/, '') + '/api/tariffs' + path, {
      headers: authHeaders(), signal, body: JSON.stringify(body),
      method: !body ? 'GET' : path === '/preferences' ? 'PUT' : 'POST',
    });
    return result.data;
  };
}
export type RequestTariff = ReturnType<typeof tariffApi>;

export function filterRows(rows: Row[], term: string, filter: string, order: string) {
  const matches = rows.filter(row => row.name.toLowerCase().includes(term.trim().toLowerCase()) &&
    (filter === 'all' || (filter === 'eligible' && row.charges) || (filter === 'current' && row.current)
      || (filter === 'annual' && row.annual !== null)));
  const cost = (row: Row) => order === 'annual' ? row.annual : row.charges?.total;
  return matches.sort((a, b) => {
    if (order === 'name') return a.name.localeCompare(b.name);
    const left = cost(a), right = cost(b);
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    return Number(left) - Number(right);
  });
}

export function scenario(form: FormData) {
  const source = String(form.get('source'));
  if (source === 'manual') return { source, quantity: form.get('quantity') };
  if (source === 'bill') return { source, billId: form.get('billId') };
  if (source === 'meter') return { source, meterId: form.get('meterId') };
  if (source === 'intervals') {
    const intervals = String(form.get('hours')).trim().split(/\r?\n/).map(line => {
      const [start, usage, ...extra] = line.split(',').map(text => text.trim());
      if (!start || !usage || extra.length) throw new Error('Enter one UTC hour and quantity per line, separated by a comma.');
      return { start, usage };
    });
    return { source, intervals };
  }
  return { source };
}
