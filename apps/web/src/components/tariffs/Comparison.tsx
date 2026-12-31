import React from 'react';
import { ArrowDownToLine, CalendarDays, Lightbulb, ReceiptText, Wallet, Trophy } from 'lucide-react';
import { filterRows, type Point, type Report, type Row } from './data';

function Timeline({ title, points, currency }: { title: string; points: Point[]; currency: string }) {
  const peak = Math.max(...points.map(p => Number(p.total)), 0);
  return <section className="tf-panel tf-stack">
    <h3>{title}</h3>
    {points.some(p => p.total !== null) ? <div className="tf-chart">
      {points.map(({ month, total }) => {
        const label = month + ' · ' + (total === null ? 'No estimate' : currency + ' ' + total);
        return <div key={month} tabIndex={0} aria-label={label} data-tip={label}>
          <div className="tf-column"><i className={total === null ? 'tf-gap' : ''}
            style={{ height: peak ? Number(total) / peak * 100 + '%' : 0 }} /></div>
          <small>{month.slice(5)}</small>
        </div>;
      })}
    </div> : <p>No prices available for this period.</p>}
    <p>{points[0].month} – {points.at(-1)?.month} · {currency} at constant usage. Dashes indicate missing prices.</p>
  </section>;
}

function Breakdown({ row, unit, currency }: { row: Row; unit: string; currency: string }) {
  const bill = row.charges;
  if (!bill) return <div className="tf-panel">{row.name} · {row.unavailable}</div>;
  const parts = [['Fixed', bill.fixed], ['Variable', bill.variable], ['Tax', bill.tax]];
  const total = Number(bill.total);
  const usage = bill.breakdown.reduce((sum, part) => sum + Number(part.usage), 0);
  return <section className="tf-panel tf-stack">
    <div className="tf-row"><h3>{row.name} · charge breakdown</h3><strong>{currency} {bill.total}</strong></div>
    <div className="tf-band" aria-hidden="true">{parts.map(([name, value]) =>
      <i key={name} style={{ width: total ? Number(value) / total * 100 + '%' : 0 }} />)}</div>
    <div className="tf-row">{parts.map(([name, value], i) =>
      <span key={name}><i className={'tf-dot tf-c' + i} /> {name} <strong>{value}</strong></span>)}</div>
    <h4>Usage by rate</h4>
    {bill.breakdown.map(b => <div key={b.label}>
      <div className="tf-row"><span>{b.label} · {b.usage} {unit} × {b.rate}</span><strong>{b.charge}</strong></div>
      <div className="tf-band"><i style={{ width: usage ? Number(b.usage) / usage * 100 + '%' : 0 }} /></div>
    </div>)}
  </section>;
}

export function Comparison({ report, onSave, onDownload, busy }: {
  report: Report; onSave?: () => void; onDownload?: () => void; busy: boolean;
}) {
  const [selected, select] = React.useState(report.cheapestId);
  const [term, search] = React.useState('');
  const [order, sort] = React.useState('monthly');
  const [filter, narrow] = React.useState('all');
  const { rows, currency, unit, cheapestId, savings } = report;
  const current = rows.find(row => row.current);
  const best = rows.find(row => row.planId === cheapestId);
  const annualBest = rows.find(row => row.planId === report.annualCheapestId);
  const active = rows.find(row => row.planId === selected) ?? best;
  const matches = filterRows(rows, term, filter, order);
  const highest = Math.max(...matches.map(r => Number(r.charges?.total ?? 0)), 0);
  const money = (value?: string | null) => value == null ? '—' : currency + ' ' + value;
  const cards = [
    { label: 'Monthly estimate', value: money(current?.charges?.total), icon: ReceiptText, hint: current?.name || 'No active preference' },
    { label: 'Annual expenses', value: money(current?.annual), icon: CalendarDays, hint: 'Next 12 billing months' },
    { label: 'Cheapest monthly', value: money(best?.charges?.total), icon: Trophy, hint: best?.name || 'No eligible plan' },
    { label: 'Monthly savings', value: money(savings), icon: Wallet, hint: 'Annual savings · ' + money(report.annualSavings) },
  ];
  return <section className="tf-stack">
    <div className="tf-row">
      <div><h3>{report.month} · {report.quantity} {unit}</h3><p>{report.detail}</p></div>
      {onSave && <button disabled={busy || !best} onClick={onSave}>Save comparison</button>}
      {onDownload && <button disabled={busy} onClick={onDownload}><ArrowDownToLine size={16}/>Download JSON</button>}
    </div>
    <div className="tf-cards">{cards.map(({ icon: Icon, value, label, hint }) =>
      <article key={label} className="tf-panel"><Icon size={20} /><p>{label}</p><strong>{value}</strong><small>{hint}</small></article>)}</div>
    <div className="tf-panel tf-advice"><Lightbulb size={22} /><div>
      <h3>{report.recommendation}</h3>
      {annualBest && <p>Lowest full-year estimate · {annualBest.name} at {money(annualBest.annual)}</p>}
      {report.impact.map(({ name, amount, remaining }, i) => <p key={i}>{name} · {money(amount)} limit · {
        remaining === null ? 'No current estimate' : remaining.startsWith('-') ?
          money(remaining.slice(1)) + ' over limit' : money(remaining) + ' remaining'}</p>)}
    </div></div>
    <section className="tf-panel tf-stack">
      <div className="tf-row"><h3>Compare tariffs</h3><p>{matches.length} of {rows.length} plans · {currency}</p></div>
      <div className="tf-fields">
        <label>Search plans<input type="search" value={term} onChange={e => search(e.target.value)} /></label>
        <label>Show<select value={filter} onChange={e => narrow(e.target.value)}>
          <option value="all">All plans</option><option value="eligible">Eligible only</option>
          <option value="current">Current tariff</option><option value="annual">Full year available</option>
        </select></label>
        <label>Sort by<select value={order} onChange={e => sort(e.target.value)}>
          <option value="monthly">Lowest monthly</option><option value="annual">Lowest annual</option><option value="name">Plan name</option>
        </select></label>
      </div>
      {matches.length ? <div className="tf-scroll"><table>
        <thead><tr><th>Plan · select for details</th><th>Monthly cost</th><th>Annual</th><th>Effective</th></tr></thead>
        <tbody>{matches.map(row => <tr key={row.planId}>
          <td><button onClick={() => select(row.planId)} aria-pressed={active?.planId === row.planId}>{row.name}</button>
            {row.current && <small> Current</small>}{row.planId === cheapestId && <small> Lowest</small>}</td>
          <td>{row.charges ? <div>{row.charges.total}<div className="tf-band"><i style={{
            width: highest ? Number(row.charges.total) / highest * 100 + '%' : 0 }} /></div></div> : row.unavailable}</td>
          <td>{row.annual ?? 'Unavailable'}</td><td>{row.effectiveFrom} · v{row.revision}</td>
        </tr>)}</tbody>
      </table></div> : <p>No matching plans. Try clearing the filters.</p>}
      <p>Annual estimates repeat the selected usage profile. A missing rate in any month prevents an annual total.</p>
    </section>
    {active && <div className="tf-pair"><Breakdown row={active} unit={unit} currency={currency} />
      <Timeline title={active.name + ' · annual projection'} points={active.schedule} currency={currency} /></div>}
    {current && <Timeline title={current.name + ' · historical pricing'} points={report.pricingHistory} currency={currency} />}
  </section>;
}
