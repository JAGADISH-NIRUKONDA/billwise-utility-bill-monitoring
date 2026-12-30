import { escapeCsvCell } from '../components/analyticsApi';

export type CarbonUtility = 'electricity' | 'water' | 'gas';
export type CarbonUtilityFilter = 'all' | CarbonUtility;
export type CarbonInterval = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type CarbonGoalPeriod = 'monthly' | 'yearly';

export interface EmissionFactorItem {
  _id?: string;
  utility: CarbonUtility;
  unit: string;
  kgCo2ePerUnit: number;
  source: string;
  region: string;
  effectiveDate: string;
  isCustom: boolean;
}

export interface UtilityImpactItem {
  utility: CarbonUtility;
  consumptionTotal: number;
  consumptionUnit: string;
  estimatedKgCo2e: number | null;
  previousKgCo2e: number | null;
  reductionKgCo2e: number | null;
  reductionPercentage: number | null;
  sharePercentage: number | null;
  factorAvailable: boolean;
  isEstimate: true;
  factor: EmissionFactorItem | null;
  unavailableReason: string | null;
}

export interface CarbonTrendPoint {
  key: string;
  label: string;
  estimatedKgCo2e: number | null;
  electricityKgCo2e: number | null;
  waterKgCo2e: number | null;
  gasKgCo2e: number | null;
  coveredRecords: number;
  unavailableRecords: number;
}

export interface MonthlyEnvironmentalImpact {
  month: string;
  label: string;
  electricityKgCo2e: number | null;
  waterKgCo2e: number | null;
  gasKgCo2e: number | null;
  totalKgCo2e: number | null;
  previousTotalKgCo2e: number | null;
  reductionPercentage: number | null;
}

export interface EmissionReductionEntry {
  period: string;
  label: string;
  currentKgCo2e: number | null;
  previousKgCo2e: number | null;
  reductionKgCo2e: number | null;
  reductionPercentage: number | null;
  status: 'reduced' | 'increased' | 'unchanged' | 'unavailable';
}

export interface EnrichedCarbonGoal {
  _id: string;
  title: string;
  utility: CarbonUtilityFilter;
  period: CarbonGoalPeriod;
  targetKgCo2e: number;
  baselineKgCo2e: number | null;
  region: string | null;
  isActive: boolean;
  currentKgCo2e: number | null;
  remainingKgCo2e: number | null;
  utilizationPercentage: number | null;
  exceeded: boolean;
  calculationAvailable: boolean;
}

export interface SustainabilityRecommendation {
  id: string;
  utility: CarbonUtility | 'overall';
  priority: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
}

export interface CarbonFootprintDashboard {
  generatedAt: string;
  interval: CarbonInterval;
  utilityFilter: CarbonUtilityFilter;
  regionFilter: string | null;
  startDate: string;
  endDate: string;
  summary: {
    totalEstimatedKgCo2e: number | null;
    previousPeriodKgCo2e: number | null;
    reductionKgCo2e: number | null;
    reductionPercentage: number | null;
    isEstimate: true;
    totalRecords: number;
    coveredRecords: number;
    unavailableRecords: number;
    activeGoalCount: number;
    exceededGoalCount: number;
  };
  utilityImpact: UtilityImpactItem[];
  trendSeries: CarbonTrendPoint[];
  monthlyComparison: MonthlyEnvironmentalImpact[];
  reductionHistory: EmissionReductionEntry[];
  goals: EnrichedCarbonGoal[];
  recommendations: SustainabilityRecommendation[];
  factors: EmissionFactorItem[];
}

export interface CarbonGoalPayload {
  title: string;
  utility: CarbonUtilityFilter;
  period: CarbonGoalPeriod;
  targetKgCo2e: number;
  baselineKgCo2e?: number;
  region?: string;
}

export interface EmissionFactorPayload {
  utility: CarbonUtility;
  unit: string;
  kgCo2ePerUnit: number;
  source: string;
  region: string;
  effectiveDate: string;
}

export interface CarbonAlertSyncResult {
  alertsCreated: number;
  notificationsCreated: number;
  skippedDuplicates: number;
  exceededGoals: EnrichedCarbonGoal[];
}

function endpoint(apiBase: string, path: string): string {
  return `${apiBase.replace(/\/+$/, '')}${path}`;
}

async function parseJson<T>(res: Response): Promise<T> {
  const payload = (await res.json().catch(() => null)) as (T & { message?: string; error?: string }) | null;
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Authentication required to access carbon sustainability analytics.');
    }
    throw new Error(payload?.message ?? payload?.error ?? `Request failed (${res.status})`);
  }
  if (!payload) {
    throw new Error('Empty response from server.');
  }
  return payload;
}

