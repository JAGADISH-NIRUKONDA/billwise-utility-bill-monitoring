import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SmartInsightsSection } from '../src/components/SmartInsightsSection';
import {
  buildIntegratedOverviewCsv, loadAnalyticsOverview, syncIntegratedAlerts,
  type UnifiedAnalyticsOverview,
} from '../src/components/analyticsIntegrationApi';

const base = 'https://billwise.test/';
const signal = new AbortController().signal;

const sampleOverview: UnifiedAnalyticsOverview = {
  generatedAt: '2026-03-15T12:00:00.000Z',
  period: { currentMonthStart: '2026-03-01', today: '2026-03-15', daysInMonth: 31 },
  expenses: {
    currency: 'USD',
    estimatedCurrentTotal: 45.5,
    projectedMonthlyTotal: 92.0,
    activeBudgetAmount: 100,
    isEstimate: true,
  },
  utilities: [
    {
      utility: 'electricity',
      unit: 'kWh',
      currentMonthTotal: 165,
      previousMonthEquivalentTotal: 120,
      percentageChange: 37.5,
      averageDaily: 11,
      coveredDays: 15,
      projectedMonthlyTotal: 341,
      projectionBasis: 'forecast',
      costEstimate: {
        estimatedCurrentCost: 45.5,
        projectedMonthlyCost: 92.0,
        tariffAvailable: true,
        rate: 0.27,
        rateUnit: 'kWh',
        currency: 'USD',
        provider: 'GridCo',
        isEstimate: true,
      },
      budgetAllocation: { allocatedAmount: 80, currency: 'USD', utilizationPercentage: 115, status: 'EXCEEDED' },
      goalStatus: { goal: 150, utilizationPercentage: 110, status: 'EXCEEDED' },
      healthStatus: 'critical',
      healthReasons: ['Monthly consumption goal exceeded.'],
    },
    {
      utility: 'gas',
      unit: 'kg',
      currentMonthTotal: 12,
      previousMonthEquivalentTotal: 12,
      percentageChange: 0,
      averageDaily: 0.8,
      coveredDays: 15,
      projectedMonthlyTotal: 24.8,
      projectionBasis: 'pace',
      costEstimate: {
        estimatedCurrentCost: null,
        projectedMonthlyCost: null,
        tariffAvailable: false,
        rate: null,
        rateUnit: null,
        currency: null,
        provider: null,
        isEstimate: true,
      },
      budgetAllocation: null,
      goalStatus: null,
      healthStatus: 'healthy',
      healthReasons: ['Usage and scheduled obligations are within expected ranges.'],
    },
  ],
  savingsOpportunities: [{
    id: 'mom-excess:electricity:kWh',
    utility: 'electricity',
    title: 'Reverse electricity usage increase (+37.5%)',
    detail: 'Save 45 kWh this month.',
    estimatedUnitSavings: 45,
    unit: 'kWh',
    estimatedCostSavings: 12.15,
    currency: 'USD',
  }],
  weeklySummary: [{
    utility: 'electricity',
    unit: 'kWh',
    points: [{ weekStart: '2026-03-09', weekEnd: '2026-03-15', total: 80, averageDaily: 11.4, percentageChange: 15 }],
  }],
  monthlySummary: [{
    utility: 'electricity',
    unit: 'kWh',
    points: [{ month: '2026-03', total: 165, averageDaily: 11, percentageChange: 37.5 }],
  }],
  timeline: [{
    id: 'fc:electricity:kWh',
    kind: 'forecast',
    title: 'Preventive electricity forecast warning',
    detail: 'Projected usage is +37.5% above baseline.',
    priority: 'HIGH',
    timestamp: '2026-03-15T12:00:00.000Z',
  }],
  calculationRules: [
    'Estimated & projected costs use active UtilityAccount tariff metadata when available; unavailable rates are never fabricated.',
  ],
};

test('analytics integration API client loads overview, syncs alerts and builds safe CSV', async t => {
  const requests = t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    assert.equal(init?.credentials, 'include');
    if (url.includes('/sync-alerts')) {
      return Response.json({
        success: true,
        data: { alertsCreated: 2, notificationsCreated: 3, remindersTriggered: 1, skippedDuplicates: 0, overview: sampleOverview },
      });
    }
    return Response.json({ success: true, data: sampleOverview });
  });

  const overview = await loadAnalyticsOverview(base, undefined, signal);
  assert.equal(requests.mock.calls[0].arguments[0], base + 'api/analytics/overview');
  assert.equal(overview.utilities.length, 2);

  const synced = await syncIntegratedAlerts(base, undefined, signal, { electricity: 150 });
  assert.equal(requests.mock.calls[1].arguments[0], base + 'api/analytics/sync-alerts');
  assert.equal(synced.alertsCreated, 2);

  const csv = buildIntegratedOverviewCsv(sampleOverview);
  assert.match(csv, /electricity,kWh,165,120,341,45\.5,92,USD,critical/);
  assert.match(csv, /gas,kg,12,12,24\.8,Tariff unavailable,Tariff unavailable,N\/A,healthy/);
});

test('smart insights section renders estimated costs, unavailable tariffs, budgets, savings, timeline and states', () => {
  const html = renderToStaticMarkup(
    <SmartInsightsSection apiBase={base} initialOverview={sampleOverview} onNavigateTab={() => {}} />,
  );
  assert.match(html, /Unified Smart Insights/);
  assert.match(html, /\$45\.50/);
  assert.match(html, /\$92\.00/);
  assert.match(html, /Tariff unavailable/);
  assert.match(html, /Budget \(EXCEEDED\)/);
  assert.match(html, /Goal \(EXCEEDED\)/);
  assert.match(html, /Reverse electricity usage increase/);
  assert.match(html, /Preventive electricity forecast warning/);
  assert.match(html, /Transparent calculation rules/);
  assert.match(html, /Notifications/);
  assert.match(html, /Reminders/);
  assert.match(html, /Sync &amp; evaluate alerts/);

  assert.match(
    renderToStaticMarkup(<SmartInsightsSection apiBase={base} />),
    /Loading unified smart insights/,
  );
  assert.match(
    renderToStaticMarkup(<SmartInsightsSection apiBase={base} initialError="Overview offline" />),
    /Overview offline/,
  );
});
