import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight, ArrowUpRight, ChevronDown, ChevronUp, Download, Flame, Droplets,
  Lightbulb, Maximize2, Minimize2, Minus, RotateCcw, SlidersHorizontal, Table, Zap,
} from 'lucide-react';
import {
  consumptionExportFilename, intervals, loadAnalytics, loadPeakUsage, utilities,
  type AnalyticsChart, type ChartInterval, type ComparisonData, type Filter, type PeakUsageData,
  type Utility,
} from './analyticsApi';
import {
  buildAnalyticsSummaryCsv, buildConsumptionHeatmap, computeUtilityBreakdown,
  generateSavingRecommendations,
} from './analyticsInsights';
import {
  cachedAnalyticsRequest, clearAnalyticsRequestCache,
  loadAnalyticsPreferences, saveAnalyticsPreferences, useDebouncedValue,
  type AnalyticsPreferences, type AnalyticsWidgetId,
} from './analyticsHooks';
import { AnalyticsEmptyState, AnalyticsErrorBanner, AnalyticsSkeleton } from './AnalyticsStates';

const utilityLabels: Record<Filter, string> = {
  all: 'All utilities',
  electricity: 'Electricity',
  water: 'Water',
  gas: 'Gas',
};
const utilityIcons = { electricity: Zap, water: Droplets, gas: Flame };
const widgetLabels: Record<AnalyticsWidgetId, string> = {
  breakdown: 'Utility breakdown',
  heatmap: 'Consumption heatmap',
  comparison: 'MoM comparison',
  peakInsights: 'Peak usage insights',
  recommendations: 'Saving recommendations',
};
const numFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export const ExpandableWidget = React.memo(function ExpandableWidget({
  id,
  title,
  subtitle,
  children,
  defaultExpanded = true,
}: {
  id: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen]);

  return (
    <section
      id={id}
      className={`adv-widget${fullscreen ? ' is-fullscreen' : ''}`}
      role={fullscreen ? 'dialog' : 'region'}
      aria-modal={fullscreen ? true : undefined}
      aria-label={title}
    >
      <div className="adv-widget-head">
        <div>
          <h4>{title}</h4>
          {subtitle && <p className="an-section-sub">{subtitle}</p>}
        </div>
        <div className="adv-widget-actions">
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${title}`}
            onClick={() => setExpanded(v => !v)}
          >
            {expanded ? <ChevronUp size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
          </button>
          <button
            type="button"
            aria-pressed={fullscreen}
            aria-label={`${fullscreen ? 'Exit fullscreen' : 'Fullscreen'} ${title}`}
            onClick={() => { setFullscreen(v => !v); setExpanded(true); }}
          >
            {fullscreen ? <Minimize2 size={15} aria-hidden /> : <Maximize2 size={15} aria-hidden />}
          </button>
        </div>
      </div>
      {expanded && <div className="adv-widget-body">{children}</div>}
    </section>
  );
});

export function AdvancedAnalyticsPanel({
  apiBase,
  userKey,
  comparison,
  refreshSignal = 0,
  initialPrefs,
  initialChartData,
  initialPeakData,
  defaultFiltersOpen = false,
}: {
  apiBase: string;
  userKey?: string;
  comparison: { data?: ComparisonData; error?: string };
  refreshSignal?: number;
  initialPrefs?: AnalyticsPreferences;
  initialChartData?: AnalyticsChart;
  initialPeakData?: PeakUsageData;
  defaultFiltersOpen?: boolean;
}) {
  const [prefs, setPrefs] = useState<AnalyticsPreferences>(() =>
    initialPrefs ?? loadAnalyticsPreferences(userKey));
  const [filtersOpen, setFiltersOpen] = useState(defaultFiltersOpen);
  const [utilityFilter, setUtilityFilter] = useState<Filter>(prefs.defaultUtility);
  const [interval, setInterval] = useState<ChartInterval>(prefs.defaultInterval);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [heatmapUtility, setHeatmapUtility] = useState<Utility>('electricity');
  const [showTableView, setShowTableView] = useState(false);
  const [focusedCellDate, setFocusedCellDate] = useState<string | null>(null);
  const [chartData, setChartData] = useState<AnalyticsChart | undefined>(initialChartData);
  const [peakData, setPeakData] = useState<PeakUsageData | undefined>(initialPeakData);
  const [loading, setLoading] = useState(!initialChartData);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const debouncedStart = useDebouncedValue(startDate, 250);
  const debouncedEnd = useDebouncedValue(endDate, 250);
  const rangeInvalid = Boolean(startDate && endDate && startDate > endDate);

  useEffect(() => {
    if (initialPrefs) return;
    const loaded = loadAnalyticsPreferences(userKey);
    setPrefs(loaded);
    setUtilityFilter(loaded.defaultUtility);
    setInterval(loaded.defaultInterval);
  }, [userKey, initialPrefs]);

  useEffect(() => {
    if (refreshSignal > 0) clearAnalyticsRequestCache();
  }, [refreshSignal]);

  const fetchSuiteData = useCallback(async (signal?: AbortSignal) => {
    if (rangeInvalid) {
      setError('Start date must not exceed end date.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const cacheKey = `${apiBase}:${interval}:${utilityFilter}:${debouncedStart}:${debouncedEnd}`;
      const peakKey = `${apiBase}:peak:${debouncedStart}:${debouncedEnd}`;
      const [chartRes, peakRes] = await Promise.all([
        cachedAnalyticsRequest(
          cacheKey,
          () => loadAnalytics(apiBase, interval, utilityFilter, signal ?? new AbortController().signal, debouncedStart, debouncedEnd),
        ),
        cachedAnalyticsRequest(
          peakKey,
          () => loadPeakUsage(apiBase, debouncedStart, debouncedEnd, signal ?? new AbortController().signal),
        ),
      ]);
      if (!signal?.aborted) {
        setChartData(chartRes);
        setPeakData(peakRes);
      }
    } catch (err) {
      if (!signal?.aborted) {
        setError(err instanceof Error ? err.message : 'Unable to load advanced analytics.');
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [apiBase, interval, utilityFilter, debouncedStart, debouncedEnd, rangeInvalid]);

  useEffect(() => {
    if (initialChartData && retryCount === 0 && !debouncedStart && !debouncedEnd &&
        utilityFilter === (initialPrefs?.defaultUtility ?? 'all') &&
        interval === (initialPrefs?.defaultInterval ?? 'daily')) {
      return;
    }
    const controller = new AbortController();
    void fetchSuiteData(controller.signal);
    return () => controller.abort();
  }, [fetchSuiteData, retryCount, refreshSignal, initialChartData, initialPrefs, debouncedStart, debouncedEnd, utilityFilter, interval]);

  const comparisonItems = useMemo(() => {
    const items = comparison.data?.items ?? [];
    return utilityFilter === 'all' ? items : items.filter(i => i.utility === utilityFilter);
  }, [comparison.data, utilityFilter]);

  const breakdown = useMemo(
    () => computeUtilityBreakdown(chartData?.series ?? [], comparisonItems),
    [chartData, comparisonItems],
  );

  const visiblePeaks = useMemo(() => {
    const items = peakData?.items ?? [];
    return utilityFilter === 'all' ? items : items.filter(p => p.utility === utilityFilter);
  }, [peakData, utilityFilter]);

  const recommendations = useMemo(
    () => generateSavingRecommendations({ comparisonItems, peakItems: visiblePeaks, breakdown }),
    [comparisonItems, visiblePeaks, breakdown],
  );

  const activeHeatmapSeries = useMemo(() => {
    const targetUtility = utilityFilter === 'all' ? heatmapUtility : utilityFilter;
    return chartData?.series.find(s => s.utility === targetUtility) ?? chartData?.series[0];
  }, [chartData, heatmapUtility, utilityFilter]);

  const heatmapCells = useMemo(
    () => buildConsumptionHeatmap(activeHeatmapSeries),
    [activeHeatmapSeries],
  );

  const focusedCell = useMemo(
    () => heatmapCells.find(c => c.date === focusedCellDate) ?? heatmapCells.find(c => c.value !== null) ?? null,
    [heatmapCells, focusedCellDate],
  );

  const updatePreferences = (next: AnalyticsPreferences) => {
    setPrefs(next);
    saveAnalyticsPreferences(next, userKey);
  };

  const resetFilters = () => {
    setUtilityFilter('all');
    setInterval('daily');
    setStartDate('');
    setEndDate('');
    setError(null);
  };

  const handleExportSummary = () => {
    if (!breakdown.length) return;
    const csv = buildAnalyticsSummaryCsv({
      startDate: chartData?.startDate ?? debouncedStart,
      endDate: chartData?.endDate ?? debouncedEnd,
      breakdown,
      peaks: visiblePeaks,
    });
    const filename = consumptionExportFilename(utilityFilter).replace('consumption', 'analytics-summary');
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
  };

  return (
    <section className={`adv-suite${prefs.compactMode ? ' is-compact' : ''}`} aria-label="Advanced analytics insights">
      <div className="adv-bar">
        <div className="adv-bar-head">
          <div>
            <h3>Advanced analytics &amp; insights</h3>
            <p className="an-section-sub">
              Customizable widgets, consumption heatmap, peak insights &amp; saving recommendations
            </p>
          </div>
          <div className="adv-bar-actions">
            <button
              type="button"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen(v => !v)}
            >
              <SlidersHorizontal size={15} aria-hidden />
              {filtersOpen ? 'Hide filters & widgets' : 'Customize & filter'}
            </button>
            <button type="button" onClick={resetFilters}>
              <RotateCcw size={15} aria-hidden />Reset filters
            </button>
            <button type="button" onClick={handleExportSummary} disabled={!breakdown.length}>
              <Download size={15} aria-hidden />Export summary
            </button>
          </div>
        </div>

        {filtersOpen && (
          <div className="adv-controls-panel" role="region" aria-label="Analytics filters and widget customization">
            <div className="adv-filter-row">
              <label className="an-date-field">
                <span>Utility</span>
                <select
                  className="an-select"
                  aria-label="Advanced analytics utility filter"
                  value={utilityFilter}
                  onChange={e => setUtilityFilter(e.target.value as Filter)}
                >
                  {(['all', ...utilities] as const).map(u => (
                    <option key={u} value={u}>{utilityLabels[u]}</option>
                  ))}
                </select>
              </label>
              <label className="an-date-field">
                <span>Interval</span>
                <select
                  className="an-select"
                  aria-label="Advanced analytics interval filter"
                  value={interval}
                  onChange={e => setInterval(e.target.value as ChartInterval)}
                >
                  {intervals.map(i => (
                    <option key={i} value={i}>{i.charAt(0).toUpperCase() + i.slice(1)}</option>
                  ))}
                </select>
              </label>
              <label className="an-date-field">
                <span>From</span>
                <input
                  type="date"
                  aria-label="Advanced analytics from date"
                  value={startDate}
                  max={endDate || undefined}
                  onChange={e => setStartDate(e.target.value)}
                />
              </label>
              <label className="an-date-field">
                <span>To</span>
                <input
                  type="date"
                  aria-label="Advanced analytics to date"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={e => setEndDate(e.target.value)}
                />
              </label>
              <label className="adv-check">
                <input
                  type="checkbox"
                  checked={prefs.compactMode}
                  onChange={e => updatePreferences({ ...prefs, compactMode: e.target.checked })}
                />
                Compact layout
              </label>
            </div>

            <div className="adv-widget-toggles" role="group" aria-label="Visible analytics widgets">
              {(Object.keys(widgetLabels) as AnalyticsWidgetId[]).map(widgetId => (
                <label key={widgetId} className="adv-check">
                  <input
                    type="checkbox"
                    checked={prefs.visibleWidgets[widgetId]}
                    onChange={e => updatePreferences({
                      ...prefs,
                      visibleWidgets: { ...prefs.visibleWidgets, [widgetId]: e.target.checked },
                    })}
                  />
                  {widgetLabels[widgetId]}
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      {error && (
        <AnalyticsErrorBanner
          message={error}
          onRetry={() => setRetryCount(c => c + 1)}
        />
      )}

      <div className="adv-grid">
        {prefs.visibleWidgets.breakdown && (
          <ExpandableWidget
            id="widget-breakdown"
            title="Utility-wise breakdown"
            subtitle={chartData ? `${chartData.startDate} – ${chartData.endDate}` : 'Selected date range'}
          >
            {loading ? <AnalyticsSkeleton /> : !breakdown.length ? (
              <AnalyticsEmptyState
                message="No consumption records in the selected range."
                actionLabel="Reset filters"
                onAction={resetFilters}
              />
            ) : (
              <>
                <div className="adv-view-toggle">
                  <button
                    type="button"
                    aria-pressed={showTableView}
                    onClick={() => setShowTableView(v => !v)}
                  >
                    <Table size={14} aria-hidden />{showTableView ? 'Card view' : 'Accessible table'}
                  </button>
                </div>
                {showTableView ? (
                  <table className="adv-table" aria-label="Utility consumption breakdown table">
                    <thead>
                      <tr><th>Utility</th><th>Total</th><th>Daily avg</th><th>Days</th><th>MoM change</th></tr>
                    </thead>
                    <tbody>
                      {breakdown.map(item => (
                        <tr key={`${item.utility}:${item.unit}`}>
                          <th scope="row">{utilityLabels[item.utility]}</th>
                          <td>{numFormat.format(item.total)} {item.unit}</td>
                          <td>{numFormat.format(item.averageDaily)} {item.unit}</td>
                          <td>{item.recordedDays}</td>
                          <td>{item.percentageChange !== null ? `${item.percentageChange}%` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="adv-mini-grid">
                    {breakdown.map(item => {
                      const Icon = utilityIcons[item.utility];
                      const TrendIcon = item.trend === 'increase'
                        ? ArrowUpRight
                        : item.trend === 'decrease'
                          ? ArrowDownRight
                          : Minus;
                      return (
                        <div key={`${item.utility}:${item.unit}`} className={`adv-stat-card ${item.utility}`}>
                          <div className="adv-stat-head">
                            <span><Icon size={15} aria-hidden />{utilityLabels[item.utility]}</span>
                            <small>{item.recordedDays}d</small>
                          </div>
                          <strong>{numFormat.format(item.total)} <small>{item.unit}</small></strong>
                          <div className="adv-stat-meta">
                            <span>Avg {numFormat.format(item.averageDaily)} {item.unit}/day</span>
                            {item.percentageChange !== null && (
                              <span className={item.trend ?? ''}>
                                <TrendIcon size={13} aria-hidden />
                                {item.percentageChange > 0 ? '+' : ''}{numFormat.format(item.percentageChange)}%
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </ExpandableWidget>
        )}

        {prefs.visibleWidgets.heatmap && (
          <ExpandableWidget
            id="widget-heatmap"
            title="Consumption heatmap"
            subtitle={activeHeatmapSeries ? `${utilityLabels[activeHeatmapSeries.utility]} (${activeHeatmapSeries.unit})` : 'Daily intensity'}
          >
            {utilityFilter === 'all' && (
              <div className="an-filters adv-heat-tabs" role="group" aria-label="Heatmap utility selector">
                {utilities.map(u => (
                  <button
                    key={u}
                    type="button"
                    aria-pressed={heatmapUtility === u}
                    onClick={() => { setHeatmapUtility(u); setFocusedCellDate(null); }}
                  >
                    {utilityLabels[u]}
                  </button>
                ))}
              </div>
            )}
            {loading ? <AnalyticsSkeleton /> : !heatmapCells.length ? (
              <AnalyticsEmptyState message="No heatmap readings available for this selection." />
            ) : (
              <>
                <div className="adv-heatmap" role="grid" aria-label="Consumption intensity heatmap">
                  {heatmapCells.map(cell => (
                    <button
                      key={cell.date}
                      type="button"
                      className={`adv-heat-cell lvl-${cell.level}`}
                      aria-label={`${cell.label}: ${cell.value === null ? 'No reading' : `${numFormat.format(cell.value)} ${cell.unit}`}`}
                      onMouseEnter={() => setFocusedCellDate(cell.date)}
                      onFocus={() => setFocusedCellDate(cell.date)}
                    >
                      <span className="sr-only">{cell.label}</span>
                    </button>
                  ))}
                </div>
                {focusedCell && (
                  <p className="adv-heat-readout" aria-live="polite">
                    <strong>{focusedCell.label}:</strong>{' '}
                    {focusedCell.value === null ? 'No reading' : `${numFormat.format(focusedCell.value)} ${focusedCell.unit}`}
                  </p>
                )}
              </>
            )}
          </ExpandableWidget>
        )}

        {prefs.visibleWidgets.comparison && (
          <ExpandableWidget
            id="widget-mom"
            title="Month-over-month growth & reduction"
            subtitle="Equivalent date-range comparison"
          >
            {!comparison.data && !comparison.error ? <AnalyticsSkeleton />
              : comparison.error ? <AnalyticsErrorBanner message={comparison.error} />
              : !comparisonItems.length ? <AnalyticsEmptyState message="No month-over-month data available." />
              : (
                <div className="adv-list">
                  {comparisonItems.map(item => (
                    <div key={`${item.utility}:${item.unit}`} className="adv-list-row">
                      <span>{utilityLabels[item.utility]} ({item.unit})</span>
                      <strong>
                        {item.currentTotal === null ? '—' : numFormat.format(item.currentTotal)} vs{' '}
                        {item.previousTotal === null ? '—' : numFormat.format(item.previousTotal)}
                      </strong>
                      <span className={`adv-delta ${item.trend ?? ''}`}>
                        {item.percentageChange === null
                          ? 'No % baseline'
                          : `${item.percentageChange > 0 ? '+' : ''}${numFormat.format(item.percentageChange)}%`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
          </ExpandableWidget>
        )}

        {prefs.visibleWidgets.peakInsights && (
          <ExpandableWidget
            id="widget-peaks"
            title="Peak usage insights"
            subtitle="Highest daily spikes in selected period"
          >
            {loading ? <AnalyticsSkeleton /> : !visiblePeaks.length ? (
              <AnalyticsEmptyState message="No peak readings detected in this period." />
            ) : (
              <div className="adv-list">
                {visiblePeaks.map(peak => (
                  <div key={`${peak.utility}:${peak.unit}`} className="adv-list-row">
                    <span>{utilityLabels[peak.utility]} · {peak.peakDate}</span>
                    <strong>{numFormat.format(peak.peakTotal)} {peak.unit}</strong>
                    <span className="adv-delta increase">
                      +{numFormat.format(peak.difference)} {peak.unit}
                      {peak.percentageAboveAverage !== null ? ` (+${numFormat.format(peak.percentageAboveAverage)}%)` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </ExpandableWidget>
        )}

        {prefs.visibleWidgets.recommendations && (
          <ExpandableWidget
            id="widget-recommendations"
            title="Personalized saving recommendations"
            subtitle="Derived from your actual usage & peak trends"
          >
            {loading ? <AnalyticsSkeleton /> : !recommendations.length ? (
              <AnalyticsEmptyState message="Record consumption readings to unlock personalized insights." />
            ) : (
              <ul className="adv-rec-list">
                {recommendations.map(rec => (
                  <li key={rec.id} className={`adv-rec-item impact-${rec.impact}`}>
                    <Lightbulb size={16} aria-hidden />
                    <div>
                      <strong>{rec.title}</strong>
                      <p>{rec.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </ExpandableWidget>
        )}
      </div>
    </section>
  );
}

export default AdvancedAnalyticsPanel;
