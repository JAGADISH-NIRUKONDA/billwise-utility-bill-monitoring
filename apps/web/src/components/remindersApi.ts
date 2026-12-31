import type { AlertSeverity } from './analyticsApi';

export type ReminderFrequency = 'ONCE' | 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type ReminderStatus = 'SCHEDULED' | 'PAUSED' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
export type ReminderType = 'BILL_DUE' | 'CUSTOM' | 'CONSUMPTION_CHECK';

export type ReminderExecutionLog = {
  reminderId?: string;
  title?: string;
  frequency?: ReminderFrequency;
  executedAt: string;
  status: 'SUCCEEDED' | 'FAILED' | 'SKIPPED';
  attempt: number;
  executionKey: string;
  error?: string;
};

export type ReminderItem = {
  _id: string;
  title: string;
  message: string;
  type: ReminderType;
  frequency: ReminderFrequency;
  interval: number;
  daysBeforeDue: number[];
  priority: AlertSeverity;
  timeZone: string;
  scheduledAt: string;
  nextRunAt: string | null;
  snoozedUntil: string | null;
  lastRunAt?: string;
  status: ReminderStatus;
  retryCount: number;
  maxRetries: number;
  lastError?: string;
  executionHistory: ReminderExecutionLog[];
};

export type ReminderSummary = {
  total: number;
  upcoming: number;
  completed: number;
  paused: number;
  failed: number;
  cancelled: number;
};

export type RemindersPage = {
  data: ReminderItem[];
  summary: ReminderSummary;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type ReminderFilters = {
  status: ReminderStatus | 'ALL';
  frequency: ReminderFrequency | 'ALL';
  search: string;
  sortBy: 'nextRunAt' | 'createdAt' | 'priority';
  sortOrder: 'asc' | 'desc';
  page: number;
  limit?: number;
};

export type ReminderDraft = {
  title: string;
  message: string;
  type: ReminderType;
  frequency: ReminderFrequency;
  interval: number;
  daysBeforeDue: number[];
  priority: AlertSeverity;
  timeZone: string;
  scheduledAt: string;
};

async function requestReminderApi<T>(
  base: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(base.replace(/\/$/, '') + '/api/reminders' + path, {
    credentials: 'include',
    cache: 'no-store',
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 401) {
    throw new Error('An authenticated BillWise session is required to manage reminders.');
  }
  const body = (await response.json().catch(() => ({}))) as { message?: string } & T;
  if (!response.ok) {
    throw new Error(body.message || 'Reminder service is unavailable.');
  }
  return body;
}

export function loadReminders(base: string, filters: ReminderFilters, signal?: AbortSignal) {
  const params = new URLSearchParams({
    status: filters.status,
    frequency: filters.frequency,
    sortBy: filters.sortBy,
    sortOrder: filters.sortOrder,
    page: String(filters.page),
    limit: String(filters.limit ?? 20),
  });
  if (filters.search.trim()) params.set('search', filters.search.trim());
  return requestReminderApi<RemindersPage>(base, '?' + params.toString(), { signal });
}

export async function loadReminderHistory(base: string, signal?: AbortSignal) {
  const res = await requestReminderApi<{ data: ReminderExecutionLog[] }>(base, '/history', { signal });
  return res.data;
}

export function createReminderItem(base: string, draft: ReminderDraft, signal?: AbortSignal) {
  return requestReminderApi<{ data: ReminderItem }>(base, '', {
    method: 'POST',
    body: JSON.stringify(draft),
    signal,
  });
}

export function updateReminderItem(base: string, id: string, draft: Partial<ReminderDraft>, signal?: AbortSignal) {
  return requestReminderApi<{ data: ReminderItem }>(base, '/' + encodeURIComponent(id), {
    method: 'PATCH',
    body: JSON.stringify(draft),
    signal,
  });
}

export function snoozeReminderItem(base: string, id: string, minutes: number, signal?: AbortSignal) {
  return requestReminderApi<{ data: ReminderItem }>(base, `/${encodeURIComponent(id)}/snooze`, {
    method: 'POST',
    body: JSON.stringify({ minutes }),
    signal,
  });
}

export function pauseReminderItem(base: string, id: string, signal?: AbortSignal) {
  return requestReminderApi<{ data: ReminderItem }>(base, `/${encodeURIComponent(id)}/pause`, {
    method: 'POST',
    signal,
  });
}

export function resumeReminderItem(base: string, id: string, signal?: AbortSignal) {
  return requestReminderApi<{ data: ReminderItem }>(base, `/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
    signal,
  });
}

export function cancelReminderItem(base: string, id: string, signal?: AbortSignal) {
  return requestReminderApi<{ data: ReminderItem }>(base, `/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    signal,
  });
}

export function deleteReminderItem(base: string, id: string, signal?: AbortSignal) {
  return requestReminderApi<{ data: { id: string } }>(base, '/' + encodeURIComponent(id), {
    method: 'DELETE',
    signal,
  });
}

export function runDueRemindersNow(base: string, signal?: AbortSignal) {
  return requestReminderApi<{ data: { executed: number; failed: number; billReminders: { triggered: number } } }>(
    base,
    '/run-due',
    { method: 'POST', signal },
  );
}
