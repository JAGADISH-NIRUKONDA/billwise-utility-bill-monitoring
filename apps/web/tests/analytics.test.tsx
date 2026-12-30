import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConsumptionChart, KpiCard, Records } from '../src/components/AnalyticsDashboard';
import { loadAnalytics, loadRecords, loadSummary, type AnalyticsChart, type RecordsPage } from '../src/components/analyticsApi';

const base = 'https://billwise.test/';
const signal = new AbortController().signal;

test('summary requests preserve session, zeroes, separate gas units and monthly changes', async t => {
  const payloads = [
    { currentMonthKWh: 0, averageDailyKWh: 0, percentageChange: -100, trend: 'decrease' },
    { currentMonthLitres: 1200, averageDailyLitres: 100, percentageChange: null, trend: null },
    { byUnit: {
      kg: { currentMonth: 24, averageDaily: 2, trend: 'increase', percentageChange: 20 },
      'm³': { currentMonth: 36, averageDaily: 3, trend: 'unchanged', percentageChange: 0 },
    } },
  ];
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: payloads.shift() }));
  for (const utility of ['electricity', 'water', 'gas'] as const) {
    const data = await loadSummary(base, utility, signal);
    const [url, init] = requests.mock.calls.at(-1)!.arguments;
    assert.equal(url, base + 'api/consumption/' + utility + '/summary');
    assert.equal(init?.credentials, 'include');
    assert.equal(init?.signal, signal);
    const html = renderToStaticMarkup(<KpiCard result={{ data }} utility={utility} index={0} />);
    if (utility === 'electricity') {
      assert.match(html, /0 kWh/);
      assert.match(html, /100%/);
      assert.doesNotMatch(html, /No readings/);
    } else if (utility === 'water') {
      assert.match(html, /1,200/);
      assert.match(html, /100 L/);
    } else {
      assert.match(html, /2 kg/);
      assert.match(html, /3 m³/);
      assert.match(html, /20%/);
    }
  }
});

test('recent records request uses supported filters and renders Decimal128 quantities', async t => {
  const payload: RecordsPage = {
    data: [{ _id: '1', utility: 'water', periodStart: '2026-01-01', periodEnd: '2026-01-02',
      quantity: { $numberDecimal: '12.75' }, unit: 'kL', notes: 'Meter & supply' }],
    pagination: { totalRecords: 7, totalPages: 2 },
  };
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  const data = await loadRecords(base, 'water', '  Meter & supply ', 2, signal);
  assert.equal(requests.mock.calls[0].arguments[0],
    base + 'api/consumption?sort=newest&limit=6&page=2&utility=water&search=Meter+%26+supply');
  const html = renderToStaticMarkup(<Records result={{ data }} page={2} onPage={() => {}} />);
  assert.match(html, /12.75 kL/);
  assert.match(html, /Jan 1, 2026 – Jan 2, 2026/);
  assert.match(html, /Meter &amp; supply/);
  assert.match(html, /2 \/ 2/);
});

test('missing, loading and failed data have distinct states', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }));
  await assert.rejects(loadSummary(base, 'gas', signal), /authenticated/);
  await assert.rejects(loadRecords(base, 'all', '', 1, signal), /authenticated/);
  const render = (result: { data?: RecordsPage; error?: string }) =>
    renderToStaticMarkup(<Records result={result} page={1} onPage={() => {}} />);
  assert.match(render({}), /Loading usage/);
  assert.match(render({ error: 'offline' }), /Records unavailable/);
  assert.match(render({ data: { data: [], pagination: { totalRecords: 0, totalPages: 0 } } }), /No matching/);
  assert.match(renderToStaticMarkup(<KpiCard result={{ data: [] }} utility="gas" index={0} />), /No readings/);
});

