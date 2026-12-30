import React from 'react';
import { CheckCircle2, CircleAlert, Clock, PauseCircle, XCircle } from 'lucide-react';
import type { ReminderStatus } from './remindersApi';

const STATUS_LABELS: Record<ReminderStatus, string> = {
  SCHEDULED: 'Scheduled',
  PAUSED: 'Paused',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
};

export const ReminderStatusBadge = React.memo(function ReminderStatusBadge({
  status,
}: {
  status: ReminderStatus;
}) {
  const Icon = status === 'COMPLETED'
    ? CheckCircle2
    : status === 'FAILED'
      ? CircleAlert
      : status === 'PAUSED'
        ? PauseCircle
        : status === 'CANCELLED'
          ? XCircle
          : Clock;

  return (
    <span className={`rm-status-badge status-${status.toLowerCase()}`} data-status={status}>
      <Icon size={12} aria-hidden />
      {STATUS_LABELS[status]}
    </span>
  );
});
