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
export type ComparisonPeriod = { period: 'current' | 'baseline'; startDate: string; endDate: string; days: number };
export type ComparisonTrend = 'increase' | 'decrease' | 'unchanged';
export type ComparisonItem = {
  utility: Utility;
  unit: string;
  currentTotal: number | null;
  previousTotal: number | null;
  absoluteDifference: number | null;
  percentageChange: number | null;
  trend: ComparisonTrend | null;
};
export type ComparisonData = { periods: ComparisonPeriod[]; items: ComparisonItem[] };
export type AlertCategory = 'UPCOMING_BILL' | 'OVERDUE_BILL' | 'HIGH_CONSUMPTION' | 'USAGE_ANOMALY' | 'GENERAL';
export type AlertSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type AlertPrioritySource = 'AUTO' | 'MANUAL' | 'ESCALATION';
export type AlertPriorityChange = {
  fromPriority?: AlertSeverity | null;
  toPriority: AlertSeverity;
  reason: string;
  source: AlertPrioritySource;
  changedAt: string;
};
export type AlertEscalationEvent = AlertPriorityChange & {
  alertId: string;
  title: string;
};
export type AlertPrioritySummary = {
  total: number;
  unread: number;
  byPriority: Record<AlertSeverity, number>;
};
export type AlertPriorityFilter = AlertSeverity | 'ALL';
export type AlertSortMode = 'newest' | 'priority-desc' | 'priority-asc';
export type SmartAlert = {
  id: string;
  title: string;
  description: string;
  category: AlertCategory;
  severity: AlertSeverity;
  timestamp: string;
  isRead?: boolean;
  canUpdatePriority?: boolean;
  priorityHistory?: AlertPriorityChange[];
};
export type AlertsData = {
  alerts: SmartAlert[];
  unreadCount: number | null;
  summary?: AlertPrioritySummary;
  history?: AlertEscalationEvent[];
};
export type NotificationPreferences = {
  upcomingBills: boolean;
  overdueBills: boolean;
  abnormalConsumption: boolean;
  monthlySummary: boolean;
};
export const defaultNotificationPreferences: NotificationPreferences = {
  upcomingBills: true,
  overdueBills: true,
  abnormalConsumption: true,
  monthlySummary: true,
};
type Change = { percentageChange: number | null; trend: 'increase' | 'decrease' | 'unchanged' | null };
export type Metric = Change & { unit: string; total: number | null; average: number | null };
type GasUsage = Change & { currentMonth: number | null; averageDaily: number | null };
export type Reading = {
  _id: string; utility: Utility; periodStart: string; periodEnd: string;
  quantity: number | string | { $numberDecimal: string }; unit: string; notes?: string;
};
export type RecordsPage = { data: Reading[]; pagination: { totalRecords: number; totalPages: number } };
export type UtilityHistoryRecord = Reading & { displayQuantity: number; displayUnit: string };
export type UtilityHistoryData = {
  utility: Utility;
  unit: string;
  records: UtilityHistoryRecord[];
  total: number;
  totalKWh: number;
  totalsByUnit?: Array<{ unit: string; total: number }>;
  totalRecords: number;
  startDate: string;
  endDate: string;
};
export type ElectricityHistoryData = UtilityHistoryData;
export type CsvImportResult = {
  fileName: string;
  imported: number;
  failed: number;
  skipped: number;
  errors: string[];
};
export type PeakUsageItem = {
  utility: Utility;
  unit: string;
  peakDate: string;
  peakTotal: number;
  averageDaily: number;
  difference: number;
  percentageAboveAverage: number | null;
};
export type PeakUsageData = {
  startDate: string;
  endDate: string;
  items: PeakUsageItem[];
};
export type ConsumptionGoalsMap = Partial<Record<Utility, number>>;
export type AnomalyRecord = {
  id: string;
  utility: Utility;
  unit: string;
  date: string;
  actualUsage: number;
  expectedUsage: number | null;
  percentageDeviation: number;
  severity: AlertSeverity;
  reason: 'spike' | 'drop';
};
export type AnomalyHistoryData = {
  startDate: string;
  endDate: string;
  records: AnomalyRecord[];
};

const shortDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fullDay = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const fullMonth = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const utcDate = (value: string) => new Date(value.length === 7 ? value + '-01T00:00:00Z' : value + 'T00:00:00Z');

