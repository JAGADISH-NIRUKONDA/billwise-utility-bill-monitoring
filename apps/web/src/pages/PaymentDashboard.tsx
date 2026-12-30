import { useEffect, useMemo, useState } from 'react';
import PaymentMethodIcon from '../components/PaymentMethodIcon';
import PaymentStatusBadge from '../components/PaymentStatusBadge';
import {
  fetchPaymentDetails,
  fetchPaymentHistory,
  fetchPaymentMethods,
  getPaymentReceiptUrl,
  type PaginationMeta,
  type PaymentMethodOption,
  type PaymentRecord,
  type RelatedBill,
} from '../services/paymentApi';

function formatCurrency(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function formatDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getBillObject(bill: PaymentRecord['billId']): RelatedBill | null {
  if (bill && typeof bill === 'object') return bill;
  return null;
}

export default function PaymentDashboard() {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [methods, setMethods] = useState<PaymentMethodOption[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    totalRecords: 0,
    currentPage: 1,
    totalPages: 0,
    limit: 10,
  });

  const [statusFilter, setStatusFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedPayment, setSelectedPayment] = useState<PaymentRecord | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  useEffect(() => {
    fetchPaymentMethods()
      .then((res) => setMethods(res.data))
      .catch(() => {
        setMethods([]);
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchPaymentHistory({
      page,
      limit: 10,
      status: statusFilter || undefined,
      paymentMethod: methodFilter || undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
    })
      .then((res) => {
        if (cancelled) return;
        setPayments(res.data);
        setPagination(res.pagination);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load payment history.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [page, statusFilter, methodFilter, startDate, endDate]);

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return payments;
    return payments.filter((payment) => {
      const bill = getBillObject(payment.billId);
      return (
        payment.transactionId.toLowerCase().includes(q) ||
        (bill?.utilityType?.toLowerCase().includes(q) ?? false) ||
        (bill?.title?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [payments, searchQuery]);

  const summary = useMemo(() => {
    let successful = 0;
    let pending = 0;
    let failed = 0;
    let totalAmountPaid = 0;
    let primaryCurrency = 'USD';

    for (const payment of payments) {
      if (payment.currency) primaryCurrency = payment.currency;
      if (payment.status === 'successful') {
        successful += 1;
        totalAmountPaid += payment.amount;
      } else if (payment.status === 'pending') {
        pending += 1;
      } else if (payment.status === 'failed') {
        failed += 1;
      }
    }

    return {
      totalPayments: pagination.totalRecords,
      successful,
      pending,
      failed,
      totalAmountPaid,
      primaryCurrency,
    };
  }, [payments, pagination.totalRecords]);

  const methodLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of methods) map.set(m.value, m.label);
    return map;
  }, [methods]);

  async function handleViewDetails(paymentId: string): Promise<void> {
    setDetailsLoading(true);
    setDetailsError(null);
    try {
      const res = await fetchPaymentDetails(paymentId);
      setSelectedPayment(res.data);
    } catch (err: unknown) {
      setDetailsError(err instanceof Error ? err.message : 'Failed to load payment details.');
    } finally {
      setDetailsLoading(false);
    }
  }

  function handleResetFilters(): void {
    setStatusFilter('');
    setMethodFilter('');
    setStartDate('');
    setEndDate('');
    setSearchQuery('');
    setPage(1);
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-8">
        <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="inline-block rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400 ring-1 ring-inset ring-emerald-500/20">
              BillWise Payments
            </span>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Payment Dashboard</h1>
            <p className="mt-1 text-sm text-slate-400">
              Track utility bill payments, filter transactions, and download receipts.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetFilters}
            className="self-start rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 sm:self-auto"
          >
            Reset Filters
          </button>
        </header>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Total Payments</p>
            <p className="mt-2 text-2xl font-semibold text-slate-100">{summary.totalPayments}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Successful</p>
            <p className="mt-2 text-2xl font-semibold text-emerald-400">{summary.successful}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Pending</p>
            <p className="mt-2 text-2xl font-semibold text-amber-400">{summary.pending}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Failed</p>
            <p className="mt-2 text-2xl font-semibold text-rose-400">{summary.failed}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <p className="text-xs font-medium text-slate-400">Total Amount Paid</p>
            <p className="mt-2 text-2xl font-semibold text-emerald-300">
              {formatCurrency(summary.totalAmountPaid, summary.primaryCurrency)}
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search payments by transaction ID"
                placeholder="Search transaction ID or utility..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-3 pr-14 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  Clear
                </button>
              )}
            </div>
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
              <option value="successful">Successful</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
            </select>
            <select
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by payment method"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">All Methods</option>
              {methods.map((method) => (
                <option key={method.value} value={method.value}>
                  {method.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              aria-label="Start date"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              aria-label="End date"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-400">Loading payments...</div>
          ) : error ? (
            <div className="p-10 text-center text-sm text-rose-400">{error}</div>
          ) : filteredPayments.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-400">
              No payment records found for the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-800 text-left text-sm">
                <thead className="bg-slate-900 text-xs uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Transaction ID</th>
                    <th className="px-4 py-3">Utility</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {filteredPayments.map((payment) => {
                    const bill = getBillObject(payment.billId);
                    const methodLabel =
                      methodLabelMap.get(payment.paymentMethod) ?? payment.paymentMethod;
                    return (
                      <tr key={payment._id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-mono text-xs text-slate-200">
                          {payment.transactionId}
                        </td>
                        <td className="px-4 py-3 capitalize text-slate-300">
                          {bill?.utilityType ?? '—'}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-100">
                          {formatCurrency(payment.amount, payment.currency)}
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          <PaymentMethodIcon method={payment.paymentMethod} label={methodLabel} />
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          {formatDate(payment.paymentDate)}
                        </td>
                        <td className="px-4 py-3">
                          <PaymentStatusBadge status={payment.status} />
                        </td>
                        <td className="px-4 py-3 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => void handleViewDetails(payment._id)}
                            className="rounded-md border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
                          >
                            Details
                          </button>
                          {payment.status === 'successful' && (
                            <a
                              href={getPaymentReceiptUrl(payment._id)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-block rounded-md bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 ring-1 ring-inset ring-emerald-500/30 hover:bg-emerald-500/25"
                            >
                              Receipt
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-800 px-4 py-3 text-xs text-slate-400 sm:flex-row">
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
        </section>

        {(detailsLoading || detailsError || selectedPayment) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
            <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-100">Payment Details</h2>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPayment(null);
                    setDetailsError(null);
                  }}
                  className="rounded-md px-2 py-1 text-sm text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  Close
                </button>
              </div>
              {detailsLoading ? (
                <p className="mt-4 text-sm text-slate-400">Loading details...</p>
              ) : detailsError ? (
                <p className="mt-4 text-sm text-rose-400">{detailsError}</p>
              ) : selectedPayment ? (
                <dl className="mt-4 space-y-3 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-slate-400">Transaction ID</dt>
                    <dd className="font-mono text-slate-100">{selectedPayment.transactionId}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-400">Amount</dt>
                    <dd className="font-medium text-slate-100">
                      {formatCurrency(selectedPayment.amount, selectedPayment.currency)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-400">Method</dt>
                    <dd className="text-slate-100">
                      <PaymentMethodIcon
                        method={selectedPayment.paymentMethod}
                        label={
                          methodLabelMap.get(selectedPayment.paymentMethod) ??
                          selectedPayment.paymentMethod
                        }
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-400">Status</dt>
                    <dd>
                      <PaymentStatusBadge status={selectedPayment.status} />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-400">Payment Date</dt>
                    <dd className="text-slate-100">{formatDate(selectedPayment.paymentDate)}</dd>
                  </div>
                  {getBillObject(selectedPayment.billId) && (
                    <div className="flex justify-between">
                      <dt className="text-slate-400">Utility</dt>
                      <dd className="capitalize text-slate-100">
                        {getBillObject(selectedPayment.billId)?.utilityType ?? '—'}
                      </dd>
                    </div>
                  )}
                  {selectedPayment.notes && (
                    <div>
                      <dt className="text-slate-400">Notes</dt>
                      <dd className="mt-1 text-slate-200">{selectedPayment.notes}</dd>
                    </div>
                  )}
                </dl>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
