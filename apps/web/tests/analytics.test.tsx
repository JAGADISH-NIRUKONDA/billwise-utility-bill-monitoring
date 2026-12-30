import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AnalyticsDashboard, {
  AnomalyHistory, ConsumptionChart, ConsumptionGoals, CsvImportBanner, ElectricityHistory,
  GasHistory, getEfficiencyState, getGoalProgress, KpiCard, NotificationPreferencesPanel, PeakUsage,
  Records, SmartAlerts, UsageEfficiency, UtilityComparison, WaterHistory,
} from '../src/components/AnalyticsDashboard';
import { AlertEscalationHistory } from '../src/components/AlertEscalationHistory';
import { AlertPriorityBadge } from '../src/components/AlertPriorityBadge';
import { AlertPriorityModal } from '../src/components/AlertPriorityModal';
import {
  buildConsumptionCsv, consumptionExportFilename, consumptionGoalsKey,
  defaultNotificationPreferences, escalateAlerts, escapeCsvCell, exportConsumptionCsv,
  importConsumptionCsv, loadAlerts, loadAnalytics, loadAnomalyHistory, loadComparison,
  loadConsumptionGoals, loadElectricityHistory, loadGasHistory, loadNotificationPreferences,
  loadPeakUsage, loadRecords, loadSummary, loadWaterHistory, notificationPreferencesKey,
  parseConsumptionCsv, saveConsumptionGoals, saveNotificationPreferences, updateAlertPriority,
  type AlertsData, type AnalyticsChart, type AnomalyHistoryData, type ComparisonData,
  type ConsumptionGoalsMap, type CsvImportResult, type ElectricityHistoryData,
  type NotificationPreferences, type PeakUsageData, type RecordsPage, type SmartAlert,
  type UtilityHistoryData,
} from '../src/components/analyticsApi';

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

test('utility comparison loads compare endpoint and renders increase, decrease, zero baseline and missing states', async t => {
  const payload = {
    periods: [
      { period: 'current', startDate: '2026-03-01', endDate: '2026-03-15', days: 15 },
      { period: 'baseline', startDate: '2026-02-01', endDate: '2026-02-15', days: 15 },
    ],
    series: [
      {
        utility: 'electricity', unit: 'kWh',
        points: [
          { period: 'current', total: 150, coveredDays: 15, averageDaily: 10 },
          { period: 'baseline', total: 100, coveredDays: 15, averageDaily: 6.67 },
        ],
        absoluteDifference: 50, percentageChange: 50, trend: 'increased',
      },
      {
        utility: 'water', unit: 'L',
        points: [
          { period: 'current', total: 800, coveredDays: 15, averageDaily: 53.33 },
          { period: 'baseline', total: 1000, coveredDays: 15, averageDaily: 66.67 },
        ],
        absoluteDifference: 200, percentageChange: -20, trend: 'decreased',
      },
      {
        utility: 'gas', unit: 'kg',
        points: [
          { period: 'current', total: 12, coveredDays: 10, averageDaily: 1.2 },
          { period: 'baseline', total: 0, coveredDays: 5, averageDaily: 0 },
        ],
        absoluteDifference: 12, percentageChange: null, trend: 'increased',
      },
    ],
  };
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: payload }));
  const comparison = await loadComparison(base, signal);
  assert.equal(requests.mock.calls[0].arguments[0], base + 'api/consumption/analytics/compare');
  assert.equal(requests.mock.calls[0].arguments[1]?.credentials, 'include');

  const html = renderToStaticMarkup(<UtilityComparison result={{ data: comparison }} />);
  assert.match(html, /Electricity/);
  assert.match(html, /150/);
  assert.match(html, /kWh/);
  assert.match(html, /50%/);
  assert.match(html, /class="increase"/);

  assert.match(html, /Water/);
  assert.match(html, /800/);
  assert.match(html, /20%/);
  assert.match(html, /class="decrease"/);

  assert.match(html, /Gas/);
  assert.match(html, /12/);
  assert.match(html, /from 0 kg/);
  assert.doesNotMatch(html, /Infinity|NaN/);

  const partialData: ComparisonData = {
    periods: payload.periods as ComparisonData['periods'],
    items: [
      { utility: 'electricity', unit: 'kWh', currentTotal: null, previousTotal: 90, absoluteDifference: null, percentageChange: null, trend: null },
      { utility: 'water', unit: 'L', currentTotal: 300, previousTotal: null, absoluteDifference: null, percentageChange: null, trend: null },
    ],
  };
  const missingHtml = renderToStaticMarkup(<UtilityComparison result={{ data: partialData }} />);
  assert.match(missingHtml, /No current-month readings/);
  assert.match(missingHtml, /No previous-month data/);
  assert.match(missingHtml, /No comparison data/);

  assert.match(renderToStaticMarkup(<UtilityComparison result={{}} />), /Loading usage/);
  assert.match(renderToStaticMarkup(<UtilityComparison result={{ error: 'offline' }} />), /Comparison unavailable/);
});

