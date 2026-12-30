import { useState, type FormEvent } from 'react';
import type { MeterStatus, MeterUtility, SmartMeterItem } from '../services/smartMeterApi';

const UTILITY_UNITS: Record<MeterUtility, readonly string[]> = {
  electricity: ['kWh'],
  water: ['m³', 'L', 'kL'],
  gas: ['m³', 'kWh', 'kg'],
};

export function MeterFormModal({
  initialMeter,
  submitting,
  onCancel,
  onSubmit,
}: {
  initialMeter?: SmartMeterItem | null;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (payload: {
    name: string;
    utility: MeterUtility;
    unit: string;
    serialNumber?: string;
    location?: string;
    manufacturer?: string;
    status: MeterStatus;
    initialReading?: number;
  }, editId?: string) => Promise<void>;
}) {
  const [name, setName] = useState(initialMeter?.name ?? '');
  const [utility, setUtility] = useState<MeterUtility>(initialMeter?.utility ?? 'electricity');
  const [unit, setUnit] = useState(initialMeter?.unit ?? 'kWh');
  const [serialNumber, setSerialNumber] = useState(initialMeter?.serialNumber ?? '');
  const [location, setLocation] = useState(initialMeter?.location ?? '');
  const [manufacturer, setManufacturer] = useState(initialMeter?.manufacturer ?? '');
  const [status, setStatus] = useState<MeterStatus>(initialMeter?.status ?? 'active');
  const [initialReading, setInitialReading] = useState(
    initialMeter ? String(initialMeter.initialReading) : '0',
  );
  const [error, setError] = useState<string | null>(null);

  const handleUtilityChange = (nextUtil: MeterUtility) => {
    setUtility(nextUtil);
    setUnit(UTILITY_UNITS[nextUtil][0]);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Meter name is required.');
      return;
    }
    const initVal = Number(initialReading || 0);
    if (!Number.isFinite(initVal) || initVal < 0) {
      setError('Initial reading must be a non-negative number.');
      return;
    }
    try {
      await onSubmit(
        {
          name: name.trim(),
          utility,
          unit,
          serialNumber: serialNumber.trim() || undefined,
          location: location.trim() || undefined,
          manufacturer: manufacturer.trim() || undefined,
          status,
          initialReading: initVal,
        },
        initialMeter?._id,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save smart meter.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="meter-form-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
    >
      <form onSubmit={handleSubmit} className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 id="meter-form-title" className="text-lg font-semibold text-white">
            {initialMeter ? 'Edit Smart Meter' : 'Register Smart Meter'}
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
          <span>Meter Name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Main Panel Electricity Meter"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            required
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Utility</span>
            <select
              value={utility}
              disabled={Boolean(initialMeter)}
              onChange={(e) => handleUtilityChange(e.target.value as MeterUtility)}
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
              disabled={Boolean(initialMeter)}
              onChange={(e) => setUnit(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              {UTILITY_UNITS[utility].map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as MeterStatus)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="faulty">Faulty</option>
              <option value="maintenance">Maintenance</option>
            </select>
          </label>

          {!initialMeter && (
            <label className="block text-xs text-slate-300 space-y-1">
              <span>Initial Reading</span>
              <input
                type="number"
                step="0.001"
                min="0"
                value={initialReading}
                onChange={(e) => setInitialReading(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </label>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Serial Number</span>
            <input
              type="text"
              value={serialNumber}
              onChange={(e) => setSerialNumber(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Location</span>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>
        </div>

        <label className="block text-xs text-slate-300 space-y-1">
          <span>Manufacturer</span>
          <input
            type="text"
            value={manufacturer}
            onChange={(e) => setManufacturer(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onCancel} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">
            {submitting ? 'Saving...' : initialMeter ? 'Save Changes' : 'Register Meter'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function MeterReadingModal({
  meter,
  submitting,
  onCancel,
  onSubmit,
}: {
  meter: SmartMeterItem;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (payload: {
    readingDate: string;
    readingValue: number;
    readingType: 'regular' | 'reset' | 'replacement';
    finalOldReading?: number;
    notes?: string;
  }) => Promise<void>;
}) {
  const [readingDate, setReadingDate] = useState(new Date().toISOString().slice(0, 10));
  const [readingValue, setReadingValue] = useState('');
  const [readingType, setReadingType] = useState<'regular' | 'reset' | 'replacement'>('regular');
  const [finalOldReading, setFinalOldReading] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const val = Number(readingValue);
    if (!Number.isFinite(val) || val < 0) {
      setError('Reading value must be a non-negative number.');
      return;
    }
    let oldVal: number | undefined;
    if (readingType === 'replacement' && finalOldReading.trim()) {
      oldVal = Number(finalOldReading);
      if (!Number.isFinite(oldVal) || oldVal < meter.lastReadingValue) {
        setError(`Final old reading must be >= ${meter.lastReadingValue}.`);
        return;
      }
    }
    try {
      await onSubmit({
        readingDate,
        readingValue: val,
        readingType,
        ...(oldVal !== undefined ? { finalOldReading: oldVal } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record meter reading.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="meter-reading-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
    >
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 id="meter-reading-title" className="text-lg font-semibold text-white">
            Submit Manual Reading — {meter.name}
          </h3>
          <button type="button" onClick={onCancel} className="text-xs text-slate-400 hover:text-white">
            Close
          </button>
        </div>

        <p className="text-xs text-slate-400">
          Last recorded: {meter.lastReadingValue} {meter.unit} ({meter.internalMeterId})
        </p>

        {error && (
          <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Reading Date</span>
            <input
              type="date"
              value={readingDate}
              onChange={(e) => setReadingDate(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              required
            />
          </label>
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Entry Type</span>
            <select
              value={readingType}
              onChange={(e) => setReadingType(e.target.value as 'regular' | 'reset' | 'replacement')}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="regular">Regular Reading</option>
              <option value="reset">Counter Reset</option>
              <option value="replacement">Meter Replacement</option>
            </select>
          </label>
        </div>

        <label className="block text-xs text-slate-300 space-y-1">
          <span>{readingType === 'regular' ? `Meter Reading (${meter.unit})` : `New Counter Reading (${meter.unit})`}</span>
          <input
            type="number"
            step="0.001"
            min="0"
            value={readingValue}
            onChange={(e) => setReadingValue(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            required
          />
        </label>

        {readingType === 'replacement' && (
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Final Old Meter Reading (Optional, &ge; {meter.lastReadingValue})</span>
            <input
              type="number"
              step="0.001"
              min={meter.lastReadingValue}
              value={finalOldReading}
              onChange={(e) => setFinalOldReading(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>
        )}

        <label className="block text-xs text-slate-300 space-y-1">
          <span>Notes (Optional)</span>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onCancel} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">
            {submitting ? 'Submitting...' : 'Submit Reading'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function MeterMaintenanceModal({
  meter,
  submitting,
  onCancel,
  onSubmit,
}: {
  meter: SmartMeterItem;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (payload: { title: string; scheduledAt: string; technician?: string; notes?: string }) => Promise<void>;
}) {
  const [title, setTitle] = useState('Routine calibration & inspection');
  const [scheduledAt, setScheduledAt] = useState(new Date().toISOString().slice(0, 10));
  const [technician, setTechnician] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Maintenance title is required.');
      return;
    }
    try {
      await onSubmit({
        title: title.trim(),
        scheduledAt: `${scheduledAt}T09:00:00.000Z`,
        technician: technician.trim() || undefined,
        notes: notes.trim() || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to schedule maintenance.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="meter-maint-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
    >
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 id="meter-maint-title" className="text-lg font-semibold text-white">
            Schedule Maintenance — {meter.name}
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
          <span>Maintenance Task</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            required
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Scheduled Date</span>
            <input
              type="date"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              required
            />
          </label>
          <label className="block text-xs text-slate-300 space-y-1">
            <span>Technician</span>
            <input
              type="text"
              value={technician}
              onChange={(e) => setTechnician(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>
        </div>

        <label className="block text-xs text-slate-300 space-y-1">
          <span>Notes</span>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onCancel} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white">
            {submitting ? 'Scheduling...' : 'Schedule Maintenance'}
          </button>
        </div>
      </form>
    </div>
  );
}
