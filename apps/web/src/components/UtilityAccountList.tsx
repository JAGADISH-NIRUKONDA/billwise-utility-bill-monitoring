import { useMemo, useState } from 'react';
import type { UtilityAccount, UtilityType } from '../types/utility';

interface UtilityAccountListProps {
  accounts: UtilityAccount[];
  loading?: boolean;
  onAdd?: () => void;
  onEdit?: (account: UtilityAccount) => void;
  onDelete?: (account: UtilityAccount) => void;
}

const TYPE_OPTIONS: Array<{ label: string; value: 'all' | UtilityType }> = [
  { label: 'All', value: 'all' },
  { label: 'Electricity', value: 'electricity' },
  { label: 'Water', value: 'water' },
  { label: 'Gas', value: 'gas' },
  { label: 'Internet', value: 'internet' },
];

const TYPE_BADGE_CLASSES: Record<UtilityType, string> = {
  electricity: 'bg-amber-500/15 text-amber-300 ring-amber-500/30',
  water: 'bg-sky-500/15 text-sky-300 ring-sky-500/30',
  gas: 'bg-orange-500/15 text-orange-300 ring-orange-500/30',
  internet: 'bg-violet-500/15 text-violet-300 ring-violet-500/30',
};

const STATUS_DOT_CLASSES = {
  active: 'bg-emerald-400',
  inactive: 'bg-slate-500',
  pending: 'bg-amber-400',
};

export function UtilityAccountList({
  accounts,
  loading = false,
  onAdd,
  onEdit,
  onDelete,
}: UtilityAccountListProps) {
  const [selectedType, setSelectedType] = useState<'all' | UtilityType>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return accounts.filter((account) => {
      if (selectedType !== 'all' && account.utilityType !== selectedType) return false;
      if (!query) return true;
      return (
        account.name.toLowerCase().includes(query) ||
        account.provider.toLowerCase().includes(query) ||
        account.accountNumber.toLowerCase().includes(query)
      );
    });
  }, [accounts, selectedType, search]);

  return (
    <section className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Utility Accounts</h2>
          <p className="mt-1 text-sm text-slate-400">
            Manage your connected electricity, water, gas, and internet accounts.
          </p>
        </div>
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center justify-center rounded-lg bg-teal-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-teal-400 transition-colors"
          >
            + Add Account
          </button>
        )}
      </div>

      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {TYPE_OPTIONS.map((opt) => {
            const active = selectedType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setSelectedType(opt.value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? 'bg-teal-500/20 text-teal-300 ring-1 ring-inset ring-teal-500/40'
                    : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, provider, account #..."
          className="w-full md:w-72 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-teal-500 focus:outline-none"
        />
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 rounded-xl border border-slate-800 bg-slate-900/50 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-10 text-center">
          <p className="text-sm font-medium text-slate-300">No utility accounts found</p>
          <p className="mt-1 text-xs text-slate-500">
            Try changing your filters or add your first utility account.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((account) => (
            <article
              key={account._id}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 flex flex-col justify-between gap-4 hover:border-slate-700 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${
                      TYPE_BADGE_CLASSES[account.utilityType]
                    }`}
                  >
                    {account.utilityType}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-400 capitalize">
                    <span className={`h-2 w-2 rounded-full ${STATUS_DOT_CLASSES[account.status]}`} />
                    {account.status}
                  </span>
                </div>

                <div>
                  <h3 className="text-base font-semibold text-white truncate">{account.name}</h3>
                  <p className="text-sm text-slate-400 truncate">{account.provider}</p>
                </div>

                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Account #</dt>
                    <dd className="text-slate-200 font-mono truncate">{account.accountNumber}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Billing Cycle</dt>
                    <dd className="text-slate-200 capitalize">{account.billingCycle}</dd>
                  </div>
                  {account.dueDay && (
                    <div>
                      <dt className="text-slate-500">Due Day</dt>
                      <dd className="text-slate-200">Day {account.dueDay}</dd>
                    </div>
                  )}
                  {account.meterNumber && (
                    <div>
                      <dt className="text-slate-500">Meter #</dt>
                      <dd className="text-slate-200 font-mono truncate">{account.meterNumber}</dd>
                    </div>
                  )}
                </dl>
              </div>

              {(onEdit || onDelete) && (
                <div className="pt-3 border-t border-slate-800/80 flex items-center justify-end gap-2">
                  {onEdit && (
                    <button
                      type="button"
                      onClick={() => onEdit(account)}
                      className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                    >
                      Edit
                    </button>
                  )}
                  {onDelete && (
                    <button
                      type="button"
                      onClick={() => onDelete(account)}
                      className="rounded-md border border-rose-500/30 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/10 transition-colors"
                    >
                      Delete
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
