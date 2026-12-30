import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive, Bell, Check, ChevronLeft, ChevronRight, CircleAlert, Inbox, MailOpen, RefreshCw, Trash2,
} from 'lucide-react';
import { NOTIFICATION_CATEGORY_LABELS, NotificationCard } from './NotificationCard';
import {
  archiveNotification, bulkNotificationAction, deleteNotification, loadNotifications,
  markAllNotificationsRead, markNotificationRead, syncNotifications,
  type NotificationBulkAction, type NotificationCategory, type NotificationFilters,
  type NotificationPriority, type NotificationsPage, type NotificationTab,
} from './notificationsApi';

const TABS: Array<{ id: NotificationTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'read', label: 'Read' },
  { id: 'archived', label: 'Archived' },
];

const CATEGORIES: NotificationCategory[] = [
  'BILL_REMINDER', 'OVERDUE_ALERT', 'CONSUMPTION_ANOMALY', 'GOAL_ALERT', 'SYSTEM',
];
const PRIORITIES: NotificationPriority[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

export const NotificationCenter = React.memo(function NotificationCenter({
  apiBase,
  initialData,
  initialError,
}: {
  apiBase: string;
  initialData?: NotificationsPage;
  initialError?: string;
}) {
  const [filters, setFilters] = useState<NotificationFilters>({
    tab: 'all',
    category: 'ALL',
    priority: 'ALL',
    startDate: '',
    endDate: '',
    search: '',
    page: 1,
    limit: 10,
  });
  const [searchInput, setSearchInput] = useState('');
  const [data, setData] = useState<NotificationsPage | undefined>(initialData);
  const [loading, setLoading] = useState(!initialData && !initialError);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters(prev => (prev.search === searchInput ? prev : { ...prev, search: searchInput, page: 1 }));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const invalidRange = Boolean(filters.startDate && filters.endDate && filters.startDate > filters.endDate);

  const fetchList = useCallback(async (signal?: AbortSignal) => {
    if (invalidRange) {
      setLoading(false);
      setError('Start date must not exceed end date.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const page = await loadNotifications(apiBase, filters, signal);
      if (!signal?.aborted) {
        setData(page);
        setSelectedIds([]);
      }
    } catch (err) {
      if (!signal?.aborted) {
        setError(err instanceof Error ? err.message : 'Could not load notifications.');
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [apiBase, filters, invalidRange]);

  useEffect(() => {
    if (initialData && refreshTick === 0 && !filters.search && filters.tab === 'all' &&
        filters.category === 'ALL' && filters.priority === 'ALL' && !filters.startDate && !filters.endDate) {
      return;
    }
    const controller = new AbortController();
    void fetchList(controller.signal);
    return () => controller.abort();
  }, [fetchList, refreshTick, initialData, filters]);

  const items = data?.data ?? [];
  const pagination = data?.pagination ?? { page: 1, limit: 10, total: 0, totalPages: 0 };
  const unreadCount = data?.unreadCount ?? 0;
  const allSelected = items.length > 0 && items.every(item => selectedIds.includes(item._id));

  const runAction = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      await fn();
      setStatusMessage(message);
      setRefreshTick(t => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleBulk = (action: NotificationBulkAction) => {
    if (!selectedIds.length) return;
    const labels: Record<NotificationBulkAction, string> = {
      read: 'Selected notifications marked as read.',
      unread: 'Selected notifications marked as unread.',
      archive: 'Selected notifications archived.',
      unarchive: 'Selected notifications unarchived.',
      delete: 'Selected notifications deleted.',
    };
    return runAction(() => bulkNotificationAction(apiBase, selectedIds, action), labels[action]);
  };

  return (
    <div className="nc-wrap">
      <section className="nc-panel" aria-label="Notification Center">
        <div className="nc-head">
          <div>
            <h2>
              <Bell size={20} aria-hidden />
              Notification Center
            </h2>
            <p className="nc-sub">
              {unreadCount} unread {unreadCount === 1 ? 'notification' : 'notifications'} · {pagination.total} total in view
            </p>
          </div>
          <div className="nc-actions">
            <button
              type="button"
              className="nc-btn"
              disabled={busy}
              onClick={() => runAction(() => syncNotifications(apiBase), 'Notifications synced with latest alerts and bills.')}
            >
              <RefreshCw size={14} aria-hidden />Sync alerts
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-primary"
              disabled={busy || unreadCount === 0}
              onClick={() => runAction(() => markAllNotificationsRead(apiBase), 'All notifications marked as read.')}
            >
              <Check size={14} aria-hidden />Mark all read
            </button>
          </div>
        </div>

        <div className="nc-tabs" role="tablist" aria-label="Notification status tabs">
          {TABS.map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filters.tab === tab.id}
              className="nc-tab"
              onClick={() => setFilters(prev => ({ ...prev, tab: tab.id, page: 1 }))}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="nc-filters">
          <input
            type="search"
            className="nc-input nc-search"
            placeholder="Search notifications..."
            aria-label="Search notifications"
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
          />
          <select
            className="nc-select"
            aria-label="Filter notifications by category"
            value={filters.category}
            onChange={e => setFilters(prev => ({ ...prev, category: e.target.value as NotificationCategory | 'ALL', page: 1 }))}
          >
            <option value="ALL">All categories</option>
            {CATEGORIES.map(cat => (
              <option key={cat} value={cat}>{NOTIFICATION_CATEGORY_LABELS[cat]}</option>
            ))}
          </select>
          <select
            className="nc-select"
            aria-label="Filter notifications by priority"
            value={filters.priority}
            onChange={e => setFilters(prev => ({ ...prev, priority: e.target.value as NotificationPriority | 'ALL', page: 1 }))}
          >
            <option value="ALL">All priorities</option>
            {PRIORITIES.map(level => (
              <option key={level} value={level}>{level.charAt(0) + level.slice(1).toLowerCase()}</option>
            ))}
          </select>
          <input
            type="date"
            className="nc-input"
            aria-label="Notifications from date"
            value={filters.startDate}
            max={filters.endDate || undefined}
            onChange={e => setFilters(prev => ({ ...prev, startDate: e.target.value, page: 1 }))}
          />
          <input
            type="date"
            className="nc-input"
            aria-label="Notifications to date"
            value={filters.endDate}
            min={filters.startDate || undefined}
            onChange={e => setFilters(prev => ({ ...prev, endDate: e.target.value, page: 1 }))}
          />
        </div>

        {items.length > 0 && (
          <div className="nc-bulk-bar">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => setSelectedIds(allSelected ? [] : items.map(i => i._id))}
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-blue-500"
              />
              <span>{selectedIds.length ? `${selectedIds.length} selected` : 'Select all on page'}</span>
            </label>
            {selectedIds.length > 0 && (
              <div className="nc-actions">
                <button type="button" className="nc-btn" disabled={busy} onClick={() => handleBulk('read')}>
                  <Check size={13} aria-hidden />Mark read
                </button>
                <button type="button" className="nc-btn" disabled={busy} onClick={() => handleBulk('unread')}>
                  <MailOpen size={13} aria-hidden />Mark unread
                </button>
                <button
                  type="button"
                  className="nc-btn"
                  disabled={busy}
                  onClick={() => handleBulk(filters.tab === 'archived' ? 'unarchive' : 'archive')}
                >
                  <Archive size={13} aria-hidden />{filters.tab === 'archived' ? 'Unarchive' : 'Archive'}
                </button>
                <button type="button" className="nc-btn nc-btn-danger" disabled={busy} onClick={() => handleBulk('delete')}>
                  <Trash2 size={13} aria-hidden />Delete
                </button>
              </div>
            )}
          </div>
        )}

        {statusMessage && (
          <div className="nc-feedback is-ok" role="status">
            <Check size={15} aria-hidden />{statusMessage}
          </div>
        )}
        {error && (
          <div className="nc-feedback is-err" role="alert">
            <CircleAlert size={15} aria-hidden />{error}
          </div>
        )}

        {loading ? (
          <div className="nc-skeleton" role="status">
            <span className="sr-only">Loading notifications</span>
            <i /><i /><i />
          </div>
        ) : !items.length ? (
          <div className="nc-empty">
            <Inbox size={22} aria-hidden />
            <p>No notifications match the current filters.</p>
          </div>
        ) : (
          <ul className="nc-list">
            {items.map(item => (
              <NotificationCard
                key={item._id}
                item={item}
                selected={selectedIds.includes(item._id)}
                busy={busy}
                onToggleSelect={id =>
                  setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))}
                onToggleRead={(id, isRead) =>
                  runAction(() => markNotificationRead(apiBase, id, isRead), isRead ? 'Marked as read.' : 'Marked as unread.')}
                onToggleArchive={(id, isArchived) =>
                  runAction(() => archiveNotification(apiBase, id, isArchived), isArchived ? 'Notification archived.' : 'Notification restored.')}
                onDelete={id =>
                  runAction(() => deleteNotification(apiBase, id), 'Notification deleted.')}
              />
            ))}
          </ul>
        )}

        {pagination.totalPages > 1 && (
          <footer className="nc-footer">
            <span>Page {pagination.page} of {pagination.totalPages} ({pagination.total} notifications)</span>
            <div className="nc-actions">
              <button
                type="button"
                className="nc-btn"
                aria-label="Previous notifications page"
                disabled={pagination.page <= 1 || loading}
                onClick={() => setFilters(prev => ({ ...prev, page: prev.page - 1 }))}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className="nc-btn"
                aria-label="Next notifications page"
                disabled={pagination.page >= pagination.totalPages || loading}
                onClick={() => setFilters(prev => ({ ...prev, page: prev.page + 1 }))}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </footer>
        )}
      </section>
    </div>
  );
});
