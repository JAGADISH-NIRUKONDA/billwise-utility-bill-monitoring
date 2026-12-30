export interface HealthStatus {
  status: 'loading' | 'ok' | 'offline';
  database?: string;
  timestamp?: string;
}

interface OverviewSectionProps {
  health: HealthStatus;
}

const KPI_CARDS = [
  { label: 'Total Registered Users', value: '1,284', delta: '+12.4% this month', accent: 'text-blue-400' },
  { label: 'Total Utility Accounts', value: '3,912', delta: '+8.1% this month', accent: 'text-teal-400' },
  { label: 'Consumption Records', value: '48,320', delta: '+15.3% this month', accent: 'text-sky-400' },
  { label: 'Total Budgets', value: '942', delta: '94% on track', accent: 'text-emerald-400' },
];

const UTILITY_DISTRIBUTION = [
  { label: 'Electricity', count: 1640, pct: 84, color: 'bg-blue-500' },
  { label: 'Water', count: 1120, pct: 58, color: 'bg-teal-400' },
  { label: 'Gas', count: 780, pct: 40, color: 'bg-sky-400' },
  { label: 'Internet', count: 372, pct: 20, color: 'bg-indigo-400' },
];

const RECENT_ACTIVITY = [
  { title: 'New user registered', detail: 'maya.patel@example.com joined BillWise', time: '4m ago', badge: 'User' },
  { title: 'Electricity account linked', detail: 'Account #EL-88421 added', time: '18m ago', badge: 'Account' },
  { title: 'Monthly budget threshold', detail: 'Alert triggered at 85% usage', time: '1h ago', badge: 'Budget' },
];

const RECENT_USERS = [
  { name: 'Maya Patel', email: 'maya.patel@example.com', joined: 'Today, 10:42 AM' },
  { name: 'Liam Chen', email: 'liam.chen@example.com', joined: 'Today, 09:15 AM' },
  { name: 'Sofia Alvarez', email: 'sofia.a@example.com', joined: 'Yesterday' },
];

export default function OverviewSection({ health }: OverviewSectionProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold text-white">Platform Overview</h2>
          <p className="text-sm text-slate-400">
            Super Admin summary (sample metrics shown until admin analytics APIs are connected).
          </p>
        </div>
        <span className="rounded-full bg-slate-800/80 px-3 py-1 text-xs text-slate-300 ring-1 ring-slate-700">
          Demo Metrics
        </span>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {KPI_CARDS.map((card, idx) => (
          <div
            key={card.label}
            style={{ animationDelay: `${idx * 60}ms` }}
            className="animate-fade-in-up rounded-xl border border-slate-800 bg-slate-900/70 p-5 hover:border-blue-500/40 hover:-translate-y-0.5 transition-all duration-200"
          >
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              {card.label}
            </p>
            <p className="mt-2 text-2xl font-bold text-white">{card.value}</p>
            <p className={`mt-1.5 text-xs font-medium ${card.accent}`}>{card.delta}</p>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="text-sm font-semibold text-white mb-4">User Growth (6 Months)</h3>
          <svg viewBox="0 0 360 140" className="w-full h-40 overflow-visible" role="img" aria-label="User growth chart">
            <defs>
              <linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path
              d="M 10 115 L 75 98 L 140 85 L 205 62 L 270 46 L 345 20 L 345 125 L 10 125 Z"
              fill="url(#growthFill)"
            />
            <polyline
              fill="none"
              stroke="#38bdf8"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              points="10,115 75,98 140,85 205,62 270,46 345,20"
            />
            {['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m, i) => (
              <text key={m} x={10 + i * 67} y="138" fill="#94a3b8" fontSize="10" textAnchor="middle">
                {m}
              </text>
            ))}
          </svg>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="text-sm font-semibold text-white mb-4">Utility Account Distribution</h3>
          <div className="space-y-3.5">
            {UTILITY_DISTRIBUTION.map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300 font-medium">{item.label}</span>
                  <span className="text-slate-400">{item.count.toLocaleString()}</span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${item.color} transition-all duration-500`}
                    style={{ width: `${item.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Activity, Registrations, System Health */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="text-sm font-semibold text-white mb-3">Recent Platform Activity</h3>
          <ul className="space-y-3">
            {RECENT_ACTIVITY.map((act) => (
              <li key={act.title} className="flex items-start justify-between gap-2 text-xs border-b border-slate-800/70 pb-2.5 last:border-none last:pb-0">
                <div>
                  <p className="font-medium text-slate-200">{act.title}</p>
                  <p className="text-slate-400">{act.detail}</p>
                </div>
                <span className="shrink-0 text-slate-500">{act.time}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
          <h3 className="text-sm font-semibold text-white mb-3">Recent User Registrations</h3>
          <ul className="space-y-3">
            {RECENT_USERS.map((u) => (
              <li key={u.email} className="flex items-center justify-between gap-2 text-xs border-b border-slate-800/70 pb-2.5 last:border-none last:pb-0">
                <div className="min-w-0">
                  <p className="font-medium text-slate-200 truncate">{u.name}</p>
                  <p className="text-slate-400 truncate">{u.email}</p>
                </div>
                <span className="shrink-0 text-slate-500">{u.joined}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white mb-3">System Health Summary</h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">API Server</span>
                <span
                  className={`inline-flex items-center gap-1.5 font-medium ${
                    health.status === 'ok'
                      ? 'text-emerald-400'
                      : health.status === 'loading'
                        ? 'text-slate-300'
                        : 'text-amber-400'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      health.status === 'ok'
                        ? 'bg-emerald-400'
                        : health.status === 'loading'
                          ? 'bg-slate-400'
                          : 'bg-amber-400'
                    }`}
                  />
                  {health.status === 'ok'
                    ? 'Operational'
                    : health.status === 'loading'
                      ? 'Checking...'
                      : 'Offline'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Database</span>
                <span className="text-slate-200 capitalize">{health.database ?? 'Unknown'}</span>
              </div>
            </div>
          </div>
          <p className="mt-4 text-[11px] text-slate-500">
            Live status from <code className="text-slate-400">GET /api/health</code>
          </p>
        </div>
      </div>
    </div>
  );
}
