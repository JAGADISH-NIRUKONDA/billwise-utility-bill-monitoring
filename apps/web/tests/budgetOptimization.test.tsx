import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

(globalThis as Record<string, unknown>).React = React;
import BudgetFormModal from '../src/components/BudgetFormModal';
import { UtilityBudgetOptimizationDashboard } from '../src/components/UtilityBudgetOptimizationDashboard';
import {
  buildBudgetReportCsv,
  createBudget,
  deleteBudget,
  fetchBudgetDashboard,
  syncBudgetAlerts,
  updateBudget,
  type BudgetDashboardData,
} from '../src/services/budgetApi';

const sampleDashboard: BudgetDashboardData = {
  generatedAt: '2026-03-15T12:00:00.000Z',
  selectedMonth: '2026-03',
  utilityFilter: 'all',
  summary: {
    currency: 'USD',
    totalMonthlyBudget: 300,
    actualSpending: 210,
    remainingBudget: 90,
    utilizationPercentage: 70,
    projectedMonthEnd: 340,
    projectedRemaining: -40,
    overrunDetected: true,
    overrunAmount: 40,
    monthOverMonthSavings: 25,
    monthOverMonthSavingsPct: 10.64,
    activeBudgetCount: 1,
  },
  utilityBreakdown: [
    {
      utility: 'electricity',
      allocatedBudget: 150,
      actualSpent: 138,
      billedSpent: 138,
      estimatedSpent: 0,
      remainingBudget: 12,
      utilizationPercentage: 92,
      projectedMonthEnd: 195,
      projectedRemaining: -45,
      overrunDetected: true,
      overrunAmount: 45,
      previousMonthSpent: 160,
      monthOverMonthSavings: 22,
      monthOverMonthSavingsPct: 13.75,
      spendingSource: 'bills',
      currentUsage: 420,
      usageUnit: 'kWh',
      warningLevel: 'nearly_exhausted',
    },
    {
      utility: 'water',
      allocatedBudget: 80,
      actualSpent: 42,
      billedSpent: 42,
      estimatedSpent: 0,
      remainingBudget: 38,
      utilizationPercentage: 52.5,
      projectedMonthEnd: 75,
      projectedRemaining: 5,
      overrunDetected: false,
      overrunAmount: 0,
      previousMonthSpent: 45,
      monthOverMonthSavings: 3,
      monthOverMonthSavingsPct: 6.67,
      spendingSource: 'bills',
      currentUsage: 3200,
      usageUnit: 'L',
      warningLevel: 'halfway_used',
    },
    {
      utility: 'gas',
      allocatedBudget: 70,
      actualSpent: 30,
      billedSpent: 0,
      estimatedSpent: 30,
      remainingBudget: 40,
      utilizationPercentage: 42.86,
      projectedMonthEnd: 60,
      projectedRemaining: 10,
      overrunDetected: false,
      overrunAmount: 0,
      previousMonthSpent: 30,
      monthOverMonthSavings: 0,
      monthOverMonthSavingsPct: 0,
      spendingSource: 'tariff_estimate',
      currentUsage: 20,
      usageUnit: 'therms',
      warningLevel: null,
    },
  ],
  budgets: [
    {
      _id: 'b1',
      user: 'u1',
      name: '=March Home Utilities',
      description: 'Monthly caps',
      amount: 300,
      currency: 'USD',
      period: 'monthly',
      startDate: '2026-03-01T00:00:00.000Z',
      endDate: '2026-03-31T23:59:59.999Z',
      allocations: [
        { utilityType: 'electricity', allocatedAmount: 150 },
        { utilityType: 'water', allocatedAmount: 80 },
        { utilityType: 'gas', allocatedAmount: 70 },
      ],
      isActive: true,
      utilization: {
        budgetId: 'b1',
        currency: 'USD',
        allocatedBudget: 300,
        totalSpent: 210,
        remainingBudget: 90,
        utilizationPercentage: 70,
        utilities: [],
      },
      projectedMonthEnd: 340,
      projectedRemaining: -40,
      overrunDetected: true,
      overrunAmount: 40,
      warnings: [],
    },
  ],
  historicalPerformance: [
    {
      month: '2026-02',
      label: 'Feb 2026',
      allocatedBudget: 300,
      actualSpent: 235,
      remainingBudget: 65,
      utilizationPercentage: 78.33,
      overrunDetected: false,
      monthOverMonthSavings: null,
      monthOverMonthSavingsPct: null,
    },
    {
      month: '2026-03',
      label: 'Mar 2026',
      allocatedBudget: 300,
      actualSpent: 210,
      remainingBudget: 90,
      utilizationPercentage: 70,
      overrunDetected: false,
      monthOverMonthSavings: 25,
      monthOverMonthSavingsPct: 10.64,
    },
  ],
  recommendations: [
    {
      id: 'overrun-electricity',
      utility: 'electricity',
      priority: 'high',
      title: 'Curb projected electricity overrun',
      detail: 'Electricity is projected at USD 195 against USD 150 budgeted.',
      potentialMonthlySavings: 45,
      currency: 'USD',
    },
  ],
  warnings: [
    {
      key: 'b1:utility:electricity:90',
      budgetId: 'b1',
      budgetName: 'March Home Utilities',
      scope: 'utility',
      utilityType: 'electricity',
      threshold: 90,
      level: 'nearly_exhausted',
      message: 'Budget nearly exhausted (90%).',
      allocatedAmount: 150,
      spentAmount: 138,
      remainingAmount: 12,
      utilizationPercentage: 92,
    },
  ],
};

