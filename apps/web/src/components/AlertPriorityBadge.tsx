import React from 'react';
import { AlertTriangle, CircleAlert, Info, ShieldAlert } from 'lucide-react';
import type { AlertSeverity } from './analyticsApi';

export const PRIORITY_LABELS: Record<AlertSeverity, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

export const AlertPriorityBadge = React.memo(function AlertPriorityBadge({
  priority,
  showIcon = true,
}: {
  priority: AlertSeverity;
  showIcon?: boolean;
}) {
  const sevClass = priority.toLowerCase();
  const Icon = priority === 'CRITICAL'
    ? ShieldAlert
    : priority === 'HIGH'
      ? CircleAlert
      : priority === 'MEDIUM'
        ? AlertTriangle
        : Info;

  return (
    <span className={`an-sev-badge sev-${sevClass}`} data-priority={priority}>
      {showIcon && <Icon size={12} aria-hidden />}
      {PRIORITY_LABELS[priority]}
    </span>
  );
});
