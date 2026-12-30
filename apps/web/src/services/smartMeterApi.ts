import { escapeCsvCell } from '../components/analyticsApi';

export type MeterUtility = 'electricity' | 'water' | 'gas';
export type MeterUtilityFilter = 'all' | MeterUtility;
export type MeterStatus = 'active' | 'inactive' | 'faulty' | 'maintenance';
export type MeterStatusFilter = 'all' | MeterStatus;
export type MeterReadingType = 'regular' | 'initial' | 'reset' | 'replacement';

export interface MaintenanceLogItem {
  _id: string;
  title: string;
  scheduledAt: string;
  completedAt?: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  technician?: string;
  notes?: string;
  reminderId?: string;
}

export interface MeterHealthReport {
  status: 'healthy' | 'attention' | 'critical';
  reasons: string[];
  missingReadings: boolean;
  maintenanceOverdue: boolean;
  recentAnomalyCount: number;
  daysSinceLastReading: number | null;
}

export interface SmartMeterItem {
  _id: string;
  internalMeterId: string;
  serialNumber?: string;
  name: string;
  utility: MeterUtility;
  unit: string;
  location?: string;
  manufacturer?: string;
  status: MeterStatus;
  isArchived: boolean;
  initialReading: number;
  lastReadingValue: number;
  lastReadingDate: string | null;
  replacementCount: number;
  scheduledMaintenanceAt: string | null;
  lastMaintenanceAt: string | null;
  maintenanceLogs: MaintenanceLogItem[];
  health: MeterHealthReport;
  readingCount: number;
}

export interface MeterReadingItem {
  _id: string;
  meterId: string;
  meterName?: string;
  internalMeterId?: string;
  utility: MeterUtility;
  unit: string;
  readingDate: string;
  readingValue: number;
  previousReadingValue: number | null;
  consumptionDelta: number;
  readingType: MeterReadingType;
  isAbnormal: boolean;
  anomalyReason: string | null;
  notes?: string;
}

export interface MeterSummaryMetrics {
  counts: {
    total: number;
    active: number;
    inactive: number;
    faulty: number;
    maintenance: number;
  };
  meters: Array<{
    meterId: string;
    internalMeterId: string;
    name: string;
    utility: MeterUtility;
    unit: string;
    status: MeterStatus;
    readingCount: number;
    totalConsumption: number;
    averageDelta: number;
    abnormalCount: number;
    health: MeterHealthReport;
  }>;
  abnormalAlerts: Array<{
    id: string;
    title: string;
    message: string;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    createdAt: string;
  }>;
}

export interface MeterPagination {
  totalRecords: number;
  currentPage: number;
  totalPages: number;
  limit: number;
}

function endpoint(apiBase: string, path: string): string {
  return `${apiBase.replace(/\/+$/, '')}${path}`;
}

async function parseJson<T>(res: Response): Promise<T> {
  const payload = (await res.json().catch(() => null)) as (T & { message?: string; error?: string }) | null;
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Authentication required to manage smart meters.');
    }
    throw new Error(payload?.message ?? payload?.error ?? `Request failed (${res.status})`);
  }
  if (!payload) {
    throw new Error('Unexpected empty response.');
  }
  return payload;
}

export async function listSmartMeters(
  apiBase: string,
  query: {
    search?: string;
    utility?: MeterUtilityFilter;
    status?: MeterStatusFilter;
    includeArchived?: boolean;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  } = {},
  signal?: AbortSignal,
): Promise<{ data: SmartMeterItem[]; summary: MeterSummaryMetrics['counts']; pagination: MeterPagination }> {
  const params = new URLSearchParams();
  if (query.search) params.set('search', query.search);
  if (query.utility && query.utility !== 'all') params.set('utility', query.utility);
  if (query.status && query.status !== 'all') params.set('status', query.status);
  if (query.includeArchived) params.set('includeArchived', 'true');
  if (query.sortBy) params.set('sortBy', query.sortBy);
  if (query.sortOrder) params.set('sortOrder', query.sortOrder);
  if (query.page) params.set('page', String(query.page));
  if (query.limit) params.set('limit', String(query.limit));
  const qs = params.toString();
  const res = await fetch(endpoint(apiBase, `/api/meters${qs ? `?${qs}` : ''}`), {
    credentials: 'include',
    signal,
    cache: 'no-store',
  });
  return parseJson(res);
}

