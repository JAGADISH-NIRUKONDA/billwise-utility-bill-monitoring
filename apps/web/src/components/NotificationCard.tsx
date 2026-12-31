import React from 'react';
import { Activity, Archive, ArchiveRestore, Bell, Check, CircleAlert, Clock, MailOpen, Target, Trash2 } from 'lucide-react';
import { AlertPriorityBadge } from './AlertPriorityBadge';
import type { NotificationCategory, NotificationItem } from './notificationsApi';

const timestampFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
});

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  BILL_REMINDER: 'Bill reminder',
  OVERDUE_ALERT: 'Overdue alert',
  CONSUMPTION_ANOMALY: 'Consumption anomaly',
  GOAL_ALERT: 'Goal alert',
  SYSTEM: 'System',
};

function CategoryIcon({ category }: { category: NotificationCategory }) {
  if (category === 'BILL_REMINDER') return <Clock size={14} aria-hidden />;
  if (category === 'OVERDUE_ALERT') return <CircleAlert size={14} aria-hidden />;
  if (category === 'CONSUMPTION_ANOMALY') return <Activity size={14} aria-hidden />;
  if (category === 'GOAL_ALERT') return <Target size={14} aria-hidden />;
  return <Bell size={14} aria-hidden />;
}

function formatTimestamp(iso: string) {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? timestampFormatter.format(new Date(parsed)) : iso;
}

export const NotificationCard = React.memo(function NotificationCard({
  item,
  selected,
  busy = false,
  onToggleSelect,
  onToggleRead,
  onToggleArchive,
  onDelete,
}: {
  item: NotificationItem;
  selected: boolean;
  busy?: boolean;
  onToggleSelect: (id: string) => void;
  onToggleRead: (id: string, isRead: boolean) => void;
  onToggleArchive: (id: string, isArchived: boolean) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <li className={`nc-card${!item.isRead ? ' is-unread' : ''}`}>
      <input
        type="checkbox"
        checked={selected}
        disabled={busy}
        aria-label={`Select notification ${item.title}`}
        onChange={() => onToggleSelect(item._id)}
        className="mt-1 h-4 w-4 rounded border-slate-600 bg-slate-950 text-blue-500"
      />
      <div className="nc-card-body">
        <div className="nc-card-top">
          <span className="nc-cat-pill">
            <CategoryIcon category={item.category} />
            {NOTIFICATION_CATEGORY_LABELS[item.category]}
          </span>
          <AlertPriorityBadge priority={item.priority} />
          {!item.isRead && <span className="nc-unread-badge">Unread</span>}
          <time className="nc-time" dateTime={item.createdAt}>{formatTimestamp(item.createdAt)}</time>
        </div>

        <strong className="nc-card-title">{item.title}</strong>
        <p className="nc-card-msg">{item.message}</p>

        <div className="nc-card-actions">
          <button
            type="button"
            className="nc-btn"
            disabled={busy}
            onClick={() => onToggleRead(item._id, !item.isRead)}
          >
            {item.isRead ? <MailOpen size={13} aria-hidden /> : <Check size={13} aria-hidden />}
            {item.isRead ? 'Mark unread' : 'Mark read'}
          </button>
          <button
            type="button"
            className="nc-btn"
            disabled={busy}
            onClick={() => onToggleArchive(item._id, !item.isArchived)}
          >
            {item.isArchived ? <ArchiveRestore size={13} aria-hidden /> : <Archive size={13} aria-hidden />}
            {item.isArchived ? 'Unarchive' : 'Archive'}
          </button>
          <button
            type="button"
            className="nc-btn nc-btn-danger"
            disabled={busy}
            onClick={() => onDelete(item._id)}
          >
            <Trash2 size={13} aria-hidden />
            Delete
          </button>
        </div>
      </div>
    </li>
  );
});