export async function fetchCarbonDashboard(
  apiBase: string,
  options: {
    interval?: CarbonInterval;
    utility?: CarbonUtilityFilter;
    startDate?: string;
    endDate?: string;
    region?: string;
  } = {},
  signal?: AbortSignal,
): Promise<CarbonFootprintDashboard> {
  const params = new URLSearchParams();
  if (options.interval) params.set('interval', options.interval);
  if (options.utility && options.utility !== 'all') params.set('utility', options.utility);
  if (options.startDate) params.set('startDate', options.startDate);
  if (options.endDate) params.set('endDate', options.endDate);
  if (options.region) params.set('region', options.region);
  const qs = params.toString();
  const res = await fetch(endpoint(apiBase, `/api/carbon/dashboard${qs ? `?${qs}` : ''}`), {
    credentials: 'include',
    signal,
    cache: 'no-store',
  });
  return (await parseJson<{ success: boolean; data: CarbonFootprintDashboard }>(res)).data;
}

export async function saveCarbonGoal(
  apiBase: string,
  payload: CarbonGoalPayload,
  editId?: string,
) {
  const url = editId ? `/api/carbon/goals/${encodeURIComponent(editId)}` : '/api/carbon/goals';
  const res = await fetch(endpoint(apiBase, url), {
    method: editId ? 'PATCH' : 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{ success: boolean; data: EnrichedCarbonGoal }>(res);
}

export async function removeCarbonGoal(apiBase: string, id: string) {
  const res = await fetch(endpoint(apiBase, `/api/carbon/goals/${encodeURIComponent(id)}`), {
    method: 'DELETE',
    credentials: 'include',
  });
  return parseJson<{ success: boolean }>(res);
}

export async function saveEmissionFactor(apiBase: string, payload: EmissionFactorPayload) {
  const res = await fetch(endpoint(apiBase, '/api/carbon/factors'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{ success: boolean; data: EmissionFactorItem }>(res);
}

export async function syncCarbonAlerts(apiBase: string, region?: string): Promise<CarbonAlertSyncResult> {
  const res = await fetch(endpoint(apiBase, '/api/carbon/alerts/sync'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(region ? { region } : {}),
  });
  return (await parseJson<{ success: boolean; data: CarbonAlertSyncResult }>(res)).data;
}

export function buildCarbonSustainabilityCsv(dashboard: CarbonFootprintDashboard): string {
  const rows: string[] = [
    ['Section', 'Item', 'Consumption', 'Unit', 'EstimatedKgCO2e', 'ReductionPct', 'FactorSource', 'Notes']
      .map(escapeCsvCell)
      .join(','),
  ];

  rows.push([
    'Summary',
    `${dashboard.startDate} to ${dashboard.endDate}`,
    '',
    '',
    dashboard.summary.totalEstimatedKgCo2e ?? 'Unavailable',
    dashboard.summary.reductionPercentage ?? 'N/A',
    'Estimated',
    `Covered records: ${dashboard.summary.coveredRecords}; Unavailable: ${dashboard.summary.unavailableRecords}`,
  ].map(escapeCsvCell).join(','));

  for (const u of dashboard.utilityImpact) {
    rows.push([
      'UtilityImpact',
      u.utility,
      u.consumptionTotal,
      u.consumptionUnit,
      u.estimatedKgCo2e ?? 'Unavailable',
      u.reductionPercentage ?? 'N/A',
      u.factor ? `${u.factor.source} (${u.factor.region}, ${u.factor.effectiveDate})` : 'None',
      u.unavailableReason ?? 'Estimated',
    ].map(escapeCsvCell).join(','));
  }

  for (const m of dashboard.monthlyComparison) {
    rows.push([
      'MonthlyComparison',
      m.month,
      '',
      '',
      m.totalKgCo2e ?? 'Unavailable',
      m.reductionPercentage ?? 'N/A',
      '',
      `Electricity: ${m.electricityKgCo2e ?? 'N/A'}, Water: ${m.waterKgCo2e ?? 'N/A'}, Gas: ${m.gasKgCo2e ?? 'N/A'}`,
    ].map(escapeCsvCell).join(','));
  }

  for (const g of dashboard.goals) {
    rows.push([
      'SustainabilityGoal',
      g.title,
      g.targetKgCo2e,
      'kg CO2e',
      g.currentKgCo2e ?? 'Unavailable',
      g.utilizationPercentage ?? 'N/A',
      g.period,
      g.exceeded ? 'Exceeded' : g.calculationAvailable ? 'Within Target' : 'Unavailable',
    ].map(escapeCsvCell).join(','));
  }

  return rows.join('\r\n');
}
