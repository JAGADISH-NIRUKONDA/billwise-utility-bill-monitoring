import type { AlertSeverity } from './analyticsApi';
import { authHeaders } from '../services/api';

export type NotificationCategory =
  | 'BILL_REMINDER'
  | 'OVERDUE_ALERT'
  | 'CONSUMPTION_ANOMALY'
  | 'GOAL_ALERT'
  | 'SYSTEM';

export type NotificationPriority = AlertSeverity;
export type NotificationTab = 'all' | 'unread' | 'read' | 'archived';
export type NotificationBulkAction = 'read' | 'unread' | 'archive' | 'unarchive' | 'delete';

export type NotificationItem = {
  _id: string;
  title: string;
  message: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  isRead: boolean;
  readAt?: string;
  isArchived: boolean;
  archivedAt?: string;
  createdAt: string;
};

export type NotificationsPage = {
  data: NotificationItem[];
  unreadCount: number;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type NotificationFilters = {
  tab: NotificationTab;
  category: NotificationCategory | 'ALL';
  priority: NotificationPriority | 'ALL';
  startDate: string;
  endDate: string;
  search: string;
  page: number;
  limit?: number;
};

async function requestNotificationApi<T>(
  base: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(base.replace(/\/$/, '') + '/api/notifications' + path, {
    credentials: 'include',
    cache: 'no-store',
    ...init,
    headers: {
      ...authHeaders(),
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 401) {
    throw new Error('An authenticated BillWise session is required to manage notifications.');
  }
  const body = (await response.json().catch(() => ({}))) as { message?: string } & T;
  if (!response.ok) {
    throw new Error(body.message || 'Notifications service is unavailable. Please try again.');
  }
  return body;
}

export function loadNotifications(
  base: string,
  filters: NotificationFilters,
  signal?: AbortSignal,
): Promise<NotificationsPage> {
  const params = new URLSearchParams({
    tab: filters.tab,
    page: String(filters.page),
    limit: String(filters.limit ?? 10),
  });
  if (filters.category !== 'ALL') params.set('category', filters.category);
  if (filters.priority !== 'ALL') params.set('priority', filters.priority);
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.search.trim()) params.set('search', filters.search.trim());
  return requestNotificationApi<NotificationsPage>(base, '?' + params.toString(), { signal });
}

export async function loadUnreadNotificationCount(
  base: string,
  signal?: AbortSignal,
): Promise<number> {
  const res = await requestNotificationApi<{ data: { unreadCount: number } }>(
    base,
    '/unread-count',
    { signal },
  );
  return res.data.unreadCount;
}

export function markNotificationRead(
  base: string,
  id: string,
  isRead: boolean,
  signal?: AbortSignal,
) {
  return requestNotificationApi<{ data: NotificationItem }>(
    base,
    `/${encodeURIComponent(id)}/read`,
    { method: 'PATCH', body: JSON.stringify({ isRead }), signal },
  );
}

export function markAllNotificationsRead(base: string, signal?: AbortSignal) {
  return requestNotificationApi<{ data: { modifiedCount: number } }>(
    base,
    '/read-all',
    { method: 'PATCH', signal },
  );
}

export function archiveNotification(
  base: string,
  id: string,
  isArchived: boolean,
  signal?: AbortSignal,
) {
  return requestNotificationApi<{ data: NotificationItem }>(
    base,
    `/${encodeURIComponent(id)}/archive`,
    { method: 'PATCH', body: JSON.stringify({ isArchived }), signal },
  );
}

export function deleteNotification(base: string, id: string, signal?: AbortSignal) {
  return requestNotificationApi<{ data: { id: string } }>(
    base,
    `/${encodeURIComponent(id)}`,
    { method: 'DELETE', signal },
  );
}

export function bulkNotificationAction(
  base: string,
  ids: string[],
  action: NotificationBulkAction,
  signal?: AbortSignal,
) {
  return requestNotificationApi<{ data: { affectedCount: number } }>(
    base,
    '/bulk',
    { method: 'POST', body: JSON.stringify({ ids, action }), signal },
  );
}

export function syncNotifications(base: string, signal?: AbortSignal) {
  return requestNotificationApi<{ data: { created: number; skipped: number; unreadCount: number } }>(
    base,
    '/sync',
    { method: 'POST', signal },
  );
}