test('smart alerts loads stored alerts and anomalies, renders severity indicators, unread count and empty state', async t => {
  const storedAlerts = {
    unreadCount: 2,
    data: [
      {
        _id: 'a1',
        title: 'Upcoming bill: Electricity',
        message: 'Electricity bill ($95) is due in 3 days.',
        category: 'UPCOMING_BILL',
        priority: 'MEDIUM',
        isRead: false,
        createdAt: '2026-03-14T09:15:00.000Z',
      },
      {
        _id: 'a2',
        title: 'Overdue bill: Water',
        message: 'Water bill is 9 days overdue.',
        category: 'OVERDUE_BILL',
        priority: 'HIGH',
        isRead: false,
        createdAt: '2026-03-15T11:30:00.000Z',
      },
    ],
  };
  const anomalyPayload = {
    data: {
      series: [{
        utility: 'gas',
        unit: 'kg',
        points: [{
          date: '2026-03-13',
          actualUsage: 14,
          expectedUsage: 7,
          percentageDeviation: 100,
          severity: 'low',
          reason: 'spike',
        }],
      }],
    },
  };
  const requests = t.mock.method(globalThis, 'fetch', async (url: string) =>
    url.includes('/api/alerts/history')
      ? Response.json({ data: [] })
      : url.includes('/api/alerts')
        ? Response.json(storedAlerts)
        : Response.json(anomalyPayload));

  const data = await loadAlerts(base, signal);
  assert.equal(requests.mock.callCount(), 3);
  assert.equal(data.unreadCount, 2);
  assert.equal(data.alerts.length, 3);

  const html = renderToStaticMarkup(<SmartAlerts result={{ data }} />);
  assert.match(html, /2 unread/);
  assert.match(html, /Upcoming bill: Electricity/);
  assert.match(html, /Overdue bill: Water/);
  assert.match(html, /Gas consumption spike/);
  assert.match(html, /14 kg recorded vs 7 kg expected/);
  assert.match(html, /sev-high/);
  assert.match(html, /sev-medium/);
  assert.match(html, /sev-low/);
  assert.match(html, /Mar 15, 2026/);

  const emptyData: AlertsData = { alerts: [], unreadCount: 0 };
  const emptyHtml = renderToStaticMarkup(<SmartAlerts result={{ data: emptyData }} />);
  assert.match(emptyHtml, /No active alerts right now/);
  assert.match(emptyHtml, /0 unread/);

  const noUnreadSupport: AlertsData = { alerts: [], unreadCount: null };
  assert.doesNotMatch(renderToStaticMarkup(<SmartAlerts result={{ data: noUnreadSupport }} />), /unread/);

  assert.match(renderToStaticMarkup(<SmartAlerts result={{}} />), /Loading usage/);
  assert.match(renderToStaticMarkup(<SmartAlerts result={{ error: 'offline' }} />), /Alerts unavailable/);
});

test('notification preferences persist per user and render toggles, save button and status', () => {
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
    assert.deepEqual(loadNotificationPreferences('Admin@BillWise.test'), defaultNotificationPreferences);
    const updated: NotificationPreferences = {
      upcomingBills: true,
      overdueBills: false,
      abnormalConsumption: true,
      monthlySummary: false,
    };
    saveNotificationPreferences(updated, ' Admin@BillWise.test ');
    assert.equal(
      store.has(notificationPreferencesKey('admin@billwise.test')),
      true,
    );
    assert.deepEqual(loadNotificationPreferences('admin@billwise.test'), updated);
    assert.deepEqual(loadNotificationPreferences('other@billwise.test'), defaultNotificationPreferences);

    const html = renderToStaticMarkup(
      <NotificationPreferencesPanel userKey="admin@billwise.test" defaultSaved />,
    );
    assert.match(html, /Upcoming bill reminders/);
    assert.match(html, /Overdue bill alerts/);
    assert.match(html, /Abnormal consumption alerts/);
    assert.match(html, /Monthly usage summaries/);
    assert.match(html, /Save Preferences/);
    assert.match(html, /Preferences saved/);
    assert.match(html, /aria-checked="false"/);
    assert.match(html, /aria-checked="true"/);

    const smartAlertsHtml = renderToStaticMarkup(
      <SmartAlerts result={{ data: { alerts: [], unreadCount: 0 } }} userKey="admin@billwise.test" />,
    );
    assert.match(smartAlertsHtml, /Notification preferences/);
    assert.match(smartAlertsHtml, /Save Preferences/);
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  }
});

