import { useState } from 'react';
import BudgetDashboard from './pages/BudgetDashboard';
import PaymentDashboard from './pages/PaymentDashboard';

export default function App() {
  const [activeTab, setActiveTab] = useState<'budgets' | 'payments'>('budgets');

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <nav className="border-b border-slate-800 bg-slate-900/80 px-4 py-3 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <span className="text-lg font-bold text-emerald-400">BillWise</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('budgets')}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                activeTab === 'budgets'
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              Budgets
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('payments')}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                activeTab === 'payments'
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              Payments
            </button>
          </div>
        </div>
      </nav>
      {activeTab === 'budgets' ? <BudgetDashboard /> : <PaymentDashboard />}
    </div>
  );
}
