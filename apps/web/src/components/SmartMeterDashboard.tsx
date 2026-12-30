import { useCallback, useEffect, useState } from 'react';
import {
  archiveSmartMeter,
  buildSmartMeterReadingsCsv,
  completeSmartMeterMaintenance,
  fetchMeterSummary,
  listMeterReadings,
  listSmartMeters,
  registerSmartMeter,
  scheduleSmartMeterMaintenance,
  submitSmartMeterReading,
  updateSmartMeter,
  type MeterPagination,
  type MeterReadingItem,
  type MeterStatusFilter,
  type MeterSummaryMetrics,
  type MeterUtilityFilter,
  type SmartMeterItem,
} from '../services/smartMeterApi';
import { SmartMeterCard } from './SmartMeterCard';
import { SmartMeterConsumptionChart } from './SmartMeterCharts';
import {
  MeterFormModal,
  MeterMaintenanceModal,
  MeterReadingModal,
} from './SmartMeterModals';

export interface SmartMeterDashboardProps {
  apiBase?: string;
  initialState?: {
    meters: SmartMeterItem[];
    readings: MeterReadingItem[];
    summary: MeterSummaryMetrics;
    pagination: MeterPagination;
  } | null;
  initialLoading?: boolean;
  initialError?: string | null;
}