test('electricity usage history fetches filtered records, sorts latest first, totals kWh and handles empty state', async t => {
  const payload: RecordsPage = {
    data: [
      {
        _id: 'e1', utility: 'electricity', periodStart: '2026-03-02', periodEnd: '2026-03-02',
        quantity: { $numberDecimal: '12.5' }, unit: 'kWh', notes: 'Older reading',
      },
      {
        _id: 'e2', utility: 'electricity', periodStart: '2026-03-10', periodEnd: '2026-03-10',
        quantity: 20.25, unit: 'kWh', notes: 'Latest reading',
      },
    ],
    pagination: { totalRecords: 2, totalPages: 1 },
  };
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  const data = await loadElectricityHistory(base, '2026-03-01', '2026-03-15', signal);

  assert.equal(
    requests.mock.calls[0].arguments[0],
    base + 'api/consumption?sort=newest&limit=100&page=1&utility=electricity&startDate=2026-03-01&endDate=2026-03-15',
  );
  assert.equal(requests.mock.calls[0].arguments[1]?.credentials, 'include');
  assert.equal(data.records[0]._id, 'e2');
  assert.equal(data.records[1]._id, 'e1');
  assert.equal(data.totalKWh, 32.75);

  const html = renderToStaticMarkup(
    <ElectricityHistory
      result={{ data }}
      startDate="2026-03-01"
      endDate="2026-03-15"
      onStartDate={() => {}}
      onEndDate={() => {}}
      onClear={() => {}}
    />,
  );
  assert.match(html, /Electricity usage history/);
  assert.match(html, /32\.75 kWh/);
  assert.match(html, /20\.25 kWh/);
  assert.match(html, /12\.5 kWh/);
  assert.ok(html.indexOf('Mar 10, 2026') < html.indexOf('Mar 2, 2026'));

  const emptyData: ElectricityHistoryData = {
    utility: 'electricity', unit: 'kWh', records: [], total: 0, totalKWh: 0, totalRecords: 0,
    startDate: '2026-03-01', endDate: '2026-03-05',
  };
  assert.match(
    renderToStaticMarkup(
      <ElectricityHistory
        result={{ data: emptyData }}
        startDate="2026-03-01"
        endDate="2026-03-05"
        onStartDate={() => {}}
        onEndDate={() => {}}
        onClear={() => {}}
      />,
    ),
    /No electricity consumption records for this period/,
  );

  assert.match(
    renderToStaticMarkup(
      <ElectricityHistory
        result={{ data: emptyData }}
        startDate="2026-03-10"
        endDate="2026-03-05"
        onStartDate={() => {}}
        onEndDate={() => {}}
        onClear={() => {}}
        invalidRange
      />,
    ),
    /Start date must not exceed end date/,
  );
});

test('water usage history converts kL and L to litres, sorts latest first, totals L and handles empty state', async t => {
  const payload: RecordsPage = {
    data: [
      {
        _id: 'w1', utility: 'water', periodStart: '2026-03-03', periodEnd: '2026-03-03',
        quantity: { $numberDecimal: '1.5' }, unit: 'kL', notes: 'Tank refill',
      },
      {
        _id: 'w2', utility: 'water', periodStart: '2026-03-12', periodEnd: '2026-03-12',
        quantity: 250, unit: 'L', notes: 'Garden meter',
      },
    ],
    pagination: { totalRecords: 2, totalPages: 1 },
  };
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  const data = await loadWaterHistory(base, '2026-03-01', '2026-03-15', signal);

  assert.equal(
    requests.mock.calls[0].arguments[0],
    base + 'api/consumption?sort=newest&limit=100&page=1&utility=water&startDate=2026-03-01&endDate=2026-03-15',
  );
  assert.equal(data.records[0]._id, 'w2');
  assert.equal(data.records[0].displayQuantity, 250);
  assert.equal(data.records[1]._id, 'w1');
  assert.equal(data.records[1].displayQuantity, 1500);
  assert.equal(data.total, 1750);

  const html = renderToStaticMarkup(
    <WaterHistory
      result={{ data }}
      startDate="2026-03-01"
      endDate="2026-03-15"
      onStartDate={() => {}}
      onEndDate={() => {}}
      onClear={() => {}}
    />,
  );
  assert.match(html, /Water usage history/);
  assert.match(html, /1,750 L/);
  assert.match(html, /1,500 L/);
  assert.match(html, /250 L/);
  assert.ok(html.indexOf('Mar 12, 2026') < html.indexOf('Mar 3, 2026'));

  const emptyWater: UtilityHistoryData = {
    utility: 'water', unit: 'L', records: [], total: 0, totalKWh: 0, totalRecords: 0,
    startDate: '2026-03-01', endDate: '2026-03-05',
  };
  assert.match(
    renderToStaticMarkup(
      <WaterHistory
        result={{ data: emptyWater }}
        startDate="2026-03-01"
        endDate="2026-03-05"
        onStartDate={() => {}}
        onEndDate={() => {}}
        onClear={() => {}}
      />,
    ),
    /No water consumption records for this period/,
  );
});

