import React, { useCallback, useEffect, useState } from 'react';
import {
  Check, Compass, Download, HeartPulse, Info, Lightbulb, RefreshCw, ShieldCheck, Wallet,
} from 'lucide-react';
import { AlertPriorityBadge } from './AlertPriorityBadge';
import {
  buildIntegratedOverviewCsv, loadAnalyticsOverview, syncIntegratedAlerts,
  type UnifiedAnalyticsOverview,
} from './analyticsIntegrationApi';
import { AnalyticsEmptyState, AnalyticsErrorBanner, AnalyticsSkeleton } from './AnalyticsStates';

const numFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const utilityLabels: Record<'electricity' | 'water' | 'gas', string> = {
  electricity: 'Electricity',
  water: 'Water',
  gas: 'Gas',
};

function formatMoney(value: number | null, currency: string | null) {
  if (value === null) return 'Tariff unavailable';
  const cur = currency || 'USD';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur }).format(value);
  } catch {
    return `${cur} ${numFormat.format(value)}`;
  }
}

export const SmartInsightsSection = React.memo(function SmartInsightsSection({
  apiBase,
  userKey,
  refreshSignal = 0,
  onDashboardRefresh,
  onNavigateTab,
  initialOverview,
  initialError,
}: {
  apiBase: string;
  userKey?: string;
  refreshSignal?: number;
  onDashboardRefresh?: () => void;
  onNavigateTab?: (tab: 'Notifications' | 'Reminders') => void;
  initialOverview?: UnifiedAnalyticsOverview;
  initialError?: string;
}) {
  const [overview, setOverview] = useState<UnifiedAnalyticsOverview | undefined>(initialOverview);
  const [loading, setLoading] = useState(!initialOverview && !initialError);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [reportPeriod, setReportPeriod] = useState<'weekly' | 'monthly'>('monthly');
  const [retryTick, setRetryTick] = useState(0);

  const fetchOverview = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await loadAnalyticsOverview(apiBase, userKey, signal);
      if (!signal?.aborted) setOverview(data);
    } catch (err) {
      if (!signal?.aborted) {
        setError(err instanceof Error ? err.message : 'Unable to load smart insights.');
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [apiBase, userKey]);

  useEffect(() => {
    if (initialOverview && retryTick === 0 && refreshSignal === 0) return;
    const controller = new AbortController();
    void fetchOverview(controller.signal);
    return () => controller.abort();
  }, [fetchOverview, retryTick, refreshSignal, initialOverview]);

  const handleSyncAlerts = async () => {
    setSyncing(true);
    setError(null);
    setSyncStatus(null);
    try {
      const result = await syncIntegratedAlerts(apiBase, userKey);
      setOverview(result.overview);
      setSyncStatus(
        `Sync complete: ${result.alertsCreated} alerts, ${result.notificationsCreated} notifications, ${result.remindersTriggered} bill reminders.`,
      );
      onDashboardRefresh?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync integrated alerts.');
    } finally {
      setSyncing(false);
    }
  };

  const handleDownloadSummary = () => {
    if (!overview) return;
    const csv = buildIntegratedOverviewCsv(overview);
    const filename = `billwise-smart-insights-${new Date().toISOString().slice(0, 10)}.csv`;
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

  const scrollToSection = (id: string) => {
    if (typeof document !== 'undefined') {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const reportSeries = overview
    ? (reportPeriod === 'weekly' ? overview.weeklySummary : overview.monthlySummary)
    : [];

  return (
    <section className="si-wrap" aria-label="Unified Smart Insights">
      <div className="si-panel">
        <div className="si-head">
          <div>
            <h3><Compass size={18} aria-hidden />Unified Smart Insights</h3>
            <p className="an-section-sub">
              Estimated monthly expenses, projected bills, budget thresholds, savings &amp; integrated timeline
            </p>
          </div>
          <div className="si-actions">
            <button type="button" onClick={() => scrollToSection('an-records-section')}>Records</button>
            <button type="button" onClick={() => scrollToSection('an-alerts-section')}>Alerts</button>
            {onNavigateTab && (
              <>
                <button type="button" onClick={() => onNavigateTab('Notifications')}>Notifications</button>
                <button type="button" onClick={() => onNavigateTab('Reminders')}>Reminders</button>
              </>
            )}
            <button type="button" onClick={handleDownloadSummary} disabled={!overview}>
              <Download size={14} aria-hidden />Export insights
            </button>
            <button
              type="button"
              className="an-refresh"
              disabled={syncing || loading}
              onClick={handleSyncAlerts}
            >
              <RefreshCw size={14} className={syncing ? 'motion-safe:animate-spin' : ''} aria-hidden />
              {syncing ? 'Syncing…' : 'Sync & evaluate alerts'}
            </button>
          </div>
        </div>

        {syncStatus && (
          <div className="si-status is-ok" role="status">
            <Check size={15} aria-hidden />{syncStatus}
          </div>
        )}
        {error && (
          <AnalyticsErrorBanner message={error} onRetry={() => setRetryTick(t => t + 1)} />
        )}

        {loading ? (
          <div className="si-pad"><AnalyticsSkeleton rows={4} label="Loading unified smart insights" /></div>
        ) : !overview ? (
          <AnalyticsEmptyState message="Smart insights will appear once consumption data is available." />
        ) : (
          <div className="si-body">
            {/* Estimated Monthly Expense & Projected Bill Cards */}
            <div className="si-expense-banner">
              <div className="si-expense-stat">
                <span><Wallet size={15} aria-hidden />Estimated current expense (Estimated)</span>
                <strong>{formatMoney(overview.expenses.estimatedCurrentTotal, overview.expenses.currency)}</strong>
              </div>
              <div className="si-expense-stat">
                <span>Projected monthly total (Estimated)</span>
                <strong>{formatMoney(overview.expenses.projectedMonthlyTotal, overview.expenses.currency)}</strong>
              </div>
              <div className="si-expense-stat">
                <span>Active monthly budget</span>
                <strong>
                  {overview.expenses.activeBudgetAmount !== null
                    ? formatMoney(overview.expenses.activeBudgetAmount, overview.expenses.currency)
                    : 'No active budget'}
                </strong>
              </div>
            </div>

            {/* Projected Bill Comparison & Budget Threshold Cards */}
            <div className="si-grid-3">
              {overview.utilities.map(item => {
                const budget = item.budgetAllocation;
                const goal = item.goalStatus;
                return (
                  <article key={`${item.utility}:${item.unit}`} className={`an-card ${item.utility}`}>
                    <div className="si-card-top">
                      <strong>{utilityLabels[item.utility]} ({item.unit})</strong>
                      <span className={`si-health health-${item.healthStatus}`}>
                        <HeartPulse size={12} aria-hidden />
                        {item.healthStatus === 'healthy' ? 'Healthy' : item.healthStatus === 'attention' ? 'Attention' : 'Critical'}
                      </span>
                    </div>

                    <div className="si-metrics">
                      <div>
                        <span>Projected usage ({item.projectionBasis})</span>
                        <strong>
                          {item.projectedMonthlyTotal === null ? '—' : `${numFormat.format(item.projectedMonthlyTotal)} ${item.unit}`}
                        </strong>
                      </div>
                      <div>
                        <span>Projected bill (Estimated)</span>
                        <strong>{formatMoney(item.costEstimate.projectedMonthlyCost, item.costEstimate.currency)}</strong>
                      </div>
                      <div>
                        <span>Current estimated cost</span>
                        <strong>{formatMoney(item.costEstimate.estimatedCurrentCost, item.costEstimate.currency)}</strong>
                      </div>
                    </div>

                    {(budget || goal) && (
                      <div className="si-progress-list">
                        {budget && (
                          <div className="si-progress-item">
                            <div className="si-progress-head">
                              <span>Budget ({budget.status.replace('_', ' ')})</span>
                              <span>{numFormat.format(budget.utilizationPercentage)}%</span>
                            </div>
                            <div className="an-goal-track" role="progressbar" aria-valuenow={Math.round(budget.utilizationPercentage)} aria-valuemin={0} aria-valuemax={100}>
                              <span
                                className={`an-goal-fill ${budget.status === 'EXCEEDED' ? 'goal-exceeded' : budget.status === 'NEAR_LIMIT' ? 'goal-near' : 'goal-within'}`}
                                style={{ width: `${Math.min(100, Math.max(0, budget.utilizationPercentage))}%` }}
                              />
                            </div>
                          </div>
                        )}
                        {goal && (
                          <div className="si-progress-item">
                            <div className="si-progress-head">
                              <span>Goal ({goal.status.replace('_', ' ')})</span>
                              <span>{numFormat.format(goal.utilizationPercentage)}%</span>
                            </div>
                            <div className="an-goal-track" role="progressbar" aria-valuenow={Math.round(goal.utilizationPercentage)} aria-valuemin={0} aria-valuemax={100}>
                              <span
                                className={`an-goal-fill ${goal.status === 'EXCEEDED' ? 'goal-exceeded' : goal.status === 'NEAR_LIMIT' ? 'goal-near' : 'goal-within'}`}
                                style={{ width: `${Math.min(100, Math.max(0, goal.utilizationPercentage))}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <p className="si-health-reason">{item.healthReasons.join(' ')}</p>
                  </article>
                );
              })}
            </div>

            {/* Savings Insights & Forecast/Alerts Timeline */}
            <div className="si-grid-2">
              <div className="si-subpanel">
                <h4><Lightbulb size={15} aria-hidden />Savings insights &amp; recommendations</h4>
                {!overview.savingsOpportunities.length ? (
                  <p className="an-section-sub">No immediate excess spikes detected; current usage is steady.</p>
                ) : (
                  <ul className="si-list">
                    {overview.savingsOpportunities.map(opp => (
                      <li key={opp.id}>
                        <div>
                          <strong>{opp.title}</strong>
                          <p>{opp.detail}</p>
                        </div>
                        <span className="si-save-tag">
                          Save {numFormat.format(opp.estimatedUnitSavings)} {opp.unit}
                          {opp.estimatedCostSavings !== null ? ` (~${formatMoney(opp.estimatedCostSavings, opp.currency)})` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="si-subpanel">
                <h4><ShieldCheck size={15} aria-hidden />Integrated forecast &amp; alerts timeline</h4>
                {!overview.timeline.length ? (
                  <p className="an-section-sub">No active alerts, forecast warnings or upcoming reminders.</p>
                ) : (
                  <ul className="si-list">
                    {overview.timeline.slice(0, 6).map(ev => (
                      <li key={ev.id}>
                        <div>
                          <div className="si-ev-top">
                            <span className="si-ev-kind">{ev.kind}</span>
                            <AlertPriorityBadge priority={ev.priority} showIcon={false} />
                          </div>
                          <strong>{ev.title}</strong>
                          <p>{ev.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Weekly & Monthly Summary Reports + Calculation Rules */}
            <div className="si-grid-2">
              <div className="si-subpanel">
                <div className="si-report-head">
                  <h4>Weekly &amp; monthly summary reports</h4>
                  <div className="an-filters" role="group" aria-label="Summary report period">
                    <button type="button" aria-pressed={reportPeriod === 'weekly'} onClick={() => setReportPeriod('weekly')}>
                      Weekly
                    </button>
                    <button type="button" aria-pressed={reportPeriod === 'monthly'} onClick={() => setReportPeriod('monthly')}>
                      Monthly
                    </button>
                  </div>
                </div>
                {!reportSeries.length ? (
                  <p className="an-section-sub">No {reportPeriod} summary series recorded yet.</p>
                ) : (
                  <ul className="si-list">
                    {reportSeries.map(series => {
                      const latest = [...series.points].reverse().find(p => p.total !== null);
                      return (
                        <li key={`${series.utility}:${series.unit}`}>
                          <div>
                            <strong>{series.utility} ({series.unit})</strong>
                            <p>
                              Latest {reportPeriod === 'weekly' ? latest?.weekStart : latest?.month}:{' '}
                              {latest?.total !== null && latest?.total !== undefined ? `${numFormat.format(latest.total)} ${series.unit}` : '—'}
                            </p>
                          </div>
                          {latest?.percentageChange !== null && latest?.percentageChange !== undefined && (
                            <span className={latest.percentageChange > 0 ? 'adv-delta increase' : 'adv-delta decrease'}>
                              {latest.percentageChange > 0 ? '+' : ''}{numFormat.format(latest.percentageChange)}%
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="si-subpanel">
                <h4><Info size={15} aria-hidden />Transparent calculation rules</h4>
                <ul className="si-rules">
                  {overview.calculationRules.map((rule, idx) => (
                    <li key={idx}>{rule}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
});
