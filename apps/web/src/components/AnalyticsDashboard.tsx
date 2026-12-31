import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { animate, motion, useReducedMotion } from 'framer-motion';
import { AnalyticsSkeleton } from './AnalyticsStates';
import { SmartInsightsSection } from './SmartInsightsSection';

const LazyAdvancedAnalyticsPanel = React.lazy(() => import('./AdvancedAnalyticsWidgets'));
import {
  Activity, ArrowDownRight, ArrowUpRight, Bell, CalendarDays, Check, ChevronLeft, ChevronRight,
  CircleAlert, Clock, Download, Droplets, Flame, Inbox, Minus, Moon, RefreshCw, ShieldAlert, Sun,
  TrendingUp, Upload, X, Zap,
} from 'lucide-react';
import { AlertEscalationHistory } from './AlertEscalationHistory';
import { AlertPriorityBadge, PRIORITY_LABELS } from './AlertPriorityBadge';
import { AlertPriorityModal } from './AlertPriorityModal';
import {
  escalateAlerts, exportConsumptionCsv, importConsumptionCsv, intervals, loadAlerts, loadAnalytics,
  loadAnomalyHistory, loadComparison, loadConsumptionGoals, loadElectricityHistory, loadGasHistory,
  loadNotificationPreferences, loadPeakUsage, loadRecords, loadSummary, loadWaterHistory,
  readingQuantity, saveConsumptionGoals, saveNotificationPreferences, sortSmartAlerts,
  summarizeAlertPriorities, updateAlertPriority, utilities,
  type AlertCategory, type AlertPriorityFilter, type AlertsData, type AlertSeverity,
  type AlertSortMode, type AnalyticsChart, type AnomalyHistoryData, type ChartInterval,
  type ComparisonData, type ComparisonItem, type ComparisonTrend, type ConsumptionGoalsMap,
  type CsvImportResult, type Filter, type Metric, type NotificationPreferences, type PeakUsageData,
  type PeakUsageItem, type RecordsPage, type SmartAlert, type Utility, type UtilityHistoryData,
} from './analyticsApi';

const icons = { electricity: Zap, water: Droplets, gas: Flame };
const labels = { electricity: 'Electricity', water: 'Water', gas: 'Gas', all: 'All utilities' };
const intervalLabels: Record<ChartInterval, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };
const alertTimestamp = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
});
const alertCategoryLabels: Record<AlertCategory, string> = {
  UPCOMING_BILL: 'Upcoming bill',
  OVERDUE_BILL: 'Overdue bill',
  HIGH_CONSUMPTION: 'High consumption',
  USAGE_ANOMALY: 'Abnormal usage',
  GENERAL: 'General alert',
};
const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const date = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const month = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

type Resource<T> = { data?: T; error?: string };
function useResource<T>(load: (signal: AbortSignal) => Promise<T>, refresh: number) {
  const [result, setResult] = useState<Resource<T>>({});
  useEffect(() => {
    const controller = new AbortController();
    setResult({});
    load(controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ data });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ error: error instanceof TypeError
        ? 'Could not reach BillWise. Check your connection and refresh.' : error.message });
    });
    return () => controller.abort();
  }, [load, refresh]);
  return result;
}

function Count({ value }: { value: number }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced || !ref.current) return;
    const control = animate(0, value, { duration: 0.65, ease: 'easeOut', onUpdate(n) {
      if (ref.current) ref.current.textContent = format.format(n);
    } });
    return () => control.stop();
  }, [value, reduced]);
  return <><span className="sr-only">{format.format(value)}</span>
    <span aria-hidden="true" ref={ref}>{format.format(value)}</span></>;
}

function Badge({ utility }: { utility: Utility }) {
  const Icon = icons[utility];
  return <span className={'an-icon ' + utility}><Icon size={20} aria-hidden /></span>;
}

function ChangeIndicator({
  trend, percentageChange, zeroBaseline, comparisonLabel,
}: {
  trend: ComparisonTrend | null;
  percentageChange: number | null;
  zeroBaseline?: boolean;
  comparisonLabel: string;
}) {
  if (!trend) return <>{comparisonLabel}</>;
  const Arrow = trend === 'increase' ? ArrowUpRight : trend === 'decrease' ? ArrowDownRight : Minus;
  const pct = percentageChange !== null && Number.isFinite(percentageChange) && !zeroBaseline
    ? format.format(Math.abs(percentageChange)) + '%'
    : trend === 'increase' ? 'Up' : trend === 'decrease' ? 'Down' : 'Unchanged';
  return <>
    <span className={trend}><Arrow size={15} aria-hidden />
      <span className="sr-only">{trend} </span>
      {pct}</span>{comparisonLabel}
  </>;
}

function Usage({ metric }: { metric: Metric }) {
  const { unit, total, average, trend, percentageChange } = metric;
  return <div className="an-metric">
    <div className="an-total">{total == null ? '—' : <Count value={total} />} <small>{unit}</small></div>
    <div className="an-change">
      {total == null ? 'No readings this month' : !trend ? 'No previous period' :
        <ChangeIndicator trend={trend} percentageChange={percentageChange} comparisonLabel="vs last month" />}
    </div>
    <div className="an-avg">Daily average <strong>{average == null ? '—' : format.format(average) + ' ' + unit}</strong></div>
  </div>;
}

export function KpiCard({ utility, result, index }: {
  utility: Utility; result: Resource<Metric[]>; index: number;
}) {
  const reduced = useReducedMotion();
  return <motion.article className={'an-card ' + utility}
    initial={reduced ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.32, delay: reduced ? 0 : index * 0.075 }}>
    <svg className="an-contours" viewBox="0 0 180 110" fill="none" aria-hidden>
      {Array.from({ length: 12 }, (_, i) => <path key={i} stroke="currentColor"
        d={`M0 ${-25 + i * 4} C90 ${-30 + i * 3}, 60 ${115 - i * 5}, 185 ${99 - i * 6}`} />)}
    </svg>
    <h3><Badge utility={utility} />{labels[utility]}</h3>
    {result.error ? <p className="an-unavailable">Usage unavailable</p>
      : !result.data ? <Skeleton /> : result.data.length
        ? result.data.map(metric => <Usage key={metric.unit} metric={metric} />)
        : <p className="an-unavailable">No readings this month</p>}
  </motion.article>;
}

function Skeleton() {
  return <div className="an-loading" role="status"><span className="sr-only">Loading usage</span><i /><i /><i /></div>;
}

function ComparisonMetric({ item }: { item: ComparisonItem }) {
  const { unit, currentTotal, previousTotal, percentageChange, trend } = item;
  const zeroBaseline = previousTotal === 0;
  return <div className="an-metric">
    <div className="an-total">
      {currentTotal === null ? '—' : format.format(currentTotal)} <small>{unit}</small>
    </div>
    <div className="an-change">
      {currentTotal === null ? 'No current-month readings'
        : previousTotal === null ? 'No previous-month data'
        : zeroBaseline ? (
          <ChangeIndicator trend={trend ?? (currentTotal > 0 ? 'increase' : 'unchanged')}
            percentageChange={null} zeroBaseline comparisonLabel={`from 0 ${unit}`} />
        ) : (
          <ChangeIndicator trend={trend} percentageChange={percentageChange} comparisonLabel="vs previous month" />
        )}
    </div>
    <div className="an-avg">
      Previous month <strong>{previousTotal === null ? '—' : `${format.format(previousTotal)} ${unit}`}</strong>
    </div>
  </div>;
}

type PeakDateMap = Partial<Record<Utility, string[]>>;

function isPeakReading(row: { utility: Utility; periodStart: string; periodEnd: string }, peakDates?: PeakDateMap) {
  const dates = peakDates?.[row.utility];
  if (!dates?.length) return false;
  const startDay = row.periodStart.slice(0, 10);
  const endDay = row.periodEnd.slice(0, 10);
  return startDay === endDay && dates.includes(startDay);
}

