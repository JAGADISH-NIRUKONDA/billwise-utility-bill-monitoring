import React, { useCallback, useEffect, useState } from 'react';
import { animate, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowDownRight, ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, CircleAlert,
  Droplets, Flame, Inbox, Minus, Moon, RefreshCw, Sun, Zap,
} from 'lucide-react';
import { loadRecords, loadSummary, utilities, type Filter, type Metric, type RecordsPage, type Utility } from './analyticsApi';

const icons = { electricity: Zap, water: Droplets, gas: Flame };
const labels = { electricity: 'Electricity', water: 'Water', gas: 'Gas', all: 'All utilities' };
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

function Usage({ metric }: { metric: Metric }) {
  const { unit, total, average, trend, percentageChange } = metric;
  const Arrow = trend === 'increase' ? ArrowUpRight : trend === 'decrease' ? ArrowDownRight : Minus;
  return <div className="an-metric">
    <div className="an-total">{total == null ? '—' : <Count value={total} />} <small>{unit}</small></div>
    <div className="an-change">
      {total == null ? 'No readings this month' : !trend ? 'No previous period' : <>
        <span className={trend}><Arrow size={15} aria-hidden />
          <span className="sr-only">{trend} </span>
          {percentageChange == null ? (trend === 'increase' ? 'Up' : trend === 'decrease' ? 'Down' : 'Stable')
            : format.format(Math.abs(percentageChange)) + '%'}</span>vs last month
      </>}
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

export function Records({ result, page, onPage }: {
  result: Resource<RecordsPage>; page: number; onPage: (page: number) => void;
}) {
  if (result.error) return <p className="an-empty"><CircleAlert aria-hidden />Records unavailable</p>;
  if (!result.data) return <Skeleton />;
  const { data, pagination } = result.data;
  if (!data.length) return <p className="an-empty"><Inbox aria-hidden />No matching consumption records</p>;
  return <>
    <table aria-label="Recent consumption records">
      <thead><tr><th>Utility</th><th>Reading period</th><th>Notes</th><th>Consumption</th></tr></thead>
      <tbody>{data.map(row => {
        const start = date.format(new Date(row.periodStart));
        const end = date.format(new Date(row.periodEnd));
        const quantity = typeof row.quantity === 'object' ? row.quantity.$numberDecimal : row.quantity;
        return <tr key={row._id}>
          <th scope="row"><span><Badge utility={row.utility} />{labels[row.utility]}</span></th>
          <td>{start === end ? start : start + ' – ' + end}</td>
          <td>{row.notes || '—'}</td>
          <td>{format.format(Number(quantity))} {row.unit}</td>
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

export default function AnalyticsDashboard({ apiBase, search }: { apiBase: string; search: string }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState(search);
  const [refresh, setRefresh] = useState(0);
  const [light, setLight] = useState(() => localStorage.getItem('billwise-analytics-theme') === 'light');
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const electricity = useResource(useCallback((signal: AbortSignal) => loadSummary(apiBase, 'electricity', signal), [apiBase]), refresh);
  const water = useResource(useCallback((signal: AbortSignal) => loadSummary(apiBase, 'water', signal), [apiBase]), refresh);
  const gas = useResource(useCallback((signal: AbortSignal) => loadSummary(apiBase, 'gas', signal), [apiBase]), refresh);
  const records = useResource(useCallback((signal: AbortSignal) =>
    loadRecords(apiBase, filter, query, page, signal), [apiBase, filter, query, page]), refresh);
  const summaries = { electricity, water, gas };
  const resources = [electricity, water, gas, records];
  const loading = resources.some(item => !item.error && !item.data);
  const error = resources.find(item => item.error)?.error;
  return <section className={'analytics' + (light ? ' an-light' : '')} aria-label="Consumption analytics">
    <div className="an-wrap">
      <div className="an-toolbar">
        <div><h2>Consumption overview</h2>
          <p><CalendarDays size={15} aria-hidden />{month.format(new Date())} · Month to date</p>
        </div>
        <div className="an-actions">
          <button aria-label={light ? 'Use dark theme' : 'Use light theme'} onClick={() => {
            localStorage.setItem('billwise-analytics-theme', light ? 'dark' : 'light');
            setLight(!light);
          }}>{light ? <Moon size={18} /> : <Sun size={18} />}</button>
          <button className="an-refresh" onClick={() => setRefresh(n => n + 1)} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'motion-safe:animate-spin' : ''} aria-hidden />Refresh
          </button>
        </div>
      </div>
      {error && <div className="an-error" role="alert"><CircleAlert size={18} aria-hidden />{error}</div>}
      <div className="an-grid" aria-busy={loading}>
        {utilities.map((utility, index) =>
          <KpiCard key={utility} index={index} utility={utility} result={summaries[utility]} />)}
      </div>
      <section className="an-records" aria-label="Recent records">
        <div className="an-head"><h3>Recent records</h3>
          <div className="an-filters" role="group" aria-label="Filter records by utility">
            {(['all', ...utilities] as const).map(item => <button key={item} aria-pressed={filter === item}
              onClick={() => { setFilter(item); setPage(1); }}>{labels[item]}</button>)}
          </div>
        </div>
        <div aria-live="polite"><Records result={records} page={page} onPage={setPage} /></div>
      </section>
    </div>
  </section>;
}
