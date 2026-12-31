import { useCallback, useEffect, useState } from 'react';
import { apiFetch, type UserRole } from '../services/api';

export interface HealthStatus {
  status: 'loading' | 'ok' | 'offline';
  database?: string;
  timestamp?: string;
}

interface UserRecord {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: 'active' | 'inactive';
  createdAt?: string;
}

interface UsersResponse {
  success: boolean;
  data: UserRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface OverviewSectionProps {
  health: HealthStatus;
}

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  utility_manager: 'Utility Manager',
  analytics_manager: 'Analytics Manager',
  finance_manager: 'Finance Manager',
};

const ROLE_COLORS: Record<UserRole, string> = {
  super_admin: 'bg-blue-500',
  utility_manager: 'bg-teal-400',
  analytics_manager: 'bg-sky-400',
  finance_manager: 'bg-indigo-400',
};

export default function OverviewSection({ health }: OverviewSectionProps) {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [totalUsers, setTotalUsers] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await apiFetch<UsersResponse>('/api/users?page=1&limit=100');
      setUsers(res.data ?? []);
      setTotalUsers(res.pagination?.total ?? res.data?.length ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview metrics.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const activeCount = users.filter((u) => u.status === 'active').length;
  const inactiveCount = users.filter((u) => u.status === 'inactive').length;

  const roleCounts: Record<UserRole, number> = {
    super_admin: users.filter((u) => u.role === 'super_admin').length,
    utility_manager: users.filter((u) => u.role === 'utility_manager').length,
    analytics_manager: users.filter((u) => u.role === 'analytics_manager').length,
    finance_manager: users.filter((u) => u.role === 'finance_manager').length,
  };

  const recentUsers = users.slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Platform Overview</h2>
          <p className="text-sm text-slate-400">
            Live user and system metrics from the BillWise backend.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadUsers()}
          disabled={isLoading}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition cursor-pointer"
        >
          {isLoading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300 flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadUsers()}
            className="rounded-md bg-rose-500/20 px-3 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/30 transition cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Total Users
          </p>
          <p className="mt-2 text-2xl font-bold text-white">
            {isLoading ? '—' : totalUsers.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-blue-400">Registered accounts</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Active Users
          </p>
          <p className="mt-2 text-2xl font-bold text-white">
            {isLoading ? '—' : activeCount.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-emerald-400">Enabled access</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Inactive Users
          </p>
          <p className="mt-2 text-2xl font-bold text-white">
            {isLoading ? '—' : inactiveCount.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-amber-400">Deactivated accounts</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            System Health
          </p>
          <p className="mt-2 text-2xl font-bold text-white capitalize">
            {health.status === 'ok' ? 'Healthy' : health.status}
          </p>
          <p className="mt-1.5 text-xs text-teal-400 capitalize">
            DB: {health.database ?? 'Unknown'}
          </p>
        </div>
      </div>

      {/* Role Distribution & Recent Users */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Users by Role</h3>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-6 rounded bg-slate-800/70 animate-pulse" />
              ))}
            </div>
          ) : users.length === 0 ? (
            <p className="text-sm text-slate-400">No users found.</p>
          ) : (
            <div className="space-y-3.5">
              {(Object.keys(ROLE_LABELS) as UserRole[]).map((role) => {
                const count = roleCounts[role];
                const pct = users.length > 0 ? Math.round((count / users.length) * 100) : 0;
                return (
                  <div key={role} className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300 font-medium">{ROLE_LABELS[role]}</span>
                      <span className="text-slate-400">{count} ({pct}%)</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${ROLE_COLORS[role]} transition-all duration-500`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Recent Users</h3>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 rounded bg-slate-800/70 animate-pulse" />
              ))}
            </div>
          ) : recentUsers.length === 0 ? (
            <p className="text-sm text-slate-400">No registered users yet.</p>
          ) : (
            <ul className="space-y-3">
              {recentUsers.map((u) => (
                <li
                  key={u.id}
                  className="flex items-center justify-between gap-3 text-xs border-b border-slate-800/70 pb-2.5 last:border-none last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-200 truncate">{u.name}</p>
                    <p className="text-slate-400 truncate">{u.email}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] text-slate-300">
                      {ROLE_LABELS[u.role]}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        u.status === 'active'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {u.status}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
