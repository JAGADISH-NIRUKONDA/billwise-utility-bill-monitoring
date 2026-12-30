import { useState, type FormEvent } from 'react';
import type { BillStatus, BillingCycle, UtilityAccount, UtilityType } from '../types/utility';

export interface NewBillInput {
  utilityAccountId: string;
  utilityType: UtilityType;
  title: string;
  billNumber?: string;
  category: string;
  amount: number;
  currency: string;
  dueDate: string;
  status: BillStatus;
  usageAmount?: number;
  usageUnit?: string;
  isRecurring: boolean;
  recurrenceFrequency?: BillingCycle;
  notes?: string;
}

interface AddBillModalProps {
  open: boolean;
  accounts: UtilityAccount[];
  onClose: () => void;
  onSubmit: (data: NewBillInput) => Promise<void> | void;
}

export function AddBillModal({ open, accounts, onClose, onSubmit }: AddBillModalProps) {
  const defaultAccount = accounts[0];
  const [utilityAccountId, setUtilityAccountId] = useState(defaultAccount?._id ?? '');
  const [title, setTitle] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [category, setCategory] = useState('utility');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [status, setStatus] = useState<BillStatus>('unpaid');
  const [usageAmount, setUsageAmount] = useState('');
  const [usageUnit, setUsageUnit] = useState('kWh');
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<BillingCycle>('monthly');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const selectedAccount = accounts.find((a) => a._id === utilityAccountId) ?? defaultAccount;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedAccount) {
      setError('Please select a utility account.');
      return;
    }
    const parsedAmount = Number(amount);
    if (Number.isNaN(parsedAmount) || parsedAmount < 0) {
      setError('Enter a valid non-negative amount.');
      return;
    }
    if (!dueDate) {
      setError('Due date is required.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        utilityAccountId: selectedAccount._id,
        utilityType: selectedAccount.utilityType,
        title: title.trim() || `${selectedAccount.name} Bill`,
        billNumber: billNumber.trim() || undefined,
        category: category.trim() || 'utility',
        amount: parsedAmount,
        currency: selectedAccount.currency || 'USD',
        dueDate,
        status,
        usageAmount: usageAmount ? Number(usageAmount) : undefined,
        usageUnit: usageAmount ? usageUnit.trim() || undefined : undefined,
        isRecurring,
        recurrenceFrequency: isRecurring ? recurrenceFrequency : undefined,
        notes: notes.trim() || undefined,
      });
      setTitle('');
      setBillNumber('');
      setAmount('');
      setDueDate('');
      setUsageAmount('');
      setNotes('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create bill.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <h2 className="text-lg font-semibold text-white">Add Bill</h2>
          <button type="button" onClick={onClose} className="text-sm text-slate-400 hover:text-white">
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">Utility Account *</span>
            <select
              required
              value={selectedAccount?._id ?? ''}
              onChange={(e) => setUtilityAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
            >
              {accounts.length === 0 && <option value="">No accounts available</option>}
              {accounts.map((acc) => (
                <option key={acc._id} value={acc._id}>
                  {acc.name} — {acc.provider} ({acc.utilityType})
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Title</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. December Power Bill"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Bill #</span>
              <input
                value={billNumber}
                onChange={(e) => setBillNumber(e.target.value)}
                placeholder="Optional invoice #"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Amount *</span>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Due Date *</span>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as BillStatus)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              >
                <option value="unpaid">Unpaid</option>
                <option value="pending">Pending</option>
                <option value="paid">Paid</option>
                <option value="overdue">Overdue</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Category</span>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Usage Amount</span>
              <input
                type="number"
                step="0.01"
                min="0"
                value={usageAmount}
                onChange={(e) => setUsageAmount(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Usage Unit</span>
              <input
                value={usageUnit}
                onChange={(e) => setUsageUnit(e.target.value)}
                placeholder="kWh / L / therms / GB"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2.5">
            <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={isRecurring}
                onChange={(e) => setIsRecurring(e.target.checked)}
                className="accent-teal-500"
              />
              Recurring bill
            </label>
            {isRecurring && (
              <select
                value={recurrenceFrequency}
                onChange={(e) => setRecurrenceFrequency(e.target.value as BillingCycle)}
                className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white"
              >
                <option value="monthly">Monthly</option>
                <option value="bi-monthly">Bi-monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Annual</option>
              </select>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">Notes</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || accounts.length === 0}
              className="rounded-lg bg-teal-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-teal-400 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Add Bill'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
