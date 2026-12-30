import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { AlertPriorityBadge, PRIORITY_LABELS } from './AlertPriorityBadge';
import type { AlertSeverity, SmartAlert } from './analyticsApi';

const PRIORITIES: AlertSeverity[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

export function AlertPriorityModal({
  alert,
  saving = false,
  error = null,
  onClose,
  onSubmit,
}: {
  alert: SmartAlert | null;
  saving?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (alertId: string, priority: AlertSeverity, reason: string) => void;
}) {
  const [priority, setPriority] = useState<AlertSeverity>(alert?.severity ?? 'MEDIUM');
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!alert) return;
    setPriority(alert.severity);
    setReason('');
    setValidationError(null);
  }, [alert]);

  useEffect(() => {
    if (!alert) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [alert, saving, onClose]);

  if (!alert) return null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!PRIORITIES.includes(priority)) {
      setValidationError('Select a valid priority level.');
      return;
    }
    if (reason.trim().length > 300) {
      setValidationError('Reason must be 300 characters or fewer.');
      return;
    }
    setValidationError(null);
    onSubmit(alert.id, priority, reason.trim());
  };

  return (
    <div className="an-modal-backdrop" role="presentation" onClick={() => !saving && onClose()}>
      <div
        className="an-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="an-priority-modal-title"
        onClick={event => event.stopPropagation()}
      >
        <div className="an-modal-head">
          <div>
            <h4 id="an-priority-modal-title">Update alert priority</h4>
            <p className="an-section-sub">{alert.title}</p>
          </div>
          <button type="button" aria-label="Close priority modal" onClick={onClose} disabled={saving}>
            <X size={16} />
          </button>
        </div>

        <form className="an-modal-form" onSubmit={handleSubmit}>
          <div className="an-modal-current">
            <span>Current priority</span>
            <AlertPriorityBadge priority={alert.severity} />
          </div>

          <label className="an-modal-field">
            <span>New priority</span>
            <select
              aria-label="New alert priority"
              value={priority}
              onChange={e => setPriority(e.target.value as AlertSeverity)}
              disabled={saving}
            >
              {PRIORITIES.map(level => (
                <option key={level} value={level}>{PRIORITY_LABELS[level]}</option>
              ))}
            </select>
          </label>

          <label className="an-modal-field">
            <span>Reason (optional)</span>
            <textarea
              rows={3}
              maxLength={300}
              placeholder="Explain why priority is being updated..."
              value={reason}
              onChange={e => { setReason(e.target.value); setValidationError(null); }}
              disabled={saving}
            />
          </label>

          {(validationError || error) && (
            <p className="an-goal-error" role="alert">{validationError || error}</p>
          )}

          <div className="an-modal-actions">
            <button type="button" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="an-refresh" disabled={saving}>
              {saving ? 'Saving…' : 'Save priority'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