test('gas usage history preserves units, sorts latest first, totals per unit and handles empty state', async t => {
  const payload: RecordsPage = {
    data: [
      {
        _id: 'g1', utility: 'gas', periodStart: '2026-03-04', periodEnd: '2026-03-04',
        quantity: { $numberDecimal: '14.5' }, unit: 'm³', notes: 'Heating meter',
      },
      {
        _id: 'g2', utility: 'gas', periodStart: '2026-03-14', periodEnd: '2026-03-14',
        quantity: 6, unit: 'kg', notes: 'Cylinder refill',
      },
      {
        _id: 'g3', utility: 'gas', periodStart: '2026-03-09', periodEnd: '2026-03-09',
        quantity: 5.5, unit: 'm³', notes: 'Kitchen meter',
      },
    ],
    pagination: { totalRecords: 3, totalPages: 1 },
  };
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json(payload));
  const data = await loadGasHistory(base, '2026-03-01', '2026-03-15', signal);

  assert.equal(
    requests.mock.calls[0].arguments[0],
    base + 'api/consumption?sort=newest&limit=100&page=1&utility=gas&startDate=2026-03-01&endDate=2026-03-15',
  );
  assert.equal(data.records[0]._id, 'g2');
  assert.equal(data.records[0].displayUnit, 'kg');
  assert.deepEqual(data.totalsByUnit, [
    { unit: 'kg', total: 6 },
    { unit: 'm³', total: 20 },
  ]);

  const html = renderToStaticMarkup(
    <GasHistory
      result={{ data }}
      startDate="2026-03-01"
      endDate="2026-03-15"
      onStartDate={() => {}}
      onEndDate={() => {}}
      onClear={() => {}}
    />,
  );
  assert.match(html, /Gas usage history/);
  assert.match(html, /6 kg · 20 m³/);
  assert.match(html, /14\.5 m³/);
  assert.ok(html.indexOf('Mar 14, 2026') < html.indexOf('Mar 9, 2026'));

  const emptyGas: UtilityHistoryData = {
    utility: 'gas', unit: '', records: [], total: 0, totalKWh: 0, totalsByUnit: [], totalRecords: 0,
    startDate: '2026-03-01', endDate: '2026-03-05',
  };
  assert.match(
    renderToStaticMarkup(
      <GasHistory
        result={{ data: emptyGas }}
        startDate="2026-03-01"
        endDate="2026-03-05"
        onStartDate={() => {}}
        onEndDate={() => {}}
        onClear={() => {}}
      />,
    ),
    /No gas consumption records for this period/,
  );
});

test('csv consumption import validates rows, prevents duplicates, saves valid records and renders counts', async t => {
  const csv = [
    'Date,Utility Type,Consumption Value,Notes',
    '2026-03-01,electricity,12.5,"Meter, main"',
    '2026-03-01,electricity,12.5,Duplicate in file',
    '2026-03-02,water,350,Already in DB',
    '2026-02-30,gas,4,Bad date',
    '2026-03-03,internet,5,Unsupported utility',
    '2026-03-04,gas,-2,Negative value',
    '2026-03-05,water,,Missing value',
    '2026-03-06,gas,0,Zero reading',
  ].join('\n');

  const parsed = parseConsumptionCsv(csv);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.skipped, 1);
  assert.equal(parsed.failed, 4);

  const calls: Array<{ url: string; body: string }> = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    const body = String(init?.body ?? '');
    calls.push({ url, body });
    const payload = JSON.parse(body) as { utility: string; date: string };
    if (payload.utility === 'water' && payload.date === '2026-03-02') {
      return new Response(JSON.stringify({ message: 'Duplicate' }), { status: 409 });
    }
    return new Response(JSON.stringify({ data: { _id: '1' } }), { status: 201 });
  });

  const result: CsvImportResult = await importConsumptionCsv(base, 'usage.csv', csv, signal);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, base + 'api/consumption');
  assert.deepEqual(JSON.parse(calls[0].body), {
    utility: 'electricity', quantity: 12.5, date: '2026-03-01', notes: 'Meter, main',
  });
  assert.equal(result.imported, 2);
  assert.equal(result.skipped, 2);
  assert.equal(result.failed, 4);

  const html = renderToStaticMarkup(<CsvImportBanner result={result} onDismiss={() => {}} />);
  assert.match(html, /Import summary: usage\.csv/);
  assert.match(html, /2 imported/);
  assert.match(html, /2 skipped/);
  assert.match(html, /4 failed/);
});