export async function registerSmartMeter(
  apiBase: string,
  payload: {
    name: string;
    utility: MeterUtility;
    unit?: string;
    serialNumber?: string;
    location?: string;
    manufacturer?: string;
    status?: MeterStatus;
    initialReading?: number;
  },
) {
  const res = await fetch(endpoint(apiBase, '/api/meters'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{ success: boolean; data: SmartMeterItem }>(res);
}

export async function updateSmartMeter(
  apiBase: string,
  id: string,
  payload: Partial<{
    name: string;
    serialNumber: string;
    location: string;
    manufacturer: string;
    status: MeterStatus;
  }>,
) {
  const res = await fetch(endpoint(apiBase, `/api/meters/${encodeURIComponent(id)}`), {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{ success: boolean; data: SmartMeterItem }>(res);
}

export async function archiveSmartMeter(apiBase: string, id: string) {
  const res = await fetch(endpoint(apiBase, `/api/meters/${encodeURIComponent(id)}/archive`), {
    method: 'POST',
    credentials: 'include',
  });
  return parseJson<{ success: boolean; data: SmartMeterItem }>(res);
}

export async function submitSmartMeterReading(
  apiBase: string,
  meterId: string,
  payload: {
    readingDate: string;
    readingValue: number;
    readingType: 'regular' | 'reset' | 'replacement';
    finalOldReading?: number;
    notes?: string;
  },
) {
  const res = await fetch(endpoint(apiBase, `/api/meters/${encodeURIComponent(meterId)}/readings`), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{
    success: boolean;
    data: { reading: MeterReadingItem; consumptionSynced: boolean; alertCreated: boolean };
  }>(res);
}

export async function scheduleSmartMeterMaintenance(
  apiBase: string,
  meterId: string,
  payload: { title: string; scheduledAt: string; technician?: string; notes?: string },
) {
  const res = await fetch(endpoint(apiBase, `/api/meters/${encodeURIComponent(meterId)}/maintenance`), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{ success: boolean; data: { meter: SmartMeterItem } }>(res);
}

export async function completeSmartMeterMaintenance(
  apiBase: string,
  meterId: string,
  logId: string,
) {
  const res = await fetch(
    endpoint(apiBase, `/api/meters/${encodeURIComponent(meterId)}/maintenance/${encodeURIComponent(logId)}/complete`),
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restoreActive: true }),
    },
  );
  return parseJson<{ success: boolean; data: SmartMeterItem }>(res);
}

export async function listMeterReadings(
  apiBase: string,
  query: {
    meterId?: string;
    utility?: MeterUtilityFilter;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
  } = {},
  signal?: AbortSignal,
): Promise<{ data: MeterReadingItem[]; pagination: MeterPagination }> {
  const params = new URLSearchParams();
  if (query.meterId) params.set('meterId', query.meterId);
  if (query.utility && query.utility !== 'all') params.set('utility', query.utility);
  if (query.startDate) params.set('startDate', query.startDate);
  if (query.endDate) params.set('endDate', query.endDate);
  if (query.page) params.set('page', String(query.page));
  if (query.limit) params.set('limit', String(query.limit));
  const qs = params.toString();
  const res = await fetch(endpoint(apiBase, `/api/meters/readings${qs ? `?${qs}` : ''}`), {
    credentials: 'include',
    signal,
    cache: 'no-store',
  });
  return parseJson(res);
}

export async function fetchMeterSummary(
  apiBase: string,
  query: { utility?: MeterUtilityFilter; meterId?: string; startDate?: string; endDate?: string } = {},
  signal?: AbortSignal,
): Promise<MeterSummaryMetrics> {
  const params = new URLSearchParams();
  if (query.utility && query.utility !== 'all') params.set('utility', query.utility);
  if (query.meterId) params.set('meterId', query.meterId);
  if (query.startDate) params.set('startDate', query.startDate);
  if (query.endDate) params.set('endDate', query.endDate);
  const qs = params.toString();
  const res = await fetch(endpoint(apiBase, `/api/meters/summary${qs ? `?${qs}` : ''}`), {
    credentials: 'include',
    signal,
    cache: 'no-store',
  });
  return (await parseJson<{ success: boolean; data: MeterSummaryMetrics }>(res)).data;
}

export function buildSmartMeterReadingsCsv(readings: MeterReadingItem[]): string {
  const header = ['InternalMeterID', 'MeterName', 'Utility', 'Date', 'ReadingValue', 'ConsumptionDelta', 'Unit', 'Type', 'Abnormal', 'Notes']
    .map(escapeCsvCell)
    .join(',');
  const rows = readings.map((r) => [
    r.internalMeterId ?? '',
    r.meterName ?? '',
    r.utility,
    r.readingDate.slice(0, 10),
    r.readingValue,
    r.consumptionDelta,
    r.unit,
    r.readingType,
    r.isAbnormal ? 'Yes' : 'No',
    r.notes ?? '',
  ].map(escapeCsvCell).join(','));
  return [header, ...rows].join('\r\n');
}