function PeakMetric({ item }: { item: PeakUsageItem }) {
  const peakDay = date.format(new Date(item.peakDate + 'T00:00:00Z'));
  const pct = item.percentageAboveAverage !== null && Number.isFinite(item.percentageAboveAverage)
    ? ` (+${format.format(item.percentageAboveAverage)}%)`
    : '';
  return <div className="an-metric">
    <div className="an-total">{format.format(item.peakTotal)} <small>{item.unit}</small></div>
    <div className="an-peak-date">Peak on <strong>{peakDay}</strong></div>
    <div className="an-change">
      {item.difference > 0 ? (
        <span className="increase">
          <TrendingUp size={14} aria-hidden />+{format.format(item.difference)} {item.unit}{pct}
        </span>
      ) : (
        <span className="unchanged">
          <Minus size={14} aria-hidden />0 {item.unit}
        </span>
      )}
      {item.averageDaily === 0 ? 'above 0 avg' : 'vs daily avg'}
    </div>
    <div className="an-avg">
      Daily average <strong>{format.format(item.averageDaily)} {item.unit}</strong>
    </div>
  </div>;
}

export function PeakUsage({
  result, startDate, endDate, onStartDate, onEndDate, onClear, invalidRange = false,
}: {
  result: Resource<PeakUsageData>;
  startDate: string;
  endDate: string;
  onStartDate: (value: string) => void;
  onEndDate: (value: string) => void;
  onClear: () => void;
  invalidRange?: boolean;
}) {
  const loading = !invalidRange && !result.error && !result.data;
  const rangeLabel = result.data?.startDate && result.data?.endDate
    ? `${date.format(new Date(result.data.startDate + 'T00:00:00Z'))} – ${date.format(new Date(result.data.endDate + 'T00:00:00Z'))}`
    : 'Highest daily consumption in range';

  return <section className="an-comparison" aria-label="Peak usage detection">
    <div className="an-section-head">
      <div>
        <h3>Peak usage detection</h3>
        <p className="an-section-sub">{rangeLabel}</p>
      </div>
      <div className="an-date-range" role="group" aria-label="Filter peak usage by date range">
        <label className="an-date-field">
          <span>From</span>
          <input type="date" aria-label="Peak usage from date" value={startDate} max={endDate || undefined}
            onChange={e => onStartDate(e.target.value)} />
        </label>
        <label className="an-date-field">
          <span>To</span>
          <input type="date" aria-label="Peak usage to date" value={endDate} min={startDate || undefined}
            onChange={e => onEndDate(e.target.value)} />
        </label>
        {(startDate || endDate) && <button type="button" onClick={onClear}>Clear</button>}
      </div>
    </div>
    {invalidRange ? (
      <p className="an-empty an-peak-msg"><CircleAlert aria-hidden />Start date must not exceed end date</p>
    ) : (
      <div className="an-grid" aria-busy={loading}>
        {utilities.map(utility => {
          const items = result.data?.items.filter(item => item.utility === utility) ?? [];
          return <article key={utility} className={'an-card ' + utility}>
            <svg className="an-contours" viewBox="0 0 180 110" fill="none" aria-hidden>
              {Array.from({ length: 12 }, (_, i) => <path key={i} stroke="currentColor"
                d={`M0 ${-25 + i * 4} C90 ${-30 + i * 3}, 60 ${115 - i * 5}, 185 ${99 - i * 6}`} />)}
            </svg>
            <h3><Badge utility={utility} />{labels[utility]}</h3>
            {result.error ? <p className="an-unavailable">Peak usage unavailable</p>
              : !result.data ? <Skeleton />
              : items.length ? items.map(item => <PeakMetric key={item.unit} item={item} />)
              : <p className="an-unavailable">No daily readings in range</p>}
          </article>;
        })}
      </div>
    )}
  </section>;
}

export function ComparisonCard({ utility, result, items }: {
  utility: Utility; result: Resource<ComparisonData>; items: ComparisonItem[];
}) {
  return <article className={'an-card ' + utility}>
    <svg className="an-contours" viewBox="0 0 180 110" fill="none" aria-hidden>
      {Array.from({ length: 12 }, (_, i) => <path key={i} stroke="currentColor"
        d={`M0 ${-25 + i * 4} C90 ${-30 + i * 3}, 60 ${115 - i * 5}, 185 ${99 - i * 6}`} />)}
    </svg>
    <h3><Badge utility={utility} />{labels[utility]}</h3>
    {result.error ? <p className="an-unavailable">Comparison unavailable</p>
      : !result.data ? <Skeleton />
      : items.length ? items.map(item => <ComparisonMetric key={item.unit} item={item} />)
      : <p className="an-unavailable">No comparison data</p>}
  </article>;
}

export function UtilityComparison({ result }: { result: Resource<ComparisonData> }) {
  const loading = !result.error && !result.data;
  const currentPeriod = result.data?.periods.find(p => p.period === 'current');
  const baselinePeriod = result.data?.periods.find(p => p.period === 'baseline');
  const rangeLabel = currentPeriod && baselinePeriod
    ? `${date.format(new Date(currentPeriod.startDate + 'T00:00:00Z'))} – ${date.format(new Date(currentPeriod.endDate + 'T00:00:00Z'))} vs ${date.format(new Date(baselinePeriod.startDate + 'T00:00:00Z'))} – ${date.format(new Date(baselinePeriod.endDate + 'T00:00:00Z'))}`
    : 'Current month vs previous month';

  return <section className="an-comparison" aria-label="Utility comparison">
    <div className="an-section-head">
      <div>
        <h3>Utility comparison</h3>
        <p className="an-section-sub">{rangeLabel}</p>
      </div>
    </div>
    <div className="an-grid" aria-busy={loading}>
      {utilities.map(utility => {
        const items = result.data?.items.filter(item => item.utility === utility) ?? [];
        return <ComparisonCard key={utility} utility={utility} result={result} items={items} />;
      })}
    </div>
  </section>;
}

type EfficiencyState = {
  status: 'improved' | 'stable' | 'increased' | null;
  label: string;
  detail: string;
};

export function getEfficiencyState(item: ComparisonItem): EfficiencyState {
  const { currentTotal, previousTotal, percentageChange, trend, unit } = item;
  if (currentTotal === null) {
    return { status: null, label: 'No data', detail: 'No current-month readings' };
  }
  if (previousTotal === null) {
    return { status: null, label: 'No baseline', detail: 'No previous-month data' };
  }
  if (previousTotal === 0) {
    if (currentTotal === 0) {
      return { status: 'stable', label: 'Stable', detail: '0% vs previous month' };
    }
    return { status: 'increased', label: 'Increased', detail: `+${format.format(currentTotal)} ${unit} from 0 ${unit}` };
  }
  const pct = percentageChange !== null && Number.isFinite(percentageChange)
    ? percentageChange
    : Number((((currentTotal - previousTotal) / previousTotal) * 100).toFixed(2));
  const resolved = trend ?? (currentTotal < previousTotal ? 'decrease' : currentTotal > previousTotal ? 'increase' : 'unchanged');
  if (resolved === 'decrease') {
    return { status: 'improved', label: 'Improved', detail: `${format.format(Math.abs(pct))}% lower usage` };
  }
  if (resolved === 'increase') {
    return { status: 'increased', label: 'Increased', detail: `+${format.format(Math.abs(pct))}% higher usage` };
  }
  return { status: 'stable', label: 'Stable', detail: '0% change vs previous month' };
}

function EfficiencyMetric({ item }: { item: ComparisonItem }) {
  const eff = getEfficiencyState(item);
  const Icon = eff.status === 'improved' ? ArrowDownRight : eff.status === 'increased' ? ArrowUpRight : Minus;
  return <div className="an-metric">
    <div className="an-eff-row">
      <span className={`an-eff-badge ${eff.status ? 'eff-' + eff.status : 'eff-neutral'}`}>
        <Icon size={14} aria-hidden />{eff.label}
      </span>
      <span className="an-eff-detail">{eff.detail}</span>
    </div>
    <div className="an-avg">
      Current vs prior{' '}
      <strong>
        {item.currentTotal === null ? '—' : `${format.format(item.currentTotal)} ${item.unit}`}
        {' / '}
        {item.previousTotal === null ? '—' : `${format.format(item.previousTotal)} ${item.unit}`}
      </strong>
    </div>
  </div>;
}

