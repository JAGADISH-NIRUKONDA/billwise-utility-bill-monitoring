import React from 'react';
import { Plus, X } from 'lucide-react';
import type { Plan, Scope, Sources } from './data';

export const decimalInput = { type: 'number', min: 0, step: '0.000001', required: true };

export function PlanEditor({ scope, plan, rates, busy, onSave, onCancel }: {
  scope: Scope; plan?: Plan; rates: Sources['rates']; busy: boolean;
  onSave: (data: object) => void; onCancel: () => void;
}) {
  const [hourly, setHourly] = React.useState(!!plan?.timeOfUse);
  const [slabs, setSlabs] = React.useState(plan?.slabs.length ? plan.slabs : [{ upTo: null, rate: '' }]);
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const band = hourly ? { startHour: Number(values.get('start')), endHour: Number(values.get('end')),
      peakRate: values.get('peak'), offPeakRate: values.get('offPeak') } : undefined;
    onSave({ utility: scope.utility, currency: scope.currency, unit: scope.unit, name: values.get('name'),
      effectiveFrom: values.get('from'), expiresBefore: values.get('expiry') || null,
      fixed: values.get('fixed'), taxPercent: values.get('tax'),
      slabs: hourly ? [] : slabs, timeOfUse: band });
  }
  return <form className="tf-panel tf-stack" onSubmit={submit}>
    <div className="tf-row"><h3>{plan ? 'New revision · ' + plan.name : 'Add a tariff'}</h3>
      <button type="button" onClick={onCancel} aria-label="Close editor"><X size={16} /></button></div>
    <p>Use your provider’s published rates in {scope.currency}. Enter zero only for charges that do not apply.</p>
    {plan && <p>Choose a month after {plan.effectiveFrom}. Previous revisions stay in history.</p>}
    <div className="tf-fields">
      <label>Plan name<input name="name" defaultValue={plan?.name} required maxLength={100} /></label>
      <label>Effective month<input type="month" name="from" defaultValue={plan ? '' : scope.month} required /></label>
      <label>First inactive month (optional)<input type="month" name="expiry" /></label>
      <label>Fixed monthly charge<input name="fixed" {...decimalInput} defaultValue={plan?.fixed} /></label>
      <label>Tax on subtotal (%)<input name="tax" {...decimalInput} max="100" defaultValue={plan?.taxPercent} /></label>
      <label>Rate structure<select value={hourly ? 'time' : 'slab'} onChange={e => setHourly(e.target.value === 'time')}>
        <option value="slab">Flat or progressive</option><option value="time">Time of use</option>
      </select></label>
    </div>
    {hourly ? <div className="tf-fields">
      <label>Peak start (UTC hour)<input type="number" name="start" min="0" max="23" required defaultValue={plan?.timeOfUse?.startHour} /></label>
      <label>Peak end (exclusive)<input type="number" name="end" min="1" max="24" required defaultValue={plan?.timeOfUse?.endHour} /></label>
      <label>Peak rate / {scope.unit}<input name="peak" {...decimalInput} defaultValue={plan?.timeOfUse?.peakRate} /></label>
      <label>Off-peak rate / {scope.unit}<input name="offPeak" {...decimalInput} defaultValue={plan?.timeOfUse?.offPeakRate} /></label>
    </div> : <>
      {rates.length > 0 && slabs.length === 1 && <label>Copy a linked account rate
        <select value="" onChange={e => setSlabs([{ upTo: null, rate: e.target.value }])}>
          <option value="" disabled>Select provider</option>
          {rates.map((rate, i) => <option key={i} value={rate.ratePerUsageUnit}>{rate.provider} · {rate.ratePerUsageUnit} / {scope.unit}</option>)}
        </select></label>}
      {slabs.map((slab, i) => <div className="tf-fields" key={i}>
        {slab.upTo === null ? <strong>{i ? 'All remaining usage' : 'All usage'}</strong> :
          <label>Up to ({scope.unit})<input {...decimalInput} value={slab.upTo}
            onChange={e => setSlabs(slabs.map((s, j) => i === j ? { ...s, upTo: e.target.value } : s))} /></label>}
        <label>Rate / {scope.unit}<input {...decimalInput} value={slab.rate}
          onChange={e => setSlabs(slabs.map((s, j) => i === j ? { ...s, rate: e.target.value } : s))} /></label>
        {slab.upTo !== null && <button type="button" onClick={() => setSlabs(slabs.filter((_, j) => j !== i))}>Remove slab</button>}
      </div>)}
      <div><button disabled={slabs.length >= 32} type="button"
        onClick={() => setSlabs([...slabs.slice(0, -1), { upTo: '', rate: '' }, slabs[slabs.length - 1]])}>
        <Plus size={15} />Add slab</button></div>
    </>}
    <div><button className="tf-primary" disabled={busy}>Save {plan ? 'revision' : 'tariff'}</button></div>
  </form>;
}