async function fetchJson<T>(base: string, fullPath: string, signal: AbortSignal, allowNotFound = false): Promise<T | null> {
  const response = await fetch(base.replace(/\/$/, '') + fullPath, {
    credentials: 'include', signal, cache: 'no-store',
  });
  if (response.status === 401) throw new Error('An authenticated BillWise session is required to view consumption.');
  if (allowNotFound && response.status === 404) return null;
  if (!response.ok) throw new Error('Consumption data is unavailable. Please try again.');
  return response.json();
}

async function request<T>(base: string, path: string, signal: AbortSignal): Promise<T> {
  return (await fetchJson<T>(base, '/api/consumption' + path, signal)) as T;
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
  base: string, interval: ChartInterval, utility: Filter, signal: AbortSignal,
  startDate = '', endDate = '',
): Promise<AnalyticsChart> {
  const params = new URLSearchParams();
  if (utility !== 'all') params.set('utility', utility);
  if (interval !== 'monthly') {
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
  }
  const query = params.toString();
  const { data } = await request<{
    data: {
      startDate: string; endDate: string;
      series: Array<{ utility: Utility; unit: string; points: RawPoint[] }>;
    };
  }>(base, `/analytics/${interval}${query ? '?' + query : ''}`, signal);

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

type RawComparisonSeries = {
  utility: Utility;
  unit: string;
  points: Array<{ period: 'current' | 'baseline'; total: number | null }>;
  absoluteDifference: number | null;
  percentageChange: number | null;
  trend: 'increased' | 'decreased' | 'unchanged' | null;
};

export async function loadComparison(base: string, signal: AbortSignal): Promise<ComparisonData> {
  const { data } = await request<{ data: { periods: ComparisonPeriod[]; series: RawComparisonSeries[] } }>(
    base, '/analytics/compare', signal,
  );
  const items: ComparisonItem[] = data.series.map(item => {
    const current = item.points.find(p => p.period === 'current');
    const previous = item.points.find(p => p.period === 'baseline');
    const trend: ComparisonTrend | null = item.trend === 'increased'
      ? 'increase'
      : item.trend === 'decreased'
        ? 'decrease'
        : item.trend;
    return {
      utility: item.utility,
      unit: item.unit,
      currentTotal: current?.total ?? null,
      previousTotal: previous?.total ?? null,
      absoluteDifference: item.absoluteDifference,
      percentageChange: item.percentageChange,
      trend,
    };
  });
  return { periods: data.periods, items };
}

type RawAlert = {
  _id: string;
  title: string;
  message: string;
  category: AlertCategory;
  priority: AlertSeverity;
  isRead?: boolean;
  createdAt: string;
  priorityHistory?: AlertPriorityChange[];
};

type RawAnomalies = {
  data: {
    startDate?: string;
    endDate?: string;
    series: Array<{
      utility: Utility;
      unit: string;
      points: Array<{
        date: string;
        actualUsage: number;
        expectedUsage?: number | null;
        percentageDeviation: number;
        severity: 'low' | 'medium' | 'high' | 'critical';
        reason: 'spike' | 'drop';
      }>;
    }>;
  };
};

function mapAnomalies(anomalyBody: RawAnomalies | null | undefined): AnomalyRecord[] {
  const out: AnomalyRecord[] = [];
  for (const s of anomalyBody?.data?.series ?? []) {
    for (const p of s.points ?? []) {
      out.push({
        id: `anomaly:${s.utility}:${s.unit}:${p.date}`,
        utility: s.utility,
        unit: s.unit,
        date: p.date,
        actualUsage: p.actualUsage,
        expectedUsage: p.expectedUsage ?? null,
        percentageDeviation: p.percentageDeviation,
        severity: p.severity.toUpperCase() as AlertSeverity,
        reason: p.reason,
      });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export async function loadAnomalyHistory(
  base: string, filter: Filter, signal: AbortSignal,
): Promise<AnomalyHistoryData> {
  const query = filter !== 'all' ? `?utility=${filter}` : '';
  const body = await request<RawAnomalies>(base, '/analytics/anomalies' + query, signal);
  return {
    startDate: body.data?.startDate ?? '',
    endDate: body.data?.endDate ?? '',
    records: mapAnomalies(body),
  };
}

const alertQty = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const alertUtilityNames: Record<Utility, string> = { electricity: 'Electricity', water: 'Water', gas: 'Gas' };
const priorityRank: Record<AlertSeverity, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

export function summarizeAlertPriorities(alerts: SmartAlert[]): AlertPrioritySummary {
  const byPriority: Record<AlertSeverity, number> = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 };
  let unread = 0;
  for (const alert of alerts) {
    if (alert.severity in byPriority) byPriority[alert.severity]++;
    if (alert.isRead === false) unread++;
  }
  return { total: alerts.length, unread, byPriority };
}

export function sortSmartAlerts(alerts: SmartAlert[], sort: AlertSortMode): SmartAlert[] {
  if (sort === 'newest') {
    return [...alerts].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }
  const dir = sort === 'priority-asc' ? 1 : -1;
  return [...alerts].sort((a, b) => {
    const rankDiff = (priorityRank[a.severity] - priorityRank[b.severity]) * dir;
    if (rankDiff !== 0) return rankDiff;
    return Date.parse(b.timestamp) - Date.parse(a.timestamp);
  });
}

export async function loadAlerts(
  base: string,
  signal: AbortSignal,
  options?: { priority?: AlertPriorityFilter; sort?: AlertSortMode },
): Promise<AlertsData> {
  const priorityFilter = options?.priority && options.priority !== 'ALL' ? options.priority : undefined;
  const sortMode = options?.sort ?? 'newest';
  const alertParams = new URLSearchParams();
  if (priorityFilter) alertParams.set('priority', priorityFilter);
  if (sortMode === 'priority-desc') {
    alertParams.set('sortBy', 'priority');
    alertParams.set('sortOrder', 'desc');
  } else if (sortMode === 'priority-asc') {
    alertParams.set('sortBy', 'priority');
    alertParams.set('sortOrder', 'asc');
  }
  const alertQuery = alertParams.toString();
  const [storedBody, anomalyBody, historyBody] = await Promise.all([
    fetchJson<{ data?: RawAlert[]; unreadCount?: number; summary?: AlertPrioritySummary }>(
      base, '/api/alerts' + (alertQuery ? '?' + alertQuery : ''), signal, true,
    ),
    fetchJson<RawAnomalies>(base, '/api/consumption/analytics/anomalies', signal, true),
    fetchJson<{ data?: AlertEscalationEvent[] }>(base, '/api/alerts/history', signal, true),
  ]);

  const rows = storedBody?.data ?? [];
  const storedAlerts: SmartAlert[] = rows.map(row => ({
    id: row._id,
    title: row.title,
    description: row.message,
    category: row.category,
    severity: row.priority,
    timestamp: row.createdAt,
    isRead: row.isRead,
    canUpdatePriority: true,
    priorityHistory: row.priorityHistory ?? [],
  }));
  const unreadCount = storedBody === null
    ? null
    : typeof storedBody.unreadCount === 'number'
      ? storedBody.unreadCount
      : rows.filter(row => row.isRead === false).length;

  const anomalies: SmartAlert[] = mapAnomalies(anomalyBody).map(p => {
    const name = alertUtilityNames[p.utility] ?? p.utility;
    const expectedText = p.expectedUsage !== null ? `${alertQty.format(p.expectedUsage)} ${p.unit}` : 'baseline';
    return {
      id: p.id,
      title: `${name} consumption ${p.reason}`,
      description: `${alertQty.format(p.actualUsage)} ${p.unit} recorded vs ${expectedText} expected (${alertQty.format(p.percentageDeviation)}% ${p.reason === 'spike' ? 'above' : 'below'} 7-day average).`,
      category: 'USAGE_ANOMALY',
      severity: p.severity,
      timestamp: p.date + 'T00:00:00.000Z',
      canUpdatePriority: false,
    };
  });

  const seen = new Set(storedAlerts.map(a => `${a.category}:${a.title}:${a.timestamp.slice(0, 10)}`));
  const unmergedAnomalies = anomalies.filter(a => !seen.has(`${a.category}:${a.title}:${a.timestamp.slice(0, 10)}`));
  const filteredAnomalies = priorityFilter
    ? unmergedAnomalies.filter(a => a.severity === priorityFilter)
    : unmergedAnomalies;
  const merged = sortSmartAlerts([...storedAlerts, ...filteredAnomalies], sortMode);

  const fallbackSummary = summarizeAlertPriorities(
    priorityFilter ? [...storedAlerts, ...unmergedAnomalies] : merged,
  );
  const summary: AlertPrioritySummary = storedBody?.summary
    ? {
        total: storedBody.summary.total + unmergedAnomalies.length,
        unread: storedBody.summary.unread,
        byPriority: {
          LOW: storedBody.summary.byPriority.LOW + unmergedAnomalies.filter(a => a.severity === 'LOW').length,
          MEDIUM: storedBody.summary.byPriority.MEDIUM + unmergedAnomalies.filter(a => a.severity === 'MEDIUM').length,
          HIGH: storedBody.summary.byPriority.HIGH + unmergedAnomalies.filter(a => a.severity === 'HIGH').length,
          CRITICAL: storedBody.summary.byPriority.CRITICAL + unmergedAnomalies.filter(a => a.severity === 'CRITICAL').length,
        },
      }
    : fallbackSummary;

  const derivedHistory: AlertEscalationEvent[] = storedAlerts.flatMap(alert =>
    (alert.priorityHistory ?? []).map(entry => ({
      ...entry,
      alertId: alert.id,
      title: alert.title,
    })),
  ).sort((a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt));

  return {
    alerts: merged,
    unreadCount,
    summary,
    history: historyBody?.data ?? derivedHistory,
  };
}

export async function updateAlertPriority(
  base: string,
  alertId: string,
  priority: AlertSeverity,
  reason: string,
  signal?: AbortSignal,
): Promise<{ changed: boolean; priority: AlertSeverity }> {
  const response = await fetch(base.replace(/\/$/, '') + `/api/alerts/${encodeURIComponent(alertId)}/priority`, {
    method: 'PATCH',
    credentials: 'include',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ priority, ...(reason ? { reason } : {}) }),
  });
  if (response.status === 401) throw new Error('An authenticated BillWise session is required to update alerts.');
  const body = (await response.json().catch(() => ({}))) as { message?: string; changed?: boolean; data?: { priority?: AlertSeverity } };
  if (!response.ok) throw new Error(body.message || 'Could not update alert priority.');
  return { changed: Boolean(body.changed), priority: body.data?.priority ?? priority };
}

export async function escalateAlerts(
  base: string,
  signal?: AbortSignal,
): Promise<{ checked: number; escalated: number; skipped: number }> {
  const response = await fetch(base.replace(/\/$/, '') + '/api/alerts/escalate', {
    method: 'POST',
    credentials: 'include',
    signal,
  });
  if (response.status === 401) throw new Error('An authenticated BillWise session is required to escalate alerts.');
  const body = (await response.json().catch(() => ({}))) as {
    message?: string;
    data?: { checked: number; escalated: number; skipped: number };
  };
  if (!response.ok) throw new Error(body.message || 'Could not evaluate alert escalations.');
  return body.data ?? { checked: 0, escalated: 0, skipped: 0 };
}

export function notificationPreferencesKey(userKey?: string) {
  const scope = userKey?.trim().toLowerCase() || 'default';
  return `billwise-notification-preferences:${scope}`;
}

export function loadNotificationPreferences(userKey?: string): NotificationPreferences {
  try {
    const raw = typeof localStorage !== 'undefined'
      ? localStorage.getItem(notificationPreferencesKey(userKey))
      : null;
    if (!raw) return { ...defaultNotificationPreferences };
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      upcomingBills: typeof parsed.upcomingBills === 'boolean' ? parsed.upcomingBills : true,
      overdueBills: typeof parsed.overdueBills === 'boolean' ? parsed.overdueBills : true,
      abnormalConsumption: typeof parsed.abnormalConsumption === 'boolean' ? parsed.abnormalConsumption : true,
      monthlySummary: typeof parsed.monthlySummary === 'boolean' ? parsed.monthlySummary : true,
    };
  } catch {
    return { ...defaultNotificationPreferences };
  }
}