type GoalProgress = {
  status: 'within' | 'near' | 'exceeded' | null;
  label: string;
  pct: number;
  barPct: number;
};

export function getGoalProgress(current: number | null, goal: number | null | undefined): GoalProgress {
  if (!goal || !Number.isFinite(goal) || goal <= 0) {
    return { status: null, label: 'No goal', pct: 0, barPct: 0 };
  }
  const usage = current ?? 0;
  const pct = Number(((usage / goal) * 100).toFixed(1));
  const barPct = Math.min(100, Math.max(0, pct));
  if (usage > goal) return { status: 'exceeded', label: 'Exceeded', pct, barPct };
  if (pct >= 80) return { status: 'near', label: 'Near Limit', pct, barPct };
  return { status: 'within', label: 'Within Limit', pct, barPct };
}

const defaultGoalUnits: Record<Utility, string> = { electricity: 'kWh', water: 'L', gas: 'm³' };

export function ConsumptionGoals({
  summaries, userKey, initialGoals, defaultEditing = null,
}: {
  summaries: Record<Utility, Resource<Metric[]>>;
  userKey?: string;
  initialGoals?: ConsumptionGoalsMap;
  defaultEditing?: Utility | null;
}) {
  const [goals, setGoals] = useState<ConsumptionGoalsMap>(() => initialGoals ?? loadConsumptionGoals(userKey));
  const [editing, setEditing] = useState<Utility | null>(defaultEditing);
  const [draft, setDraft] = useState(() => (defaultEditing ? String(goals[defaultEditing] ?? '') : ''));
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    const loaded = initialGoals ?? loadConsumptionGoals(userKey);
    setGoals(loaded);
    setEditing(defaultEditing);
    setDraft(defaultEditing ? String(loaded[defaultEditing] ?? '') : '');
    setValidationError(null);
  }, [userKey, initialGoals, defaultEditing]);

  const startEdit = (utility: Utility) => {
    setEditing(utility);
    setDraft(goals[utility] ? String(goals[utility]) : '');
    setValidationError(null);
  };

  const handleSave = (utility: Utility) => {
    const parsed = Number(draft.trim());
    if (!draft.trim() || !Number.isFinite(parsed) || parsed <= 0) {
      setValidationError('Enter a positive goal greater than 0.');
      return;
    }
    const next = saveConsumptionGoals({ ...goals, [utility]: parsed }, userKey);
    setGoals(next);
    setEditing(null);
    setValidationError(null);
  };

  const handleRemove = (utility: Utility) => {
    const next = { ...goals };
    delete next[utility];
    setGoals(saveConsumptionGoals(next, userKey));
    setEditing(null);
    setValidationError(null);
  };

  return <section className="an-comparison" aria-label="Monthly consumption goals">
    <div className="an-section-head">
      <div>
        <h3>Monthly consumption goals</h3>
        <p className="an-section-sub">
          Track monthly limits · Saved locally in this browser for your account (local-only persistence)
        </p>
      </div>
    </div>
    <div className="an-grid">
      {utilities.map(utility => {
        const res = summaries[utility];
        const metric = res.data?.[0];
        const unit = metric?.unit ?? defaultGoalUnits[utility];
        const current = metric?.total ?? null;
        const goal = goals[utility];
        const progress = getGoalProgress(current, goal);
        const isEditing = editing === utility;

        return <article key={utility} className={'an-card ' + utility}>
          <svg className="an-contours" viewBox="0 0 180 110" fill="none" aria-hidden>
            {Array.from({ length: 12 }, (_, i) => <path key={i} stroke="currentColor"
              d={`M0 ${-25 + i * 4} C90 ${-30 + i * 3}, 60 ${115 - i * 5}, 185 ${99 - i * 6}`} />)}
          </svg>
          <div className="an-goal-head">
            <h3><Badge utility={utility} />{labels[utility]}</h3>
            {!isEditing && (
              <button type="button" className="an-goal-btn" onClick={() => startEdit(utility)}>
                {goal ? 'Edit' : 'Set goal'}
              </button>
            )}
          </div>
          {res.error ? <p className="an-unavailable">Goal tracking unavailable</p>
            : !res.data ? <Skeleton />
            : isEditing ? (
              <div className="an-goal-form">
                <label className="an-date-field">
                  <span>Monthly limit ({unit})</span>
                  <input type="number" min="0" step="any"
                    aria-label={`${labels[utility]} monthly goal in ${unit}`}
                    value={draft} onChange={e => { setDraft(e.target.value); setValidationError(null); }} />
                </label>
                {validationError && <p className="an-goal-error" role="alert">{validationError}</p>}
                <div className="an-goal-actions">
                  <button type="button" className="an-refresh" onClick={() => handleSave(utility)}>Save</button>
                  <button type="button" onClick={() => { setEditing(null); setValidationError(null); }}>Cancel</button>
                  {goal && <button type="button" onClick={() => handleRemove(utility)}>Clear</button>}
                </div>
              </div>
            ) : goal ? (
              <div className="an-metric">
                <div className="an-eff-row">
                  <span className={`an-eff-badge goal-${progress.status}`}>{progress.label}</span>
                  <span className="an-eff-detail">{format.format(progress.pct)}%</span>
                </div>
                <div className="an-goal-values">
                  <strong>{format.format(current ?? 0)}</strong> / {format.format(goal)} {unit}
                </div>
                <div className="an-goal-track" role="progressbar" aria-valuenow={Math.round(progress.pct)}
                  aria-valuemin={0} aria-valuemax={100} aria-label={`${labels[utility]} monthly goal progress`}>
                  <span className={`an-goal-fill goal-${progress.status}`} style={{ width: `${progress.barPct}%` }} />
                </div>
              </div>
            ) : (
              <div className="an-metric">
                <div className="an-total">
                  {current === null ? '—' : format.format(current)} <small>{unit}</small>
                </div>
                <p className="an-goal-empty">No monthly goal set</p>
              </div>
            )}
        </article>;
      })}
    </div>
  </section>;
}

export function UsageEfficiency({ result }: { result: Resource<ComparisonData> }) {
  const loading = !result.error && !result.data;
  const currentPeriod = result.data?.periods.find(p => p.period === 'current');
  const baselinePeriod = result.data?.periods.find(p => p.period === 'baseline');
  const rangeLabel = currentPeriod && baselinePeriod
    ? `${date.format(new Date(currentPeriod.startDate + 'T00:00:00Z'))} – ${date.format(new Date(currentPeriod.endDate + 'T00:00:00Z'))} vs ${date.format(new Date(baselinePeriod.startDate + 'T00:00:00Z'))} – ${date.format(new Date(baselinePeriod.endDate + 'T00:00:00Z'))} · Reduced usage indicates improvement`
    : 'Equivalent period comparison · Reduced usage indicates improvement';

  return <section className="an-comparison" aria-label="Usage efficiency indicators">
    <div className="an-section-head">
      <div>
        <h3>Usage efficiency indicators</h3>
        <p className="an-section-sub">{rangeLabel}</p>
      </div>
    </div>
    <div className="an-grid" aria-busy={loading}>
      {utilities.map(utility => {
        const items = result.data?.items.filter(item => item.utility === utility) ?? [];
        return <article key={utility} className={'an-card ' + utility}>
          <svg className="an-contours" viewBox="0 0 180 110" fill="none" aria-hidden>
            {Array.from({ length: 12 }, (_, i) => <path key={i} stroke="currentColor"
              d={`M0 ${-25 + i * 4} C90 ${-30 + i * 3}, 60 ${115 - i * 5}, 185 ${99 - i * 6}`} />)}
          </svg>
          <h3><Badge utility={utility} />{labels[utility]}</h3>
          {result.error ? <p className="an-unavailable">Efficiency indicators unavailable</p>
            : !result.data ? <Skeleton />
            : items.length ? items.map(item => <EfficiencyMetric key={item.unit} item={item} />)
            : <p className="an-unavailable">No comparison data</p>}
        </article>;
      })}
    </div>
  </section>;
}

