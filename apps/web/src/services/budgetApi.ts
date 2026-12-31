/// <reference types="vite/client" />
import { escapeCsvCell } from '../components/analyticsApi';

export type BudgetPeriod = 'monthly' | 'yearly';
export type TrackedBudgetUtility = 'electricity' | 'water' | 'gas';
export type BudgetUtilityFilter = 'all' | TrackedBudgetUtility;

export interface UtilityAllocation {
  utilityType: string;
  allocatedAmount: number;
  percentage?: number;
}

export interface BudgetRecord {
  _id: string;
  user: string;
  name: string;
  description: string;
  amount: number;
  currency: string;
  period: BudgetPeriod;
  startDate: string;
  endDate: string;
  allocations: UtilityAllocation[];
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface UtilityUtilizationItem {
  utilityType: string;
  allocatedAmount: number;
  spentAmount: number;
  remainingAmount: number;
  utilizationPercentage: number;
}

export interface BudgetWarningItem {
  key: string;
  budgetId: string;
  budgetName: string;
  scope: 'overall' | 'utility';
  utilityType?: string;
  threshold: number;
  level: 'halfway_used' | 'approaching_limit' | 'nearly_exhausted' | 'exceeded';
  message: string;
  allocatedAmount: number;
  spentAmount: number;
  remainingAmount: number;
  utilizationPercentage: number;
}

export interface BudgetUtilizationData {
  budgetId: string;
  currency: string;
  allocatedBudget: number;
  totalSpent: number;
  remainingBudget: number;
  utilizationPercentage: number;
  utilities: UtilityUtilizationItem[];
  projectedMonthEnd?: number;
  projectedRemaining?: number;
  overrunDetected?: boolean;
  overrunAmount?: number;
  warnings?: BudgetWarningItem[];
}

export interface UtilityBudgetBreakdown {
  utility: TrackedBudgetUtility;
  allocatedBudget: number;
  actualSpent: number;
  billedSpent: number;
  estimatedSpent: number;
  remainingBudget: number;
  utilizationPercentage: number;
  projectedMonthEnd: number;
  projectedRemaining: number;
  overrunDetected: boolean;
  overrunAmount: number;
  previousMonthSpent: number | null;
  monthOverMonthSavings: number | null;
  monthOverMonthSavingsPct: number | null;
  spendingSource: 'bills' | 'tariff_estimate' | 'none';
  currentUsage: number;
  usageUnit: string | null;
  warningLevel: BudgetWarningItem['level'] | null;
}

export interface HistoricalBudgetRow {
  month: string;
  label: string;
  allocatedBudget: number;
  actualSpent: number;
  remainingBudget: number;
  utilizationPercentage: number;
  overrunDetected: boolean;
  monthOverMonthSavings: number | null;
  monthOverMonthSavingsPct: number | null;
}

export interface CostOptimizationRecommendation {
  id: string;
  utility: TrackedBudgetUtility | 'overall';
  priority: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  potentialMonthlySavings: number | null;
  currency: string;
}

export interface EnrichedBudgetRecord extends BudgetRecord {
  utilization: BudgetUtilizationData;
  projectedMonthEnd: number;
  projectedRemaining: number;
  overrunDetected: boolean;
  overrunAmount: number;
  warnings: BudgetWarningItem[];
}

export interface BudgetDashboardData {
  generatedAt: string;
  selectedMonth: string;
  utilityFilter: BudgetUtilityFilter;
  summary: {
    currency: string;
    totalMonthlyBudget: number;
    actualSpending: number;
    remainingBudget: number;
    utilizationPercentage: number;
    projectedMonthEnd: number;
    projectedRemaining: number;
    overrunDetected: boolean;
    overrunAmount: number;
    monthOverMonthSavings: number | null;
    monthOverMonthSavingsPct: number | null;
    activeBudgetCount: number;
  };
  utilityBreakdown: UtilityBudgetBreakdown[];
  budgets: EnrichedBudgetRecord[];
  historicalPerformance: HistoricalBudgetRow[];
  recommendations: CostOptimizationRecommendation[];
  warnings: BudgetWarningItem[];
}

export interface BudgetSyncAlertsResult {
  selectedMonth: string;
  alertsCreated: number;
  notificationsCreated: number;
  skippedDuplicates: number;
  warnings: BudgetWarningItem[];
}

export interface BudgetPaginationMeta {
  totalRecords: number;
  currentPage: number;
  totalPages: number;
  limit: number;
}

export interface ListBudgetsResponse {
  success: boolean;
  message: string;
  data: BudgetRecord[];
  pagination: BudgetPaginationMeta;
}

export interface BudgetMutationResponse {
  success: boolean;
  message: string;
  data: BudgetRecord;
}

export interface BudgetUtilizationResponse {
  success: boolean;
  message: string;
  data: BudgetUtilizationData;
}

export interface ListBudgetsQuery {
  page?: number;
  limit?: number;
  period?: string;
  status?: string;
  search?: string;
  sortBy?: 'createdAt' | 'amount';
  sortOrder?: 'asc' | 'desc';
}

export interface BudgetPayload {
  user?: string;
  name: string;
  description?: string;
  amount: number;
  currency: string;
  period: BudgetPeriod;
  month?: string;
  startDate: string;
  endDate: string;
  allocations: UtilityAllocation[];
  isActive: boolean;
}

const rawViteApiBase =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
    : undefined;
const DEFAULT_API_BASE_URL = rawViteApiBase?.replace(/\/+$/, '') ?? 'http://localhost:4000';

function resolveEndpoint(path: string, apiBase?: string): string {
  const base = apiBase !== undefined ? apiBase.replace(/\/+$/, '') : DEFAULT_API_BASE_URL;
  return `${base}${path}`;
}

async function parseJson<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => null)) as
    | (T & { message?: string; errors?: string[] })
    | null;
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Authentication required to manage utility budgets.');
    }
    const detail = payload?.errors?.length ? ` ${payload.errors.join(' ')}` : '';
    throw new Error(`${payload?.message ?? `Request failed with status ${response.status}`}${detail}`);
  }
  if (!payload) {
    throw new Error('Unexpected empty response from server.');
  }
  return payload;
}

