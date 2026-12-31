import React from 'react';
import { Clock, Edit2, Pause, Play, Repeat, Trash2, XCircle } from 'lucide-react';
import { AlertPriorityBadge } from './AlertPriorityBadge';
import { ReminderStatusBadge } from './ReminderStatusBadge';
import type { ReminderFrequency, ReminderItem } from './remindersApi';

const dateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
});

const FREQUENCY_LABELS: Record<ReminderFrequency, string> = {
  ONCE: 'One-time',
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
};

function formatDateTime(iso: string | null | undefined) {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? dateTimeFormatter.format(new Date(parsed)) : iso;
}

export const ReminderCard = React.memo(function ReminderCard({
  item,
  busy = false,
  onEdit,
  onSnooze,
  onPause,
  onResume,
  onCancel,
  onDelete,
}: {
  item: ReminderItem;
  busy?: boolean;
  onEdit: (item: ReminderItem) => void;
  onSnooze: (id: string, minutes: number) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const canModify = item.status !== 'CANCELLED' && item.status !== 'COMPLETED';
  const recurrenceText = item.frequency === 'ONCE'
    ? FREQUENCY_LABELS.ONCE
    : item.interval > 1
      ? `Every ${item.interval} (${FREQUENCY_LABELS[item.frequency]})`
      : FREQUENCY_LABELS[item.frequency];

  return (
    <li className="rm-card">
      <div className="rm-card-top">
        <ReminderStatusBadge status={item.status} />
        <AlertPriorityBadge priority={item.priority} />
        <span className="rm-freq-pill">
          <Repeat size={12} aria-hidden />
          {recurrenceText}
        </span>
        {item.type === 'BILL_DUE' && item.daysBeforeDue?.length > 0 && (
          <span className="rm-freq-pill">
            {item.daysBeforeDue.join(', ')}d before due
          </span>
        )}
        <span className="rm-next-run">
          <Clock size={12} aria-hidden />
          {item.nextRunAt ? `Next: ${formatDateTime(item.nextRunAt)}` : 'No upcoming run'} ({item.timeZone})
        </span>
      </div>

      <strong className="rm-card-title">{item.title}</strong>
      <p className="rm-card-msg">{item.message}</p>

      {item.status === 'FAILED' && item.lastError && (
        <p className="rm-card-err">
          Failed after {item.retryCount} retries: {item.lastError}
        </p>
      )}

      <div className="rm-card-actions">
        {canModify && (
          <>
            <button type="button" className="nc-btn" disabled={busy} onClick={() => onEdit(item)}>
              <Edit2 size={13} aria-hidden />Edit
            </button>
            <button type="button" className="nc-btn" disabled={busy} onClick={() => onSnooze(item._id, 60)}>
              Snooze +1h
            </button>
            {item.status === 'PAUSED' ? (
              <button type="button" className="nc-btn" disabled={busy} onClick={() => onResume(item._id)}>
                <Play size={13} aria-hidden />Resume
              </button>
            ) : (
              <button type="button" className="nc-btn" disabled={busy} onClick={() => onPause(item._id)}>
                <Pause size={13} aria-hidden />Pause
              </button>
            )}
            <button type="button" className="nc-btn" disabled={busy} onClick={() => onCancel(item._id)}>
              <XCircle size={13} aria-hidden />Cancel
            </button>
          </>
        )}
        <button type="button" className="nc-btn nc-btn-danger" disabled={busy} onClick={() => onDelete(item._id)}>
          <Trash2 size={13} aria-hidden />Delete
        </button>
      </div>
    </li>
  );
});
