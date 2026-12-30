import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdvancedAnalyticsPanel, ExpandableWidget } from '../src/components/AdvancedAnalyticsWidgets';
import { AnalyticsEmptyState, AnalyticsErrorBanner, AnalyticsSkeleton } from '../src/components/AnalyticsStates';
import { loadAnalytics, type AnalyticsChart, type ComparisonData, type PeakUsageData } from '../src/components/analyticsApi';
import {
  analyticsPreferencesKey, cachedAnalyticsRequest, clearAnalyticsRequestCache,
  defaultAnalyticsPreferences, loadAnalyticsPreferences, saveAnalyticsPreferences,
} from '../src/components/analyticsHooks';
import {
  buildAnalyticsSummaryCsv, buildConsumptionHeatmap, computeUtilityBreakdown,
  generateSavingRecommendations,
} from '../src/components/analyticsInsights';

const base = 'https://billwise.test/';
const signal = new AbortController().signal;

test('analytics calculations compute breakdown, heatmap levels, recommendations and safe summary CSV', () => {
  const chart: AnalyticsChart = {
    interval: 'daily',
    startDate: '2026-03-01',
    endDate: '2026-03-03',
    series: [
      {
        utility: 'electricity',
        unit: 'kWh',
        points: [
          { key: '2026-03-01', label: 'Mar 1', tooltipLabel: 'Mar 1, 2026', total: 10, percentageChange: null },
          { key: '2026-03-02', label: 'Mar 2', tooltipLabel: 'Mar 2, 2026', total: 30, percentageChange: 200 },
          { key: '2026-03-03', label: 'Mar 3', tooltipLabel: 'Mar 3, 2026', total: null, percentageChange: null },
        ],
      },
      {
        utility: 'water',
        unit: 'L',
        points: [
          { key: '2026-03-01', label: 'Mar 1', tooltipLabel: 'Mar 1, 2026', total: 400, percentageChange: null },
        ],
      },
    ],
  };

  const comparison: ComparisonData = {
    periods: [
      { period: 'current', startDate: '2026-03-01', endDate: '2026-03-03', days: 3 },
      { period: 'baseline', startDate: '2026-02-01', endDate: '2026-02-03', days: 3 },
    ],
    items: [
      {
        utility: 'electricity', unit: 'kWh',
        currentTotal: 40, previousTotal: 30, absoluteDifference: 10, percentageChange: 33.33, trend: 'increase',
      },
      {
        utility: 'water', unit: 'L',
        currentTotal: 400, previousTotal: 500, absoluteDifference: 100, percentageChange: -20, trend: 'decrease',
      },
    ],
  };

  const peaks: PeakUsageData = {
    startDate: '2026-03-01',
    endDate: '2026-03-03',
    items: [{
      utility: 'electricity', unit: 'kWh', peakDate: '2026-03-02',
      peakTotal: 30, averageDaily: 20, difference: 10, percentageAboveAverage: 50,
    }],
  };

  const breakdown = computeUtilityBreakdown(chart.series, comparison.items);
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown[0].total, 40);
  assert.equal(breakdown[0].averageDaily, 20);
  assert.equal(breakdown[0].percentageChange, 33.33);

  const heatmap = buildConsumptionHeatmap(chart.series[0]);
  assert.deepEqual(heatmap.map(c => c.level), [2, 4, 0]);

  const recs = generateSavingRecommendations({
    comparisonItems: comparison.items,
    peakItems: peaks.items,
    breakdown,
  });
  assert.equal(recs.length, 3);
  assert.match(recs[0].title, /Reduce electricity spike/);
  assert.match(recs[1].title, /Maintain water savings/);
  assert.match(recs[2].title, /Smooth electricity peak demand/);

  const csv = buildAnalyticsSummaryCsv({
    startDate: '2026-03-01',
    endDate: '2026-03-03',
    breakdown,
    peaks: peaks.items,
  });
  assert.match(csv, /Electricity,kWh,2026-03-01,2026-03-03,40,20,33\.33%,2026-03-02,30/);
});