export function saveNotificationPreferences(
  prefs: NotificationPreferences, userKey?: string,
): NotificationPreferences {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(notificationPreferencesKey(userKey), JSON.stringify(prefs));
    }
  } catch {
    // Ignore storage unavailability in restricted browser contexts.
  }
  return { ...prefs };
}

export function consumptionGoalsKey(userKey?: string) {
  const scope = userKey?.trim().toLowerCase() || 'default';
  return `billwise-consumption-goals:${scope}`;
}

export function loadConsumptionGoals(userKey?: string): ConsumptionGoalsMap {
  try {
    const raw = typeof localStorage !== 'undefined'
      ? localStorage.getItem(consumptionGoalsKey(userKey))
      : null;
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const goals: ConsumptionGoalsMap = {};
    for (const utility of utilities) {
      const value = parsed[utility];
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        goals[utility] = value;
      }
    }
    return goals;
  } catch {
    return {};
  }
}

export function saveConsumptionGoals(goals: ConsumptionGoalsMap, userKey?: string): ConsumptionGoalsMap {
  const clean: ConsumptionGoalsMap = {};
  for (const utility of utilities) {
    const value = goals[utility];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      clean[utility] = value;
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(consumptionGoalsKey(userKey), JSON.stringify(clean));
    }
  } catch {
    // Ignore storage unavailability in restricted browser contexts.
  }
  return clean;
}