test('interactive consumption chart loads daily, weekly and monthly series per utility', async t => {
  const payloads = [
    {
      startDate: '2026-03-01', endDate: '2026-03-02',
      series: [{ utility: 'electricity', unit: 'kWh', points: [
        { date: '2026-03-01', total: 0, percentageChange: null },
        { date: '2026-03-02', total: 14.5, percentageChange: 25 },
      ] }],
    },
    {
      startDate: '2026-02-23', endDate: '2026-03-01',
      series: [{ utility: 'water', unit: 'L', points: [
        { weekStart: '2026-02-23', weekEnd: '2026-03-01', total: 1200, percentageChange: -10 },
      ] }],
    },
    {
      startDate: '2026-01-01', endDate: '2026-03-01',
      series: [{ utility: 'gas', unit: 'kg', points: [
        { month: '2026-02', total: 18, percentageChange: 12.5 },
      ] }],
    },
  ];
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: payloads.shift() }));

  const daily = await loadAnalytics(base, 'daily', 'electricity', signal);
  assert.equal(requests.mock.calls[0].arguments[0], base + 'api/consumption/analytics/daily?utility=electricity');
  assert.equal(requests.mock.calls[0].arguments[1]?.credentials, 'include');
  assert.equal(daily.series[0].points[0].total, 0);

  const weekly = await loadAnalytics(base, 'weekly', 'water', signal);
  assert.equal(requests.mock.calls[1].arguments[0], base + 'api/consumption/analytics/weekly?utility=water');
  assert.match(weekly.series[0].points[0].tooltipLabel, /Feb 23, 2026 – Mar 1, 2026/);

  const monthly = await loadAnalytics(base, 'monthly', 'gas', signal);
  assert.equal(requests.mock.calls[2].arguments[0], base + 'api/consumption/analytics/monthly?utility=gas');
  assert.equal(monthly.series[0].points[0].tooltipLabel, 'February 2026');
});

test('consumption chart renders filter controls, hover tooltip units and empty/loading/error states', () => {
  const chartData: AnalyticsChart = {
    interval: 'daily',
    startDate: '2026-03-01',
    endDate: '2026-03-02',
    series: [{
      utility: 'water',
      unit: 'L',
      points: [
        { key: '2026-03-01', label: 'Mar 1', tooltipLabel: 'Mar 1, 2026', total: 450, percentageChange: 12.5 },
        { key: '2026-03-02', label: 'Mar 2', tooltipLabel: 'Mar 2, 2026', total: 0, percentageChange: -100 },
      ],
    }],
  };

  const html = renderToStaticMarkup(
    <ConsumptionChart
      result={{ data: chartData }}
      utility="water"
      interval="daily"
      onUtility={() => {}}
      onInterval={() => {}}
      defaultHoveredIndex={0}
    />,
  );
  assert.match(html, /Electricity/);
  assert.match(html, /Water/);
  assert.match(html, /Gas/);
  assert.match(html, /Daily/);
  assert.match(html, /Weekly/);
  assert.match(html, /Monthly/);
  assert.match(html, /450 L/);
  assert.match(html, /Mar 1, 2026/);
  assert.match(html, /\+12\.5%/);
  assert.match(html, /0 L/);

  const emptyHtml = renderToStaticMarkup(
    <ConsumptionChart
      result={{ data: { interval: 'monthly', startDate: '2026-01-01', endDate: '2026-03-01', series: [] } }}
      utility="gas"
      interval="monthly"
      onUtility={() => {}}
      onInterval={() => {}}
    />,
  );
  assert.match(emptyHtml, /No gas consumption data for this monthly period/);

  const loadingHtml = renderToStaticMarkup(
    <ConsumptionChart result={{}} utility="electricity" interval="daily" onUtility={() => {}} onInterval={() => {}} />,
  );
  assert.match(loadingHtml, /Loading usage/);

  const errorHtml = renderToStaticMarkup(
    <ConsumptionChart result={{ error: 'offline' }} utility="electricity" interval="weekly" onUtility={() => {}} onInterval={() => {}} />,
  );
  assert.match(errorHtml, /Chart unavailable/);
});