test('budget API client handles dashboard, CRUD, alert sync and safe CSV export', async t => {
  const calls: Array<{ url: string; method: string }> = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method });
    if (url.includes('/api/budgets/dashboard')) {
      return Response.json({ success: true, data: sampleDashboard });
    }
    if (url.includes('/api/budgets/alerts/sync')) {
      return Response.json({
        success: true,
        data: { selectedMonth: '2026-03', alertsCreated: 1, notificationsCreated: 1, skippedDuplicates: 0, warnings: [] },
      });
    }
    return Response.json({ success: true, data: sampleDashboard.budgets[0] });
  });

  const base = 'http://localhost:4000/';
  const loaded = await fetchBudgetDashboard(base, { month: '2026-03', utility: 'electricity' });
  assert.equal(loaded.selectedMonth, '2026-03');
  assert.equal(calls[0].url, 'http://localhost:4000/api/budgets/dashboard?month=2026-03&utility=electricity');

  await createBudget(
    {
      name: 'New Plan',
      amount: 150,
      currency: 'USD',
      period: 'monthly',
      month: '2026-03',
      startDate: '2026-03-01T00:00:00.000Z',
      endDate: '2026-03-31T23:59:59.999Z',
      allocations: [{ utilityType: 'electricity', allocatedAmount: 150 }],
      isActive: true,
    },
    base,
  );
  await updateBudget('b1', { amount: 350 }, base);
  await deleteBudget('b1', base);
  const synced = await syncBudgetAlerts(base, '2026-03');
  assert.equal(synced.alertsCreated, 1);

  const csv = buildBudgetReportCsv({
    ...sampleDashboard,
    recommendations: [{ ...sampleDashboard.recommendations[0], title: '=HYPERLINK("bad")' }],
  });
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /Summary,2026-03,300,210,90,70%,340,25/);
});

test('utility budget optimization dashboard renders cards, charts, warnings, recommendations, modal and states', () => {
  const html = renderToStaticMarkup(
    <UtilityBudgetOptimizationDashboard initialDashboard={sampleDashboard} />,
  );

  assert.match(html, /Total Monthly Budget/);
  assert.match(html, /Actual Spending/);
  assert.match(html, /Remaining Budget/);
  assert.match(html, /Projected Month-End Expense/);
  assert.match(html, /Overrun Warning/);
  assert.match(html, /Utility-Wise Budget Allocation/);
  assert.match(html, /Budget vs\. Actual Spending/);
  assert.match(html, /Monthly Savings Trend/);
  assert.match(html, /Curb projected electricity overrun/);
  assert.match(html, /Budget nearly exhausted \(90%\)/);
  assert.match(html, /Feb 2026/);
  assert.match(html, /Export Report CSV/);

  const loadingHtml = renderToStaticMarkup(
    <UtilityBudgetOptimizationDashboard initialLoading />,
  );
  assert.match(loadingHtml, /aria-busy="true"/);

  const errorHtml = renderToStaticMarkup(
    <UtilityBudgetOptimizationDashboard initialError="Budgets unreachable" />,
  );
  assert.match(errorHtml, /Budgets unreachable/);

  const emptyHtml = renderToStaticMarkup(
    <UtilityBudgetOptimizationDashboard
      initialDashboard={{ ...sampleDashboard, budgets: [], warnings: [], recommendations: [] }}
    />,
  );
  assert.match(emptyHtml, /No monthly utility budgets found/);

  const modalHtml = renderToStaticMarkup(
    <BudgetFormModal
      selectedMonth="2026-03"
      initialBudget={sampleDashboard.budgets[0]}
      submitting={false}
      onCancel={() => undefined}
      onSubmit={async () => undefined}
    />,
  );
  assert.match(modalHtml, /Edit Utility Budget/);
  assert.match(modalHtml, /Electricity/);
  assert.match(modalHtml, /Water/);
  assert.match(modalHtml, /Gas/);
});
