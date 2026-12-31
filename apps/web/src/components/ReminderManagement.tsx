import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Check, CircleAlert, History, Inbox, Plus, RefreshCw } from 'lucide-react';
import { ReminderCard } from './ReminderCard';
import { ReminderStatusBadge } from './ReminderStatusBadge';
import {
  cancelReminderItem, createReminderItem, deleteReminderItem, loadReminderHistory, loadReminders,
  pauseReminderItem, resumeReminderItem, runDueRemindersNow, snoozeReminderItem, updateReminderItem,
  type ReminderDraft, type ReminderExecutionLog, type ReminderFilters, type ReminderFrequency,
  type ReminderItem, type RemindersPage, type ReminderStatus, type ReminderType,
} from './remindersApi';
import type { AlertSeverity } from './analyticsApi';

const FREQUENCIES: ReminderFrequency[] = ['ONCE', 'DAILY', 'WEEKLY', 'MONTHLY'];
const STATUS_FILTERS: Array<ReminderStatus | 'ALL'> = ['ALL', 'SCHEDULED', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED'];
const LEAD_DAY_OPTIONS = [1, 3, 5, 7];
const TIMEZONES = ['UTC', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo'];

const dayLabelFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
const logTimeFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
});

function defaultScheduledIso() {
  return new Date(Date.now() + 3600000).toISOString().slice(0, 16);
}

function emptyDraft(): ReminderDraft {
  return {
    title: '',
    message: '',
    type: 'CUSTOM',
    frequency: 'ONCE',
    interval: 1,
    daysBeforeDue: [1, 3, 5, 7],
    priority: 'MEDIUM',
    timeZone: 'UTC',
    scheduledAt: defaultScheduledIso(),
  };
}

