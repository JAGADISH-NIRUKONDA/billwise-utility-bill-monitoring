import React from 'react';
import { ArrowDownToLine, Calculator, ChartNoAxesCombined, LockKeyhole, Plus, RefreshCw, SunMoon } from 'lucide-react';
import { setSession, signedInEmail } from '../../services/api';
import { Comparison } from './Comparison';
import { PlanEditor, decimalInput } from './PlanEditor';
import { scenario, tariffApi, units, type Page, type Plan, type Preference, type Report,
  type RequestTariff, type Scope, type Snapshot, type Sources } from './data';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Unable to load tariffs. Please try again.';
}

export function TariffDashboard({ email, apiBase, onNotificationsChanged }: {
  email: string; apiBase: string; onNotificationsChanged: () => void;
}) {
  const [account, setAccount] = React.useState(signedInEmail);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [light, setLight] = React.useState(false);
  const [scope, update] = React.useState<Scope>({ utility: 'electricity', currency: 'USD',
    unit: 'kWh', month: new Date().toISOString().slice(0, 7) });
  const request = React.useMemo(() => tariffApi(apiBase), [apiBase]);
  const auth = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => auth.current?.abort(), []);
  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const address = String(data.get('email')).trim();
    const controller = new AbortController();
    auth.current = controller;
    setBusy(true);
    setError('');
    try {
      const { accessToken } = await request<{ accessToken: string }>('/session',
        { email: address, password: data.get('password') }, controller.signal);
      if (controller.signal.aborted) return;
      setSession({ email: address, accessToken });
      setAccount(address);
      onNotificationsChanged();
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return <div className={'tf tf-stack' + (light ? ' tf-light' : '')}>
    <div className="tf-row">
      <div><small>BillWise / Cost planning</small><h2>Tariff optimization</h2></div>
      <div className="tf-actions">
        {account && <button onClick={() => { setSession(null); setAccount(undefined); onNotificationsChanged(); }}>Lock {account}</button>}
        <button aria-label="Toggle tariff theme" aria-pressed={light} onClick={() => setLight(!light)}><SunMoon size={18} /></button>
      </div>
    </div>
    {!account ? <form className="tf-panel tf-stack tf-login" onSubmit={signIn}>
      <LockKeyhole size={25} /><h3>Unlock your tariffs</h3>
      <p>Sign in with your BillWise account to compare provider rates, review your usage and save estimates privately.</p>
      <label>Account email<input type="email" name="email" autoComplete="username" defaultValue={email} required /></label>
      <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
      {error && <p role="alert">{error}</p>}
      <button className="tf-primary" disabled={busy}>{busy ? 'Signing in…' : 'Unlock dashboard'}</button>
    </form> : <>
      <div className="tf-panel tf-fields">
        <label>Utility<select value={scope.utility} onChange={e => {
          const utility = e.target.value as Scope['utility'];
          update({ ...scope, utility, unit: units[utility][0] });
        }}>{Object.keys(units).map(u => <option key={u} value={u}>{u[0].toUpperCase() + u.slice(1)}</option>)}</select></label>
        <label>Unit<select value={scope.unit} onChange={e => update({ ...scope, unit: e.target.value })}>
          {units[scope.utility].map(unit => <option key={unit}>{unit}</option>)}</select></label>
        <label>Currency<select value={scope.currency} onChange={e => update({ ...scope, currency: e.target.value })}>
          {Intl.supportedValuesOf('currency').map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Billing month<input type="month" value={scope.month} onChange={e => update({ ...scope, month: e.target.value })} /></label>
      </div>
      {scope.month ? <Workspace key={JSON.stringify(scope)} scope={scope} request={request}
        notify={onNotificationsChanged} /> : <p>Choose a billing month.</p>}
    </>}
  </div>;
}

function Simulator({ sources, unit, busy, onCompare }: {
  sources: Sources; unit: string; busy: boolean; onCompare: (values: FormData) => void;
}) {
  const [source, choose] = React.useState('consumption');
  return <form className="tf-panel tf-stack" onSubmit={e => { e.preventDefault(); onCompare(new FormData(e.currentTarget)); }}>
    <h3><Calculator size={18} /> Usage simulator</h3>
    <div className="tf-fields">
      <label>Consumption source<select name="source" value={source} onChange={e => choose(e.target.value)}>
        <option value="consumption">Recorded month</option><option value="manual">Custom quantity</option>
        <option value="intervals">Hourly scenario</option><option value="forecast">Next 30 days forecast</option>
        <option value="bill" disabled={!sources.bills.length}>Recorded bill</option>
        <option value="meter" disabled={!sources.meters.length}>Smart meter</option>
      </select></label>
      {source === 'manual' && <label>Monthly usage ({unit})<input name="quantity" {...decimalInput} /></label>}
      {source === 'intervals' && <label>UTC start, usage ({unit})<textarea name="hours" rows={4} required /></label>}
      {source === 'bill' && <label>Bill<select name="billId" required>{sources.bills.map(b =>
        <option key={b._id} value={b._id}>{b.title} · {b.dueDate.slice(0, 10)} · {b.amount}</option>)}</select></label>}
      {source === 'meter' && <label>Meter<select name="meterId" required>{sources.meters.map(m =>
        <option key={m._id} value={m._id}>{m.name}</option>)}</select></label>}
      <button disabled={busy} className="tf-primary"><ChartNoAxesCombined size={17} />Compare plans</button>
    </div>
    <p>{source === 'intervals' ? 'One line per hour in YYYY-MM-DDTHH:00:00Z,quantity format. Only supplied hours are priced.'
      : source === 'meter' ? 'Requires readings at the start of this month and the next month in UTC.'
      : source === 'consumption' ? 'Requires a complete calendar month. Choose a custom quantity to explore a different scenario.'
      : 'The selected monthly rates apply to this usage scenario. Peak pricing requires hourly readings.'}</p>
  </form>;
}

type Catalog = { plans: Plan[]; preference: Preference | null; sources: Sources };
async function catalog(request: RequestTariff, query: string, signal: AbortSignal): Promise<Catalog> {
  const [plans, preference, sources] = await Promise.all([
    request<Page<Plan>>('/plans?' + query + '&limit=100', undefined, signal),
    request<Preference | null>('/preferences?' + query, undefined, signal),
    request<Sources>('/sources?' + query + '&limit=100', undefined, signal),
  ]);
  for (let page = 2; plans.items.length < plans.total; page++) {
    const next = await request<Page<Plan>>('/plans?' + query + '&limit=100&page=' + page, undefined, signal);
    if (!next.items.length) break;
    plans.items.push(...next.items);
  }
  return { plans: plans.items, preference, sources };
}

function Workspace({ request, scope, notify }: { request: RequestTariff; scope: Scope; notify: () => void }) {
  const query = new URLSearchParams(scope).toString();
  const [data, setData] = React.useState<Catalog>();
  const [reload, refresh] = React.useState(0);
  const [revision, edit] = React.useState<Plan | 'new'>();
  const [versions, setVersions] = React.useState<Plan[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [result, show] = React.useState<{ report: Report; input?: object; id?: string }>();
  const [history, setHistory] = React.useState<Page<Snapshot>>();
  const [page, go] = React.useState(1);
  const [saved, increment] = React.useState(0);
  const controller = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => controller.current?.abort(), []);
  React.useEffect(() => {
    const controllerForLoad = new AbortController();
    const { signal } = controllerForLoad;
    setData(undefined);
    catalog(request, query, signal).then(value => { if (!signal.aborted) setData(value); })
      .catch(e => { if (!signal.aborted) setError(message(e)); });
    return () => controllerForLoad.abort();
  }, [query, reload, request]);
  React.useEffect(() => {
    const loading = new AbortController();
    request<Page<Snapshot>>('/comparisons?' + query + '&limit=5&page=' + page, undefined, loading.signal)
      .then(value => { if (!loading.signal.aborted) setHistory(value); })
      .catch(e => { if (!loading.signal.aborted) setError(message(e)); });
    return () => loading.abort();
  }, [query, page, reload, request, saved]);

  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    const action = new AbortController();
    controller.current = action;
    setError('');
    setStatus('');
    setBusy(true);
    try { await task(action.signal); } catch (e) { if (!action.signal.aborted) setError(message(e)); }
    finally { setBusy(false); }
  }
  function reloadPlans() {
    setError(''); show(undefined); edit(undefined); setVersions([]); refresh(n => n + 1);
  }
  function download(id: string) {
    void run(async signal => {
      const report = await request<Report>('/comparisons/' + id + '/export', undefined, signal);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
      link.download = 'billwise-tariffs-' + report.month + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
  }
  const preferred = data?.plans.find(plan => plan.planId === data.preference?.planId);
  return <div className="tf-stack" aria-busy={busy}>
    <div className="tf-row">
      <div><h3>{preferred?.name ?? 'No current tariff selected'}</h3>
        {preferred && <p>v{preferred.revision} · {scope.currency} {preferred.fixed} fixed · {preferred.taxPercent}% tax · {
          preferred.timeOfUse ? 'Time of use' : preferred.slabs.length + ' rate band(s)'}</p>}</div>
      <div className="tf-actions">
        <button disabled={busy} onClick={reloadPlans}><RefreshCw size={15}/>Refresh</button>
        <button disabled={busy || !data} onClick={() => { edit('new'); setVersions([]); }}><Plus size={16}/>Add plan</button>
      </div>
    </div>
    {error && <div className="tf-panel tf-row" role="alert">{error}<button onClick={reloadPlans}>Reload</button></div>}
    {status && <div role="status" className="tf-panel">{status}</div>}
    {!data && !error && <div className="tf-skeleton" role="status">Loading tariff information…</div>}
    {data && <>
      {revision && <PlanEditor key={revision === 'new' ? 'new' : revision.planId} scope={scope}
        busy={busy} rates={data.sources.rates} plan={revision === 'new' ? undefined : revision}
        onCancel={() => edit(undefined)} onSave={payload => void run(async signal => {
          const saved = await request<Plan>(revision === 'new' ? '/plans' : '/plans/' + revision.planId + '/revisions', payload, signal);
          setStatus(saved.name + ' saved, effective ' + saved.effectiveFrom + '.');
          reloadPlans();
        })} />}
      {!data.plans.length ? <div className="tf-panel"><h3>No matching tariffs</h3>
        <p>Add a provider plan or change the billing month, currency or unit to find existing rates.</p></div> :
        <>
          <form className="tf-panel tf-fields" onSubmit={e => {
            e.preventDefault();
            const values = new FormData(e.currentTarget);
            void run(async signal => {
              const preference = await request<Preference>('/preferences', { ...scope, planId: values.get('planId'),
                alertLimit: values.get('limit') || null }, signal);
              setData({ ...data, preference }); show(undefined); setStatus('Current tariff and limit saved.');
            });
          }}>
            <label>Current tariff<select name="planId" defaultValue={preferred?.planId ?? ''} required>
              <option value="" disabled>Choose a plan</option>
              {data.plans.map(plan => <option key={plan.planId} value={plan.planId}>{plan.name} · v{plan.revision}</option>)}
            </select></label>
            <label>Alert limit ({scope.currency}, optional)<input {...decimalInput} required={false}
              name="limit" defaultValue={data.preference?.alertLimit ?? ''} /></label>
            <button disabled={busy}>Save preference</button>
            <button disabled={busy} type="button" onClick={e => {
              const id = new FormData(e.currentTarget.form!).get('planId');
              if (!id) return setError('Choose a plan to inspect its revisions.');
              void run(async signal => {
                const list = await request<Page<Plan>>('/plans/' + id + '/revisions?limit=100', undefined, signal);
                setVersions(list.items); edit(undefined);
              });
            }}>Revision history</button>
          </form>
          {versions.length > 0 && <section className="tf-panel tf-stack">
            <div className="tf-row"><h3>Rate history</h3><button onClick={() => edit(versions[0])}>Add revision</button></div>
            {versions.map(v => <p key={v.revision}>{v.name} · v{v.revision} · from {v.effectiveFrom}
              {v.expiresBefore && ' until ' + v.expiresBefore} · {v.fixed} fixed · {v.taxPercent}% tax · {
                v.timeOfUse ? v.timeOfUse.peakRate + ' peak / ' + v.timeOfUse.offPeakRate + ' off-peak' :
                  v.slabs.map(s => s.rate + ' to ' + (s.upTo ?? '∞')).join(', ')}</p>)}
          </section>}
          <Simulator sources={data.sources} unit={scope.unit} busy={busy} onCompare={values => void run(async signal => {
            show(undefined);
            const input = { ...scope, ...scenario(values) };
            const path = ['manual', 'intervals'].includes(input.source) ? '/simulate' : '/compare';
            show({ input, report: await request<Report>(path, input, signal) });
          })} />
        </>}
      {result && <Comparison key={result.id ?? 'live'} report={result.report} busy={busy}
        onDownload={result.id ? () => download(result.id!) : undefined}
        onSave={result.input ? () => void run(async signal => {
          const entry = await request<{ id: string; notified: boolean; report: Report }>('/comparisons', result.input, signal);
          show({ id: entry.id, report: entry.report }); go(1); increment(n => n + 1);
          if (entry.notified) notify();
          setStatus(entry.notified ? 'Comparison saved. High-cost notification sent.' : 'Comparison saved.');
        }) : undefined} />}
      <section className="tf-panel tf-stack">
        <h3>Saved comparisons</h3>
        {!history?.items.length && <p>No reports for this utility, unit and currency yet.</p>}
        {history?.items.map(entry => <div className="tf-row" key={entry._id}>
          <div><strong>{entry.month} · {entry.report.quantity} {scope.unit}</strong>
            <p>{entry.report.source} · saved {new Date(entry.createdAt).toLocaleString()}</p></div>
          <div className="tf-actions"><button disabled={busy} onClick={() => void run(async signal => {
            const report = await request<Report>('/comparisons/' + entry._id, undefined, signal);
            show({ report, id: entry._id }); setStatus('Viewing saved comparison from ' + entry.month + '.');
          })}>Open report</button>
          <button disabled={busy} aria-label={'Download report for ' + entry.month} onClick={() => download(entry._id)}>
            <ArrowDownToLine size={16} /></button></div>
        </div>)}
        {history && history.total > 5 && <div className="tf-actions">
          <button disabled={page <= 1} onClick={() => go(page - 1)}>Previous</button>
          <span>Page {page}</span><button disabled={page * 5 >= history.total} onClick={() => go(page + 1)}>Next</button>
        </div>}
      </section>
    </>}
  </div>;
}
