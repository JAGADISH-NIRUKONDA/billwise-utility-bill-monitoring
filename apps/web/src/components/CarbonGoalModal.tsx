import { useState, type FormEvent } from 'react';
import type {
  CarbonGoalPayload,
  CarbonGoalPeriod,
  CarbonUtility,
  CarbonUtilityFilter,
  EmissionFactorPayload,
  EnrichedCarbonGoal,
} from '../services/carbonApi';

export function CarbonGoalModal({
  initialGoal,
  submitting,
  onCancel,
  onSubmit,
}: {
  initialGoal?: EnrichedCarbonGoal | null;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (payload: CarbonGoalPayload, editId?: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(initialGoal?.title ?? '');
  const [utility, setUtility] = useState<CarbonUtilityFilter>(initialGoal?.utility ?? 'all');
  const [period, setPeriod] = useState<CarbonGoalPeriod>(initialGoal?.period ?? 'monthly');
  const [targetKgCo2e, setTargetKgCo2e] = useState(initialGoal ? String(initialGoal.targetKgCo2e) : '');
  const [baselineKgCo2e, setBaselineKgCo2e] = useState(
    initialGoal?.baselineKgCo2e !== null && initialGoal?.baselineKgCo2e !== undefined
      ? String(initialGoal.baselineKgCo2e)
      : '',
  );
  const [region, setRegion] = useState(initialGoal?.region ?? '');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Goal title is required.');
      return;
    }
    const target = Number(targetKgCo2e);
    if (!Number.isFinite(target) || target <= 0) {
      setError('Target limit (kg CO2e) must be a positive number.');
      return;
    }
    let baseline: number | undefined;
    if (baselineKgCo2e.trim()) {
      baseline = Number(baselineKgCo2e);
      if (!Number.isFinite(baseline) || baseline < 0) {
        setError('Baseline kg CO2e must be non-negative.');
        return;
      }
    }
    try {
      await onSubmit(
        {
          title: trimmed,
          utility,
          period,
          targetKgCo2e: target,
          ...(baseline !== undefined ? { baselineKgCo2e: baseline } : {}),
          ...(region.trim() ? { region: region.trim().toUpperCase() } : {}),
        },
        initialGoal?._id,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save goal.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="carbon-goal-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
    >
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 id="carbon-goal-modal-title" className="text-lg font-semibold text-white">
            {initialGoal ? 'Edit Sustainability Goal' : 'New Sustainability Goal'}
          </h3>
          <button type="button" onClick={onCancel} className="text-xs text-slate-400 hover:text-white">
            Close
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <label className="block text-xs text-slate-300 space-y-1">
          <span>Goal Title</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Monthly Grid Carbon Cap"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            required
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Utility Scope</span>
            <select
              value={utility}
              onChange={(e) => setUtility(e.target.value as CarbonUtilityFilter)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="all">All Utilities</option>
              <option value="electricity">Electricity</option>
              <option value="water">Water</option>
              <option value="gas">Gas</option>
            </select>
          </label>

          <label className="block text-xs text-slate-300 space-y-1">
            <span>Period</span>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as CarbonGoalPeriod)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Target Limit (kg CO2e)</span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={targetKgCo2e}
              onChange={(e) => setTargetKgCo2e(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              required
            />
          </label>
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Region (Optional)</span>
            <input
              type="text"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="US-AVG"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white uppercase"
            />
          </label>
        </div>

        <label className="block text-xs text-slate-300 space-y-1">
          <span>Baseline kg CO2e (Optional)</span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={baselineKgCo2e}
            onChange={(e) => setBaselineKgCo2e(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onCancel} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white">
            {submitting ? 'Saving...' : initialGoal ? 'Update Goal' : 'Create Goal'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function EmissionFactorModal({
  submitting,
  onCancel,
  onSubmit,
}: {
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (payload: EmissionFactorPayload) => Promise<void>;
}) {
  const [utility, setUtility] = useState<CarbonUtility>('electricity');
  const [unit, setUnit] = useState('kWh');
  const [kgCo2ePerUnit, setKgCo2ePerUnit] = useState('');
  const [source, setSource] = useState('');
  const [region, setRegion] = useState('US-AVG');
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const rate = Number(kgCo2ePerUnit);
    if (!Number.isFinite(rate) || rate <= 0) {
      setError('kg CO2e per unit must be a positive finite number.');
      return;
    }
    if (!source.trim() || !region.trim()) {
      setError('Source and region are required.');
      return;
    }
    try {
      await onSubmit({
        utility,
        unit,
        kgCo2ePerUnit: rate,
        source: source.trim(),
        region: region.trim().toUpperCase(),
        effectiveDate,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save emission factor.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="emission-factor-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
    >
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 id="emission-factor-modal-title" className="text-lg font-semibold text-white">
            Configure Emission Factor
          </h3>
          <button type="button" onClick={onCancel} className="text-xs text-slate-400 hover:text-white">
            Close
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Utility</span>
            <select
              value={utility}
              onChange={(e) => setUtility(e.target.value as CarbonUtility)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="electricity">Electricity</option>
              <option value="water">Water</option>
              <option value="gas">Gas</option>
            </select>
          </label>
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Unit</span>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="kWh">kWh</option>
              <option value="MWh">MWh</option>
              <option value="m³">m³</option>
              <option value="L">L</option>
              <option value="kL">kL</option>
              <option value="kg">kg</option>
            </select>
          </label>
        </div>

        <label className="block text-xs text-slate-300 space-y-1">
          <span>kg CO2e per Unit</span>
          <input
            type="number"
            step="0.0001"
            min="0.0001"
            value={kgCo2ePerUnit}
            onChange={(e) => setKgCo2ePerUnit(e.target.value)}
            placeholder="0.417"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            required
          />
        </label>

        <label className="block text-xs text-slate-300 space-y-1">
          <span>Reference Source</span>
          <input
            type="text"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="EPA eGRID 2025"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            required
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Region</span>
            <input
              type="text"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white uppercase"
              required
            />
          </label>
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Effective Date</span>
            <input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              required
            />
          </label>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onCancel} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">
            {submitting ? 'Saving...' : 'Save Factor'}
          </button>
        </div>
      </form>
    </div>
  );
}
