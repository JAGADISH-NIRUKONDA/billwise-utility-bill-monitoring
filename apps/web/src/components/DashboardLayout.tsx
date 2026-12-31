import { useEffect, useState } from 'react';
import OverviewSection, { type HealthStatus } from './OverviewSection';
import AnalyticsDashboard from './AnalyticsDashboard';
import { NotificationBell } from './NotificationBell';
import { NotificationCenter } from './NotificationCenter';
import { ReminderManagement } from './ReminderManagement';
import { UtilityBudgetOptimizationDashboard } from './UtilityBudgetOptimizationDashboard';
import { CarbonSustainabilityDashboard } from './CarbonSustainabilityDashboard';
import { SmartMeterDashboard } from './SmartMeterDashboard';
import { TariffDashboard } from './tariffs/TariffDashboard';
import { setSession } from '../services/api';
import './tariffs/tariff.css';
import '@fontsource-variable/inter';
import './analytics.css';
import './advancedAnalytics.css';
import './budgetOptimization.css';
import './carbonSustainability.css';
import './smartMeters.css';
import './smartInsights.css';
import './notifications.css';
import './reminders.css';

const NAV_ITEMS = [
  'Overview',
  'Analytics',
  'Budgets',
  'Carbon & Sustainability',
  'Smart Meters',
  'Tariff Optimization',
  'Notifications',
  'Reminders',
  'User Management',
  'Role & Permissions',
  'Audit Logs',
  'System Monitoring',
  'Settings',
] as const;

type NavItem = (typeof NAV_ITEMS)[number];

