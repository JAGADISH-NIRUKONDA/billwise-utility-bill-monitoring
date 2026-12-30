import React from 'react';
import { ArrowRight, History } from 'lucide-react';
import { AlertPriorityBadge } from './AlertPriorityBadge';
import type { AlertEscalationEvent } from './analyticsApi';

const historyTime = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
});

const sourceLabels: Record<AlertEscalationEvent['source'], string> = {
  AUTO: 'Auto',
  MANUAL: 'Manual',
  ESCALATION: 'Escalation',
};

function formatHistoryTime(timestamp: string) {
  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) ? historyTime.format(new Date(parsed)) : timestamp;
}

export const AlertEscalationHistory = React.memo(function AlertEscalationHistory({
  events,
  loading = false,
  error,
}: {
  events: AlertEscalationEvent[];
  loading?: boolean;
  error?: string;
}) {
  return (
    <div className="an-esc-history" aria-label="Alert escalation history">
      <div className="an-esc-head">
        <h4><History size={15} aria-hidden />Priority &amp; escalation history</h4>
        <span className="an-section-sub">{events.length} {events.length === 1 ? 'event' : 'events'}</span>
      </div>

      {error ? (
        <p className="an-esc-empty">{error}</p>
      ) : loading ? (
        <p className="an-esc-empty">Loading priority history...</p>
      ) : !events.length ? (
        <p className="an-esc-empty">No priority changes or escalations recorded yet.</p>
      ) : (
        <ul className="an-esc-list">
          {events.slice(0, 8).map((entry, idx) => (
            <li key={`${entry.alertId}:${entry.changedAt}:${idx}`} className="an-esc-item">
              <div className="an-esc-top">
                <strong className="an-esc-title">{entry.title}</strong>
                <span className="an-esc-source">{sourceLabels[entry.source] ?? entry.source}</span>
                <time className="an-alert-time" dateTime={entry.changedAt}>
                  {formatHistoryTime(entry.changedAt)}
                </time>
              </div>
              <div className="an-esc-change">
                {entry.fromPriority && (
                  <>
                    <AlertPriorityBadge priority={entry.fromPriority} showIcon={false} />
                    <ArrowRight size={13} aria-hidden />
                  </>
                )}
                <AlertPriorityBadge priority={entry.toPriority} />
                <span className="an-esc-reason">{entry.reason}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
