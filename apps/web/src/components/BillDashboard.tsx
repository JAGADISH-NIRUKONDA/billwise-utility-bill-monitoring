import { useMemo } from 'react';
import type { Bill, BillStatus } from '../types/utility';

interface BillDashboardProps {
  bills: Bill[];
  loading?: boolean;
  onAdd?: () => void;
  onView?: (bill: Bill) => void;
  onEdit?: (bill: Bill) => void;
  onMarkPaid?: (bill: Bill) => void;
  onDelete?: (bill: Bill) => void;
}

const STATUS_BADGE: Record<BillStatus, string> = {
  paid: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  unpaid: 'bg-amber-500/15 text-amber-300 ring-amber-500/30',
  pending: 'bg-sky-500/15 text-sky-300 ring-sky-500/30',
  overdue: 'bg-rose-500/15 text-rose-300 ring-rose-500/30',
  cancelled: 'bg-slate-700/40 text-slate-400 ring-slate-600/40',
};

function formatCurrency(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function BillDashboard({
  bills,
  loading = false,
  onAdd,
  onView,
  onEdit,
  onMarkPaid,
  onDelete,
}: BillDashboardProps) {
  const stats = useMemo(() => {
    const unpaidBills = bills.filter((b) => b.status === 'unpaid' || b.status === 'pending' || b.status === 'overdue');
    const overdueBills = bills.filter((b) => b.status === 'overdue');
    const paidBills = bills.filter((b) => b.status === 'paid');
    const now = Date.now();
    const upcomingCount = unpaidBills.filter((b) => new Date(b.dueDate).getTime() >= now).length;

    return {
      totalDue: unpaidBills.reduce((acc, b) => acc + b.amount, 0),
      overdueAmount: overdueBills.reduce((acc, b) => acc + b.amount, 0),
      paidAmount: paidBills.reduce((acc, b) => acc + b.amount, 0),
      upcomingCount,
      currency: bills[0]?.currency ?? 'USD',
    };
  }, [bills]);

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Bill Management</h2>
          <p className="mt-1 text-sm text-slate-400">
            Track upcoming bills, overdue balances, and payment history.
          </p>
        </div>
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center justify-center rounded-lg bg-teal-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-teal-400 transition-colors"
          >
            + Add Bill
          </button>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Total Due</p>
          <p className="mt-2 text-2xl font-semibold text-white">
            {formatCurrency(stats.totalDue, stats.currency)}
          </p>
        </div>
        <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-rose-300/80">Overdue</p>
          <p className="mt-2 text-2xl font-semibold text-rose-300">
            {formatCurrency(stats.overdueAmount, stats.currency)}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-emerald-300/80">Paid</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-300">
            {formatCurrency(stats.paidAmount, stats.currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Upcoming Bills</p>
          <p className="mt-2 text-2xl font-semibold text-teal-300">{stats.upcomingCount}</p>
        </div>
      </div>

      {/* Bills Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading bills...</div>
        ) : bills.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-300">No bills yet</p>
            <p className="mt-1 text-xs text-slate-500">Add a bill to start monitoring due dates and expenses.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-800 text-sm">
              <thead className="bg-slate-900/90 text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Bill</th>
                  <th className="px-4 py-3 text-left font-medium">Type</th>
                  <th className="px-4 py-3 text-left font-medium">Due Date</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {bills.map((bill) => {
                  const accountLabel =
                    typeof bill.utilityAccountId === 'object' ? bill.utilityAccountId.provider : undefined;
                  return (
                    <tr key={bill._id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">{bill.title || 'Utility Bill'}</div>
                        {accountLabel && <div className="text-xs text-slate-400">{accountLabel}</div>}
                      </td>
                      <td className="px-4 py-3 capitalize text-slate-300">{bill.utilityType}</td>
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                        {new Date(bill.dueDate).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-white whitespace-nowrap">
                        {formatCurrency(bill.amount, bill.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${
                            STATUS_BADGE[bill.status]
                          }`}
                        >
                          {bill.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        {onView && (
                          <button
                            type="button"
                            onClick={() => onView(bill)}
                            className="text-xs text-teal-400 hover:text-teal-300"
                          >
                            View
                          </button>
                        )}
                        {onMarkPaid && bill.status !== 'paid' && bill.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => onMarkPaid(bill)}
                            className="text-xs text-emerald-400 hover:text-emerald-300"
                          >
                            Pay
                          </button>
                        )}
                        {onEdit && (
                          <button
                            type="button"
                            onClick={() => onEdit(bill)}
                            className="text-xs text-slate-300 hover:text-white"
                          >
                            Edit
                          </button>
                        )}
                        {onDelete && (
                          <button
                            type="button"
                            onClick={() => onDelete(bill)}
                            className="text-xs text-rose-400 hover:text-rose-300"
                          >
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