test('csv consumption export respects filters, escapes cells, prevents formula injection and disables on empty data', async t => {
  assert.equal(escapeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(escapeCsvCell('+1+1'), "'+1+1");
  assert.equal(escapeCsvCell('-1+1'), "'-1+1");
  assert.equal(escapeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(escapeCsvCell('\t=1'), "'\t=1");
  assert.equal(escapeCsvCell('Main, meter'), '"Main, meter"');
  assert.equal(escapeCsvCell(12.5), '12.5');

  const csv = buildConsumptionCsv([
    {
      _id: '1', utility: 'electricity', periodStart: '2026-03-10', periodEnd: '2026-03-10',
      quantity: { $numberDecimal: '18.5' }, unit: 'kWh', notes: '=1+1, peak',
    },
    {
      _id: '2', utility: 'water', periodStart: '2026-03-09', periodEnd: '2026-03-09',
      quantity: 250, unit: 'L', notes: 'Garden',
    },
    {
      _id: '3', utility: 'gas', periodStart: '2026-03-08', periodEnd: '2026-03-08',
      quantity: 4.2, unit: 'm³', notes: '',
    },
  ]);
  assert.match(csv, /^Date,Utility Type,Consumption Value,Unit,Notes\r\n/);
  assert.match(csv, /2026-03-10,electricity,18\.5,kWh,"'=1\+1, peak"/);
  assert.match(csv, /2026-03-09,water,250,L,Garden/);
  assert.match(csv, /2026-03-08,gas,4\.2,m³,$/);

  assert.equal(
    consumptionExportFilename('water', new Date('2026-03-15T10:00:00Z')),
    'billwise-consumption-water-2026-03-15.csv',
  );

  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({
    data: [{
      _id: '1', utility: 'gas', periodStart: '2026-03-05', periodEnd: '2026-03-05',
      quantity: 6, unit: 'kg', notes: 'Refill',
    }],
    pagination: { totalRecords: 1, totalPages: 1 },
  }));
  const exported = await exportConsumptionCsv(base, 'gas', 'Refill', '2026-03-01', '2026-03-15', signal);
  assert.equal(
    requests.mock.calls[0].arguments[0],
    base + 'api/consumption?sort=newest&limit=100&page=1&utility=gas&search=Refill&startDate=2026-03-01&endDate=2026-03-15',
  );
  assert.equal(requests.mock.calls[0].arguments[1]?.credentials, 'include');
  assert.equal(exported.count, 1);
  assert.match(exported.filename, /^billwise-consumption-gas-\d{4}-\d{2}-\d{2}\.csv$/);

  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Storage }).localStorage = {
    length: 0, clear: () => {}, getItem: () => null, key: () => null, removeItem: () => {}, setItem: () => {},
  };
  try {
    const dashboardHtml = renderToStaticMarkup(<AnalyticsDashboard apiBase={base} search="" />);
    assert.match(dashboardHtml, /<button type="button" disabled="">.*Export CSV<\/button>/);
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  }
});

