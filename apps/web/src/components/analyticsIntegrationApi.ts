import {
  escapeCsvCell, loadConsumptionGoals, type AlertSeverity, type ConsumptionGoalsMap,
} from './analyticsApi';

export type TrackedUtility = 'electricity' | 'water' | 'gas';

export type OverviewCostEstimate = {
  estimatedCurrentCost: number | null;
  projectedMonthlyCost: number | null;
  tariffAvailable: boolean;
  rate: number | null;
  rateUnit: string | null;
  currency: string | null;
  provider: string | null;
  isEstimate: true;
};

export type OverviewUtilityItem = {
  utility: TrackedUtility;
  unit: string;
  currentMonthTotal: number | null;
  previousMonthEquivalentTotal: number | null;
  percentageChange: number | null;
  averageDaily: number | null;
  coveredDays: number;
  projectedMonthlyTotal: number | null;
  projectionBasis: 'forecast' | 'pace' | 'unavailable';
  costEstimate: OverviewCostEstimate;
  budgetAllocation: {
    allocatedAmount: number;
    currency: string;
    utilizationPercentage: number;
    status: 'WITHIN_LIMIT' | 'NEAR_LIMIT' | 'EXCEEDED';
  } | null;
  goalStatus: {
    goal: number;
    utilizationPercentage: number;
    status: 'WITHIN_LIMIT' | 'NEAR_LIMIT' | 'EXCEEDED';
  } | null;
  healthStatus: 'healthy' | 'attention' | 'critical';
  healthReasons: string[];
};

export type OverviewSavingsOpportunity = {
  id: string;
  utility: TrackedUtility;
  title: string;
  detail: string;
  estimatedUnitSavings: number;
  unit: string;
  estimatedCostSavings: number | null;
  currency: string | null;
};

export type OverviewTimelineEvent = {
  id: string;
  kind: 'alert' | 'notification' | 'reminder' | 'forecast' | 'bill';
  title: string;
  detail: string;
  priority: AlertSeverity;
  timestamp: string;
};

export type OverviewReportSeries = {
  utility: string;
  unit: string;
  points: Array<{
    weekStart?: string;
    weekEnd?: string;
    month?: string;
    total: number | null;
    averageDaily: number | null;
    percentageChange: number | null;
  }>;
};

export type UnifiedAnalyticsOverview = {
  generatedAt: string;
  period: { currentMonthStart: string; today: string; daysInMonth: number };
  expenses: {
    currency: string | null;
    estimatedCurrentTotal: number | null;
    projectedMonthlyTotal: number | null;
    activeBudgetAmount: number | null;
    isEstimate: true;
  };
  utilities: OverviewUtilityItem[];
  savingsOpportunities: OverviewSavingsOpportunity[];
  weeklySummary: OverviewReportSeries[];
  monthlySummary: OverviewReportSeries[];
  timeline: OverviewTimelineEvent[];
  calculationRules: string[];
};

export type IntegratedSyncResult = {
  alertsCreated: number;
  notificationsCreated: number;
  remindersTriggered: number;
  skippedDuplicates: number;
  overview: UnifiedAnalyticsOverview;
};

async function requestOverviewApi<T>(
  base: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(base.replace(/\/$/, '') + '/api/analytics' + path, {
    credentials: 'include',
    cache: 'no-store',
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 401) {
    throw new Error('An authenticated BillWise session is required to view smart insights.');
  }
  const body = (await response.json().catch(() => ({}))) as { message?: string; data?: T };
  if (!response.ok) {
    throw new Error(body.message || 'Smart insights are unavailable right now.');
  }
  return body.data as T;
}

export function loadAnalyticsOverview(
  base: string,
  userKey?: string,
  signal?: AbortSignal,
): Promise<UnifiedAnalyticsOverview> {
  const goals = loadConsumptionGoals(userKey);
  const hasGoals = Object.keys(goals).length > 0;
  const query = hasGoals ? `?goals=${encodeURIComponent(JSON.stringify(goals))}` : '';
  return requestOverviewApi<UnifiedAnalyticsOverview>(base, '/overview' + query, { signal });
}

export function syncIntegratedAlerts(
  base: string,
  userKey?: string,
  signal?: AbortSignal,
  explicitGoals?: ConsumptionGoalsMap,
): Promise<IntegratedSyncResult> {
  const goals = explicitGoals ?? loadConsumptionGoals(userKey);
  return requestOverviewApi<IntegratedSyncResult>(base, '/sync-alerts', {
    method: 'POST',
    body: JSON.stringify({ goals }),
    signal,
  });
}

export function buildIntegratedOverviewCsv(overview: UnifiedAnalyticsOverview): string {
  const header = [
    'Utility', 'Unit', 'Current Total', 'Previous Equivalent', 'Projected Monthly Total',
    'Estimated Current Cost', 'Projected Monthly Cost', 'Currency', 'Health Status',
  ].map(escapeCsvCell).join(',');

  const rows = overview.utilities.map(u => [
    u.utility,
    u.unit,
    u.currentMonthTotal ?? 'N/A',
    u.previousMonthEquivalentTotal ?? 'N/A',
    u.projectedMonthlyTotal ?? 'N/A',
    u.costEstimate.estimatedCurrentCost ?? 'Tariff unavailable',
    u.costEstimate.projectedMonthlyCost ?? 'Tariff unavailable',
    u.costEstimate.currency ?? 'N/A',
    u.healthStatus,
  ].map(escapeCsvCell).join(','));

  return [header, ...rows].join('\r\n');
}
