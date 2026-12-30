import { useState } from 'react';
import { UtilityAccountList } from './components/UtilityAccountList';

const NAV_ITEMS = [
  'Overview',
  'Users',
  'Utility Accounts',
  'Consumption',
  'Budgets',
  'Settings',
] as const;

type NavItem = (typeof NAV_ITEMS)[number];

export default function App() {
  const [activeNav, setActiveNav] = useState<NavItem>('Overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-slate-950/70 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-64 bg-slate-900 border-r border-slate-800 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-6 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-lg bg-teal-500/15 text-teal-400 flex items-center justify-center font-bold ring-1 ring-teal-500/30">
              B
            </span>
            <span className="text-lg font-semibold tracking-tight text-white">
              BillWise
            </span>
          </div>
          <button
            type="button"
            className="lg:hidden text-slate-400 hover:text-white text-sm"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            Close
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = activeNav === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setActiveNav(item);
                  setSidebarOpen(false);
                }}
                className={`w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-teal-500/15 text-teal-300 ring-1 ring-inset ring-teal-500/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
                }`}
              >
                {item}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-6 border-b border-slate-800 bg-slate-900/50 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="lg:hidden px-2.5 py-1.5 rounded-md border border-slate-700 text-slate-300 hover:text-white text-sm"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              Menu
            </button>
            <h1 className="text-lg font-semibold text-white">{activeNav}</h1>
          </div>
          <span className="text-xs font-medium text-slate-400">
            Admin Console
          </span>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6">
          {activeNav === 'Overview' ? (
            <section className="space-y-6">
              <div>
                <h2 className="text-xl font-semibold text-white">
                  Platform Overview
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Smart Utility Bill Monitoring Platform administration.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                  <p className="text-sm text-slate-400">Utility Accounts</p>
                  <p className="mt-2 text-2xl font-semibold text-white">—</p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                  <p className="text-sm text-slate-400">Monthly Consumption</p>
                  <p className="mt-2 text-2xl font-semibold text-white">—</p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                  <p className="text-sm text-slate-400">Active Budgets</p>
                  <p className="mt-2 text-2xl font-semibold text-white">—</p>
                </div>
              </div>
            </section>
          ) : activeNav === 'Utility Accounts' ? (
            <UtilityAccountList accounts={[]} />
          ) : (
            <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-6">
              <h2 className="text-lg font-semibold text-white">{activeNav}</h2>
              <p className="mt-1 text-sm text-slate-400">
                This section is not implemented yet.
              </p>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