interface DashboardLayoutProps {
  adminEmail: string;
  onLogout: () => void;
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

export default function DashboardLayout({ adminEmail, onLogout }: DashboardLayoutProps) {
  const [notificationVersion, refreshNotifications] = useState(0);
  useEffect(() => () => setSession(null), []);
  const [activeNav, setActiveNav] = useState<NavItem>('Overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [health, setHealth] = useState<HealthStatus>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/api/health`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Health check failed'))))
      .then((data: { status?: string; database?: string; timestamp?: string }) => {
        if (!active) return;
        setHealth({
          status: data.status === 'ok' ? 'ok' : 'offline',
          database: data.database,
          timestamp: data.timestamp,
        });
      })
      .catch(() => {
        if (!active) return;
        setHealth({ status: 'offline', database: 'disconnected' });
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-slate-950/75 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-64 bg-slate-900 border-r border-slate-800 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full invisible lg:visible'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-lg bg-gradient-to-br from-blue-500 to-teal-400 text-slate-950 flex items-center justify-center font-bold">
              B
            </span>
            <div>
              <span className="text-base font-bold tracking-tight text-white block leading-none">
                BillWise
              </span>
              <span className="text-[11px] text-slate-400">Super Admin</span>
            </div>
          </div>
          <button
            type="button"
            className="lg:hidden text-slate-400 hover:text-white text-xs"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            Close
          </button>
        </div>

        <nav className="flex-1 p-3.5 space-y-1" aria-label="Super Admin navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = activeNav === item;
            return (
              <button
                key={item}
                aria-current={isActive ? 'page' : undefined}
                type="button"
                onClick={() => {
                  setActiveNav(item);
                  setSidebarOpen(false);
                }}
                className={`w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 cursor-pointer ${
                  isActive
                    ? 'bg-blue-600/20 text-blue-300 ring-1 ring-inset ring-blue-500/40'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                }`}
              >
                {item}
              </button>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-slate-800">
          <button
            type="button"
            onClick={onLogout}
            className="w-full rounded-lg border border-slate-700/80 bg-slate-800/50 px-3.5 py-2 text-sm font-medium text-slate-300 hover:bg-rose-500/15 hover:text-rose-300 hover:border-rose-500/40 transition cursor-pointer"
          >
            Logout
          </button>
        </div>
      </aside>

      {/* Main Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-6 border-b border-slate-800 bg-slate-900/60 backdrop-blur flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              className="lg:hidden px-2.5 py-1.5 rounded-md border border-slate-700 text-slate-300 hover:text-white text-xs"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              Menu
            </button>
            <div>
              <p className="text-[11px] text-slate-400 leading-none mb-0.5">
                Admin / <span className="text-slate-300">{activeNav}</span>
              </p>
              <h1 className="text-lg font-semibold text-white truncate leading-tight">
                {activeNav}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeNav === 'Analytics' ? 'Search record notes…' : 'Quick search...'}
              aria-label={activeNav === 'Analytics' ? 'Search record notes' : 'Quick search'}
              className="hidden sm:block w-48 md:w-64 rounded-lg border border-slate-700/80 bg-slate-950/70 px-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <NotificationBell
              key={notificationVersion}
              apiBase={import.meta.env.DEV ? '' : API_BASE_URL}
              onOpenCenter={() => setActiveNav('Notifications')}
            />
            <div className="flex items-center gap-2.5 pl-2 border-l border-slate-800">
              <div className="h-8 w-8 rounded-full bg-blue-600/30 text-blue-300 flex items-center justify-center text-xs font-bold ring-1 ring-blue-500/40">
                SA
              </div>
              <div className="hidden md:block text-left">
                <p className="text-xs font-medium text-white leading-none">Super Admin</p>
                <p className="text-[11px] text-slate-400 truncate max-w-[140px]">{adminEmail}</p>
              </div>
            </div>
          </div>
        </header>

        {/* Content */}
        <main className={activeNav === 'Analytics' ? 'flex-1 flex min-w-0' : 'flex-1 p-4 sm:p-6'}>
          {activeNav === 'Overview' ? (
            <OverviewSection health={health} />
          ) : activeNav === 'Analytics' ? (
            <AnalyticsDashboard
              apiBase={import.meta.env.DEV ? '' : API_BASE_URL}
              search={searchQuery}
              userKey={adminEmail}
              onNavigateTab={setActiveNav}
            />
          ) : activeNav === 'Budgets' ? (
            <UtilityBudgetOptimizationDashboard apiBase={import.meta.env.DEV ? '' : API_BASE_URL} />
          ) : activeNav === 'Carbon & Sustainability' ? (
            <CarbonSustainabilityDashboard apiBase={import.meta.env.DEV ? '' : API_BASE_URL} />
          ) : activeNav === 'Tariff Optimization' ? (
            <TariffDashboard apiBase={import.meta.env.DEV ? '' : API_BASE_URL} email={adminEmail}
              onNotificationsChanged={() => refreshNotifications(v => v + 1)} />
          ) : activeNav === 'Smart Meters' ? (
            <SmartMeterDashboard apiBase={import.meta.env.DEV ? '' : API_BASE_URL} />
          ) : activeNav === 'Notifications' ? (
            <NotificationCenter apiBase={import.meta.env.DEV ? '' : API_BASE_URL} />
          ) : activeNav === 'Reminders' ? (
            <ReminderManagement apiBase={import.meta.env.DEV ? '' : API_BASE_URL} />
          ) : activeNav === 'System Monitoring' ? (
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
              <h2 className="text-lg font-semibold text-white">System Monitoring</h2>
              <p className="text-sm text-slate-400">
                Live backend health check from <code className="text-slate-300">GET /api/health</code>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
                  <p className="text-xs text-slate-400">API Status</p>
                  <p className="mt-1 text-base font-semibold text-white capitalize">{health.status}</p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
                  <p className="text-xs text-slate-400">MongoDB Connection</p>
                  <p className="mt-1 text-base font-semibold text-white capitalize">{health.database ?? 'Unknown'}</p>
                </div>
              </div>
            </section>
          ) : (
            <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 max-w-2xl">
              <span className="inline-block rounded-full bg-blue-500/10 px-3 py-1 text-xs font-medium text-blue-300 ring-1 ring-inset ring-blue-500/25 mb-3">
                Coming Soon
              </span>
              <h2 className="text-lg font-semibold text-white">{activeNav}</h2>
              <p className="mt-1.5 text-sm text-slate-400">
                {activeNav} management will be connected once the corresponding backend APIs are available.
              </p>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
