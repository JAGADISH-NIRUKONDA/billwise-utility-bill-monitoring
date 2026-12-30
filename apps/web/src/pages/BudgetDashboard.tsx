import { useEffect, useMemo, useState, type FormEvent } from 'react';
import BudgetCardMenu from '../components/BudgetCardMenu';
import BudgetDetailsModal from '../components/BudgetDetailsModal';
import BudgetProgressBar from '../components/BudgetProgressBar';
import DeleteBudgetModal from '../components/DeleteBudgetModal';
import {
  createBudget,
  deleteBudget,
  fetchBudgetUtilization,
  listBudgets,
  updateBudget,
  type BudgetPaginationMeta,
  type BudgetPeriod,
  type BudgetRecord,
  type BudgetUtilizationData,
  type UtilityAllocation,
} from '../services/budgetApi';

function formatCurrency(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function toDateInputValue(isoDate?: string): string {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().split('T')[0];
}

function getWarningBadge(utilizationPct: number): { label: string; className: string } | null {
  if (utilizationPct >= 100) {
    return {
      label: 'Exceeded',
      className: 'bg-rose-500/15 text-rose-300 ring-rose-500/30',
    };
  }
  if (utilizationPct >= 90) {
    return {
      label: 'Nearly Exhausted',
      className: 'bg-orange-500/15 text-orange-300 ring-orange-500/30',
    };
  }
  if (utilizationPct >= 75) {
    return {
      label: 'Approaching Limit',
      className: 'bg-amber-500/15 text-amber-300 ring-amber-500/30',
    };
  }
  return null;
}

interface BudgetFormState {
  user: string;
  name: string;
  description: string;
  amount: string;
  currency: string;
  period: BudgetPeriod;
  startDate: string;
  endDate: string;
  isActive: boolean;
  allocations: { utilityType: string; allocatedAmount: string }[];
}

const EMPTY_FORM: BudgetFormState = {
  user: '',
  name: '',
  description: '',
  amount: '',
  currency: 'USD',
  period: 'monthly',
  startDate: '',
  endDate: '',
  isActive: true,
  allocations: [],
};

export default function BudgetDashboard() {
  const [budgets, setBudgets] = useState<BudgetRecord[]>([]);
  const [utilizationMap, setUtilizationMap] = useState<Record<string, BudgetUtilizationData>>({});
  const [pagination, setPagination] = useState<BudgetPaginationMeta>({
    totalRecords: 0,
    currentPage: 1,
    totalPages: 0,
    limit: 9,
  });

  const [search, setSearch] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortOption, setSortOption] = useState<'default' | 'name-asc' | 'amount-asc' | 'amount-desc'>('default');
  const [page, setPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetRecord | null>(null);
  const [form, setForm] = useState<BudgetFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [budgetToDelete, setBudgetToDelete] = useState<BudgetRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [selectedBudget, setSelectedBudget] = useState<BudgetRecord | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    listBudgets({
      page,
      limit: 9,
      search: search.trim() || undefined,
      period: periodFilter || undefined,
      status: statusFilter || undefined,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    })
      .then(async (res) => {
        if (cancelled) return;
        setBudgets(res.data);
        setPagination(res.pagination);

        const entries = await Promise.all(
          res.data.map(async (b) => {
            try {
              const util = await fetchBudgetUtilization(b._id);
              return [b._id, util.data] as const;
            } catch {
              return null;
            }
          }),
        );
        if (cancelled) return;
        const nextMap: Record<string, BudgetUtilizationData> = {};
        for (const entry of entries) {
          if (entry) nextMap[entry[0]] = entry[1];
        }
        setUtilizationMap(nextMap);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load budgets.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [page, search, periodFilter, statusFilter, refreshTick]);

  const sortedBudgets = useMemo(() => {
    if (sortOption === 'default') return budgets;
    const copy = [...budgets];
    if (sortOption === 'name-asc') {
      copy.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortOption === 'amount-asc') {
      copy.sort((a, b) => a.amount - b.amount);
    } else if (sortOption === 'amount-desc') {
      copy.sort((a, b) => b.amount - a.amount);
    }
    return copy;
  }, [budgets, sortOption]);

  const summary = useMemo(() => {
    let totalAllocated = 0;
    let totalSpent = 0;
    let activeCount = 0;
    let exceededCount = 0;
    let primaryCurrency = 'USD';

    for (const budget of budgets) {
      if (budget.currency) primaryCurrency = budget.currency;
      totalAllocated += budget.amount;
      if (budget.isActive) activeCount += 1;

      const util = utilizationMap[budget._id];
      const spent = util?.totalSpent ?? 0;
      totalSpent += spent;
      if (budget.amount > 0 && (spent / budget.amount) * 100 >= 100) {
        exceededCount += 1;
      }
    }

    const remaining = totalAllocated - totalSpent;
    const utilizationPct =
      totalAllocated > 0 ? Math.round((totalSpent / totalAllocated) * 10000) / 100 : 0;

    return {
      totalAllocated,
      totalSpent,
      remaining,
      utilizationPct,
      activeCount,
      exceededCount,
      primaryCurrency,
    };
  }, [budgets, utilizationMap]);

  function openCreateModal(): void {
    setEditingBudget(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(budget: BudgetRecord): void {
    setEditingBudget(budget);
    setForm({
      user: budget.user,
      name: budget.name,
      description: budget.description ?? '',
      amount: String(budget.amount),
      currency: budget.currency,
      period: budget.period,
      startDate: toDateInputValue(budget.startDate),
      endDate: toDateInputValue(budget.endDate),
      isActive: budget.isActive,
      allocations: budget.allocations.map((a) => ({
        utilityType: a.utilityType,
        allocatedAmount: String(a.allocatedAmount),
      })),
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setFormError(null);

    const amount = Number(form.amount);
    if (!form.name.trim()) {
      setFormError('Budget name is required.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('Budget amount must be greater than 0.');
      return;
    }
    if (!form.startDate || !form.endDate || new Date(form.endDate) <= new Date(form.startDate)) {
      setFormError('End date must be after start date.');
      return;
    }

    const allocations: UtilityAllocation[] = form.allocations
      .filter((a) => a.utilityType.trim())
      .map((a) => ({
        utilityType: a.utilityType.trim().toLowerCase(),
        allocatedAmount: Number(a.allocatedAmount),
      }));

    const allocatedSum = allocations.reduce((sum, a) => sum + (a.allocatedAmount || 0), 0);
    if (allocatedSum > amount) {
      setFormError('Total utility allocations cannot exceed the budget amount.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...(form.user.trim() ? { user: form.user.trim() } : {}),
        name: form.name.trim(),
        description: form.description.trim(),
        amount,
        currency: form.currency.trim().toUpperCase() || 'USD',
        period: form.period,
        startDate: form.startDate,
        endDate: form.endDate,
        allocations,
        isActive: form.isActive,
      };

      if (editingBudget) {
        await updateBudget(editingBudget._id, payload);
      } else {
        await createBudget(payload);
      }
      setModalOpen(false);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save budget.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleDelete(budget: BudgetRecord): void {
    setBudgetToDelete(budget);
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!budgetToDelete) return;
    setDeleting(true);
    try {
      await deleteBudget(budgetToDelete._id);
      setBudgetToDelete(null);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete budget.');
      setBudgetToDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-8">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="inline-block rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400 ring-1 ring-inset ring-emerald-500/20">
              BillWise Budgets
            </span>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Budget Management</h1>
            <p className="mt-1 text-sm text-slate-400">
              Plan utility budgets, track utilization, and monitor approaching or exceeded limits.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="self-start rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 sm:self-auto"
          >
            + Create Budget
          </button>
        </header>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Total Allocated</p>
            <p className="mt-2 text-xl font-semibold text-slate-100">
              {formatCurrency(summary.totalAllocated, summary.primaryCurrency)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Total Spent</p>
            <p className="mt-2 text-xl font-semibold text-amber-300">
              {formatCurrency(summary.totalSpent, summary.primaryCurrency)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Remaining</p>
            <p className="mt-2 text-xl font-semibold text-emerald-300">
              {formatCurrency(summary.remaining, summary.primaryCurrency)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Utilization</p>
            <p className="mt-2 text-xl font-semibold text-slate-100">{summary.utilizationPct}%</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Active Budgets</p>
            <p className="mt-2 text-xl font-semibold text-emerald-400">{summary.activeCount}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Exceeded</p>
            <p className="mt-2 text-xl font-semibold text-rose-400">{summary.exceededCount}</p>
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
            <div className="relative">
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                aria-label="Search budgets by name"
                placeholder="Search budget name..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-3 pr-14 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  Clear
                </button>
              )}
            </div>
            <select
              value={periodFilter}
              onChange={(e) => {
                setPeriodFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by period"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">All Periods</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by status"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            <select
              value={sortOption}
              onChange={(e) =>
                setSortOption(
                  e.target.value as 'default' | 'name-asc' | 'amount-asc' | 'amount-desc',
                )
              }
              aria-label="Sort budgets"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="default">Default Order</option>
              <option value="name-asc">Name (A–Z)</option>
              <option value="amount-asc">Amount (Low to High)</option>
              <option value="amount-desc">Amount (High to Low)</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setPeriodFilter('');
                setStatusFilter('');
                setSortOption('default');
                setPage(1);
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
            >
              Reset Filters
            </button>
          </div>
        </section>

        {loading ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-10 text-center text-sm text-slate-400">
            Loading budgets...
          </div>
        ) : error ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-10 text-center text-sm text-rose-400">
            {error}
          </div>
        ) : budgets.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-900/70 px-6 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400 ring-1 ring-inset ring-emerald-500/20">
              <svg
                className="h-6 w-6"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3" />
                <path d="M16 12h5" />
                <circle cx="16.5" cy="12" r="0.5" fill="currentColor" />
              </svg>
            </div>
            {search.trim() || periodFilter || statusFilter ? (
              <>
                <h2 className="mt-4 text-base font-semibold text-slate-100">
                  No matching budgets found
                </h2>
                <p className="mt-1 max-w-sm text-sm text-slate-400">
                  Try adjusting your search or clearing the active filters to see your budgets.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPeriodFilter('');
                    setStatusFilter('');
                    setSortOption('default');
                    setPage(1);
                  }}
                  className="mt-5 rounded-lg border border-slate-700 bg-slate-950 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
                >
                  Clear Filters
                </button>
              </>
            ) : (
              <>
                <h2 className="mt-4 text-base font-semibold text-slate-100">No budgets yet</h2>
                <p className="mt-1 max-w-sm text-sm text-slate-400">
                  Create your first utility budget to track spending and stay ahead of your limits.
                </p>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="mt-5 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Create Budget
                </button>
              </>
            )}
          </div>
        ) : (
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {sortedBudgets.map((budget) => {
              const util = utilizationMap[budget._id];
              const spent = util?.totalSpent ?? 0;
              const pct = util?.utilizationPercentage ?? 0;
              const warning = getWarningBadge(pct);

              return (
                <article
                  key={budget._id}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-5"
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-semibold text-slate-100">{budget.name}</h2>
                        <p className="text-xs capitalize text-slate-400">
                          {budget.period} • {toDateInputValue(budget.startDate)} →{' '}
                          {toDateInputValue(budget.endDate)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
                            budget.isActive
                              ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'
                              : 'bg-slate-600/20 text-slate-300 ring-slate-500/30'
                          }`}
                        >
                          {budget.isActive ? 'Active' : 'Inactive'}
                        </span>
                        <BudgetCardMenu
                          budgetName={budget.name}
                          onView={() => setSelectedBudget(budget)}
                          onEdit={() => openEditModal(budget)}
                          onDelete={() => void handleDelete(budget)}
                        />
                      </div>
                    </div>

                    {warning && (
                      <div
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${warning.className}`}
                      >
                        {warning.label} ({pct}%)
                      </div>
                    )}

                    <BudgetProgressBar
                      allocatedAmount={budget.amount}
                      spentAmount={spent}
                      currency={budget.currency}
                    />

                    {budget.allocations.length > 0 && (
                      <div className="border-t border-slate-800 pt-3">
                        <p className="mb-2 text-xs font-medium text-slate-400">
                          Utility Allocations
                        </p>
                        <ul className="space-y-1 text-xs text-slate-300">
                          {budget.allocations.map((a) => (
                            <li key={a.utilityType} className="flex justify-between">
                              <span className="capitalize">{a.utilityType}</span>
                              <span>{formatCurrency(a.allocatedAmount, budget.currency)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex justify-end gap-2 border-t border-slate-800 pt-3">
                    <button
                      type="button"
                      onClick={() => openEditModal(budget)}
                      className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(budget)}
                      className="rounded-md border border-rose-500/40 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/15"
                    >
                      Delete
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
        )}

        <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-xs text-slate-400 sm:flex-row">
          <span>
            Page {pagination.currentPage} of {Math.max(pagination.totalPages, 1)} (
            {pagination.totalRecords} total)
          </span>
          <div className="space-x-2">
            <button
              type="button"
              disabled={pagination.currentPage <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-md border border-slate-700 px-3 py-1.5 text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={
                pagination.totalPages === 0 ||
                pagination.currentPage >= pagination.totalPages ||
                loading
              }
              onClick={() => setPage((p) => p + 1)}
              className="rounded-md border border-slate-700 px-3 py-1.5 text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>

        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="w-full max-w-lg space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-100">
                  {editingBudget ? 'Edit Budget' : 'Create Budget'}
                </h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-md px-2 py-1 text-sm text-slate-400 hover:bg-slate-800"
                >
                  Close
                </button>
              </div>

              {formError && (
                <p className="rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
                  {formError}
                </p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {!editingBudget && (
                  <input
                    type="text"
                    placeholder="User ObjectId"
                    value={form.user}
                    onChange={(e) => setForm({ ...form, user: e.target.value })}
                    className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                    required
                  />
                )}
                <input
                  type="text"
                  placeholder="Budget name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  required
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="Amount"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  required
                />
                <select
                  value={form.period}
                  onChange={(e) => setForm({ ...form, period: e.target.value as BudgetPeriod })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                >
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
                <input
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  required
                />
                <input
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                  required
                />
                <input
                  type="text"
                  maxLength={3}
                  placeholder="Currency (USD)"
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                />
                <label className="flex items-center gap-2 text-sm text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  />
                  Active
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : editingBudget ? 'Save Changes' : 'Create Budget'}
                </button>
              </div>
            </form>
          </div>
        )}
        {selectedBudget && (
          <BudgetDetailsModal
            budget={selectedBudget}
            utilization={utilizationMap[selectedBudget._id]}
            onClose={() => setSelectedBudget(null)}
          />
        )}

        {budgetToDelete && (
          <DeleteBudgetModal
            budgetName={budgetToDelete.name}
            deleting={deleting}
            onCancel={() => setBudgetToDelete(null)}
            onConfirm={() => void handleConfirmDelete()}
          />
        )}
      </div>
    </main>
  );
}