export const ReminderManagement = React.memo(function ReminderManagement({
  apiBase,
  initialData,
  initialHistory,
  initialError,
  defaultView = 'list',
  defaultFormOpen = false,
}: {
  apiBase: string;
  initialData?: RemindersPage;
  initialHistory?: ReminderExecutionLog[];
  initialError?: string;
  defaultView?: 'list' | 'calendar';
  defaultFormOpen?: boolean;
}) {
  const [filters, setFilters] = useState<ReminderFilters>({
    status: 'ALL',
    frequency: 'ALL',
    search: '',
    sortBy: 'nextRunAt',
    sortOrder: 'asc',
    page: 1,
    limit: 20,
  });
  const [searchInput, setSearchInput] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>(defaultView);
  const [data, setData] = useState<RemindersPage | undefined>(initialData);
  const [history, setHistory] = useState<ReminderExecutionLog[]>(initialHistory ?? []);
  const [loading, setLoading] = useState(!initialData && !initialError);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(defaultFormOpen);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReminderDraft>(emptyDraft);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters(prev => (prev.search === searchInput ? prev : { ...prev, search: searchInput, page: 1 }));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const [page, logs] = await Promise.all([
        loadReminders(apiBase, filters, signal),
        loadReminderHistory(apiBase, signal).catch(() => []),
      ]);
      if (!signal?.aborted) {
        setData(page);
        setHistory(logs);
      }
    } catch (err) {
      if (!signal?.aborted) {
        setError(err instanceof Error ? err.message : 'Could not load reminders.');
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [apiBase, filters]);

  useEffect(() => {
    if (initialData && refreshTick === 0 && filters.status === 'ALL' &&
        filters.frequency === 'ALL' && !filters.search && filters.sortBy === 'nextRunAt') {
      return;
    }
    const controller = new AbortController();
    void fetchAll(controller.signal);
    return () => controller.abort();
  }, [fetchAll, refreshTick, initialData, filters]);

  const summary = data?.summary ?? { total: 0, upcoming: 0, completed: 0, paused: 0, failed: 0, cancelled: 0 };
  const items = data?.data ?? [];

  const runAction = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      await fn();
      setStatusMessage(message);
      setRefreshTick(t => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reminder operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setDraft(emptyDraft());
    setFormOpen(true);
    setError(null);
  };

  const openEdit = (item: ReminderItem) => {
    setEditingId(item._id);
    setDraft({
      title: item.title,
      message: item.message,
      type: item.type,
      frequency: item.frequency,
      interval: item.interval,
      daysBeforeDue: item.daysBeforeDue?.length ? item.daysBeforeDue : [1, 3, 5, 7],
      priority: item.priority,
      timeZone: item.timeZone || 'UTC',
      scheduledAt: (item.nextRunAt ?? item.scheduledAt).slice(0, 16),
    });
    setFormOpen(true);
    setError(null);
  };

  const handleSaveForm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.title.trim() || !draft.message.trim()) {
      setError('Reminder title and message are required.');
      return;
    }
    const isoDate = draft.scheduledAt.length === 16 ? draft.scheduledAt + ':00.000Z' : draft.scheduledAt;
    const payload: ReminderDraft = { ...draft, scheduledAt: isoDate };
    await runAction(
      () => (editingId ? updateReminderItem(apiBase, editingId, payload) : createReminderItem(apiBase, payload)),
      editingId ? 'Reminder updated.' : 'Reminder scheduled.',
    );
    setFormOpen(false);
    setEditingId(null);
  };

  const toggleLeadDay = (day: number) => {
    setDraft(prev => {
      const exists = prev.daysBeforeDue.includes(day);
      const next = exists ? prev.daysBeforeDue.filter(d => d !== day) : [...prev.daysBeforeDue, day];
      return { ...prev, daysBeforeDue: next.length ? next.sort((a, b) => b - a) : [day] };
    });
  };

  const upcomingSchedule = items.filter(item => item.status === 'SCHEDULED' && item.nextRunAt);
  const calendarGroups = new Map<string, ReminderItem[]>();
  for (const item of upcomingSchedule) {
    const key = item.nextRunAt!.slice(0, 10);
    calendarGroups.set(key, [...(calendarGroups.get(key) ?? []), item]);
  }

  return (
    <div className="rm-wrap">
      <section className="nc-panel" aria-label="Reminder Management">
        <div className="nc-head">
          <div>
            <h2>
              <Calendar size={20} aria-hidden />
              Reminder Scheduling Engine
            </h2>
            <p className="nc-sub">
              Schedule one-time, recurring and automatic 1, 3, 5 &amp; 7-day bill reminders
            </p>
          </div>
          <div className="nc-actions">
            <button
              type="button"
              className="nc-btn"
              disabled={busy}
              onClick={() => runAction(() => runDueRemindersNow(apiBase), 'Evaluated due and upcoming bill reminders.')}
            >
              <RefreshCw size={14} aria-hidden />Run due &amp; sync bills
            </button>
            <button type="button" className="nc-btn nc-btn-primary" onClick={openCreate}>
              <Plus size={14} aria-hidden />New reminder
            </button>
          </div>
        </div>

        <div className="rm-summary-grid" aria-label="Reminder summary">
          <div className="rm-summary-card"><span>Upcoming</span><strong>{summary.upcoming}</strong></div>
          <div className="rm-summary-card"><span>Completed</span><strong>{summary.completed}</strong></div>
          <div className="rm-summary-card"><span>Paused</span><strong>{summary.paused}</strong></div>
          <div className="rm-summary-card"><span>Failed</span><strong>{summary.failed}</strong></div>
        </div>

        {formOpen && (
          <form className="rm-form" onSubmit={handleSaveForm} aria-label={editingId ? 'Edit reminder' : 'Create reminder'}>
            <div className="rm-form-grid">
              <label className="rm-field">
                <span>Title</span>
                <input
                  className="nc-input"
                  value={draft.title}
                  onChange={e => setDraft(prev => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g. Monthly Water Meter Check"
                />
              </label>
              <label className="rm-field">
                <span>Reminder type</span>
                <select
                  className="nc-select"
                  value={draft.type}
                  onChange={e => setDraft(prev => ({ ...prev, type: e.target.value as ReminderType }))}
                >
                  <option value="CUSTOM">Custom reminder</option>
                  <option value="BILL_DUE">Upcoming bill due</option>
                  <option value="CONSUMPTION_CHECK">Consumption check</option>
                </select>
              </label>
              <label className="rm-field rm-field-wide">
                <span>Message</span>
                <input
                  className="nc-input"
                  value={draft.message}
                  onChange={e => setDraft(prev => ({ ...prev, message: e.target.value }))}
                  placeholder="Reminder notification message..."
                />
              </label>
              <label className="rm-field">
                <span>Frequency</span>
                <select
                  className="nc-select"
                  aria-label="Recurrence frequency"
                  value={draft.frequency}
                  onChange={e => setDraft(prev => ({ ...prev, frequency: e.target.value as ReminderFrequency }))}
                >
                  {FREQUENCIES.map(f => <option key={f} value={f}>{f}</option>)}
                </select>
              </label>
              <label className="rm-field">
                <span>Every (interval)</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  className="nc-input"
                  value={draft.interval}
                  onChange={e => setDraft(prev => ({ ...prev, interval: Math.max(1, Number(e.target.value) || 1) }))}
                />
              </label>
              <label className="rm-field">
                <span>Priority</span>
                <select
                  className="nc-select"
                  value={draft.priority}
                  onChange={e => setDraft(prev => ({ ...prev, priority: e.target.value as AlertSeverity }))}
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="CRITICAL">Critical</option>
                </select>
              </label>
              <label className="rm-field">
                <span>Scheduled date &amp; time (UTC)</span>
                <input
                  type="datetime-local"
                  className="nc-input"
                  value={draft.scheduledAt}
                  onChange={e => setDraft(prev => ({ ...prev, scheduledAt: e.target.value }))}
                />
              </label>
              <label className="rm-field">
                <span>Time zone</span>
                <select
                  className="nc-select"
                  value={draft.timeZone}
                  onChange={e => setDraft(prev => ({ ...prev, timeZone: e.target.value }))}
                >
                  {TIMEZONES.map(tz => <option key={tz} value={tz}>{tz}</option>)}
                </select>
              </label>
            </div>

            {draft.type === 'BILL_DUE' && (
              <div className="rm-lead-days" role="group" aria-label="Days before bill due date">
                <span>Notify days before due:</span>
                {LEAD_DAY_OPTIONS.map(day => (
                  <label key={day} className="rm-lead-opt">
                    <input
                      type="checkbox"
                      checked={draft.daysBeforeDue.includes(day)}
                      onChange={() => toggleLeadDay(day)}
                    />
                    {day}d
                  </label>
                ))}
              </div>
            )}

            <div className="nc-actions">
              <button type="submit" className="nc-btn nc-btn-primary" disabled={busy}>
                {editingId ? 'Save changes' : 'Create reminder'}
              </button>
              <button type="button" className="nc-btn" onClick={() => setFormOpen(false)} disabled={busy}>
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="nc-filters">
          <input
            type="search"
            className="nc-input nc-search"
            placeholder="Search reminders..."
            aria-label="Search reminders"
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
          />
          <select
            className="nc-select"
            aria-label="Filter reminders by status"
            value={filters.status}
            onChange={e => setFilters(prev => ({ ...prev, status: e.target.value as ReminderStatus | 'ALL', page: 1 }))}
          >
            {STATUS_FILTERS.map(s => <option key={s} value={s}>{s === 'ALL' ? 'All statuses' : s}</option>)}
          </select>
          <select
            className="nc-select"
            aria-label="Filter reminders by frequency"
            value={filters.frequency}
            onChange={e => setFilters(prev => ({ ...prev, frequency: e.target.value as ReminderFrequency | 'ALL', page: 1 }))}
          >
            <option value="ALL">All frequencies</option>
            {FREQUENCIES.map(f => <option key={f} value={f}>{f}</option>)}
          </select>
          <select
            className="nc-select"
            aria-label="Sort reminders"
            value={`${filters.sortBy}:${filters.sortOrder}`}
            onChange={e => {
              const [sortBy, sortOrder] = e.target.value.split(':') as [ReminderFilters['sortBy'], 'asc' | 'desc'];
              setFilters(prev => ({ ...prev, sortBy, sortOrder, page: 1 }));
            }}
          >
            <option value="nextRunAt:asc">Next run (soonest)</option>
            <option value="nextRunAt:desc">Next run (latest)</option>
            <option value="priority:desc">Priority (high to low)</option>
            <option value="createdAt:desc">Newest created</option>
          </select>
          <div className="rm-view-switch" role="group" aria-label="Reminder view mode">
            <button type="button" className={`nc-btn${viewMode === 'list' ? ' nc-btn-primary' : ''}`} onClick={() => setViewMode('list')}>
              List
            </button>
            <button type="button" className={`nc-btn${viewMode === 'calendar' ? ' nc-btn-primary' : ''}`} onClick={() => setViewMode('calendar')}>
              Calendar
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className="nc-feedback is-ok" role="status"><Check size={15} aria-hidden />{statusMessage}</div>
        )}
        {error && (
          <div className="nc-feedback is-err" role="alert"><CircleAlert size={15} aria-hidden />{error}</div>
        )}

        {loading ? (
          <div className="nc-skeleton" role="status"><span className="sr-only">Loading reminders</span><i /><i /><i /></div>
        ) : viewMode === 'calendar' ? (
          !calendarGroups.size ? (
            <div className="nc-empty"><Inbox size={22} aria-hidden /><p>No upcoming scheduled reminders.</p></div>
          ) : (
            <div className="rm-calendar" aria-label="Upcoming reminder calendar">
              {Array.from(calendarGroups.entries()).map(([dayKey, dayItems]) => (
                <div key={dayKey} className="rm-cal-day">
                  <h4>{dayLabelFormatter.format(new Date(dayKey + 'T00:00:00Z'))}</h4>
                  <ul>
                    {dayItems.map(item => (
                      <li key={item._id}>
                        <ReminderStatusBadge status={item.status} />
                        <strong>{item.title}</strong>
                        <span>{item.nextRunAt!.slice(11, 16)} UTC</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )
        ) : !items.length ? (
          <div className="nc-empty"><Inbox size={22} aria-hidden /><p>No reminders match the current filters.</p></div>
        ) : (
          <ul className="nc-list">
            {items.map(item => (
              <ReminderCard
                key={item._id}
                item={item}
                busy={busy}
                onEdit={openEdit}
                onSnooze={(id, mins) => runAction(() => snoozeReminderItem(apiBase, id, mins), 'Reminder snoozed.')}
                onPause={id => runAction(() => pauseReminderItem(apiBase, id), 'Reminder paused.')}
                onResume={id => runAction(() => resumeReminderItem(apiBase, id), 'Reminder resumed.')}
                onCancel={id => runAction(() => cancelReminderItem(apiBase, id), 'Reminder cancelled.')}
                onDelete={id => runAction(() => deleteReminderItem(apiBase, id), 'Reminder deleted.')}
              />
            ))}
          </ul>
        )}

        <div className="rm-history" aria-label="Reminder execution history">
          <div className="rm-history-head">
            <h3><History size={15} aria-hidden />Execution history</h3>
            <span className="nc-sub">{history.length} {history.length === 1 ? 'run' : 'runs'}</span>
          </div>
          {!history.length ? (
            <p className="nc-sub">No reminder executions recorded yet.</p>
          ) : (
            <ul className="rm-history-list">
              {history.slice(0, 8).map((entry, idx) => (
                <li key={`${entry.executionKey}:${idx}`} className="rm-history-item">
                  <span className={`rm-exec-pill exec-${entry.status.toLowerCase()}`}>{entry.status}</span>
                  <strong>{entry.title ?? 'Reminder'}</strong>
                  <span>Attempt #{entry.attempt}</span>
                  {entry.error && <span className="rm-card-err">{entry.error}</span>}
                  <time className="nc-time" dateTime={entry.executedAt}>
                    {logTimeFormatter.format(new Date(entry.executedAt))}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
});