export function readingQuantity(quantity: Reading['quantity']): number {
  const value = typeof quantity === 'object' ? quantity.$numberDecimal : quantity;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function loadRecords(
  base: string, filter: Filter, search: string, page: number, signal: AbortSignal,
  startDate = '', endDate = '',
) {
  const params = new URLSearchParams({ sort: 'newest', limit: '6', page: String(page) });
  if (filter !== 'all') params.set('utility', filter);
  if (search.trim()) params.set('search', search.trim());
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  return request<RecordsPage>(base, '?' + params, signal);
}

export function escapeCsvCell(value: unknown): string {
  const raw = value == null ? '' : String(value);
  const safe = /^[\t\r ]*[=+\-@]|^[\t\r]/.test(raw) ? "'" + raw : raw;
  return /[",\r\n]/.test(safe) || safe !== safe.trim()
    ? '"' + safe.replace(/"/g, '""') + '"'
    : safe;
}

export function buildConsumptionCsv(records: Reading[]): string {
  const header = ['Date', 'Utility Type', 'Consumption Value', 'Unit', 'Notes'].map(escapeCsvCell).join(',');
  const rows = records.map(row => [
    row.periodStart.slice(0, 10),
    row.utility,
    readingQuantity(row.quantity),
    row.unit,
    row.notes ?? '',
  ].map(escapeCsvCell).join(','));
  return [header, ...rows].join('\r\n');
}

export function consumptionExportFilename(filter: Filter, now = new Date()): string {
  return `billwise-consumption-${filter}-${now.toISOString().slice(0, 10)}.csv`;
}

export async function exportConsumptionCsv(
  base: string, filter: Filter, search: string, startDate: string, endDate: string, signal?: AbortSignal,
): Promise<{ csv: string; filename: string; count: number }> {
  const abortSignal = signal ?? new AbortController().signal;
  const params = new URLSearchParams({ sort: 'newest', limit: '100', page: '1' });
  if (filter !== 'all') params.set('utility', filter);
  if (search.trim()) params.set('search', search.trim());
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);

  const first = await request<RecordsPage>(base, '?' + params, abortSignal);
  let records = first.data;
  if (first.pagination.totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: Math.min(first.pagination.totalPages - 1, 9) }, (_, i) => {
        const nextParams = new URLSearchParams(params);
        nextParams.set('page', String(i + 2));
        return request<RecordsPage>(base, '?' + nextParams, abortSignal);
      }),
    );
    records = [first.data, ...rest.map(r => r.data)].flat();
  }
  return {
    csv: buildConsumptionCsv(records),
    filename: consumptionExportFilename(filter),
    count: records.length,
  };
}