test('peak usage detection finds peaks, handles zero average, highlights peak records and empty states', async t => {
  const payload = {
    startDate: '2026-03-01',
    endDate: '2026-03-03',
    series: [
      {
        utility: 'electricity', unit: 'kWh',
        points: [
          { date: '2026-03-01', total: 10 },
          { date: '2026-03-02', total: 22 },
          { date: '2026-03-03', total: 10 },
        ],
        highestDay: { date: '2026-03-02', total: 22 },
      },
      {
        utility: 'water', unit: 'L',
        points: [
          { date: '2026-03-01', total: 0 },
          { date: '2026-03-02', total: 0 },
        ],
        highestDay: { date: '2026-03-01', total: 0 },
      },
    ],
  };
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: payload }));
  const data = await loadPeakUsage(base, '2026-03-01', '2026-03-03', signal);
  assert.equal(
    requests.mock.calls[0].arguments[0],
    base + 'api/consumption/analytics/daily?startDate=2026-03-01&endDate=2026-03-03',
  );
  assert.equal(requests.mock.calls[0].arguments[1]?.credentials, 'include');
  assert.equal(data.items.length, 2);
  assert.equal(data.items[0].peakTotal, 22);
  assert.equal(data.items[0].averageDaily, 14);
  assert.equal(data.items[0].difference, 8);
  assert.equal(data.items[0].percentageAboveAverage, 57.14);
  assert.equal(data.items[1].averageDaily, 0);
  assert.equal(data.items[1].difference, 0);
  assert.equal(data.items[1].percentageAboveAverage, null);

  const html = renderToStaticMarkup(
    <PeakUsage
      result={{ data }}
      startDate="2026-03-01"
      endDate="2026-03-03"
      onStartDate={() => {}}
      onEndDate={() => {}}
      onClear={() => {}}
    />,
  );
  assert.match(html, /Peak usage detection/);
  assert.match(html, /22.*kWh/);
  assert.match(html, /Mar 2, 2026/);
  assert.match(html, /\+8 kWh \(\+57\.14%\)/);
  assert.match(html, /0 L/);
  assert.match(html, /above 0 avg/);
  assert.match(html, /No daily readings in range/);
  assert.doesNotMatch(html, /Infinity|NaN/);

  const recordsHtml = renderToStaticMarkup(
    <Records
      result={{
        data: {
          data: [
            { _id: '1', utility: 'electricity', periodStart: '2026-03-02', periodEnd: '2026-03-02', quantity: 22, unit: 'kWh' },
            { _id: '2', utility: 'electricity', periodStart: '2026-03-01', periodEnd: '2026-03-01', quantity: 10, unit: 'kWh' },
          ],
          pagination: { totalRecords: 2, totalPages: 1 },
        },
      }}
      page={1}
      onPage={() => {}}
      peakDates={{ electricity: ['2026-03-02'] }}
    />,
  );
  assert.match(recordsHtml, /class="is-peak"/);
  assert.match(recordsHtml, /Peak<\/span>/);

  const emptyPeak: PeakUsageData = { startDate: '2026-03-01', endDate: '2026-03-03', items: [] };
  assert.match(
    renderToStaticMarkup(
      <PeakUsage
        result={{ data: emptyPeak }}
        startDate="2026-03-01"
        endDate="2026-03-03"
        onStartDate={() => {}}
        onEndDate={() => {}}
        onClear={() => {}}
      />,
    ),
    /No daily readings in range/,
  );
});

test('usage efficiency indicators render improved, stable, increased, zero-baseline and missing states', () => {
  const data: ComparisonData = {
    periods: [
      { period: 'current', startDate: '2026-03-01', endDate: '2026-03-15', days: 15 },
      { period: 'baseline', startDate: '2026-02-01', endDate: '2026-02-15', days: 15 },
    ],
    items: [
      {
        utility: 'electricity', unit: 'kWh',
        currentTotal: 80, previousTotal: 100, absoluteDifference: 20, percentageChange: -20, trend: 'decrease',
      },
      {
        utility: 'water', unit: 'L',
        currentTotal: 500, previousTotal: 500, absoluteDifference: 0, percentageChange: 0, trend: 'unchanged',
      },
      {
        utility: 'gas', unit: 'kg',
        currentTotal: 15, previousTotal: 0, absoluteDifference: 15, percentageChange: null, trend: 'increase',
      },
    ],
  };

  assert.equal(getEfficiencyState(data.items[0]).status, 'improved');
  assert.equal(getEfficiencyState(data.items[1]).status, 'stable');
  assert.equal(getEfficiencyState(data.items[2]).status, 'increased');
  assert.equal(getEfficiencyState({
    utility: 'gas', unit: 'm³', currentTotal: 0, previousTotal: 0,
    absoluteDifference: 0, percentageChange: null, trend: 'unchanged',
  }).status, 'stable');

  const html = renderToStaticMarkup(<UsageEfficiency result={{ data }} />);
  assert.match(html, /Usage efficiency indicators/);
  assert.match(html, /eff-improved/);
  assert.match(html, /Improved/);
  assert.match(html, /20% lower usage/);
  assert.match(html, /eff-stable/);
  assert.match(html, /Stable/);
  assert.match(html, /eff-increased/);
  assert.match(html, /Increased/);
  assert.match(html, /\+15 kg from 0 kg/);
  assert.doesNotMatch(html, /Infinity|NaN/);

  const missingData: ComparisonData = {
    periods: data.periods,
    items: [
      {
        utility: 'electricity', unit: 'kWh', currentTotal: null, previousTotal: 100,
        absoluteDifference: null, percentageChange: null, trend: null,
      },
    ],
  };
  const missingHtml = renderToStaticMarkup(<UsageEfficiency result={{ data: missingData }} />);
  assert.match(missingHtml, /No current-month readings/);
  assert.match(missingHtml, /No comparison data/);
  assert.match(renderToStaticMarkup(<UsageEfficiency result={{}} />), /Loading usage/);
  assert.match(renderToStaticMarkup(<UsageEfficiency result={{ error: 'offline' }} />), /Efficiency indicators unavailable/);
});