export function ConsumptionChart({
  result, utility, interval, onUtility, onInterval, defaultHoveredIndex = null,
}: {
  result: Resource<AnalyticsChart>;
  utility: Utility;
  interval: ChartInterval;
  onUtility: (utility: Utility) => void;
  onInterval: (interval: ChartInterval) => void;
  defaultHoveredIndex?: number | null;
}) {
  const [unitIndex, setUnitIndex] = useState(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(defaultHoveredIndex);
  useEffect(() => { setUnitIndex(0); setHoveredIndex(defaultHoveredIndex); }, [utility, interval, result.data, defaultHoveredIndex]);

  const seriesList = result.data?.series ?? [];
  const activeSeries = seriesList[unitIndex] ?? seriesList[0];
  const points = activeSeries?.points ?? [];
  const hasValues = points.some(point => point.total !== null);

  const width = 720;
  const height = 220;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const maxVal = points.reduce((max, p) => (p.total !== null && p.total > max ? p.total : max), 0);
  const scaleMax = maxVal > 0 ? maxVal : 1;
  const colW = points.length ? plotW / points.length : plotW;
  const barW = Math.min(38, Math.max(12, colW * 0.56));
  const hoveredPoint = hoveredIndex !== null ? points[hoveredIndex] : undefined;
  const tooltipPct = hoveredIndex !== null && points.length ? ((hoveredIndex + 0.5) / points.length) * 100 : 50;
  const tooltipAlign = hoveredIndex === null || points.length <= 2 ? 'center'
    : hoveredIndex === 0 ? 'left' : hoveredIndex === points.length - 1 ? 'right' : 'center';

  const rangeText = result.data?.startDate && result.data?.endDate
    ? `${date.format(new Date(result.data.startDate + 'T00:00:00Z'))} – ${date.format(new Date(result.data.endDate + 'T00:00:00Z'))}`
    : `${intervalLabels[interval]} consumption`;

  return <section className={'an-chart-card ' + utility} aria-label="Interactive consumption chart">
    <div className="an-head">
      <div>
        <h3><Badge utility={utility} />{labels[utility]} consumption</h3>
        <p className="an-chart-sub">
          {rangeText}{activeSeries ? ` · ${activeSeries.unit}` : ''}
        </p>
      </div>
      <div className="an-chart-controls">
        <div className="an-filters" role="group" aria-label="Select utility">
          {utilities.map(item => <button key={item} type="button" aria-pressed={utility === item}
            onClick={() => onUtility(item)}>{labels[item]}</button>)}
        </div>
        <div className="an-filters" role="group" aria-label="Select interval">
          {intervals.map(item => <button key={item} type="button" aria-pressed={interval === item}
            onClick={() => onInterval(item)}>{intervalLabels[item]}</button>)}
        </div>
        {seriesList.length > 1 && <div className="an-filters" role="group" aria-label="Select unit">
          {seriesList.map((item, idx) => <button key={item.unit} type="button" aria-pressed={idx === unitIndex}
            onClick={() => { setUnitIndex(idx); setHoveredIndex(null); }}>{item.unit}</button>)}
        </div>}
      </div>
    </div>

    {result.error ? <p className="an-empty"><CircleAlert aria-hidden />Chart unavailable</p>
      : !result.data ? <div className="an-chart-loading"><Skeleton /></div>
      : !activeSeries || !hasValues ? (
        <p className="an-empty"><Inbox aria-hidden />No {labels[utility].toLowerCase()} consumption data for this {interval} period</p>
      ) : (
        <div className="an-chart-body" onMouseLeave={() => setHoveredIndex(null)}>
          {hoveredPoint && (
            <div className={'an-tooltip ' + tooltipAlign} role="status" style={{ left: `${tooltipPct}%` }}>
              <span className="an-tooltip-date">{hoveredPoint.tooltipLabel}</span>
              <strong className="an-tooltip-val">
                {hoveredPoint.total === null ? 'No reading' : `${format.format(hoveredPoint.total)} ${activeSeries.unit}`}
              </strong>
              {hoveredPoint.percentageChange !== null && (
                <span className={hoveredPoint.percentageChange > 0 ? 'increase' : hoveredPoint.percentageChange < 0 ? 'decrease' : ''}>
                  {hoveredPoint.percentageChange > 0 ? '+' : ''}{format.format(hoveredPoint.percentageChange)}%
                </span>
              )}
            </div>
          )}
          <svg viewBox={`0 0 ${width} ${height}`} className="an-chart-svg" role="img"
            aria-label={`${labels[utility]} ${interval} consumption chart in ${activeSeries.unit}`}>
            <defs>
              <linearGradient id={`barFill-${utility}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity="0.95" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0.35" />
              </linearGradient>
            </defs>
            {[0, 0.33, 0.67, 1].map((tick, i) => {
              const y = padTop + plotH * (1 - tick);
              const val = maxVal === 0 ? (i === 0 ? 0 : null) : scaleMax * tick;
              return <g key={tick}>
                <line x1={padLeft} x2={width - padRight} y1={y} y2={y} className="an-grid-line" />
                {val !== null && <text x={padLeft - 10} y={y + 4} textAnchor="end" className="an-axis-label">
                  {format.format(Number(val.toPrecision(3)))}
                </text>}
              </g>;
            })}
            {points.map((point, index) => {
              const xCenter = padLeft + colW * (index + 0.5);
              const barX = xCenter - barW / 2;
              const isHovered = hoveredIndex === index;
              const hasValue = point.total !== null;
              const barH = !hasValue ? 0 : point.total === 0 ? 3 : Math.max(4, (point.total! / scaleMax) * plotH);
              const barY = padTop + plotH - barH;
              const valueText = hasValue ? `${format.format(point.total!)} ${activeSeries.unit}` : 'No reading';
              return <g key={point.key} className={'an-bar-group' + (isHovered ? ' is-active' : '')}
                tabIndex={0} role="button" aria-label={`${point.tooltipLabel}: ${valueText}`}
                onMouseEnter={() => setHoveredIndex(index)}
                onFocus={() => setHoveredIndex(index)}
                onBlur={() => setHoveredIndex(prev => (prev === index ? null : prev))}>
                <title>{`${point.tooltipLabel}: ${valueText}`}</title>
                <rect x={padLeft + colW * index} y={padTop} width={colW} height={plotH}
                  className={isHovered ? 'an-col-highlight' : 'an-col-hit'} />
                {hasValue ? (
                  <rect x={barX} y={barY} width={barW} height={barH} rx={Math.min(6, barW / 2)}
                    fill={`url(#barFill-${utility})`} className="an-bar" />
                ) : (
                  <line x1={barX} x2={barX + barW} y1={padTop + plotH - 1} y2={padTop + plotH - 1}
                    className="an-bar-missing" />
                )}
                {isHovered && hasValue && <circle cx={xCenter} cy={barY} r={4} className="an-bar-dot" />}
                <text x={xCenter} y={height - 10} textAnchor="middle" className="an-axis-label">
                  {point.label}
                </text>
              </g>;
            })}
          </svg>
        </div>
      )}
  </section>;
}

function AlertCategoryIcon({ category }: { category: AlertCategory }) {
  if (category === 'UPCOMING_BILL') return <Clock size={16} aria-hidden />;
  if (category === 'OVERDUE_BILL') return <CircleAlert size={16} aria-hidden />;
  if (category === 'HIGH_CONSUMPTION' || category === 'USAGE_ANOMALY') return <Activity size={16} aria-hidden />;
  return <Bell size={16} aria-hidden />;
}

function formatAlertTime(timestamp: string) {
  const parsed = Date.parse(timestamp);
  if (!Number.isFinite(parsed)) return timestamp;
  return timestamp.endsWith('T00:00:00.000Z')
    ? date.format(new Date(parsed))
    : alertTimestamp.format(new Date(parsed));
}

const preferenceItems: Array<{ key: keyof NotificationPreferences; label: string; hint: string }> = [
  { key: 'upcomingBills', label: 'Upcoming bill reminders', hint: 'Notify before bill due dates' },
  { key: 'overdueBills', label: 'Overdue bill alerts', hint: 'Notify when a payment is past due' },
  { key: 'abnormalConsumption', label: 'Abnormal consumption alerts', hint: 'Notify on usage spikes or drops' },
  { key: 'monthlySummary', label: 'Monthly usage summaries', hint: 'Monthly overview of utility usage' },
];