type RawDailySeries = {
  utility: Utility;
  unit: string;
  points: Array<{ date: string; total: number | null }>;
  highestDay?: { date: string; total: number } | null;
};

export async function loadPeakUsage(
  base: string, startDate: string, endDate: string, signal: AbortSignal,
): Promise<PeakUsageData> {
  const params = new URLSearchParams();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  const query = params.toString();
  const { data } = await request<{
    data: { startDate: string; endDate: string; series: RawDailySeries[] };
  }>(base, '/analytics/daily' + (query ? '?' + query : ''), signal);

  const items: PeakUsageItem[] = [];
  for (const s of data.series ?? []) {
    const recorded = (s.points ?? []).filter((p): p is { date: string; total: number } =>
      p.total !== null && Number.isFinite(p.total));
    if (!recorded.length) continue;

    let peak = s.highestDay ?? recorded[0];
    if (!s.highestDay) {
      for (const point of recorded) {
        if (point.total > peak.total) peak = point;
      }
    }

    const sum = recorded.reduce((acc, point) => acc + point.total, 0);
    const averageDaily = Number((sum / recorded.length).toPrecision(15));
    const difference = Number((peak.total - averageDaily).toPrecision(15));
    const percentageAboveAverage = averageDaily > 0
      ? Number(((difference / averageDaily) * 100).toFixed(2))
      : null;

    items.push({
      utility: s.utility,
      unit: s.unit,
      peakDate: peak.date,
      peakTotal: peak.total,
      averageDaily,
      difference,
      percentageAboveAverage,
    });
  }

  return { startDate: data.startDate, endDate: data.endDate, items };
}