test('request deduplication caches responses and dashboard preferences persist per user', async () => {
  clearAnalyticsRequestCache();
  let calls = 0;
  const loader = async () => {
    calls++;
    return { count: calls };
  };

  const [a, b] = await Promise.all([
    cachedAnalyticsRequest('k1', loader, 5000),
    cachedAnalyticsRequest('k1', loader, 5000),
  ]);
  const c = await cachedAnalyticsRequest('k1', loader, 5000);
  assert.equal(calls, 1);
  assert.deepEqual(a, { count: 1 });
  assert.deepEqual(b, { count: 1 });
  assert.deepEqual(c, { count: 1 });

  const store = new Map<string, string>();
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => { store.delete(key); },
    setItem: (key: string, value: string) => { store.set(key, value); },
  };
  try {
    assert.deepEqual(loadAnalyticsPreferences('Admin@BillWise.test'), defaultAnalyticsPreferences);
    const updated = {
      ...defaultAnalyticsPreferences,
      compactMode: true,
      visibleWidgets: { ...defaultAnalyticsPreferences.visibleWidgets, heatmap: false },
    };
    saveAnalyticsPreferences(updated, ' Admin@BillWise.test ');
    assert.equal(store.has(analyticsPreferencesKey('admin@billwise.test')), true);
    assert.equal(loadAnalyticsPreferences('admin@billwise.test').compactMode, true);
    assert.equal(loadAnalyticsPreferences('admin@billwise.test').visibleWidgets.heatmap, false);
    assert.equal(loadAnalyticsPreferences('other@billwise.test').visibleWidgets.heatmap, true);
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  }
});

test('custom date range analytics fetch, expandable widgets, states and responsive panel render properly', async t => {
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({
    data: { startDate: '2026-03-01', endDate: '2026-03-07', series: [] },
  }));
  await loadAnalytics(base, 'daily', 'all', signal, '2026-03-01', '2026-03-07');
  assert.equal(
    requests.mock.calls[0].arguments[0],
    base + 'api/consumption/analytics/daily?startDate=2026-03-01&endDate=2026-03-07',
  );

  const chart: AnalyticsChart = {
    interval: 'daily',
    startDate: '2026-03-01',
    endDate: '2026-03-02',
    series: [{
      utility: 'electricity',
      unit: 'kWh',
      points: [
        { key: '2026-03-01', label: 'Mar 1', tooltipLabel: 'Mar 1, 2026', total: 12, percentageChange: null },
        { key: '2026-03-02', label: 'Mar 2', tooltipLabel: 'Mar 2, 2026', total: 24, percentageChange: 100 },
      ],
    }],
  };
  const comparison: ComparisonData = {
    periods: [],
    items: [{
      utility: 'electricity', unit: 'kWh',
      currentTotal: 36, previousTotal: 20, absoluteDifference: 16, percentageChange: 80, trend: 'increase',
    }],
  };
  const peakData: PeakUsageData = {
    startDate: '2026-03-01',
    endDate: '2026-03-02',
    items: [{
      utility: 'electricity', unit: 'kWh', peakDate: '2026-03-02',
      peakTotal: 24, averageDaily: 18, difference: 6, percentageAboveAverage: 33.33,
    }],
  };

  const html = renderToStaticMarkup(
    <AdvancedAnalyticsPanel
      apiBase={base}
      comparison={{ data: comparison }}
      initialPrefs={defaultAnalyticsPreferences}
      initialChartData={chart}
      initialPeakData={peakData}
      defaultFiltersOpen
    />,
  );
  assert.match(html, /Advanced analytics &amp; insights/);
  assert.match(html, /Utility-wise breakdown/);
  assert.match(html, /Consumption heatmap/);
  assert.match(html, /Month-over-month growth &amp; reduction/);
  assert.match(html, /Peak usage insights/);
  assert.match(html, /Personalized saving recommendations/);
  assert.match(html, /Export summary/);
  assert.match(html, /Reset filters/);
  assert.match(html, /Compact layout/);

  const widgetHtml = renderToStaticMarkup(
    <ExpandableWidget id="w1" title="Sample Widget"><p>Content</p></ExpandableWidget>,
  );
  assert.match(widgetHtml, /Collapse Sample Widget/);
  assert.match(widgetHtml, /Fullscreen Sample Widget/);

  assert.match(renderToStaticMarkup(<AnalyticsSkeleton rows={2} label="Loading custom" />), /Loading custom/);
  assert.match(renderToStaticMarkup(<AnalyticsEmptyState message="Nothing here" actionLabel="Reset" onAction={() => {}} />), /Nothing here/);
  assert.match(renderToStaticMarkup(<AnalyticsErrorBanner message="Failed to fetch" onRetry={() => {}} />), /Failed to fetch/);
});