export function NotificationPreferencesPanel({
  userKey, initialPreferences, defaultSaved = false,
}: {
  userKey?: string;
  initialPreferences?: NotificationPreferences;
  defaultSaved?: boolean;
}) {
  const [prefs, setPrefs] = useState<NotificationPreferences>(() =>
    initialPreferences ?? loadNotificationPreferences(userKey));
  const [saved, setSaved] = useState(defaultSaved);

  useEffect(() => {
    setPrefs(initialPreferences ?? loadNotificationPreferences(userKey));
    setSaved(defaultSaved);
  }, [userKey, initialPreferences, defaultSaved]);

  const toggle = (key: keyof NotificationPreferences) => {
    setPrefs(prev => ({ ...prev, [key]: !prev[key] }));
    setSaved(false);
  };

  const handleSave = () => {
    saveNotificationPreferences(prefs, userKey);
    setSaved(true);
  };

  return <div className="an-prefs" aria-label="Notification preferences">
    <div className="an-prefs-head">
      <div>
        <h4>Notification preferences</h4>
        <p className="an-section-sub">Choose which alerts and summaries appear in your dashboard</p>
      </div>
    </div>
    <div className="an-pref-grid">
      {preferenceItems.map(item => (
        <div key={item.key} className="an-pref-item">
          <div>
            <span className="an-pref-label">{item.label}</span>
            <span className="an-pref-hint">{item.hint}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs[item.key]}
            aria-label={item.label}
            className="an-switch"
            onClick={() => toggle(item.key)}
          >
            <span className="an-switch-thumb" aria-hidden />
          </button>
        </div>
      ))}
    </div>
    <div className="an-prefs-foot">
      <button type="button" className="an-refresh" onClick={handleSave}>Save Preferences</button>
      {saved && (
        <span className="an-save-status" role="status">
          <Check size={15} aria-hidden />Preferences saved
        </span>
      )}
    </div>
  </div>;
}

const PRIORITY_CARD_ORDER: AlertSeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

export function SmartAlerts({
  result,
  userKey,
  apiBase = '',
  onRefresh,
  defaultPriorityFilter = 'ALL',
  defaultSortMode = 'newest',
}: {
  result: Resource<AlertsData>;
  userKey?: string;
  apiBase?: string;
  onRefresh?: () => void;
  defaultPriorityFilter?: AlertPriorityFilter;
  defaultSortMode?: AlertSortMode;
}) {
  const [priorityFilter, setPriorityFilter] = useState<AlertPriorityFilter>(defaultPriorityFilter);
  const [sortMode, setSortMode] = useState<AlertSortMode>(defaultSortMode);
  const [editingAlert, setEditingAlert] = useState<SmartAlert | null>(null);
  const [savingPriority, setSavingPriority] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const allAlerts = result.data?.alerts ?? [];
  const summary = result.data?.summary ?? summarizeAlertPriorities(allAlerts);
  const filteredAlerts = priorityFilter === 'ALL'
    ? allAlerts
    : allAlerts.filter(alert => alert.severity === priorityFilter);
  const visibleAlerts = sortSmartAlerts(filteredAlerts, sortMode);
  const criticalAlerts = allAlerts.filter(alert => alert.severity === 'CRITICAL');
  const unreadCount = result.data?.unreadCount;
  const historyEvents = result.data?.history ?? [];

  const handleSavePriority = async (alertId: string, priority: AlertSeverity, reason: string) => {
    setSavingPriority(true);
    setActionError(null);
    setActionStatus(null);
    try {
      const updated = await updateAlertPriority(apiBase, alertId, priority, reason);
      setEditingAlert(null);
      setActionStatus(updated.changed
        ? `Alert priority updated to ${PRIORITY_LABELS[updated.priority]}.`
        : `Alert priority remains ${PRIORITY_LABELS[updated.priority]}.`);
      onRefresh?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update alert priority.');
    } finally {
      setSavingPriority(false);
    }
  };

  const handleEscalate = async () => {
    setEscalating(true);
    setActionError(null);
    setActionStatus(null);
    try {
      const outcome = await escalateAlerts(apiBase);
      setActionStatus(outcome.escalated > 0
        ? `Escalated ${outcome.escalated} ${outcome.escalated === 1 ? 'alert' : 'alerts'}.`
        : 'All alert priorities are up to date.');
      if (outcome.escalated > 0) onRefresh?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not run escalation check.');
    } finally {
      setEscalating(false);
    }
  };

  return <section className="an-alerts-card" id="an-alerts-section" aria-label="Smart alerts">
    <div className="an-head">
      <div>
        <h3><Bell size={18} aria-hidden />Smart alerts</h3>
        <p className="an-section-sub">Upcoming bills, overdue reminders, priority controls and escalations</p>
      </div>
      <div className="an-alert-controls">
        {unreadCount !== null && unreadCount !== undefined && (
          <span className="an-unread-pill" aria-label={`${unreadCount} unread alerts`}>
            {unreadCount} unread
          </span>
        )}
        <label className="an-select-field">
          <span className="sr-only">Filter alerts by priority</span>
          <select
            className="an-select"
            aria-label="Filter alerts by priority"
            value={priorityFilter}
            onChange={e => setPriorityFilter(e.target.value as AlertPriorityFilter)}
          >
            <option value="ALL">All priorities</option>
            {PRIORITY_CARD_ORDER.map(level => (
              <option key={level} value={level}>{PRIORITY_LABELS[level]}</option>
            ))}
          </select>
        </label>
        <label className="an-select-field">
          <span className="sr-only">Sort alerts</span>
          <select
            className="an-select"
            aria-label="Sort alerts by priority"
            value={sortMode}
            onChange={e => setSortMode(e.target.value as AlertSortMode)}
          >
            <option value="newest">Newest first</option>
            <option value="priority-desc">Priority: High to Low</option>
            <option value="priority-asc">Priority: Low to High</option>
          </select>
        </label>
        {onRefresh && (
          <button type="button" onClick={handleEscalate} disabled={escalating || !result.data}>
            {escalating ? 'Checking…' : 'Check escalations'}
          </button>
        )}
      </div>
    </div>

    {result.data && (
      <div className="an-priority-summary" aria-label="Alert priority summary">
        {PRIORITY_CARD_ORDER.map(level => (
          <div key={level} className={`an-priority-card sev-${level.toLowerCase()}`}>
            <AlertPriorityBadge priority={level} />
            <strong>{summary.byPriority[level]}</strong>
          </div>
        ))}
      </div>
    )}

    {actionStatus && (
      <div className="an-alert-feedback is-success" role="status">
        <Check size={15} aria-hidden />{actionStatus}
      </div>
    )}
    {actionError && !editingAlert && (
      <div className="an-alert-feedback is-error" role="alert">
        <CircleAlert size={15} aria-hidden />{actionError}
      </div>
    )}

    {result.data && criticalAlerts.length > 0 && (
      <div className="an-critical-banner" role="region" aria-label="Critical alerts">
        <div className="an-critical-head">
          <ShieldAlert size={16} aria-hidden />
          <strong>
            {criticalAlerts.length} critical {criticalAlerts.length === 1 ? 'alert requires' : 'alerts require'} immediate attention
          </strong>
        </div>
        <ul className="an-critical-list">
          {criticalAlerts.map(alert => (
            <li key={'critical:' + alert.id}>
              <span>{alert.title}</span>
              <time dateTime={alert.timestamp}>{formatAlertTime(alert.timestamp)}</time>
            </li>
          ))}
        </ul>
      </div>
    )}

    {result.error ? <p className="an-empty"><CircleAlert aria-hidden />Alerts unavailable</p>
      : !result.data ? <div className="an-chart-loading"><Skeleton /></div>
      : !visibleAlerts.length ? (
        <p className="an-empty">
          <Inbox aria-hidden />
          {priorityFilter === 'ALL'
            ? 'No active alerts right now'
            : `No ${PRIORITY_LABELS[priorityFilter].toLowerCase()} priority alerts`}
        </p>
      ) : (
        <ul className="an-alert-list">
          {visibleAlerts.map((alert: SmartAlert) => {
            const sevClass = alert.severity.toLowerCase();
            return <li key={alert.id} className={`an-alert-item sev-${sevClass}${alert.isRead === false ? ' is-unread' : ''}`}>
              <span className={`an-alert-sev sev-${sevClass}`} aria-hidden />
              <div className="an-alert-main">
                <div className="an-alert-top">
                  <span className="an-alert-cat">
                    <AlertCategoryIcon category={alert.category} />
                    {alertCategoryLabels[alert.category] ?? alert.category}
                  </span>
                  <AlertPriorityBadge priority={alert.severity} />
                  {alert.isRead === false && <span className="an-unread-dot">Unread</span>}
                  <time className="an-alert-time" dateTime={alert.timestamp}>{formatAlertTime(alert.timestamp)}</time>
                </div>
                <strong className="an-alert-title">{alert.title}</strong>
                <p className="an-alert-desc">{alert.description}</p>
              </div>
              {alert.canUpdatePriority && (
                <button
                  type="button"
                  className="an-goal-btn"
                  onClick={() => { setActionError(null); setEditingAlert(alert); }}
                >
                  Update priority
                </button>
              )}
            </li>;
          })}
        </ul>
      )}
    {result.data && (
      <AlertEscalationHistory events={historyEvents} loading={!result.data && !result.error} />
    )}
    <NotificationPreferencesPanel userKey={userKey} />
    <AlertPriorityModal
      alert={editingAlert}
      saving={savingPriority}
      error={actionError}
      onClose={() => { if (!savingPriority) { setEditingAlert(null); setActionError(null); } }}
      onSubmit={handleSavePriority}
    />
  </section>;
}

