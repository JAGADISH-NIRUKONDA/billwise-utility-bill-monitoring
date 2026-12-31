import { useCallback, useEffect, useState } from 'react';
import {
  buildCarbonSustainabilityCsv,
  fetchCarbonDashboard,
  removeCarbonGoal,
  saveCarbonGoal,
  saveEmissionFactor,
  syncCarbonAlerts,
  type CarbonFootprintDashboard,
  type CarbonGoalPayload,
  type CarbonInterval,
  type CarbonUtilityFilter,
  type EmissionFactorPayload,
  type EnrichedCarbonGoal,
} from '../services/carbonApi';
import {
  CarbonTrendChart,
  CarbonUtilityBreakdownChart,
  MonthlyCarbonComparisonChart,
} from './CarbonCharts';
import { CarbonGoalModal, EmissionFactorModal } from './CarbonGoalModal';

export interface CarbonSustainabilityDashboardProps {
  apiBase?: string;
  initialDashboard?: CarbonFootprintDashboard | null;
  initialLoading?: boolean;
  initialError?: string | null;
}

export function CarbonSustainabilityDashboard({
  apiBase = '',
  initialDashboard = null,
  initialLoading,
  initialError = null,
}: CarbonSustainabilityDashboardProps) {
  const [interval, setInterval] = useState<CarbonInterval>(initialDashboard?.interval ?? 'monthly');
  const [utilityFilter, setUtilityFilter] = useState<CarbonUtilityFilter>(
    initialDashboard?.utilityFilter ?? 'all',
  );
  const [startDate, setStartDate] = useState(initialDashboard?.startDate ?? '');
  const [endDate, setEndDate] = useState(initialDashboard?.endDate ?? '');
  const [dashboard, setDashboard] = useState<CarbonFootprintDashboard | null>(initialDashboard);
  const [loading, setLoading] = useState(initialLoading ?? !initialDashboard);
  const [error, setError] = useState<string | null>(initialError);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<EnrichedCarbonGoal | null>(null);
  const [factorModalOpen, setFactorModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const result = await fetchCarbonDashboard(
          apiBase,
          {
            interval,
            utility: utilityFilter,
            ...(startDate ? { startDate } : {}),
            ...(endDate ? { endDate } : {}),
          },
          signal,
        );
        setDashboard(result);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load carbon sustainability dashboard.');
      } finally {
        setLoading(false);
      }
    },
    [apiBase, endDate, interval, startDate, utilityFilter],
  );

  useEffect(() => {
    if (
      initialDashboard &&
      refreshTick === 0 &&
      interval === initialDashboard.interval &&
      utilityFilter === initialDashboard.utilityFilter &&
      startDate === initialDashboard.startDate &&
      endDate === initialDashboard.endDate
    ) {
      return;
    }
    if (initialError && refreshTick === 0) return;

    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [endDate, initialDashboard, initialError, interval, loadData, refreshTick, startDate, utilityFilter]);

  const handleSaveGoal = async (payload: CarbonGoalPayload, editId?: string) => {
    setSaving(true);
    setStatusMessage(null);
    try {
      await saveCarbonGoal(apiBase, payload, editId);
      setStatusMessage(editId ? `Updated goal "${payload.title}".` : `Created goal "${payload.title}".`);
      setGoalModalOpen(false);
      setEditingGoal(null);
      setRefreshTick((t) => t + 1);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGoal = async (goal: EnrichedCarbonGoal) => {
    try {
      await removeCarbonGoal(apiBase, goal._id);
      setStatusMessage(`Deleted goal "${goal.title}".`);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete goal.');
    }
  };

  const handleSaveFactor = async (payload: EmissionFactorPayload) => {
    setSaving(true);
    setStatusMessage(null);
    try {
      await saveEmissionFactor(apiBase, payload);
      setStatusMessage(`Saved ${payload.utility} emission factor (${payload.kgCo2ePerUnit} kg CO2e/${payload.unit}).`);
      setFactorModalOpen(false);
      setRefreshTick((t) => t + 1);
    } finally {
      setSaving(false);
    }
  };

  const handleSyncAlerts = async () => {
    setSyncing(true);
    setError(null);
    try {
      const res = await syncCarbonAlerts(apiBase);
      setStatusMessage(
        `Goal check complete: ${res.alertsCreated} alerts and ${res.notificationsCreated} notifications created (${res.skippedDuplicates} duplicates skipped).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check carbon goal alerts.');
    } finally {
      setSyncing(false);
    }
  };

  const handleExportCsv = () => {
    if (!dashboard) return;
    const csv = buildCarbonSustainabilityCsv(dashboard);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `billwise-sustainability-report-${dashboard.endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="cs-wrap" aria-label="Carbon Footprint and Sustainability Dashboard">
      <div className="cs-panel">
        <div className="cs-head">
          <div>
            <h2>Carbon Footprint &amp; Sustainability</h2>
            <p className="cs-sub">
              Estimated CO2e impact derived strictly from configured emission factors and recorded utility consumption.
            </p>
          </div>

          <div className="cs-toolbar">
            <select
              aria-label="Emission interval"
              value={interval}
              onChange={(e) => setInterval(e.target.value as CarbonInterval)}
              className="cs-select"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
            <select
              aria-label="Utility filter"
              value={utilityFilter}
              onChange={(e) => setUtilityFilter(e.target.value as CarbonUtilityFilter)}
              className="cs-select"
            >
              <option value="all">All Utilities</option>
              <option value="electricity">Electricity</option>
              <option value="water">Water</option>
              <option value="gas">Gas</option>
            </select>
            <input
              type="date"
              aria-label="Start date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="cs-input"
            />
            <input
              type="date"
              aria-label="End date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="cs-input"
            />
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!dashboard || loading}
              className="cs-btn"
            >
              Download Report CSV
            </button>
            <button
              type="button"
              onClick={() => setFactorModalOpen(true)}
              className="cs-btn"
            >
              Configure Factor
            </button>
            <button
              type="button"
              onClick={handleSyncAlerts}
              disabled={syncing || loading || !dashboard}
              className="cs-btn"
            >
              {syncing ? 'Checking Goals...' : 'Check Goal Alerts'}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingGoal(null);
                setGoalModalOpen(true);
              }}
              className="cs-btn cs-btn-primary"
            >
              + New Carbon Goal
            </button>
          </div>
        </div>

        <div className="cs-body">
          {statusMessage && (
            <div className="cs-banner-ok" role="status">
              {statusMessage}
            </div>
          )}

          {error && (
            <div className="cs-banner-err" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => setRefreshTick((t) => t + 1)} className="cs-btn">
                Retry
              </button>
            </div>
          )}

          {loading && (
            <div className="cs-kpi-grid" aria-busy="true" aria-label="Loading sustainability data">
              <div className="cs-skel" />
              <div className="cs-skel" />
              <div className="cs-skel" />
              <div className="cs-skel" />
            </div>
          )}

          {!loading && dashboard && (
            <>
              <div className="cs-kpi-grid">
                <div className="cs-kpi-card">
                  <span>Total Estimated Carbon Emissions</span>
                  <strong>
                    {dashboard.summary.totalEstimatedKgCo2e !== null
                      ? `${dashboard.summary.totalEstimatedKgCo2e} kg CO2e`
                      : 'Unavailable'}
                  </strong>
                  <small>Estimated using configured factors</small>
                </div>

                <div className="cs-kpi-card">
                  <span>Period Reduction</span>
                  <strong>
                    {dashboard.summary.reductionPercentage !== null
                      ? `${dashboard.summary.reductionPercentage > 0 ? '-' : '+'}${Math.abs(dashboard.summary.reductionPercentage)}%`
                      : 'N/A'}
                  </strong>
                  <small>
                    {dashboard.summary.reductionKgCo2e !== null
                      ? `${dashboard.summary.reductionKgCo2e >= 0 ? 'Saved' : 'Increased by'} ${Math.abs(dashboard.summary.reductionKgCo2e)} kg CO2e`
                      : 'Prior period comparison unavailable'}
                  </small>
                </div>

                <div className="cs-kpi-card">
                  <span>Calculation Coverage</span>
                  <strong>
                    {dashboard.summary.coveredRecords} / {dashboard.summary.totalRecords} records
                  </strong>
                  <small>
                    {dashboard.summary.unavailableRecords > 0
                      ? `${dashboard.summary.unavailableRecords} uncalculated (missing factor)`
                      : 'All records matched to factors'}
                  </small>
                </div>

                <div className="cs-kpi-card">
                  <span>Sustainability Goals</span>
                  <strong>{dashboard.summary.activeGoalCount} active</strong>
                  <small>
                    {dashboard.summary.exceededGoalCount > 0
                      ? `${dashboard.summary.exceededGoalCount} target exceeded`
                      : 'All calculated targets within limit'}
                  </small>
                </div>
              </div>

              <div className="cs-grid-3">
                {dashboard.utilityImpact.map((item) => (
                  <div key={item.utility} className="cs-section-card">
                    <div className="cs-chart-head">
                      <h4 className="cs-cap">{item.utility} Impact</h4>
                      <span>{item.factorAvailable ? 'Estimated' : 'Unavailable'}</span>
                    </div>
                    <strong className="text-lg text-white">
                      {item.estimatedKgCo2e !== null
                        ? `${item.estimatedKgCo2e} kg CO2e`
                        : 'Unavailable'}
                    </strong>
                    <p className="text-xs text-slate-300">
                      Usage: {item.consumptionTotal} {item.consumptionUnit}
                    </p>
                    {item.factor ? (
                      <p className="text-xs text-slate-400">
                        Factor: {item.factor.kgCo2ePerUnit} kg/{item.factor.unit} • {item.factor.source} ({item.factor.region}, {item.factor.effectiveDate})
                      </p>
                    ) : (
                      <p className="text-xs text-amber-300">
                        {item.unavailableReason ?? 'No active emission factor configured.'}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <div className="cs-charts-grid">
                <CarbonTrendChart points={dashboard.trendSeries} />
                <CarbonUtilityBreakdownChart items={dashboard.utilityImpact} />
                <MonthlyCarbonComparisonChart months={dashboard.monthlyComparison} />
              </div>

              <div className="cs-grid-2">
                <div className="cs-section-card">
                  <div className="cs-chart-head">
                    <h4>Sustainability Goals</h4>
                    <span>{dashboard.goals.length} active</span>
                  </div>
                  {dashboard.goals.length === 0 ? (
                    <div className="cs-chart-empty">
                      No sustainability goals configured yet. Create a monthly or yearly emission target to track progress.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {dashboard.goals.map((goal) => {
                        const pct = goal.utilizationPercentage !== null ? Math.min(100, goal.utilizationPercentage) : 0;
                        return (
                          <div key={goal._id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <strong className="text-sm text-white">{goal.title}</strong>
                                <p className="text-xs text-slate-400">
                                  {goal.utility} • {goal.period} • Target {goal.targetKgCo2e} kg CO2e
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingGoal(goal);
                                    setGoalModalOpen(true);
                                  }}
                                  className="cs-btn"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteGoal(goal)}
                                  className="cs-btn text-rose-300"
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                            <div
                              role="progressbar"
                              aria-label={goal.title}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={Math.round(pct)}
                              className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800"
                            >
                              <div
                                className={`h-full rounded-full ${goal.exceeded ? 'bg-rose-500' : 'bg-emerald-500'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <p className="text-xs text-slate-300">
                              {goal.calculationAvailable && goal.currentKgCo2e !== null
                                ? `${goal.currentKgCo2e} / ${goal.targetKgCo2e} kg CO2e (${goal.utilizationPercentage}%)${goal.exceeded ? ' — Target Exceeded' : ''}`
                                : 'Calculation unavailable (missing consumption or emission factor)'}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="cs-section-card">
                  <div className="cs-chart-head">
                    <h4>Environmental Recommendations</h4>
                    <span>Actionable guidance</span>
                  </div>
                  {dashboard.recommendations.length === 0 ? (
                    <p className="text-sm text-slate-400">No environmental actions flagged for the current period.</p>
                  ) : (
                    <ul className="space-y-2">
                      {dashboard.recommendations.map((rec) => (
                        <li key={rec.id} className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-1">
                          <strong className="text-xs text-white block">{rec.title}</strong>
                          <p className="text-xs text-slate-400">{rec.detail}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="cs-section-card">
                <div className="cs-chart-head">
                  <h4>Emission Reduction History</h4>
                  <span>Month-over-month estimated tracking</span>
                </div>
                <div className="cs-table-wrap">
                  <table className="cs-table">
                    <thead>
                      <tr>
                        <th>Period</th>
                        <th>Estimated CO2e</th>
                        <th>Prior Period</th>
                        <th>Reduction (kg)</th>
                        <th>Change</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboard.reductionHistory.map((row) => (
                        <tr key={row.period}>
                          <td>{row.label}</td>
                          <td>{row.currentKgCo2e !== null ? `${row.currentKgCo2e} kg` : 'Unavailable'}</td>
                          <td>{row.previousKgCo2e !== null ? `${row.previousKgCo2e} kg` : '—'}</td>
                          <td>{row.reductionKgCo2e !== null ? `${row.reductionKgCo2e} kg` : '—'}</td>
                          <td>
                            {row.reductionPercentage !== null
                              ? `${row.reductionPercentage > 0 ? '-' : '+'}${Math.abs(row.reductionPercentage)}%`
                              : '—'}
                          </td>
                          <td className="cs-cap">{row.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {goalModalOpen && (
        <CarbonGoalModal
          initialGoal={editingGoal}
          submitting={saving}
          onCancel={() => {
            setGoalModalOpen(false);
            setEditingGoal(null);
          }}
          onSubmit={handleSaveGoal}
        />
      )}

      {factorModalOpen && (
        <EmissionFactorModal
          submitting={saving}
          onCancel={() => setFactorModalOpen(false)}
          onSubmit={handleSaveFactor}
        />
      )}
    </section>
  );
}