function normalizedHistoryValue(utility: Utility, row: Reading): { value: number; unit: string } {
  const quantity = readingQuantity(row.quantity);
  if (utility === 'water') {
    const litres = row.unit === 'L' ? quantity : quantity * 1000;
    return { value: Number(litres.toPrecision(15)), unit: 'L' };
  }
  return { value: quantity, unit: row.unit || (utility === 'electricity' ? 'kWh' : '') };
}

export async function loadUtilityHistory(
  base: string, utility: Utility, startDate: string, endDate: string, signal: AbortSignal,
): Promise<UtilityHistoryData> {
  const params = new URLSearchParams({ sort: 'newest', limit: '100', page: '1', utility });
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  const first = await request<RecordsPage>(base, '?' + params, signal);
  let records = first.data;
  if (first.pagination.totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: Math.min(first.pagination.totalPages - 1, 9) }, (_, i) => {
        const nextParams = new URLSearchParams(params);
        nextParams.set('page', String(i + 2));
        return request<RecordsPage>(base, '?' + nextParams, signal);
      }),
    );
    records = [first.data, ...rest.map(r => r.data)].flat();
  }
  const sorted: UtilityHistoryRecord[] = [...records]
    .sort((a, b) => Date.parse(b.periodStart) - Date.parse(a.periodStart))
    .map(row => {
      const { value, unit } = normalizedHistoryValue(utility, row);
      return { ...row, displayQuantity: value, displayUnit: unit };
    });

  const byUnit = new Map<string, number>();
  for (const row of sorted) {
    byUnit.set(row.displayUnit, Number(((byUnit.get(row.displayUnit) ?? 0) + row.displayQuantity).toPrecision(15)));
  }
  const totalsByUnit = Array.from(byUnit.entries(), ([u, t]) => ({ unit: u, total: t }));
  const total = Number(sorted.reduce((sum, row) => sum + row.displayQuantity, 0).toPrecision(15));
  const unit = utility === 'water' ? 'L' : utility === 'electricity' ? 'kWh' : (totalsByUnit[0]?.unit ?? '');
  return {
    utility,
    unit,
    records: sorted,
    total,
    totalKWh: total,
    totalsByUnit,
    totalRecords: first.pagination.totalRecords,
    startDate,
    endDate,
  };
}

export function loadElectricityHistory(
  base: string, startDate: string, endDate: string, signal: AbortSignal,
): Promise<UtilityHistoryData> {
  return loadUtilityHistory(base, 'electricity', startDate, endDate, signal);
}

export function loadWaterHistory(
  base: string, startDate: string, endDate: string, signal: AbortSignal,
): Promise<UtilityHistoryData> {
  return loadUtilityHistory(base, 'water', startDate, endDate, signal);
}

export function loadGasHistory(
  base: string, startDate: string, endDate: string, signal: AbortSignal,
): Promise<UtilityHistoryData> {
  return loadUtilityHistory(base, 'gas', startDate, endDate, signal);
}