export function AnomalyHistory({
  result, filter, onFilter,
}: {
  result: Resource<AnomalyHistoryData>;
  filter: Filter;
  onFilter: (filter: Filter) => void;
}) {
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [filter, result.data]);

  const pageSize = 6;
  const records = result.data?.records ?? [];
  const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visible = records.slice((safePage - 1) * pageSize, safePage * pageSize);

  return <section className="an-records an-history-card" aria-label="Consumption anomaly history">
    <div className="an-head">
      <div>
        <h3><Activity size={18} aria-hidden />Anomaly history</h3>
        <p className="an-section-sub">
          {result.data?.startDate && result.data?.endDate
            ? `${date.format(new Date(result.data.startDate + 'T00:00:00Z'))} – ${date.format(new Date(result.data.endDate + 'T00:00:00Z'))}`
            : 'Previously detected abnormal consumption records'}
        </p>
      </div>
      <div className="an-filters" role="group" aria-label="Filter anomaly history by utility">
        {(['all', ...utilities] as const).map(item => (
          <button key={item} type="button" aria-pressed={filter === item}
            onClick={() => onFilter(item)}>{labels[item]}</button>
        ))}
      </div>
    </div>
    {result.error ? <p className="an-empty"><CircleAlert aria-hidden />Anomaly history unavailable</p>
      : !result.data ? <div className="an-chart-loading"><Skeleton /></div>
      : !records.length ? <p className="an-empty"><Inbox aria-hidden />No consumption anomalies detected</p>
      : <>
        <table aria-label="Consumption anomaly history">
          <thead>
            <tr><th>Utility</th><th>Detection date</th><th>Actual / Expected</th><th>Deviation</th><th>Severity</th></tr>
          </thead>
          <tbody>{visible.map(row => (
            <tr key={row.id}>
              <th scope="row"><span><Badge utility={row.utility} />{labels[row.utility]}</span></th>
              <td>{date.format(new Date(row.date + 'T00:00:00Z'))}</td>
              <td>
                {format.format(row.actualUsage)} {row.unit}
                {' / '}
                {row.expectedUsage !== null ? `${format.format(row.expectedUsage)} ${row.unit}` : '—'}
              </td>
              <td>{format.format(row.percentageDeviation)}% ({row.reason})</td>
              <td><AlertPriorityBadge priority={row.severity} showIcon={false} /></td>
            </tr>
          ))}</tbody>
        </table>
        <footer>
          <span>{records.length} {records.length === 1 ? 'anomaly' : 'anomalies'}</span>
          {totalPages > 1 && <div>
            <button type="button" aria-label="Previous anomaly page" disabled={safePage <= 1}
              onClick={() => setPage(safePage - 1)}><ChevronLeft size={16} /></button>
            {safePage} / {totalPages}
            <button type="button" aria-label="Next anomaly page" disabled={safePage >= totalPages}
              onClick={() => setPage(safePage + 1)}><ChevronRight size={16} /></button>
          </div>}
        </footer>
      </>}
  </section>;
}

function formatReadingPeriod(startIso: string, endIso: string) {
  const start = date.format(new Date(startIso));
  const end = date.format(new Date(endIso));
  return start === end ? start : start + ' – ' + end;
}

type UsageHistoryProps = {
  result: Resource<UtilityHistoryData>;
  startDate: string;
  endDate: string;
  onStartDate: (value: string) => void;
  onEndDate: (value: string) => void;
  onClear: () => void;
  invalidRange?: boolean;
  peakDates?: PeakDateMap;
};

function formatHistoryTotal(data: UtilityHistoryData, fallbackUnit: string) {
  if (data.totalsByUnit && data.totalsByUnit.length > 0) {
    return data.totalsByUnit
      .map(item => `${format.format(item.total)}${item.unit ? ' ' + item.unit : ''}`)
      .join(' · ');
  }
  return `${format.format(data.total)}${fallbackUnit ? ' ' + fallbackUnit : ''}`;
}

export function UtilityUsageHistory({
  utility, title, unit, result, startDate, endDate, onStartDate, onEndDate, onClear, invalidRange = false, peakDates,
}: UsageHistoryProps & { utility: Utility; title: string; unit: string }) {
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [startDate, endDate, result.data]);

  const pageSize = 6;
  const records = result.data?.records ?? [];
  const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visible = records.slice((safePage - 1) * pageSize, safePage * pageSize);
  const labelLower = labels[utility].toLowerCase();
  const totalText = result.data ? formatHistoryTotal(result.data, unit) : '';

  return <section className={`an-records an-history-card ${utility}`} aria-label={title}>
    <div className="an-head">
      <div>
        <h3><Badge utility={utility} />{title}</h3>
        <p className="an-section-sub">
          {result.data
            ? <>Period total: <strong>{totalText}</strong></>
            : `Historical ${labelLower} consumption${unit ? ` in ${unit}` : ''}`}
        </p>
      </div>
      <div className="an-date-range" role="group" aria-label={`Filter ${labelLower} history by date range`}>
        <label className="an-date-field">
          <span>From</span>
          <input type="date" aria-label={`${labels[utility]} from date`} value={startDate} max={endDate || undefined}
            onChange={e => onStartDate(e.target.value)} />
        </label>
        <label className="an-date-field">
          <span>To</span>
          <input type="date" aria-label={`${labels[utility]} to date`} value={endDate} min={startDate || undefined}
            onChange={e => onEndDate(e.target.value)} />
        </label>
        {(startDate || endDate) && (
          <button type="button" onClick={onClear}>Clear</button>
        )}
      </div>
    </div>
    {invalidRange ? <p className="an-empty"><CircleAlert aria-hidden />Start date must not exceed end date</p>
      : result.error ? <p className="an-empty"><CircleAlert aria-hidden />{labels[utility]} history unavailable</p>
      : !result.data ? <div className="an-chart-loading"><Skeleton /></div>
      : !records.length ? <p className="an-empty"><Inbox aria-hidden />No {labelLower} consumption records for this period</p>
      : <>
        <table aria-label={`${labels[utility]} consumption history`}>
          <thead><tr><th>Recorded date</th><th>Notes</th><th>Consumption</th></tr></thead>
          <tbody>{visible.map(row => {
            const peak = isPeakReading(row, peakDates);
            return <tr key={row._id} className={peak ? 'is-peak' : undefined}>
              <th scope="row">
                <span className="an-row-date">
                  {formatReadingPeriod(row.periodStart, row.periodEnd)}
                  {peak && <span className="an-peak-tag"><TrendingUp size={12} aria-hidden />Peak</span>}
                </span>
              </th>
              <td>{row.notes || '—'}</td>
              <td>{format.format(row.displayQuantity)}{row.displayUnit ? ' ' + row.displayUnit : ''}</td>
            </tr>;
          })}</tbody>
        </table>
        <footer>
          <span>
            {result.data.totalRecords} {result.data.totalRecords === 1 ? 'record' : 'records'} · Total {totalText}
          </span>
          {totalPages > 1 && <div>
            <button type="button" aria-label={`Previous ${labelLower} history page`} disabled={safePage <= 1}
              onClick={() => setPage(safePage - 1)}><ChevronLeft size={16} /></button>
            {safePage} / {totalPages}
            <button type="button" aria-label={`Next ${labelLower} history page`} disabled={safePage >= totalPages}
              onClick={() => setPage(safePage + 1)}><ChevronRight size={16} /></button>
          </div>}
        </footer>
      </>}
  </section>;
}

