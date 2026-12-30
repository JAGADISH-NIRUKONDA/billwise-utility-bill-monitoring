import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { AlertPriorityBadge } from './AlertPriorityBadge';
import { NOTIFICATION_CATEGORY_LABELS } from './NotificationCard';
import {
  loadNotifications, loadUnreadNotificationCount, markAllNotificationsRead, markNotificationRead,
  type NotificationItem,
} from './notificationsApi';

export const NotificationBell = React.memo(function NotificationBell({
  apiBase,
  onOpenCenter,
  initialUnreadCount = 0,
  initialOpen = false,
  initialItems,
}: {
  apiBase: string;
  onOpenCenter: () => void;
  initialUnreadCount?: number;
  initialOpen?: boolean;
  initialItems?: NotificationItem[];
}) {
  const [open, setOpen] = useState(initialOpen);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [items, setItems] = useState<NotificationItem[]>(initialItems ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshUnread = useCallback(async (signal?: AbortSignal) => {
    try {
      const count = await loadUnreadNotificationCount(apiBase, signal);
      setUnreadCount(count);
    } catch {
      // Keep existing badge count on background polling failures.
    }
  }, [apiBase]);

  const refreshDropdown = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const page = await loadNotifications(
        apiBase,
        { tab: 'all', category: 'ALL', priority: 'ALL', startDate: '', endDate: '', search: '', page: 1, limit: 5 },
        signal,
      );
      setItems(page.data);
      setUnreadCount(page.unreadCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    const controller = new AbortController();
    void refreshUnread(controller.signal);
    const timer = window.setInterval(() => {
      void refreshUnread(controller.signal);
    }, 30000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [refreshUnread]);

  useEffect(() => {
    if (!open || initialItems) return;
    const controller = new AbortController();
    void refreshDropdown(controller.signal);
    return () => controller.abort();
  }, [open, initialItems, refreshDropdown]);

  const handleMarkOneRead = async (id: string) => {
    try {
      await markNotificationRead(apiBase, id, true);
      setItems(prev => prev.map(item => (item._id === id ? { ...item, isRead: true } : item)));
      setUnreadCount(c => Math.max(0, c - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update notification.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead(apiBase);
      setItems(prev => prev.map(item => ({ ...item, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not mark all read.');
    }
  };

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div className="nc-bell-wrap">
      <button
        type="button"
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        className="relative rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:text-white hover:border-slate-700 transition cursor-pointer"
      >
        <Bell className="h-4 w-4" aria-hidden />
        {unreadCount > 0 && (
          <span className="nc-bell-count" aria-hidden="true">{badgeText}</span>
        )}
      </button>

      {open && (
        <div className="nc-dropdown" role="dialog" aria-label="Recent notifications">
          <div className="nc-dropdown-head">
            <strong>Notifications ({unreadCount} unread)</strong>
            <button
              type="button"
              className="nc-btn"
              disabled={unreadCount === 0}
              onClick={handleMarkAllRead}
            >
              <Check size={12} aria-hidden />Mark all read
            </button>
          </div>

          {error ? (
            <p className="nc-empty">{error}</p>
          ) : loading ? (
            <div className="nc-skeleton" role="status"><span className="sr-only">Loading notifications</span><i /><i /></div>
          ) : !items.length ? (
            <p className="nc-empty">No notifications yet.</p>
          ) : (
            <ul className="nc-dropdown-list">
              {items.map(item => (
                <li key={item._id} className={`nc-dropdown-item${!item.isRead ? ' is-unread' : ''}`}>
                  <div className="nc-card-top">
                    <span className="nc-cat-pill">{NOTIFICATION_CATEGORY_LABELS[item.category]}</span>
                    <AlertPriorityBadge priority={item.priority} showIcon={false} />
                  </div>
                  <strong className="nc-card-title">{item.title}</strong>
                  <p className="nc-card-msg">{item.message}</p>
                  {!item.isRead && (
                    <div>
                      <button type="button" className="nc-btn" onClick={() => handleMarkOneRead(item._id)}>
                        Mark read
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          <div className="nc-dropdown-foot">
            <button type="button" className="nc-btn" onClick={() => setOpen(false)}>Close</button>
            <button
              type="button"
              className="nc-btn nc-btn-primary"
              onClick={() => { setOpen(false); onOpenCenter(); }}
            >
              Open Notification Center
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