export async function listBudgets(
  query: ListBudgetsQuery,
  apiBase?: string,
  signal?: AbortSignal,
): Promise<ListBudgetsResponse> {
  const params = new URLSearchParams();
  if (query.page) params.set('page', String(query.page));
  if (query.limit) params.set('limit', String(query.limit));
  if (query.period) params.set('period', query.period);
  if (query.status) params.set('status', query.status);
  if (query.search) params.set('search', query.search);
  if (query.sortBy) params.set('sortBy', query.sortBy);
  if (query.sortOrder) params.set('sortOrder', query.sortOrder);

  const response = await fetch(resolveEndpoint(`/api/budgets?${params.toString()}`, apiBase), {
    credentials: 'include',
    signal,
    cache: 'no-store',
  });
  return parseJson<ListBudgetsResponse>(response);
}

export async function createBudget(
  payload: BudgetPayload,
  apiBase?: string,
): Promise<BudgetMutationResponse> {
  const response = await fetch(resolveEndpoint('/api/budgets', apiBase), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<BudgetMutationResponse>(response);
}

export async function updateBudget(
  id: string,
  payload: Partial<BudgetPayload>,
  apiBase?: string,
): Promise<BudgetMutationResponse> {
  const response = await fetch(resolveEndpoint(`/api/budgets/${encodeURIComponent(id)}`, apiBase), {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<BudgetMutationResponse>(response);
}

export async function deleteBudget(
  id: string,
  apiBase?: string,
): Promise<BudgetMutationResponse> {
  const response = await fetch(resolveEndpoint(`/api/budgets/${encodeURIComponent(id)}`, apiBase), {
    method: 'DELETE',
    credentials: 'include',
  });
  return parseJson<BudgetMutationResponse>(response);
}

export async function fetchBudgetUtilization(
  id: string,
  apiBase?: string,
): Promise<BudgetUtilizationResponse> {
  const response = await fetch(
    resolveEndpoint(`/api/budgets/${encodeURIComponent(id)}/utilization`, apiBase),
    { credentials: 'include', cache: 'no-store' },
  );
  return parseJson<BudgetUtilizationResponse>(response);
}

export async function fetchBudgetDashboard(
  apiBase: string,
  options: { month?: string; utility?: BudgetUtilityFilter } = {},
  signal?: AbortSignal,
): Promise<BudgetDashboardData> {
  const params = new URLSearchParams();
  if (options.month) params.set('month', options.month);
  if (options.utility && options.utility !== 'all') params.set('utility', options.utility);
  const qs = params.toString();
  const response = await fetch(
    resolveEndpoint(`/api/budgets/dashboard${qs ? `?${qs}` : ''}`, apiBase),
    { credentials: 'include', signal, cache: 'no-store' },
  );
  const json = await parseJson<{ success: boolean; data: BudgetDashboardData }>(response);
  return json.data;
}

export async function syncBudgetAlerts(
  apiBase: string,
  month?: string,
): Promise<BudgetSyncAlertsResult> {
  const response = await fetch(resolveEndpoint('/api/budgets/alerts/sync', apiBase), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(month ? { month } : {}),
  });
  const json = await parseJson<{ success: boolean; data: BudgetSyncAlertsResult }>(response);
  return json.data;
}

export function buildBudgetReportCsv(dashboard: BudgetDashboardData): string {
  const lines: string[] = [
    ['Section', 'Label', 'Allocated', 'ActualSpent', 'Remaining', 'UtilizationPct', 'ProjectedMonthEnd', 'MoMSavings', 'Notes']
      .map(escapeCsvCell)
      .join(','),
  ];

  lines.push([
    'Summary',
    dashboard.selectedMonth,
    dashboard.summary.totalMonthlyBudget,
    dashboard.summary.actualSpending,
    dashboard.summary.remainingBudget,
    `${dashboard.summary.utilizationPercentage}%`,
    dashboard.summary.projectedMonthEnd,
    dashboard.summary.monthOverMonthSavings ?? 'N/A',
    dashboard.summary.overrunDetected ? `Projected overrun: ${dashboard.summary.overrunAmount}` : 'Within budget',
  ].map(escapeCsvCell).join(','));

  for (const util of dashboard.utilityBreakdown) {
    lines.push([
      'Utility',
      util.utility,
      util.allocatedBudget,
      util.actualSpent,
      util.remainingBudget,
      `${util.utilizationPercentage}%`,
      util.projectedMonthEnd,
      util.monthOverMonthSavings ?? 'N/A',
      util.spendingSource,
    ].map(escapeCsvCell).join(','));
  }

  for (const row of dashboard.historicalPerformance) {
    lines.push([
      'History',
      row.month,
      row.allocatedBudget,
      row.actualSpent,
      row.remainingBudget,
      `${row.utilizationPercentage}%`,
      '',
      row.monthOverMonthSavings ?? 'N/A',
      row.overrunDetected ? 'Overrun' : 'On track',
    ].map(escapeCsvCell).join(','));
  }

  for (const rec of dashboard.recommendations) {
    lines.push([
      'Recommendation',
      rec.title,
      '',
      '',
      '',
      '',
      '',
      rec.potentialMonthlySavings ?? 'N/A',
      rec.detail,
    ].map(escapeCsvCell).join(','));
  }

  return lines.join('\r\n');
}