export function ElectricityHistory(props: UsageHistoryProps) {
  return <UtilityUsageHistory utility="electricity" title="Electricity usage history" unit="kWh" {...props} />;
}

export function WaterHistory(props: UsageHistoryProps) {
  return <UtilityUsageHistory utility="water" title="Water usage history" unit="L" {...props} />;
}

export function GasHistory(props: UsageHistoryProps) {
  return <UtilityUsageHistory utility="gas" title="Gas usage history" unit="" {...props} />;
}

export function Records({ result, page, onPage, invalidRange = false, peakDates }: {
  result: Resource<RecordsPage>; page: number; onPage: (page: number) => void;
  invalidRange?: boolean; peakDates?: PeakDateMap;
}) {
  if (invalidRange) return <p className="an-empty"><CircleAlert aria-hidden />Start date must not exceed end date</p>;
  if (result.error) return <p className="an-empty"><CircleAlert aria-hidden />Records unavailable</p>;
  if (!result.data) return <Skeleton />;
  const { data, pagination } = result.data;
  if (!data.length) return <p className="an-empty"><Inbox aria-hidden />No matching consumption records</p>;
  return <>
    <table aria-label="Recent consumption records">
      <thead><tr><th>Utility</th><th>Reading period</th><th>Notes</th><th>Consumption</th></tr></thead>
      <tbody>{data.map(row => {
        const peak = isPeakReading(row, peakDates);
        return <tr key={row._id} className={peak ? 'is-peak' : undefined}>
          <th scope="row">
            <span>
              <Badge utility={row.utility} />{labels[row.utility]}
              {peak && <span className="an-peak-tag"><TrendingUp size={12} aria-hidden />Peak</span>}
            </span>
          </th>
          <td>{formatReadingPeriod(row.periodStart, row.periodEnd)}</td>
          <td>{row.notes || '—'}</td>
          <td>{format.format(readingQuantity(row.quantity))} {row.unit}</td>
        </tr>;
      })}</tbody>
    </table>
    <footer><span>{pagination.totalRecords} {pagination.totalRecords === 1 ? 'record' : 'records'}</span>
      {pagination.totalPages > 1 && <div>
        <button aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} /></button>
        {page} / {pagination.totalPages}
        <button aria-label="Next page" disabled={page >= pagination.totalPages} onClick={() => onPage(page + 1)}><ChevronRight size={16} /></button>
      </div>}
    </footer>
  </>;
}

export function CsvImportBanner({
  result, error, onDismiss,
}: {
  result: CsvImportResult | null;
  error?: string | null;
  onDismiss: () => void;
}) {
  if (!result && !error) return null;
  return <div className="an-import-banner" role="status">
    <div className="an-import-main">
      <strong>{error ? 'CSV import failed' : `Import summary: ${result!.fileName}`}</strong>
      {error ? <p>{error}</p> : (
        <div className="an-import-counts">
          <span className="an-count-ok">{result!.imported} imported</span>
          <span className="an-count-skip">{result!.skipped} skipped</span>
          <span className="an-count-fail">{result!.failed} failed</span>
        </div>
      )}
      {result && result.errors.length > 0 && (
        <p className="an-import-note">{result.errors.slice(0, 2).join(' ')}</p>
      )}
    </div>
    <button type="button" aria-label="Dismiss import summary" onClick={onDismiss}><X size={15} /></button>
  </div>;
}

