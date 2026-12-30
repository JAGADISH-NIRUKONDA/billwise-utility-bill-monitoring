import { useState, type FormEvent } from 'react';
import type { BudgetPayload, BudgetPeriod, EnrichedBudgetRecord } from '../services/budgetApi';

export interface BudgetFormModalProps {
  selectedMonth: string;
  initialBudget?: EnrichedBudgetRecord | null;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (payload: BudgetPayload, editId?: string) => Promise<void>;
}

function monthRangeDates(monthKey: string): { startDate: string; endDate: string } {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0) - 1);
  return { startDate: start.toISOString(), endDate: end.toISOString() };
}

function findAllocation(budget: EnrichedBudgetRecord | null | undefined, utility: string): string {
  const match = budget?.allocations.find((a) => a.utilityType.toLowerCase() === utility);
  return match ? String(match.allocatedAmount) : '';
}

export default function BudgetFormModal({
  selectedMonth,
  initialBudget,
  submitting,
  onCancel,
  onSubmit,
}: BudgetFormModalProps) {
  const defaultRange = monthRangeDates(selectedMonth);
  const [name, setName] = useState(initialBudget?.name ?? `${selectedMonth} Utility Budget`);
  const [description, setDescription] = useState(initialBudget?.description ?? '');
  const [period, setPeriod] = useState<BudgetPeriod>((initialBudget?.period as BudgetPeriod) ?? 'monthly');
  const [currency, setCurrency] = useState(initialBudget?.currency ?? 'USD');
  const [amount, setAmount] = useState(initialBudget ? String(initialBudget.amount) : '');
  const [electricity, setElectricity] = useState(findAllocation(initialBudget, 'electricity'));
  const [water, setWater] = useState(findAllocation(initialBudget, 'water'));
  const [gas, setGas] = useState(findAllocation(initialBudget, 'gas'));
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Budget name is required.');
      return;
    }

    const allocations = [
      { utilityType: 'electricity', val: electricity.trim() },
      { utilityType: 'water', val: water.trim() },
      { utilityType: 'gas', val: gas.trim() },
    ]
      .filter((entry) => entry.val !== '')
      .map((entry) => ({
        utilityType: entry.utilityType,
        allocatedAmount: Number(entry.val),
      }));

    for (const item of allocations) {
      if (!Number.isFinite(item.allocatedAmount) || item.allocatedAmount < 0) {
        setError(`Allocated amount for ${item.utilityType} must be a non-negative number.`);
        return;
      }
    }

    const allocatedSum = allocations.reduce((s, item) => s + item.allocatedAmount, 0);
    const parsedTotal = amount.trim() ? Number(amount) : allocatedSum;
    if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
      setError('Total budget amount must be greater than zero.');
      return;
    }
    if (allocatedSum > parsedTotal) {
      setError('Sum of electricity, water, and gas allocations cannot exceed total budget.');
      return;
    }

    const range = initialBudget
      ? { startDate: initialBudget.startDate, endDate: initialBudget.endDate }
      : defaultRange;

    try {
      await onSubmit(
        {
          name: trimmedName,
          description: description.trim(),
          amount: parsedTotal,
          currency: currency.trim().toUpperCase() || 'USD',
          period,
          month: selectedMonth,
          startDate: range.startDate,
          endDate: range.endDate,
          allocations,
          isActive: initialBudget?.isActive ?? true,
        },
        initialBudget?._id,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save budget.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="budget-form-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 id="budget-form-modal-title" className="text-lg font-semibold text-white">
            {initialBudget ? 'Edit Utility Budget' : 'Create Monthly Utility Budget'}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            className="text-xs text-slate-400 hover:text-white"
            aria-label="Close modal"
          >
            Close
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs text-slate-300 space-y-1 sm:col-span-2">
            <span>Budget Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              required
            />
          </label>

          <label className="block text-xs text-slate-300 space-y-1">
            <span>Total Budget Amount</span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Auto-summed from utilities"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs text-slate-300 space-y-1">
              <span>Period</span>
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value as BudgetPeriod)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </label>
            <label className="block text-xs text-slate-300 space-y-1">
              <span>Currency</span>
              <input
                type="text"
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white uppercase"
              />
            </label>
          </div>
        </div>

        <fieldset className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
          <legend className="px-1 text-xs font-medium text-slate-300">
            Separate Utility Allocations (Optional)
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="block text-xs text-slate-400 space-y-1">
              <span>Electricity</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={electricity}
                onChange={(e) => setElectricity(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
              />
            </label>
            <label className="block text-xs text-slate-400 space-y-1">
              <span>Water</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={water}
                onChange={(e) => setWater(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
              />
            </label>
            <label className="block text-xs text-slate-400 space-y-1">
              <span>Gas</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={gas}
                onChange={(e) => setGas(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
              />
            </label>
          </div>
        </fieldset>

        <label className="block text-xs text-slate-300 space-y-1">
          <span>Notes (Optional)</span>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={500}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
          >
            {submitting ? 'Saving...' : initialBudget ? 'Save Changes' : 'Create Budget'}
          </button>
        </div>
      </form>
    </div>
  );
}