test('consumption goal tracking validates positive goals, persists per user and renders progress status', () => {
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
    const saved = saveConsumptionGoals({ electricity: 200, water: -5, gas: 0 }, 'User@BillWise.test');
    assert.deepEqual(saved, { electricity: 200 });
    assert.equal(store.has(consumptionGoalsKey('user@billwise.test')), true);
    assert.deepEqual(loadConsumptionGoals('user@billwise.test'), { electricity: 200 });
    assert.deepEqual(loadConsumptionGoals('other@billwise.test'), {});

    assert.equal(getGoalProgress(100, 200).status, 'within');
    assert.equal(getGoalProgress(170, 200).status, 'near');
    assert.equal(getGoalProgress(240, 200).status, 'exceeded');
    assert.equal(getGoalProgress(100, 0).status, null);

    const summaries = {
      electricity: { data: [{ unit: 'kWh', total: 100, average: 5, percentageChange: 0, trend: 'unchanged' as const }] },
      water: { data: [{ unit: 'L', total: 900, average: 30, percentageChange: 0, trend: 'unchanged' as const }] },
      gas: { data: [{ unit: 'kg', total: 24, average: 2, percentageChange: 10, trend: 'increase' as const }] },
    };
    const goals: ConsumptionGoalsMap = { electricity: 200, water: 1000, gas: 20 };
    const html = renderToStaticMarkup(
      <ConsumptionGoals summaries={summaries} userKey="user@billwise.test" initialGoals={goals} />,
    );
    assert.match(html, /local-only persistence/);
    assert.match(html, /Within Limit/);
    assert.match(html, /Near Limit/);
    assert.match(html, /Exceeded/);
    assert.match(html, /role="progressbar"/);
    assert.match(html, /width:50%/);
    assert.match(html, /width:90%/);
    assert.match(html, /width:100%/);

    const editHtml = renderToStaticMarkup(
      <ConsumptionGoals summaries={summaries} userKey="user@billwise.test" initialGoals={goals} defaultEditing="electricity" />,
    );
    assert.match(editHtml, /Monthly limit \(kWh\)/);
    assert.match(editHtml, /Save/);
    assert.match(editHtml, /Cancel/);
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  }
});

test('anomaly history filters by utility, sorts latest first and handles empty/loading/error states', async t => {
  const payload = {
    startDate: '2026-02-15',
    endDate: '2026-03-15',
    series: [
      {
        utility: 'electricity', unit: 'kWh',
        points: [
          { date: '2026-03-02', actualUsage: 30, expectedUsage: 15, percentageDeviation: 100, severity: 'high', reason: 'spike' },
          { date: '2026-03-12', actualUsage: 5, expectedUsage: null, percentageDeviation: 50, severity: 'medium', reason: 'drop' },
        ],
      },
      {
        utility: 'water', unit: 'L',
        points: [
          { date: '2026-03-08', actualUsage: 900, expectedUsage: 500, percentageDeviation: 80, severity: 'low', reason: 'spike' },
        ],
      },
    ],
  };
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: payload }));

  const all = await loadAnomalyHistory(base, 'all', signal);
  assert.equal(requests.mock.calls[0].arguments[0], base + 'api/consumption/analytics/anomalies');
  assert.equal(requests.mock.calls[0].arguments[1]?.credentials, 'include');
  assert.equal(all.records.length, 3);
  assert.deepEqual(all.records.map(r => r.date), ['2026-03-12', '2026-03-08', '2026-03-02']);

  await loadAnomalyHistory(base, 'gas', signal);
  assert.equal(requests.mock.calls[1].arguments[0], base + 'api/consumption/analytics/anomalies?utility=gas');

  const html = renderToStaticMarkup(<AnomalyHistory result={{ data: all }} filter="all" onFilter={() => {}} />);
  assert.match(html, /Anomaly history/);
  assert.match(html, /All utilities/);
  assert.match(html, /Electricity/);
  assert.match(html, /Water/);
  assert.match(html, /Gas/);
  assert.match(html, /30 kWh \/ 15 kWh/);
  assert.match(html, /5 kWh \/ —/);
  assert.match(html, /100% \(spike\)/);
  assert.match(html, /sev-high/);
  assert.match(html, /sev-medium/);
  assert.match(html, /sev-low/);
  assert.ok(html.indexOf('Mar 12, 2026') < html.indexOf('Mar 8, 2026'));

  const empty: AnomalyHistoryData = { startDate: '2026-02-15', endDate: '2026-03-15', records: [] };
  assert.match(
    renderToStaticMarkup(<AnomalyHistory result={{ data: empty }} filter="gas" onFilter={() => {}} />),
    /No consumption anomalies detected/,
  );
  assert.match(
    renderToStaticMarkup(<AnomalyHistory result={{}} filter="all" onFilter={() => {}} />),
    /Loading usage/,
  );
  assert.match(
    renderToStaticMarkup(<AnomalyHistory result={{ error: 'offline' }} filter="all" onFilter={() => {}} />),
    /Anomaly history unavailable/,
  );
});