export default function AnalyticsDashboard({
  apiBase, search, userKey, onNavigateTab,
}: { apiBase: string; search: string; userKey?: string; onNavigateTab?: (tab: 'Notifications' | 'Reminders') => void }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [anomalyFilter, setAnomalyFilter] = useState<Filter>('all');
  const [chartUtility, setChartUtility] = useState<Utility>('electricity');
  const [chartInterval, setChartInterval] = useState<ChartInterval>('daily');
  const [historyStart, setHistoryStart] = useState('');
  const [historyEnd, setHistoryEnd] = useState('');
  const [waterStart, setWaterStart] = useState('');
  const [waterEnd, setWaterEnd] = useState('');
  const [gasStart, setGasStart] = useState('');
  const [gasEnd, setGasEnd] = useState('');
  const [recordsStart, setRecordsStart] = useState('');
  const [recordsEnd, setRecordsEnd] = useState('');
  const [peakStart, setPeakStart] = useState('');
  const [peakEnd, setPeakEnd] = useState('');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState(search);
  const [refresh, setRefresh] = useState(0);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importResult, setImportResult] = useState<CsvImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [light, setLight] = useState(() => localStorage.getItem('billwise-analytics-theme') === 'light');
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const electricity = useResource(useCallback((signal: AbortSignal) => loadSummary(apiBase, 'electricity', signal), [apiBase]), refresh);
  const water = useResource(useCallback((signal: AbortSignal) => loadSummary(apiBase, 'water', signal), [apiBase]), refresh);
  const gas = useResource(useCallback((signal: AbortSignal) => loadSummary(apiBase, 'gas', signal), [apiBase]), refresh);
  const chart = useResource(useCallback((signal: AbortSignal) =>
    loadAnalytics(apiBase, chartInterval, chartUtility, signal), [apiBase, chartInterval, chartUtility]), refresh);
  const comparison = useResource(useCallback((signal: AbortSignal) =>
    loadComparison(apiBase, signal), [apiBase]), refresh);
  const alerts = useResource(useCallback((signal: AbortSignal) =>
    loadAlerts(apiBase, signal), [apiBase]), refresh);
  const anomalyHistory = useResource(useCallback((signal: AbortSignal) =>
    loadAnomalyHistory(apiBase, anomalyFilter, signal), [apiBase, anomalyFilter]), refresh);
  const historyRangeInvalid = Boolean(historyStart && historyEnd && historyStart > historyEnd);
  const electricityHistory = useResource(useCallback((signal: AbortSignal) => {
    if (historyRangeInvalid) {
      return Promise.resolve({
        utility: 'electricity' as const, unit: 'kWh', records: [], total: 0, totalKWh: 0,
        totalRecords: 0, startDate: historyStart, endDate: historyEnd,
      });
    }
    return loadElectricityHistory(apiBase, historyStart, historyEnd, signal);
  }, [apiBase, historyStart, historyEnd, historyRangeInvalid]), refresh);
  const waterRangeInvalid = Boolean(waterStart && waterEnd && waterStart > waterEnd);
  const waterHistory = useResource(useCallback((signal: AbortSignal) => {
    if (waterRangeInvalid) {
      return Promise.resolve({
        utility: 'water' as const, unit: 'L', records: [], total: 0, totalKWh: 0,
        totalRecords: 0, startDate: waterStart, endDate: waterEnd,
      });
    }
    return loadWaterHistory(apiBase, waterStart, waterEnd, signal);
  }, [apiBase, waterStart, waterEnd, waterRangeInvalid]), refresh);
  const gasRangeInvalid = Boolean(gasStart && gasEnd && gasStart > gasEnd);
  const gasHistory = useResource(useCallback((signal: AbortSignal) => {
    if (gasRangeInvalid) {
      return Promise.resolve({
        utility: 'gas' as const, unit: '', records: [], total: 0, totalKWh: 0,
        totalsByUnit: [], totalRecords: 0, startDate: gasStart, endDate: gasEnd,
      });
    }
    return loadGasHistory(apiBase, gasStart, gasEnd, signal);
  }, [apiBase, gasStart, gasEnd, gasRangeInvalid]), refresh);
  const recordsRangeInvalid = Boolean(recordsStart && recordsEnd && recordsStart > recordsEnd);
  const records = useResource(useCallback((signal: AbortSignal) => {
    if (recordsRangeInvalid) {
      return Promise.resolve({ data: [], pagination: { totalRecords: 0, totalPages: 0 } });
    }
    return loadRecords(apiBase, filter, query, page, signal, recordsStart, recordsEnd);
  }, [apiBase, filter, query, page, recordsStart, recordsEnd, recordsRangeInvalid]), refresh);
  const peakRangeInvalid = Boolean(peakStart && peakEnd && peakStart > peakEnd);
  const peakUsage = useResource(useCallback((signal: AbortSignal) => {
    if (peakRangeInvalid) {
      return Promise.resolve({ startDate: peakStart, endDate: peakEnd, items: [] });
    }
    return loadPeakUsage(apiBase, peakStart, peakEnd, signal);
  }, [apiBase, peakStart, peakEnd, peakRangeInvalid]), refresh);
  const peakDates: PeakDateMap = {};
  for (const item of peakUsage.data?.items ?? []) {
    const existing = peakDates[item.utility] ?? [];
    if (!existing.includes(item.peakDate)) peakDates[item.utility] = [...existing, item.peakDate];
  }
  const summaries = { electricity, water, gas };
  const resources = [
    electricity, water, gas, chart, comparison, peakUsage, alerts, anomalyHistory,
    electricityHistory, waterHistory, gasHistory, records,
  ];
  const loading = resources.some(item => !item.error && !item.data);
  const error = exportError || resources.find(item => item.error)?.error;
  const canExport = Boolean(!recordsRangeInvalid && records.data && records.data.data.length > 0);

  const handleCsvSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const text = await file.text();
      const result = await importConsumptionCsv(apiBase, file.name, text);
      setImportResult(result);
      if (result.imported > 0) setRefresh(n => n + 1);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not import CSV file.');
    } finally {
      setImporting(false);
    }
  };

  const handleCsvExport = async () => {
    if (!canExport) return;
    setExporting(true);
    setExportError(null);
    try {
      const { csv, filename } = await exportConsumptionCsv(apiBase, filter, query, recordsStart, recordsEnd);
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not export CSV file.');
    } finally {
      setExporting(false);
    }
  };

  return <section className={'analytics' + (light ? ' an-light' : '')} aria-label="Consumption analytics">
    <div className="an-wrap">
      <div className="an-toolbar">
        <div><h2>Consumption overview</h2>
          <p><CalendarDays size={15} aria-hidden />{month.format(new Date())} · Month to date</p>
        </div>
        <div className="an-actions">
          <input ref={fileInputRef} type="file" accept=".csv,text/csv" className="sr-only"
            aria-label="Select consumption CSV file" onChange={handleCsvSelect} />
          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={importing}>
            <Upload size={16} aria-hidden />{importing ? 'Importing…' : 'Import CSV'}
          </button>
          <button aria-label={light ? 'Use dark theme' : 'Use light theme'} onClick={() => {
            localStorage.setItem('billwise-analytics-theme', light ? 'dark' : 'light');
            setLight(!light);
          }}>{light ? <Moon size={18} /> : <Sun size={18} />}</button>
          <button className="an-refresh" onClick={() => setRefresh(n => n + 1)} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'motion-safe:animate-spin' : ''} aria-hidden />Refresh
          </button>
        </div>
      </div>
      <CsvImportBanner result={importResult} error={importError}
        onDismiss={() => { setImportResult(null); setImportError(null); }} />
      {error && <div className="an-error" role="alert"><CircleAlert size={18} aria-hidden />{error}</div>}
      <div className="an-grid" aria-busy={loading}>
        {utilities.map((utility, index) =>
          <KpiCard key={utility} index={index} utility={utility} result={summaries[utility]} />)}
      </div>
      <Suspense fallback={<AnalyticsSkeleton label="Loading advanced analytics" />}>
        <LazyAdvancedAnalyticsPanel
          apiBase={apiBase}
          userKey={userKey}
          comparison={comparison}
          refreshSignal={refresh}
        />
      </Suspense>
      <SmartInsightsSection
        apiBase={apiBase}
        userKey={userKey}
        refreshSignal={refresh}
        onDashboardRefresh={() => setRefresh(n => n + 1)}
        onNavigateTab={onNavigateTab}
      />
      <ConsumptionChart result={chart} utility={chartUtility} interval={chartInterval}
        onUtility={setChartUtility} onInterval={setChartInterval} />
      <UtilityComparison result={comparison} />
      <UsageEfficiency result={comparison} />
      <ConsumptionGoals summaries={summaries} userKey={userKey} />
      <PeakUsage
        result={peakUsage}
        startDate={peakStart}
        endDate={peakEnd}
        onStartDate={setPeakStart}
        onEndDate={setPeakEnd}
        onClear={() => { setPeakStart(''); setPeakEnd(''); }}
        invalidRange={peakRangeInvalid}
      />
      <SmartAlerts result={alerts} userKey={userKey} apiBase={apiBase} onRefresh={() => setRefresh(n => n + 1)} />
      <AnomalyHistory result={anomalyHistory} filter={anomalyFilter} onFilter={setAnomalyFilter} />
      <ElectricityHistory
        result={electricityHistory}
        startDate={historyStart}
        endDate={historyEnd}
        onStartDate={setHistoryStart}
        onEndDate={setHistoryEnd}
        onClear={() => { setHistoryStart(''); setHistoryEnd(''); }}
        invalidRange={historyRangeInvalid}
        peakDates={peakDates}
      />
      <WaterHistory
        result={waterHistory}
        startDate={waterStart}
        endDate={waterEnd}
        onStartDate={setWaterStart}
        onEndDate={setWaterEnd}
        onClear={() => { setWaterStart(''); setWaterEnd(''); }}
        invalidRange={waterRangeInvalid}
        peakDates={peakDates}
      />
      <GasHistory
        result={gasHistory}
        startDate={gasStart}
        endDate={gasEnd}
        onStartDate={setGasStart}
        onEndDate={setGasEnd}
        onClear={() => { setGasStart(''); setGasEnd(''); }}
        invalidRange={gasRangeInvalid}
        peakDates={peakDates}
      />
      <section className="an-records" id="an-records-section" aria-label="Recent records">
        <div className="an-head"><h3>Recent records</h3>
          <div className="an-records-controls">
            <div className="an-filters" role="group" aria-label="Filter records by utility">
              {(['all', ...utilities] as const).map(item => <button key={item} aria-pressed={filter === item}
                onClick={() => { setFilter(item); setPage(1); }}>{labels[item]}</button>)}
            </div>
            <div className="an-date-range" role="group" aria-label="Filter records by date range">
              <label className="an-date-field">
                <span>From</span>
                <input type="date" aria-label="Records from date" value={recordsStart} max={recordsEnd || undefined}
                  onChange={e => { setRecordsStart(e.target.value); setPage(1); }} />
              </label>
              <label className="an-date-field">
                <span>To</span>
                <input type="date" aria-label="Records to date" value={recordsEnd} min={recordsStart || undefined}
                  onChange={e => { setRecordsEnd(e.target.value); setPage(1); }} />
              </label>
              {(recordsStart || recordsEnd) && (
                <button type="button" onClick={() => { setRecordsStart(''); setRecordsEnd(''); setPage(1); }}>Clear</button>
              )}
            </div>
            <button type="button" onClick={handleCsvExport} disabled={exporting || !canExport}>
              <Download size={16} aria-hidden />{exporting ? 'Exporting…' : 'Export CSV'}
            </button>
          </div>
        </div>
        <div aria-live="polite"><Records result={records} page={page} onPage={setPage} invalidRange={recordsRangeInvalid} peakDates={peakDates} /></div>
      </section>
    </div>
  </section>;
}
