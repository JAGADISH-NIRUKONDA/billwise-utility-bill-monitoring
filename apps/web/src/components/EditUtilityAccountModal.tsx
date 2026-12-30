import { useEffect, useState, type FormEvent } from 'react';
import type { BillingCycle, UtilityAccount, UtilityAccountStatus, UtilityType } from '../types/utility';

export type UpdateUtilityAccountInput = Partial<Omit<UtilityAccount, '_id' | 'userId' | 'createdAt' | 'updatedAt'>>;

interface EditUtilityAccountModalProps {
  account: UtilityAccount | null;
  onClose: () => void;
  onSave: (id: string, updates: UpdateUtilityAccountInput) => Promise<void> | void;
}

export function EditUtilityAccountModal({ account, onClose, onSave }: EditUtilityAccountModalProps) {
  const [form, setForm] = useState<UpdateUtilityAccountInput>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!account) return;
    setForm({
      name: account.name,
      utilityType: account.utilityType,
      provider: account.provider,
      accountNumber: account.accountNumber,
      meterNumber: account.meterNumber ?? '',
      serviceAddress: account.serviceAddress ?? '',
      billingCycle: account.billingCycle,
      dueDay: account.dueDay,
      currency: account.currency,
      status: account.status,
      notes: account.notes ?? '',
    });
    setError(null);
  }, [account]);

  if (!account) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!account) return;
    if (!form.name?.trim() || !form.provider?.trim() || !form.accountNumber?.trim()) {
      setError('Account name, provider, and account number are required.');
      return;
    }
    if (form.dueDay !== undefined && (form.dueDay < 1 || form.dueDay > 31)) {
      setError('Due day must be between 1 and 31.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await onSave(account._id, {
        ...form,
        name: form.name.trim(),
        provider: form.provider.trim(),
        accountNumber: form.accountNumber.trim(),
        meterNumber: form.meterNumber?.trim() || undefined,
        serviceAddress: form.serviceAddress?.trim() || undefined,
        notes: form.notes?.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update utility account.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <h2 className="text-lg font-semibold text-white">Edit Utility Account</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-slate-400 hover:text-white"
            aria-label="Close modal"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Account Name *</span>
              <input
                required
                value={form.name ?? ''}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Utility Type *</span>
              <select
                value={form.utilityType ?? 'electricity'}
                onChange={(e) => setForm({ ...form, utilityType: e.target.value as UtilityType })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              >
                <option value="electricity">Electricity</option>
                <option value="water">Water</option>
                <option value="gas">Gas</option>
                <option value="internet">Internet</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Provider *</span>
              <input
                required
                value={form.provider ?? ''}
                onChange={(e) => setForm({ ...form, provider: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Account Number *</span>
              <input
                required
                value={form.accountNumber ?? ''}
                onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Status</span>
              <select
                value={form.status ?? 'active'}
                onChange={(e) => setForm({ ...form, status: e.target.value as UtilityAccountStatus })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="pending">Pending</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Billing Cycle</span>
              <select
                value={form.billingCycle ?? 'monthly'}
                onChange={(e) => setForm({ ...form, billingCycle: e.target.value as BillingCycle })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              >
                <option value="monthly">Monthly</option>
                <option value="bi-monthly">Bi-monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Annual</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Meter Number</span>
              <input
                value={form.meterNumber ?? ''}
                onChange={(e) => setForm({ ...form, meterNumber: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Due Day (1–31)</span>
              <input
                type="number"
                min={1}
                max={31}
                value={form.dueDay ?? ''}
                onChange={(e) => setForm({ ...form, dueDay: e.target.value ? Number(e.target.value) : undefined })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">Service Address</span>
            <input
              value={form.serviceAddress ?? ''}
              onChange={(e) => setForm({ ...form, serviceAddress: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">Notes</span>
            <textarea
              rows={2}
              value={form.notes ?? ''}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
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
              disabled={saving}
              className="rounded-lg bg-teal-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-teal-400 disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