test('advanced alert priority UI renders badges, summary cards, critical callout, modal, history and API actions', async t => {
  for (const level of ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const) {
    const badgeHtml = renderToStaticMarkup(<AlertPriorityBadge priority={level} />);
    assert.match(badgeHtml, new RegExp(`sev-${level.toLowerCase()}`));
    assert.match(badgeHtml, new RegExp(`data-priority="${level}"`));
  }

  const sampleAlert: SmartAlert = {
    id: 'alert-1',
    title: 'Critical overdue water bill',
    description: 'Bill is 18 days overdue.',
    category: 'OVERDUE_BILL',
    severity: 'CRITICAL',
    timestamp: '2026-03-15T10:00:00.000Z',
    isRead: false,
    canUpdatePriority: true,
  };

  const smartData: AlertsData = {
    alerts: [
      sampleAlert,
      {
        id: 'alert-2',
        title: 'Low reminder',
        description: 'Due in 7 days.',
        category: 'UPCOMING_BILL',
        severity: 'LOW',
        timestamp: '2026-03-14T10:00:00.000Z',
        isRead: true,
        canUpdatePriority: true,
      },
    ],
    unreadCount: 1,
    summary: { total: 2, unread: 1, byPriority: { LOW: 1, MEDIUM: 0, HIGH: 0, CRITICAL: 1 } },
    history: [{
      alertId: 'alert-1',
      title: 'Critical overdue water bill',
      fromPriority: 'HIGH',
      toPriority: 'CRITICAL',
      reason: 'Escalated after 7 days unread.',
      source: 'ESCALATION',
      changedAt: '2026-03-15T10:00:00.000Z',
    }],
  };

  const smartHtml = renderToStaticMarkup(
    <SmartAlerts result={{ data: smartData }} defaultPriorityFilter="ALL" defaultSortMode="priority-desc" onRefresh={() => {}} />,
  );
  assert.match(smartHtml, /Alert priority summary/);
  assert.match(smartHtml, /1 critical alert requires immediate attention/);
  assert.match(smartHtml, /Filter alerts by priority/);
  assert.match(smartHtml, /Sort alerts by priority/);
  assert.match(smartHtml, /Check escalations/);
  assert.match(smartHtml, /Update priority/);
  assert.match(smartHtml, /Priority &amp; escalation history/);
  assert.match(smartHtml, /Escalated after 7 days unread\./);

  const filteredEmptyHtml = renderToStaticMarkup(
    <SmartAlerts result={{ data: smartData }} defaultPriorityFilter="MEDIUM" />,
  );
  assert.match(filteredEmptyHtml, /No medium priority alerts/);

  const modalHtml = renderToStaticMarkup(
    <AlertPriorityModal alert={sampleAlert} onClose={() => {}} onSubmit={() => {}} />,
  );
  assert.match(modalHtml, /Update alert priority/);
  assert.match(modalHtml, /Save priority/);

  const emptyHistoryHtml = renderToStaticMarkup(<AlertEscalationHistory events={[]} />);
  assert.match(emptyHistoryHtml, /No priority changes or escalations recorded yet\./);

  const requests = t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url.includes('/priority') && init?.method === 'PATCH') {
      return Response.json({ success: true, changed: true, data: { priority: 'HIGH' } });
    }
    if (url.includes('/escalate') && init?.method === 'POST') {
      return Response.json({ success: true, data: { checked: 2, escalated: 1, skipped: 1 } });
    }
    return Response.json({ data: [] });
  });

  await loadAlerts(base, signal, { priority: 'CRITICAL', sort: 'priority-desc' });
  assert.match(
    String(requests.mock.calls[0].arguments[0]),
    /\/api\/alerts\?priority=CRITICAL&sortBy=priority&sortOrder=desc/,
  );

  const updated = await updateAlertPriority(base, 'alert-1', 'HIGH', 'Reviewed', signal);
  assert.equal(updated.changed, true);
  assert.equal(updated.priority, 'HIGH');

  const escalated = await escalateAlerts(base, signal);
  assert.equal(escalated.escalated, 1);
});