export function SmartMeterDashboard({
  apiBase = '',
  initialState = null,
  initialLoading,
  initialError = null,
}: SmartMeterDashboardProps) {
  const [search, setSearch] = useState('');
  const [utilityFilter, setUtilityFilter] = useState<MeterUtilityFilter>('all');
  const [statusFilter, setStatusFilter] = useState<MeterStatusFilter>('all');
  const [sortBy, setSortBy] = useState<'createdAt' | 'name' | 'lastReadingDate' | 'status'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  const [meters, setMeters] = useState<SmartMeterItem[]>(initialState?.meters ?? []);
  const [readings, setReadings] = useState<MeterReadingItem[]>(initialState?.readings ?? []);
  const [summary, setSummary] = useState<MeterSummaryMetrics>(
    initialState?.summary ?? {
      counts: { total: 0, active: 0, inactive: 0, faulty: 0, maintenance: 0 },
      meters: [],
      abnormalAlerts: [],
    },
  );
  const [pagination, setPagination] = useState<MeterPagination>(
    initialState?.pagination ?? { totalRecords: 0, currentPage: 1, totalPages: 0, limit: 12 },
  );

  const [loading, setLoading] = useState(initialLoading ?? !initialState);
  const [error, setError] = useState<string | null>(initialError);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [meterModalOpen, setMeterModalOpen] = useState(false);
  const [editingMeter, setEditingMeter] = useState<SmartMeterItem | null>(null);
  const [readingTarget, setReadingTarget] = useState<SmartMeterItem | null>(null);
  const [maintenanceTarget, setMaintenanceTarget] = useState<SmartMeterItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const [meterRes, readingRes, summaryRes] = await Promise.all([
          listSmartMeters(
            apiBase,
            { search, utility: utilityFilter, status: statusFilter, sortBy, sortOrder, page, limit: 12 },
            signal,
          ),
          listMeterReadings(
            apiBase,
            { utility: utilityFilter, startDate: startDate || undefined, endDate: endDate || undefined, limit: 25 },
            signal,
          ),
          fetchMeterSummary(
            apiBase,
            { utility: utilityFilter, startDate: startDate || undefined, endDate: endDate || undefined },
            signal,
          ),
        ]);
        setMeters(meterRes.data);
        setPagination(meterRes.pagination);
        setReadings(readingRes.data);
        setSummary(summaryRes);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load smart meter dashboard.');
      } finally {
        setLoading(false);
      }
    },
    [apiBase, endDate, page, search, sortBy, sortOrder, startDate, statusFilter, utilityFilter],
  );

  useEffect(() => {
    if (initialState && refreshTick === 0 && !search && utilityFilter === 'all' && statusFilter === 'all' && page === 1 && !startDate && !endDate) {
      return;
    }
    if (initialError && refreshTick === 0) return;

    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [endDate, initialError, initialState, loadAll, page, refreshTick, search, startDate, statusFilter, utilityFilter]);

  const handleSaveMeter = async (
    payload: Parameters<typeof registerSmartMeter>[1],
    editId?: string,
  ) => {
    setSubmitting(true);
    setStatusMsg(null);
    try {
      if (editId) {
        await updateSmartMeter(apiBase, editId, payload);
        setStatusMsg(`Updated meter "${payload.name}".`);
      } else {
        const res = await registerSmartMeter(apiBase, payload);
        setStatusMsg(`Registered meter "${res.data.name}" (${res.data.internalMeterId}).`);
      }
      setMeterModalOpen(false);
      setEditingMeter(null);
      setRefreshTick((t) => t + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveMeter = async (meter: SmartMeterItem) => {
    try {
      await archiveSmartMeter(apiBase, meter._id);
      setStatusMsg(`Archived meter "${meter.name}". Historical readings preserved.`);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive meter.');
    }
  };

  const handleReadingSubmit = async (
    payload: Parameters<typeof submitSmartMeterReading>[2],
  ) => {
    if (!readingTarget) return;
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await submitSmartMeterReading(apiBase, readingTarget._id, payload);
      setStatusMsg(
        `Logged ${res.data.reading.consumptionDelta} ${res.data.reading.unit} consumption delta${res.data.consumptionSynced ? ' (synced to analytics)' : ''}${res.data.alertCreated ? ' — abnormal usage alert created' : ''}.`,
      );
      setReadingTarget(null);
      setRefreshTick((t) => t + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const handleScheduleMaintenance = async (
    payload: Parameters<typeof scheduleSmartMeterMaintenance>[2],
  ) => {
    if (!maintenanceTarget) return;
    setSubmitting(true);
    setStatusMsg(null);
    try {
      await scheduleSmartMeterMaintenance(apiBase, maintenanceTarget._id, payload);
      setStatusMsg(`Scheduled maintenance "${payload.title}" with reminder & notification.`);
      setMaintenanceTarget(null);
      setRefreshTick((t) => t + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteMaintenance = async (meterId: string, logId: string) => {
    try {
      await completeSmartMeterMaintenance(apiBase, meterId, logId);
      setStatusMsg('Maintenance marked completed.');
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete maintenance.');
    }
  };

  const handleExportReadings = () => {
    const csv = buildSmartMeterReadingsCsv(readings);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `billwise-meter-readings-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const allMaintenanceLogs = meters.flatMap((m) =>
    (m.maintenanceLogs ?? []).map((log) => ({
      ...log,
      meterId: m._id,
      meterName: m.name,
      internalMeterId: m.internalMeterId,
    })),
  );

  return (
    <section className="sm-wrap" aria-label="Smart Meter Management Dashboard">
      <div className="sm-panel">
        <div className="sm-head">
          <div>
            <h2>Smart Meter Management</h2>
            <p className="sm-sub">
              Register utility meters, submit manual readings, track maintenance schedules, and sync consumption records.
            </p>
          </div>

          <div className="sm-toolbar">
            <input
              type="search"
              aria-label="Search meters"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search ID, serial, name..."
              className="sm-input"
            />
            <select
              aria-label="Filter by utility"
              value={utilityFilter}
              onChange={(e) => { setUtilityFilter(e.target.value as MeterUtilityFilter); setPage(1); }}
              className="sm-select"
            >
              <option value="all">All Utilities</option>
              <option value="electricity">Electricity</option>
              <option value="water">Water</option>
              <option value="gas">Gas</option>
            </select>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value as MeterStatusFilter); setPage(1); }}
              className="sm-select"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="faulty">Faulty</option>
              <option value="maintenance">Maintenance</option>
            </select>
            <select
              aria-label="Sort meters"
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [field, ord] = e.target.value.split(':') as [typeof sortBy, 'asc' | 'desc'];
                setSortBy(field);
                setSortOrder(ord);
              }}
              className="sm-select"
            >
              <option value="createdAt:desc">Newest First</option>
              <option value="name:asc">Name A-Z</option>
              <option value="lastReadingDate:desc">Latest Reading</option>
              <option value="status:asc">Status</option>
            </select>
            <input
              type="date"
              aria-label="Reading start date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="sm-input"
            />
            <input
              type="date"
              aria-label="Reading end date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="sm-input"
            />
            <button
              type="button"
              onClick={handleExportReadings}
              disabled={readings.length === 0 || loading}
              className="sm-btn"
            >
              Export Readings CSV
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingMeter(null);
                setMeterModalOpen(true);
              }}
              className="sm-btn sm-btn-primary"
            >
              + Register Meter
            </button>
          </div>
        </div>

        <div className="sm-body">
          {statusMsg && (
            <div className="sm-banner-ok" role="status">
              {statusMsg}
            </div>
          )}

          {error && (
            <div className="sm-banner-err" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => setRefreshTick((t) => t + 1)} className="sm-btn">
                Retry
              </button>
            </div>
          )}

          {loading && (
            <div className="sm-kpi-grid" aria-busy="true" aria-label="Loading smart meters">
              <div className="sm-skel" />
              <div className="sm-skel" />
              <div className="sm-skel" />
              <div className="sm-skel" />
            </div>
          )}

          {!loading && (
            <>
              <div className="sm-kpi-grid">
                <div className="sm-kpi-card">
                  <span>Total Meters</span>
                  <strong>{summary.counts.total}</strong>
                </div>
                <div className="sm-kpi-card">
                  <span>Active Meters</span>
                  <strong className="text-emerald-300">{summary.counts.active}</strong>
                </div>
                <div className="sm-kpi-card">
                  <span>Inactive Meters</span>
                  <strong className="text-slate-300">{summary.counts.inactive}</strong>
                </div>
                <div className="sm-kpi-card">
                  <span>Faulty Meters</span>
                  <strong className="text-rose-300">{summary.counts.faulty}</strong>
                </div>
              </div>

              {meters.length === 0 ? (
                <div className="sm-chart-empty">
                  No smart meters match the selected filters. Register a utility meter to begin logging manual readings.
                </div>
              ) : (
                <div className="sm-grid-3">
                  {meters.map((meter) => (
                    <SmartMeterCard
                      key={meter._id}
                      meter={meter}
                      onSubmitReading={(m) => setReadingTarget(m)}
                      onScheduleMaintenance={(m) => setMaintenanceTarget(m)}
                      onEdit={(m) => {
                        setEditingMeter(m);
                        setMeterModalOpen(true);
                      }}
                      onArchive={handleArchiveMeter}
                    />
                  ))}
                </div>
              )}

              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-end gap-2 text-xs text-slate-300">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="sm-btn"
                  >
                    Previous
                  </button>
                  <span>
                    Page {pagination.currentPage} of {pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= pagination.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="sm-btn"
                  >
                    Next
                  </button>
                </div>
              )}

              <div className="sm-grid-2">
                <SmartMeterConsumptionChart meters={summary.meters} />

                <div className="sm-section-card">
                  <div className="sm-card-head">
                    <h4>Meter Health &amp; Abnormal Alerts</h4>
                    <span>{summary.abnormalAlerts.length} recent alerts</span>
                  </div>
                  {summary.meters.length === 0 ? (
                    <p className="text-xs text-slate-400">No active meters to monitor.</p>
                  ) : (
                    <ul className="space-y-2">
                      {summary.meters.map((m) => (
                        <li key={m.meterId} className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs flex justify-between gap-2">
                          <span>
                            <strong className="text-white">{m.name}</strong>: {m.health.reasons[0]}
                          </span>
                          <span className="capitalize font-semibold text-amber-300">{m.health.status}</span>
                        </li>
                      ))}
                      {summary.abnormalAlerts.map((a) => (
                        <li key={a.id} className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                          <strong>{a.title}:</strong> {a.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="sm-grid-2">
                <div className="sm-section-card">
                  <div className="sm-card-head">
                    <h4>Meter Reading History</h4>
                    <span>{readings.length} shown</span>
                  </div>
                  {readings.length === 0 ? (
                    <p className="text-xs text-slate-400">No readings recorded for the selected date range.</p>
                  ) : (
                    <div className="sm-table-wrap">
                      <table className="sm-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Meter</th>
                            <th>Reading</th>
                            <th>Consumption</th>
                            <th>Type</th>
                            <th>Flag</th>
                          </tr>
                        </thead>
                        <tbody>
                          {readings.map((r) => (
                            <tr key={r._id}>
                              <td>{r.readingDate.slice(0, 10)}</td>
                              <td>{r.meterName ?? r.internalMeterId}</td>
                              <td>{r.readingValue} {r.unit}</td>
                              <td>{r.consumptionDelta} {r.unit}</td>
                              <td className="capitalize">{r.readingType}</td>
                              <td>{r.isAbnormal ? 'Abnormal' : 'Normal'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="sm-section-card">
                  <div className="sm-card-head">
                    <h4>Maintenance Schedule &amp; Service History</h4>
                    <span>{allMaintenanceLogs.length} entries</span>
                  </div>
                  {allMaintenanceLogs.length === 0 ? (
                    <p className="text-xs text-slate-400">No scheduled or completed meter maintenance records.</p>
                  ) : (
                    <ul className="space-y-2">
                      {allMaintenanceLogs.map((log) => (
                        <li key={log._id} className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-xs flex flex-wrap justify-between items-center gap-2">
                          <div>
                            <strong className="text-white block">{log.meterName} — {log.title}</strong>
                            <span className="text-slate-400">
                              {log.scheduledAt.slice(0, 10)} • {log.status}
                              {log.technician ? ` • ${log.technician}` : ''}
                            </span>
                          </div>
                          {log.status === 'scheduled' && (
                            <button
                              type="button"
                              onClick={() => handleCompleteMaintenance(log.meterId, log._id)}
                              className="sm-btn"
                            >
                              Mark Complete
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {meterModalOpen && (
        <MeterFormModal
          initialMeter={editingMeter}
          submitting={submitting}
          onCancel={() => {
            setMeterModalOpen(false);
            setEditingMeter(null);
          }}
          onSubmit={handleSaveMeter}
        />
      )}

      {readingTarget && (
        <MeterReadingModal
          meter={readingTarget}
          submitting={submitting}
          onCancel={() => setReadingTarget(null)}
          onSubmit={handleReadingSubmit}
        />
      )}

      {maintenanceTarget && (
        <MeterMaintenanceModal
          meter={maintenanceTarget}
          submitting={submitting}
          onCancel={() => setMaintenanceTarget(null)}
          onSubmit={handleScheduleMaintenance}
        />
      )}
    </section>
  );
}