type ParsedCsvRow = {
  line: number;
  date: string;
  utility: Utility;
  quantity: number;
  notes?: string;
};

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (ch === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

const normalizeHeader = (value: string) => value.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s_-]+/g, '');
const dateColumns = new Set(['date', 'recordeddate', 'periodstart']);
const utilityColumns = new Set(['utility', 'utilitytype', 'type']);
const valueColumns = new Set(['consumption', 'consumptionvalue', 'value', 'quantity', 'amount', 'usage']);
const noteColumns = new Set(['notes', 'note', 'description']);

function isValidIsoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

export function parseConsumptionCsv(csvText: string): {
  rows: ParsedCsvRow[];
  failed: number;
  skipped: number;
  errors: string[];
} {
  const lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim() !== '');
  if (!lines.length) {
    return { rows: [], failed: 0, skipped: 0, errors: ['CSV file is empty.'] };
  }

  const headers = splitCsvLine(lines[0]).map(normalizeHeader);
  const dateIdx = headers.findIndex(h => dateColumns.has(h));
  const utilityIdx = headers.findIndex(h => utilityColumns.has(h));
  const valueIdx = headers.findIndex(h => valueColumns.has(h));
  const noteIdx = headers.findIndex(h => noteColumns.has(h));

  if (dateIdx < 0 || utilityIdx < 0 || valueIdx < 0) {
    return {
      rows: [], failed: 0, skipped: 0,
      errors: ['CSV must include date, utility type, and consumption value columns.'],
    };
  }
  if (lines.length === 1) {
    return { rows: [], failed: 0, skipped: 0, errors: ['CSV file has no consumption rows.'] };
  }

  const rows: ParsedCsvRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  let failed = 0;
  let skipped = 0;

  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    const rawDate = cells[dateIdx] ?? '';
    const rawUtility = (cells[utilityIdx] ?? '').toLowerCase();
    const rawValue = cells[valueIdx] ?? '';
    const notes = noteIdx >= 0 ? (cells[noteIdx] ?? '').trim() : '';
    const lineNum = i + 1;

    if (!rawDate || !rawUtility || rawValue === '') {
      failed++;
      errors.push(`Row ${lineNum}: missing required date, utility, or consumption value.`);
      continue;
    }
    if (!isValidIsoDate(rawDate)) {
      failed++;
      errors.push(`Row ${lineNum}: invalid date "${rawDate}" (use YYYY-MM-DD).`);
      continue;
    }
    if (!utilities.includes(rawUtility as Utility)) {
      failed++;
      errors.push(`Row ${lineNum}: unsupported utility "${rawUtility}".`);
      continue;
    }
    const quantity = Number(rawValue);
    if (!Number.isFinite(quantity) || quantity < 0) {
      failed++;
      errors.push(`Row ${lineNum}: consumption value "${rawValue}" must be a non-negative number.`);
      continue;
    }

    const utility = rawUtility as Utility;
    const dedupeKey = `${utility}:${rawDate}`;
    if (seen.has(dedupeKey)) {
      skipped++;
      continue;
    }
    seen.add(dedupeKey);
    rows.push({ line: lineNum, date: rawDate, utility, quantity, ...(notes ? { notes } : {}) });
  }

  return { rows, failed, skipped, errors };
}

export async function importConsumptionCsv(
  base: string, fileName: string, csvText: string, signal?: AbortSignal,
): Promise<CsvImportResult> {
  const parsed = parseConsumptionCsv(csvText);
  let imported = 0;
  let failed = parsed.failed;
  let skipped = parsed.skipped;
  const errors = [...parsed.errors];
  const endpoint = base.replace(/\/$/, '') + '/api/consumption';

  for (const row of parsed.rows) {
    const response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'include',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        utility: row.utility,
        quantity: row.quantity,
        date: row.date,
        ...(row.notes ? { notes: row.notes } : {}),
      }),
    });
    if (response.status === 401) {
      throw new Error('An authenticated BillWise session is required to import consumption.');
    }
    if (response.status === 409) {
      skipped++;
      continue;
    }
    if (!response.ok) {
      failed++;
      errors.push(`Row ${row.line}: failed to save record.`);
      continue;
    }
    imported++;
  }

  return { fileName, imported, failed, skipped, errors };
}
