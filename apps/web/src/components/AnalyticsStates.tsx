import React from 'react';
import { CircleAlert, Inbox, RefreshCw } from 'lucide-react';

export const AnalyticsSkeleton = React.memo(function AnalyticsSkeleton({
  rows = 3,
  label = 'Loading analytics data',
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div className="an-loading" role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => <i key={i} />)}
    </div>
  );
});

export const AnalyticsEmptyState = React.memo(function AnalyticsEmptyState({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="an-empty">
      <Inbox aria-hidden />
      <p>{message}</p>
      {actionLabel && onAction && (
        <button type="button" onClick={onAction}>{actionLabel}</button>
      )}
    </div>
  );
});

export const AnalyticsErrorBanner = React.memo(function AnalyticsErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="an-error an-error-recover" role="alert">
      <span className="an-error-msg">
        <CircleAlert size={18} aria-hidden />
        {message}
      </span>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden />Retry
        </button>
      )}
    </div>
  );
});
