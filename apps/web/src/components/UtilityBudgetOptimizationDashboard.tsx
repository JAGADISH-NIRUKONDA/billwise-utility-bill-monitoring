import { useCallback, useEffect, useState } from 'react';
import {
  buildBudgetReportCsv,
  createBudget,
  deleteBudget,
  fetchBudgetDashboard,
  syncBudgetAlerts,
  updateBudget,
  type BudgetDashboardData,
  type BudgetPayload,
  type BudgetUtilityFilter,
  type EnrichedBudgetRecord,
} from '../services/budgetApi';
import BudgetFormModal from './BudgetFormModal';
import {
  BudgetAllocationChart,
  BudgetVsActualChart,
  MonthlySavingsTrendChart,
} from './BudgetOptimizationCharts';
import BudgetProgressBar from './BudgetProgressBar';
import DeleteBudgetModal from './DeleteBudgetModal';

function formatCurrency(value: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function defaultCurrentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export interface UtilityBudgetOptimizationDashboardProps {
  apiBase?: string;
  initialDashboard?: BudgetDashboardData | null;
  initialLoading?: boolean;
  initialError?: string | null;
}

export function UtilityBudgetOptimizationDashboard({
  apiBase = '',
  initialDashboard = null,
  initialLoading,
  initialError = null,
}: UtilityBudgetOptimizationDashboardProps) {
  const [selectedMonth, setSelectedMonth] = useState(
    initialDashboard?.selectedMonth ?? defaultCurrentMonth(),
  );
  const [utilityFilter, setUtilityFilter] = useState<BudgetUtilityFilter>(
    initialDashboard?.utilityFilter ?? 'all',
  );
  const [dashboard, setDashboard] = useState<BudgetDashboardData | null>(initialDashboard);
  const [loading, setLoading] = useState(initialLoading ?? !initialDashboard);
  const [error, setError] = useState<string | null>(initialError);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<EnrichedBudgetRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [budgetToDelete, setBudgetToDelete] = useState<EnrichedBudgetRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [syncingAlerts, setSyncingAlerts] = useState(false);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const result = await fetchBudgetDashboard(
          apiBase,
          { month: selectedMonth, utility: utilityFilter },
          signal,
        );
        setDashboard(result);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load budget optimization dashboard.');
      } finally {
        setLoading(false);
      }
    },
    [apiBase, selectedMonth, utilityFilter],
  );

  useEffect(() => {
    if (initialDashboard && refreshTick === 0 &&
        selectedMonth === initialDashboard.selectedMonth &&
        utilityFilter === initialDashboard.utilityFilter) {
      return;
    }
    if (initialError && refreshTick === 0) return;

    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [initialDashboard, initialError, loadData, refreshTick, selectedMonth, utilityFilter]);

  const handleSaveBudget = async (payload: BudgetPayload, editId?: string) => {
    setSaving(true);
    setStatusMessage(null);
    try {
      if (editId) {
        await updateBudget(editId, payload, apiBase);
        setStatusMessage(`Updated budget "${payload.name}".`);
      } else {
        await createBudget(payload, apiBase);
        setStatusMessage(`Created budget "${payload.name}".`);
      }
      setModalOpen(false);
      setEditingBudget(null);
      setRefreshTick((t) => t + 1);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!budgetToDelete) return;
    setDeleting(true);
    try {
      await deleteBudget(budgetToDelete._id, apiBase);
      setStatusMessage(`Deleted budget "${budgetToDelete.name}".`);
      setBudgetToDelete(null);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete budget.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSyncAlerts = async () => {
    setSyncingAlerts(true);
    setError(null);
    try {
      const res = await syncBudgetAlerts(apiBase, selectedMonth);
      setStatusMessage(
        `Threshold check complete: ${res.alertsCreated} alerts and ${res.notificationsCreated} notifications created (${res.skippedDuplicates} duplicates skipped).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to evaluate budget alerts.');
    } finally {
      setSyncingAlerts(false);
    }
  };

  const handleExportCsv = () => {
    if (!dashboard) return;
    const csv = buildBudgetReportCsv(dashboard);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `billwise-budget-report-${dashboard.selectedMonth}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const currency = dashboard?.summary.currency ?? 'USD';

  return (
    <section className="bo-wrap" aria-label="Utility Budget and Cost Optimization Dashboard">
      <div className="bo-panel">
        <div className="bo-head">
          <div>
            <h2>Utility Budget &amp; Cost Optimization</h2>
            <p className="bo-sub">
              Monthly utility budgets, projected expenses, threshold alerts (50/75/90/100%), and savings guidance.
            </p>
          </div>

          <div className="bo-toolbar">
            <input
              type="month"
              aria-label="Filter by month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bo-input"
            />
            <select
              aria-label="Filter by utility"
              value={utilityFilter}
              onChange={(e) => setUtilityFilter(e.target.value as BudgetUtilityFilter)}
              className="bo-select"
            >
              <option value="all">All Utilities</option>
              <option value="electricity">Electricity</option>
              <option value="water">Water</option>
              <option value="gas">Gas</option>
            </select>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!dashboard || loading}
              className="bo-btn"
            >
              Export Report CSV
            </button>
            <button
              type="button"
              onClick={handleSyncAlerts}
              disabled={syncingAlerts || loading || !dashboard}
              className="bo-btn"
            >
              {syncingAlerts ? 'Checking Thresholds...' : 'Check Budget Alerts'}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingBudget(null);
                setModalOpen(true);
              }}
              className="bo-btn bo-btn-primary"
            >
              + New Budget
            </button>
          </div>
        </div>

        <div className="bo-body">
          {statusMessage && (
            <div className="bo-banner-ok" role="status">
              {statusMessage}
            </div>
          )}

          {error && (
            <div className="bo-banner-err" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => setRefreshTick((t) => t + 1)} className="bo-btn">
                Retry
              </button>
            </div>
          )}

          {loading && (
            <div className="bo-kpi-grid" aria-busy="true" aria-label="Loading budget dashboard">
              <div className="bo-skel" />
              <div className="bo-skel" />
              <div className="bo-skel" />
              <div className="bo-skel" />
            </div>
          )}

          {!loading && dashboard && (
            <>
              {dashboard.summary.overrunDetected && (
                <div className="bo-banner-warn" role="alert">
                  <strong>Overrun Warning:</strong> Projected month-end spending (
                  {formatCurrency(dashboard.summary.projectedMonthEnd, currency)}) exceeds monthly budget by{' '}
                  {formatCurrency(dashboard.summary.overrunAmount, currency)}.
                </div>
              )}

              <div className="bo-kpi-grid">
                <div className="bo-kpi-card">
                  <span>Total Monthly Budget</span>
                  <strong>{formatCurrency(dashboard.summary.totalMonthlyBudget, currency)}</strong>
                  <small>{dashboard.summary.activeBudgetCount} active budget plans</small>
                </div>
                <div className="bo-kpi-card">
                  <span>Actual Spending</span>
                  <strong>{formatCurrency(dashboard.summary.actualSpending, currency)}</strong>
                  <small>{dashboard.summary.utilizationPercentage}% of allocated budget</small>
                </div>
                <div className={`bo-kpi-card ${dashboard.summary.remainingBudget < 0 ? 'is-danger' : ''}`}>
                  <span>Remaining Budget</span>
                  <strong>{formatCurrency(dashboard.summary.remainingBudget, currency)}</strong>
                  <small>
                    {dashboard.summary.monthOverMonthSavings === null
                      ? 'No prior month comparison'
                      : dashboard.summary.monthOverMonthSavings >= 0
                        ? `Saved ${formatCurrency(dashboard.summary.monthOverMonthSavings, currency)} MoM`
                        : `+${formatCurrency(Math.abs(dashboard.summary.monthOverMonthSavings), currency)} vs prior month`}
                  </small>
                </div>
                <div className={`bo-kpi-card ${dashboard.summary.overrunDetected ? 'is-danger' : ''}`}>
                  <span>Projected Month-End Expense</span>
                  <strong>{formatCurrency(dashboard.summary.projectedMonthEnd, currency)}</strong>
                  <small>
                    {dashboard.summary.overrunDetected
                      ? `Projected overrun: ${formatCurrency(dashboard.summary.overrunAmount, currency)}`
                      : `Projected remaining: ${formatCurrency(dashboard.summary.projectedRemaining, currency)}`}
                  </small>
                </div>
              </div>

              <div className="bo-charts-grid">
                <BudgetAllocationChart breakdown={dashboard.utilityBreakdown} currency={currency} />
                <BudgetVsActualChart breakdown={dashboard.utilityBreakdown} currency={currency} />
                <MonthlySavingsTrendChart history={dashboard.historicalPerformance} currency={currency} />
              </div>

              <div className="bo-grid-3">
                {dashboard.utilityBreakdown.map((item) => (
                  <div key={item.utility} className="bo-section-card">
                    <div className="bo-chart-head">
                      <h4 style={{ textTransform: 'capitalize' }}>{item.utility} Budget</h4>
                      <span>
                        Projected: {formatCurrency(item.projectedMonthEnd, currency)}
                      </span>
                    </div>
                    <BudgetProgressBar
                      allocatedAmount={item.allocatedBudget}
                      spentAmount={item.actualSpent}
                      currency={currency}
                    />
                    {item.overrunDetected && (
                      <p className="text-xs text-rose-300">
                        Projected overrun of {formatCurrency(item.overrunAmount, currency)}
                      </p>
                    )}
                    <p className="text-xs text-slate-400">
                      Source: {item.spendingSource === 'bills'
                        ? 'Monthly bills'
                        : item.spendingSource === 'tariff_estimate'
                          ? 'Tariff-estimated consumption'
                          : 'No spending recorded'}
                      {item.usageUnit ? ` (${item.currentUsage} ${item.usageUnit})` : ''}
                    </p>
                  </div>
                ))}
              </div>

              <div className="bo-grid-2">
                <div className="bo-section-card">
                  <div className="bo-chart-head">
                    <h4>Threshold Warnings &amp; Alerts</h4>
                    <span>50% / 75% / 90% / 100%</span>
                  </div>
                  {dashboard.warnings.length === 0 ? (
                    <p className="text-sm text-slate-400">All budgets are below warning thresholds.</p>
                  ) : (
                    <ul className="space-y-2">
                      {dashboard.warnings.map((w) => (
                        <li
                          key={w.key}
                          className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs text-slate-200 flex justify-between gap-2"
                        >
                          <span>
                            <strong>{w.budgetName}</strong>
                            {w.utilityType ? ` (${w.utilityType})` : ''}: {w.message}
                          </span>
                          <span className="font-semibold text-amber-300">{w.utilizationPercentage}%</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="bo-section-card">
                  <div className="bo-chart-head">
                    <h4>Cost Optimization Recommendations</h4>
                    <span>Based on actual usage &amp; spend</span>
                  </div>
                  {dashboard.recommendations.length === 0 ? (
                    <p className="text-sm text-slate-400">
                      Spending is balanced within targets — no immediate cost-saving actions triggered.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {dashboard.recommendations.map((rec) => (
                        <li key={rec.id} className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-1">
                          <div className="flex justify-between items-center gap-2">
                            <strong className="text-xs text-white">{rec.title}</strong>
                            {rec.potentialMonthlySavings !== null && (
                              <span className="text-xs font-semibold text-emerald-300">
                                Save ~{formatCurrency(rec.potentialMonthlySavings, rec.currency)}/mo
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400">{rec.detail}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="bo-section-card">
                <div className="bo-chart-head">
                  <h4>Configured Monthly Utility Budgets</h4>
                  <span>{dashboard.budgets.length} matching plans</span>
                </div>
                {dashboard.budgets.length === 0 ? (
                  <div className="bo-chart-empty">
                    No monthly utility budgets found for {selectedMonth}. Create one to track utility spending and receive threshold alerts.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {dashboard.budgets.map((budget) => (
                      <div key={budget._id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h5 className="text-sm font-semibold text-white">{budget.name}</h5>
                            <p className="text-xs text-slate-400">
                              {budget.period} • Projected month-end: {formatCurrency(budget.projectedMonthEnd, budget.currency)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBudget(budget);
                                setModalOpen(true);
                              }}
                              className="bo-btn"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setBudgetToDelete(budget)}
                              className="bo-btn text-rose-300"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                        <BudgetProgressBar
                          allocatedAmount={budget.utilization.allocatedBudget}
                          spentAmount={budget.utilization.totalSpent}
                          currency={budget.currency}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bo-section-card">
                <div className="bo-chart-head">
                  <h4>Historical Budget Performance</h4>
                  <span>Last 6 months</span>
                </div>
                <div className="bo-table-wrap">
                  <table className="bo-table">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Allocated</th>
                        <th>Actual Spent</th>
                        <th>Remaining</th>
                        <th>Utilization</th>
                        <th>MoM Savings</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboard.historicalPerformance.map((row) => (
                        <tr key={row.month}>
                          <td>{row.label}</td>
                          <td>{formatCurrency(row.allocatedBudget, currency)}</td>
                          <td>{formatCurrency(row.actualSpent, currency)}</td>
                          <td>{formatCurrency(row.remainingBudget, currency)}</td>
                          <td>{row.utilizationPercentage}%</td>
                          <td>
                            {row.monthOverMonthSavings === null
                              ? '—'
                              : row.monthOverMonthSavings >= 0
                                ? `+${formatCurrency(row.monthOverMonthSavings, currency)}`
                                : `-${formatCurrency(Math.abs(row.monthOverMonthSavings), currency)}`}
                          </td>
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

      {modalOpen && (
        <BudgetFormModal
          selectedMonth={selectedMonth}
          initialBudget={editingBudget}
          submitting={saving}
          onCancel={() => {
            setModalOpen(false);
            setEditingBudget(null);
          }}
          onSubmit={handleSaveBudget}
        />
      )}

      {budgetToDelete && (
        <DeleteBudgetModal
          budgetName={budgetToDelete.name}
          deleting={deleting}
          onCancel={() => setBudgetToDelete(null)}
          onConfirm={handleConfirmDelete}
        />
      )}
    </section>
  );
}
