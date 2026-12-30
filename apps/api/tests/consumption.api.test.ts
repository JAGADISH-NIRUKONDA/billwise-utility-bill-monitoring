import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import router from '../src/routes/consumption.routes.js';
import { Consumption } from '../src/models/consumption.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

test('/api/consumption', async t => {
  const app = express();
  const id = new Types.ObjectId().toString();
  let signedIn = false;
  app.use(express.json(), (req, _res, next) => {
    if (signedIn) Object.assign(req, { user: { id } });
    next();
  });
  app.use('/api/consumption', router);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const post = (body: object) => fetch(`http://127.0.0.1:${address.port}/api/consumption`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  // Exercise real Mongoose validation and timestamps, replacing only the database write.
  const insert = t.mock.method(Consumption.collection, 'insertOne', async (doc: { _id: Types.ObjectId }) => ({
    acknowledged: true, insertedId: doc._id,
  }));
  const input = { utility: 'electricity', quantity: 0, userId: new Types.ObjectId().toString() };
  const get = (query = '') => fetch(`http://127.0.0.1:${address.port}/api/consumption?${query}`);
  await t.test('GET requires authentication', async () => {
    assert.equal((await get('userId=' + input.userId)).status, 401);
  });
  await t.test('body cannot supply authentication', async () => {
    assert.equal((await post(input)).status, 401);
  });
  const recordId = new Types.ObjectId();
  const patch = (body: object, key = recordId.toString()) =>
    fetch(`http://127.0.0.1:${address.port}/api/consumption/${key}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  await t.test('PATCH requires authentication', async () => {
    assert.equal((await patch({ quantity: 1 })).status, 401);
  });
  const remove = (body: object, key = recordId.toString()) =>
    fetch(`http://127.0.0.1:${address.port}/api/consumption/${key}`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  await t.test('DELETE requires authentication even with a supplied owner ID', async () => {
    assert.equal((await remove({ confirm: true, userId: id })).status, 401);
  });
  const summary = () => fetch(`http://127.0.0.1:${address.port}/api/consumption/electricity/summary?userId=${input.userId}`);
  await t.test('electricity summary requires authentication', async () => {
    assert.equal((await summary()).status, 401);
  });
  const water = () => fetch(`http://127.0.0.1:${address.port}/api/consumption/water/summary?userId=${input.userId}`);
  await t.test('water summary rejects an unauthenticated owner override', async () => {
    assert.equal((await water()).status, 401);
  });
  const gas = () => fetch(`http://127.0.0.1:${address.port}/api/consumption/gas/summary?userId=${input.userId}`);
  await t.test('gas summary requires authentication even with a supplied user ID', async () => {
    assert.equal((await gas()).status, 401);
  });
  const daily = (query = '') =>
    fetch(`http://127.0.0.1:${address.port}/api/consumption/analytics/daily?${query}`);
  await t.test('daily analytics requires authentication', async () => {
    assert.equal((await daily('userId=' + input.userId)).status, 401);
  });
  const weekly = (query = '') =>
    fetch(`http://127.0.0.1:${address.port}/api/consumption/analytics/weekly?${query}`);
  await t.test('weekly analytics requires authentication', async () => {
    assert.equal((await weekly('userId=' + input.userId)).status, 401);
  });
  const monthly = (query = '') =>
    fetch(`http://127.0.0.1:${address.port}/api/consumption/analytics/monthly?${query}`);
  await t.test('monthly analytics requires authentication', async () => {
    assert.equal((await monthly('userId=' + input.userId)).status, 401);
  });
  const yearly = (query = '') =>
    fetch(`http://127.0.0.1:${address.port}/api/consumption/analytics/yearly?${query}`);
  await t.test('yearly analytics requires authentication', async () => {
    assert.equal((await yearly('userId=' + input.userId)).status, 401);
  });
  const compare = (query = '') =>
    fetch(`http://127.0.0.1:${address.port}/api/consumption/analytics/compare?${query}`);
  await t.test('comparison requires authentication', async () => {
    assert.equal((await compare('userId=' + input.userId)).status, 401);
  });
  const trends = (query = '') =>
    fetch(`http://127.0.0.1:${address.port}/api/consumption/analytics/trends?${query}`);
  await t.test('trends require authentication even with a supplied user ID', async () => {
    assert.equal((await trends('userId=' + input.userId)).status, 401);
  });
  const anomalies = (query = '') =>
    fetch(`http://127.0.0.1:${address.port}/api/consumption/analytics/anomalies?${query}`);
  await t.test('anomalies require authentication', async () => {
    assert.equal((await anomalies('userId=' + input.userId)).status, 401);
  });
  const forecast = (query = '') =>
    fetch(`http://127.0.0.1:${address.port}/api/consumption/analytics/forecast?${query}`);
  await t.test('forecast requires authentication even with a supplied user ID', async () => {
    assert.equal((await forecast('userId=' + input.userId)).status, 401);
  });
  signedIn = true;
  await t.test('trends reject invalid dates, reversed ranges and unsupported utilities', async () => {
    for (const query of ['startDate=2025-02-29', 'startDate=2024-02-01&endDate=2024-01-01', 'utility=internet']) {
      assert.equal((await trends(query)).status, 400);
    }
  });
  const trendReading = (offset: number, value: number, unit = 'kg', owner = id) => {
    const date = new Date(Date.UTC(2024, 0, 1 + offset));
    return { user: new Types.ObjectId(owner), utility: 'gas', unit, periodStart: date, periodEnd: date,
      quantity: Types.Decimal128.fromString(String(value)) };
  };
  await t.test('forecast validates utility filters', async () => {
    assert.equal((await forecast('utility=internet')).status, 400);
    assert.equal((await forecast('utility=gas&utility=water')).status, 400);
  });
  await t.test('forecast isolates owners and uses 28 days for weekdays and 30 for comparison', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-01-31T15:00:00Z') });
    const rows = Array.from({ length: 30 }, (_, i) =>
      trendReading(i, i < 2 ? 30 : i % 7 === 3 ? 14 : 10));
    rows.push(trendReading(29, 900, 'kg', input.userId));
    const find = t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
      toArray: async () => rows.filter(row => !filter.user || row.user.equals(filter.user)),
    }));
    const response = await forecast('utility=gas&userId=' + input.userId);
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'gas',
      periodStart: { $gte: new Date('2024-01-01'), $lt: new Date('2024-01-31') },
    });
    const { series } = (await response.json()).data;
    const { recordedDays, sevenDay, thirtyDay } = series[0];
    assert.equal(recordedDays, 28);
    assert.deepEqual(sevenDay.points, thirtyDay.points.slice(0, 7));
    assert.deepEqual(sevenDay.points[0], { date: '2024-02-01', predictedUsage: 14 });
    assert.deepEqual(sevenDay.points[1], { date: '2024-02-02', predictedUsage: 10 });
    assert.equal(sevenDay.total, 74);
    assert.equal(sevenDay.previousTotal, 74);
    assert.equal(sevenDay.trend, 'unchanged');
    assert.equal(thirtyDay.points.length, 30);
    assert.equal(thirtyDay.points[29].date, '2024-03-01');
    assert.equal(thirtyDay.total, 320);
    assert.equal(thirtyDay.previousTotal, 356);
    assert.equal(thirtyDay.percentageChange, -10.11);
    assert.equal(thirtyDay.trend, 'decreased');
  });
  await t.test('forecast uses sparse daily averages, excludes bills and requires seven days per unit', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-01-31T12:00:00Z') });
    const rows = Array.from({ length: 7 }, (_, i) => trendReading(i * 8 % 28 + 2, i * 2));
    rows.push(...Array.from({ length: 6 }, (_, i) => trendReading(i + 20, 10, 'm³')));
    rows.push({ ...trendReading(26, 100, 'm³'), periodEnd: new Date('2024-01-29') });
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const { series } = (await (await forecast()).json()).data;
    assert.equal(series.length, 2);
    const kg = series.find((item: { unit: string }) => item.unit === 'kg');
    const volume = series.find((item: { unit: string }) => item.unit === 'm³');
    assert.equal(kg.recordedDays, 7);
    assert.equal(kg.sevenDay.total, 42);
    assert.equal(kg.thirtyDay.total, 180);
    assert.equal(kg.sevenDay.previousTotal, null);
    assert.equal(kg.sevenDay.trend, null);
    assert.equal(volume.recordedDays, 6);
    assert.equal(volume.sevenDay, null);
    assert.equal(volume.thirtyDay, null);
    rows.length = 0;
    assert.deepEqual((await (await forecast()).json()).data.series, []);
  });
  await t.test('forecast retains zero readings without dividing by a zero baseline', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-01-31T12:00:00Z') });
    const rows = Array.from({ length: 28 }, (_, i) => trendReading(i + 2, i < 21 ? 8 : 0));
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const { sevenDay, thirtyDay } = (await (await forecast()).json()).data.series[0];
    assert.equal(sevenDay.total, 42);
    assert.equal(sevenDay.previousTotal, 0);
    assert.equal(sevenDay.percentageChange, null);
    assert.equal(sevenDay.trend, 'increased');
    assert.equal(thirtyDay.previousTotal, null);
  });
  const anomalyRange = 'startDate=2024-01-08&endDate=2024-01-08';
  await t.test('anomalies validate severity, utility and dates', async () => {
    for (const query of ['severity=urgent', 'severity=low&severity=high', 'utility=internet',
      'startDate=2024-01-09&endDate=2024-01-08', 'endDate=2024-02-30']) {
      assert.equal((await anomalies(query)).status, 400);
    }
  });
  await t.test('anomalies use only the owner’s previous seven days and filter severity', async t => {
    const rows = Array.from({ length: 7 }, (_, i) => trendReading(i, i + 1));
    rows.push(trendReading(7, 6), trendReading(0, 900, 'kg', input.userId), trendReading(7, 80, 'kg', input.userId));
    const find = t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
      toArray: async () => rows.filter(row => !filter.user || row.user.equals(filter.user)),
    }));
    const response = await anomalies(anomalyRange + '&utility=gas&severity=medium&userId=' + input.userId);
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'gas',
      periodStart: { $gte: new Date('2024-01-01'), $lt: new Date('2024-01-09') },
    });
    assert.deepEqual((await response.json()).data.series, [{ utility: 'gas', unit: 'kg', points: [{
      date: '2024-01-08', actualUsage: 6, expectedUsage: 4, percentageDeviation: 50, severity: 'medium', reason: 'spike',
    }] }]);
    assert.deepEqual((await (await anomalies(anomalyRange + '&severity=high')).json()).data.series, []);
  });
  await t.test('anomalies apply inclusive configurable thresholds to spikes and drops', async t => {
    const rows = Array.from({ length: 8 }, (_, i) => trendReading(i, 100));
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    for (const [actual, severity] of [[119.999, undefined], [120, 'low'], [60.001, 'low'],
      [60, 'medium'], [169.999, 'medium'], [170, 'high'], [0, 'high']] as const) {
      rows[7] = trendReading(7, actual);
      const point = (await (await anomalies(anomalyRange)).json()).data.series[0]?.points[0];
      assert.equal(point?.severity, severity, String(actual));
      if (severity) assert.equal(point.reason, actual > 100 ? 'spike' : 'drop');
    }
    const original = process.env.CONSUMPTION_ANOMALY_LOW;
    t.after(() => {
      if (original === undefined) delete process.env.CONSUMPTION_ANOMALY_LOW;
      else process.env.CONSUMPTION_ANOMALY_LOW = original;
    });
    process.env.CONSUMPTION_ANOMALY_LOW = '10';
    rows[7] = trendReading(7, 110);
    assert.equal((await (await anomalies(anomalyRange)).json()).data.series[0].points[0].severity, 'low');
  });
  await t.test('anomalies skip gaps, multi-day bills, zero baselines and missing readings across units', async t => {
    const rows = Array.from({ length: 7 }, (_, i) => trendReading(i, 0, 'm³'));
    rows.push(trendReading(7, 100, 'm³'), trendReading(7, 50),
      { ...trendReading(0, 7), periodEnd: new Date('2024-01-07') });
    for (const i of [0, 1, 2, 4, 5, 6]) rows.push(trendReading(i, 10));
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    assert.deepEqual((await (await anomalies(anomalyRange)).json()).data.series, []);
    rows.push(trendReading(3, 0));
    const { series } = (await (await anomalies(anomalyRange)).json()).data;
    assert.equal(series.length, 1);
    assert.equal(series[0].unit, 'kg');
    assert.equal(series[0].points[0].severity, 'high');
    assert.deepEqual((await (await anomalies('startDate=2024-01-09&endDate=2024-01-09')).json()).data.series, []);
  });
  await t.test('trends isolate owners and compare consecutive complete windows across leap day', async t => {
    const rows = Array.from({ length: 61 }, (_, i) => trendReading(i, i < 30 ? 2 : i === 60 ? 11 : 4));
    rows.push(trendReading(59, 100, 'kg', input.userId));
    const find = t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
      toArray: async () => rows.filter(row => !filter.user || row.user.equals(filter.user)),
    }));
    const response = await trends('utility=gas&startDate=2024-02-29&endDate=2024-03-01&userId=' + input.userId);
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'gas',
      periodStart: { $gte: new Date('2024-01-01'), $lt: new Date('2024-03-02') },
    });
    const { series } = (await response.json()).data;
    const { points } = series[0];
    assert.equal(points.length, 2);
    assert.deepEqual(points[0], {
      date: '2024-02-29',
      sevenDay: { movingAverage: 4, percentageChange: 0, trend: 'stable' },
      thirtyDay: { movingAverage: 4, percentageChange: 100, trend: 'increasing' },
    });
    assert.equal(points[1].date, '2024-03-01');
    assert.deepEqual(points[1].sevenDay, { movingAverage: 5, percentageChange: 25, trend: 'increasing' });
    assert.equal(points[1].thirtyDay.percentageChange, 104.84);
  });
  await t.test('trends distinguish missing readings from zero and separate gas units', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-01-15T12:00:00Z') });
    const rows = Array.from({ length: 14 }, (_, i) => trendReading(i, i < 7 ? 0 : 2));
    rows.push(...Array.from({ length: 14 }, (_, i) => trendReading(i, i < 7 ? 2 : 0, 'm³')));
    rows.push({ ...trendReading(13, 42), periodEnd: new Date('2024-01-15') });
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const { series, startDate, endDate } = (await (await trends()).json()).data;
    assert.equal(startDate, '2023-12-17');
    assert.equal(endDate, '2024-01-15');
    assert.equal(series.length, 2);
    const points = (unit: string) => series.find((s: { unit: string }) => s.unit === unit).points;
    assert.equal(points('kg').length, 30);
    assert.deepEqual(points('kg')[28].sevenDay, { movingAverage: 2, percentageChange: null, trend: 'increasing' });
    assert.deepEqual(points('m³')[28].sevenDay, { movingAverage: 0, percentageChange: -100, trend: 'decreasing' });
    const missing = { movingAverage: null, percentageChange: null, trend: null };
    assert.deepEqual(points('kg')[28].thirtyDay, missing);
    assert.deepEqual(points('kg')[29].sevenDay, missing);
    const firstWeek = points('kg').find((point: { date: string }) => point.date === '2024-01-07');
    assert.deepEqual(firstWeek.sevenDay, { movingAverage: 0, percentageChange: null, trend: null });
  });
  const ranges = 'startDate=2025-03-01&endDate=2025-03-04&baselineStartDate=2025-01-01&baselineEndDate=2025-01-02';
  await t.test('comparison rejects invalid, partial, repeated and reversed filters', async () => {
    for (const query of ['utility=internet', 'startDate=2025-01-01', ranges + '&endDate=2025-03-05',
      ranges.replace('03-01', '02-29'), ranges.replace('03-01', '03-05'), ranges.replace('01-02', '12-32'),
      ranges.replace('01-01', '01-03')]) {
      assert.equal((await compare(query)).status, 400, query);
    }
  });
  await t.test('comparison defaults to equivalent UTC periods and scopes both to the owner', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-03-15T12:00:00Z') });
    const rows = [readingForComparison('2024-02-01', 4), readingForComparison('2024-03-01', 3),
      { ...readingForComparison('2024-03-02', 100), user: new Types.ObjectId(input.userId) }];
    const find = t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
      toArray: async () => rows.filter(row => !filter.user || row.user.equals(filter.user)),
    }));
    const response = await compare('utility=gas&userId=' + input.userId);
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'gas',
      $or: [
        { periodStart: { $gte: new Date('2024-03-01') }, periodEnd: { $lt: new Date('2024-03-16') } },
        { periodStart: { $gte: new Date('2024-02-01') }, periodEnd: { $lt: new Date('2024-02-16') } },
      ],
    });
    const { series } = (await response.json()).data;
    assert.equal(series[0].absoluteDifference, 1);
    assert.equal(series[0].percentageChange, -25);
    assert.equal(series[0].trend, 'decreased');
  });
  function readingForComparison(date: string, quantity: number, unit = 'kg', end = date) {
    return { user: new Types.ObjectId(id), utility: unit === 'L' || unit === 'kL' ? 'water' : 'gas',
      unit, periodStart: new Date(date), periodEnd: new Date(end), quantity: Types.Decimal128.fromString(String(quantity)) };
  }
  await t.test('comparison separates totals from daily changes and keeps units and missing values distinct', async t => {
    const rows = [
      readingForComparison('2025-01-01', 1, 'kL', '2025-01-02'),
      readingForComparison('2025-03-01', 1500, 'L', '2025-03-04'),
      readingForComparison('2025-03-02', 500, 'L'),
      readingForComparison('2025-01-01', 0), readingForComparison('2025-03-01', 2),
      readingForComparison('2025-01-01', 5, 'm³'),
    ];
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const { periods, series } = (await (await compare(ranges)).json()).data;
    assert.equal(periods[0].days, 4);
    assert.equal(periods[1].days, 2);
    assert.equal(series.length, 3);
    const byUnit = (unit: string) => series.find((item: { unit: string }) => item.unit === unit);
    assert.deepEqual(byUnit('L'), {
      utility: 'water', unit: 'L', points: [
        { period: 'current', total: 1500, coveredDays: 4, averageDaily: 375 },
        { period: 'baseline', total: 1000, coveredDays: 2, averageDaily: 500 },
      ],
      absoluteDifference: 500, percentageChange: 50, trend: 'increased',
      dailyComparison: { absoluteDifference: 125, percentageChange: -25, trend: 'decreased' },
    });
    assert.equal(byUnit('kg').percentageChange, null);
    assert.equal(byUnit('kg').trend, 'increased');
    assert.equal(byUnit('m³').points[0].total, null);
    assert.equal(byUnit('m³').trend, null);
    rows.splice(0, rows.length, readingForComparison('2025-03-01', 5), readingForComparison('2025-01-01', 5));
    assert.equal((await (await compare(ranges)).json()).data.series[0].trend, 'unchanged');
    rows.length = 0;
    assert.deepEqual((await (await compare(ranges)).json()).data.series, []);
  });
  await t.test('yearly analytics validates year ranges and utility', async () => {
    for (const query of ['startYear=20', 'endYear=2023.5', 'startYear=2024&endYear=2023',
      'endYear=2020&endYear=2021', 'utility=internet']) {
      assert.equal((await yearly(query)).status, 400);
    }
  });
  await t.test('monthly analytics validates year and utility', async () => {
    for (const query of ['year=24', 'year=2024.5', 'year=2020&year=2021', 'utility=internet']) {
      assert.equal((await monthly(query)).status, 400);
    }
  });
  const readingForMonth = (start: string, value: number, end = start, unit = 'kg', owner = id) => ({
    user: new Types.ObjectId(owner), utility: 'gas', unit, quantity: Types.Decimal128.fromString(String(value)),
    periodStart: new Date(start), periodEnd: new Date(end),
  });
  await t.test('yearly analytics isolates owners, aligns leap years and ranks only complete months', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-03-15T12:00:00Z') });
    const rows = [
      readingForMonth('2023-01-01', 10, '2023-01-31'),
      readingForMonth('2023-02-01', 20, '2023-02-28'),
      readingForMonth('2023-03-15', 10), readingForMonth('2023-05-01', 80),
      readingForMonth('2024-01-01', 20, '2024-01-31'),
      readingForMonth('2024-02-01', 10, '2024-02-29'),
      readingForMonth('2024-03-15', 30),
      readingForMonth('2024-03-14', 999, '2024-03-14', 'kg', input.userId),
      readingForMonth('2024-03-01', 0, '2024-03-02', 'm³'),
    ];
    const find = t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
      toArray: async () => rows.filter(row => !filter.user || row.user.equals(filter.user)),
    }));
    const response = await yearly('utility=gas&userId=' + input.userId);
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'gas',
      periodStart: { $gte: new Date('2019-01-01'), $lt: new Date('2024-03-16') },
    });
    const { startDate, endDate, series } = (await response.json()).data;
    assert.equal(startDate, '2020-01-01');
    assert.equal(endDate, '2024-03-15');
    assert.equal(series.length, 2);
    const { points } = series.find((s: { unit: string }) => s.unit === 'kg');
    assert.deepEqual(points.map((p: { year: number }) => p.year), [2020, 2021, 2022, 2023, 2024]);
    assert.equal(points[0].total, null);
    assert.equal(points[0].averageMonthly, null);
    assert.equal(points[3].total, 120);
    assert.deepEqual(points[4], {
      year: 2024, total: 60, complete: false, recordedMonths: 3, averageMonthly: 20,
      highestMonth: { month: '2024-01', total: 20 }, lowestMonth: { month: '2024-02', total: 10 },
      comparableTotal: 60, previousComparableTotal: 40, percentageChange: 50, trend: 'increase',
    });
  });
  await t.test('yearly range compares against hidden baseline, handles zero and complete annual bills', async t => {
    const rows = [0, 120, 120, 60].map((value, i) =>
      readingForMonth((2019 + i) + '-01-01', value, (2019 + i) + '-12-31'));
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const query = 'startYear=2020&endYear=2022';
    const { series, endDate } = (await (await yearly(query)).json()).data;
    assert.equal(endDate, '2022-12-31');
    const { points } = series[0];
    assert.equal(points.length, 3);
    assert.equal(points[0].complete, true);
    assert.equal(points[0].highestMonth, null);
    assert.equal(points[0].averageMonthly, 10);
    assert.equal(points[0].percentageChange, null);
    assert.equal(points[0].trend, 'increase');
    assert.equal(points[1].trend, 'stable');
    assert.equal(points[2].trend, 'decrease');
    assert.equal(points[2].percentageChange, -50);
    rows.length = 1;
    assert.deepEqual((await (await yearly(query)).json()).data.series, []);
  });
  await t.test('monthly analytics scopes twelve months to the owner and compares matching days', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-03-15T17:00:00Z') });
    const rows = [
      readingForMonth('2024-01-01', 31, '2024-01-31'),
      readingForMonth('2024-02-01', 10), readingForMonth('2024-02-02', 5),
      readingForMonth('2024-02-03', 43, '2024-02-29'),
      readingForMonth('2024-03-01', 15), readingForMonth('2024-03-02', 90, '2024-03-02', 'kg', input.userId),
      readingForMonth('2024-03-01', 0, '2024-03-02', 'm³'),
    ];
    const find = t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
      toArray: async () => rows.filter(row => !filter.user || row.user.equals(filter.user)),
    }));
    const response = await monthly('utility=gas&userId=' + input.userId);
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'gas',
      periodStart: { $gte: new Date('2023-03-01'), $lt: new Date('2024-03-16') },
    });
    const { startDate, endDate, series } = (await response.json()).data;
    assert.equal(startDate, '2023-04-01');
    assert.equal(endDate, '2024-03-15');
    assert.equal(series.length, 2);
    const kg = series.find((s: { unit: string }) => s.unit === 'kg');
    assert.equal(kg.points.length, 12);
    assert.equal(kg.points[0].month, '2023-04');
    assert.equal(kg.points[0].total, null);
    assert.deepEqual(kg.highestMonth, { month: '2024-02', total: 58 });
    assert.deepEqual(kg.lowestMonth, { month: '2024-01', total: 31 });
    assert.equal(kg.points[10].coveredDays, 29);
    assert.equal(kg.points[10].averageDaily, 2);
    assert.equal(kg.points[10].percentageChange, 87.1);
    assert.deepEqual(kg.points[11], {
      month: '2024-03', total: 15, complete: false, coveredDays: 1, averageDaily: 15,
      comparableTotal: 15, previousComparableTotal: 10, percentageChange: 50, trend: 'increase',
    });
  });
  await t.test('calendar year uses December baseline, preserves zero and avoids splitting bills', async t => {
    const rows = [
      readingForMonth('2022-12-01', 0), readingForMonth('2023-01-01', 4),
      readingForMonth('2023-02-01', 4), readingForMonth('2023-03-01', 2),
      readingForMonth('2023-04-01', 5, '2023-04-03'),
    ];
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const { startDate, endDate, series } = (await (await monthly('year=2023')).json()).data;
    assert.equal(startDate, '2023-01-01');
    assert.equal(endDate, '2023-12-31');
    const { points, highestMonth, lowestMonth } = series[0];
    assert.equal(highestMonth, null);
    assert.equal(lowestMonth, null);
    assert.equal(points[0].percentageChange, null);
    assert.equal(points[0].trend, 'increase');
    assert.equal(points[1].trend, 'stable');
    assert.equal(points[2].trend, 'decrease');
    assert.equal(points[2].percentageChange, -50);
    assert.equal(points[3].trend, null);
    assert.equal(points[11].averageDaily, null);
    rows.length = 1;
    assert.deepEqual((await (await monthly('year=2023')).json()).data.series, []);
  });
  await t.test('weekly analytics validates dates and utility', async () => {
    for (const query of ['utility=internet', 'startDate=2026-02-29', 'startDate=2026-05-02&endDate=2026-05-01']) {
      assert.equal((await weekly(query)).status, 400);
    }
  });
  await t.test('weekly analytics isolates owners and compares the same days across eight calendar weeks', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-07T19:00:00Z') });
    const reading = (date: string, quantity: number, owner = id) => ({
      user: new Types.ObjectId(owner), utility: 'electricity', unit: 'kWh',
      periodStart: new Date(date), periodEnd: new Date(date), quantity: Types.Decimal128.fromString(String(quantity)),
    });
    const rows = [
      reading('2026-01-07', 4), reading('2026-01-05', 2), reading('2026-01-06', 100, input.userId),
      ...Array.from({ length: 14 }, (_, i) => reading(new Date(Date.UTC(2025, 11, 22 + i))
        .toISOString().slice(0, 10), i < 7 ? 1 : i < 12 ? 2 : 5)),
    ];
    const find = t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
      toArray: async () => rows.filter(row => !filter.user || row.user.equals(filter.user)),
    }));
    const response = await weekly('utility=electricity&userId=' + input.userId);
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'electricity',
      periodStart: { $gte: new Date('2025-11-10'), $lt: new Date('2026-01-08') },
    });
    const { startDate, endDate, series } = (await response.json()).data;
    assert.equal(startDate, '2025-11-17');
    assert.equal(endDate, '2026-01-07');
    const { points, highestWeek, lowestWeek } = series[0];
    assert.equal(points.length, 8);
    assert.equal(points[0].total, null);
    assert.equal(points[0].averageDaily, null);
    assert.deepEqual(highestWeek, { weekStart: '2025-12-29', total: 20 });
    assert.deepEqual(lowestWeek, { weekStart: '2025-12-22', total: 7 });
    assert.equal(points[6].complete, true);
    assert.deepEqual(points[6].weekday, { recordedDays: 5, total: 10, averageDaily: 2 });
    assert.deepEqual(points[6].weekend, { recordedDays: 2, total: 10, averageDaily: 5 });
    assert.equal(points[7].complete, false);
    assert.equal(points[7].coveredDays, 2);
    assert.equal(points[7].averageDaily, 3);
    assert.equal(points[7].previousComparableTotal, 4);
    assert.equal(points[7].percentageChange, 50);
    assert.equal(points[7].trend, 'increase');
  });
  await t.test('weekly totals respect date clips, unit boundaries, bills and zero baselines', async t => {
    const row = (date: string, unit: string, quantity: number, end = date) => ({
      utility: unit === 'kg' || unit === 'm³' ? 'gas' : 'water', unit, quantity,
      periodStart: new Date(date), periodEnd: new Date(end),
    });
    const rows = [
      row('2026-01-02', 'kg', 0), row('2026-01-09', 'kg', 2), row('2026-01-10', 'm³', 0),
      row('2026-01-09', 'kL', 1, '2026-01-10'), row('2026-01-10', 'L', 250),
      row('2026-01-11', 'L', 900, '2026-01-12'),
    ];
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const query = 'startDate=2026-01-09&endDate=2026-01-12';
    const { series } = (await (await weekly(query)).json()).data;
    assert.equal(series.length, 3);
    const byUnit = new Map<string, typeof series[number]>();
    for (const item of series) byUnit.set(item.unit, item);
    const kg = byUnit.get('kg').points[0];
    assert.equal(kg.percentageChange, null);
    assert.equal(kg.trend, 'increase');
    assert.equal(byUnit.get('m³').points[0].total, 0);
    assert.equal(byUnit.get('m³').points[0].trend, null);
    const water = byUnit.get('L');
    assert.equal(water.highestWeek, null);
    assert.equal(water.lowestWeek, null);
    assert.equal(water.points[0].total, 1000);
    assert.equal(water.points[0].averageDaily, 500);
    assert.equal(water.points[0].weekday.total, null);
    assert.equal(water.points[0].weekend.total, 250);
    assert.equal(water.points[1].total, null);
    rows.length = 0;
    assert.deepEqual((await (await weekly(query)).json()).data.series, []);
  });
  await t.test('daily analytics rejects invalid filters and reversed dates', async () => {
    for (const query of ['utility=internet', 'utility=gas&utility=water', 'startDate=2026-02-29',
      'endDate=bad', 'startDate=2026-03-01&endDate=2026-02-28', 'startDate=1900-01-01&endDate=2026-01-01']) {
      assert.equal((await daily(query)).status, 400, query);
    }
  });
  await t.test('daily analytics scopes readings to the owner and compares consecutive UTC dates', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-03-05T23:59:00Z') });
    const reading = (date: string, quantity: number, owner = id, end = date) => ({
      user: new Types.ObjectId(owner), utility: 'electricity', unit: 'kWh',
      periodStart: new Date(date), periodEnd: new Date(end), quantity: Types.Decimal128.fromString(String(quantity)),
    });
    const rows = [
      reading('2024-03-03', 5), reading('2024-02-27', 2), reading('2024-02-28', 3),
      reading('2024-02-29', 0), reading('2024-03-01', 1), reading('2024-03-04', 50, input.userId),
      reading('2024-03-02', 100, id, '2024-03-05'),
    ];
    const find = t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
      toArray: async () => rows.filter(row => !filter.user || row.user.equals(filter.user)),
    }));
    const response = await daily('utility=electricity&userId=' + input.userId);
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'electricity',
      periodStart: { $gte: new Date('2024-02-27'), $lt: new Date('2024-03-06') },
    });
    const { series } = (await response.json()).data;
    assert.equal(series.length, 1);
    assert.deepEqual(series[0].points, [
      { date: '2024-02-28', total: 3, percentageChange: 50 },
      { date: '2024-02-29', total: 0, percentageChange: -100 },
      { date: '2024-03-01', total: 1, percentageChange: null },
      { date: '2024-03-02', total: null, percentageChange: null },
      { date: '2024-03-03', total: 5, percentageChange: null },
      { date: '2024-03-04', total: null, percentageChange: null },
      { date: '2024-03-05', total: null, percentageChange: null },
    ]);
    assert.deepEqual(series[0].highestDay, { date: '2024-03-03', total: 5 });
    assert.deepEqual(series[0].lowestDay, { date: '2024-02-29', total: 0 });
  });
  await t.test('daily series group compatible water quantities and separate utilities and gas units', async t => {
    const row = (utility: string, unit: string, quantity: number, date = '2026-01-01') => ({
      utility, unit, quantity, periodStart: new Date(date), periodEnd: new Date(date),
    });
    const rows = [row('water', 'L', 5), row('water', 'kL', 0.2), row('gas', 'kg', 2),
      row('gas', 'm³', 3), row('gas', 'kWh', 4), row('electricity', 'kWh', 6)];
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const query = 'startDate=2026-01-01&endDate=2026-01-01';
    const { series } = (await (await daily(query)).json()).data;
    const totals: Record<string, number> = {};
    for (const item of series) {
      assert.equal(item.points.length, 1);
      totals[item.utility + ':' + item.unit] = item.points[0].total;
    }
    assert.deepEqual(totals, { 'water:L': 205, 'gas:kg': 2, 'gas:m³': 3, 'gas:kWh': 4, 'electricity:kWh': 6 });
    rows.length = 0;
    rows.push(row('water', 'L', 9, '2025-12-31'));
    assert.deepEqual((await (await daily(query)).json()).data.series, []);
  });
  await t.test('gas isolates owners, units, overlaps and equivalent month windows', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-15T12:00:00Z') });
    const reading = (date: string, unit: string, quantity: string, end = date, owner = id) => ({
      user: new Types.ObjectId(owner), utility: 'gas', periodStart: new Date(date),
      periodEnd: new Date(end), quantity: Types.Decimal128.fromString(quantity), unit,
    });
    const rows = [
      reading('2025-12-01', 'kg', '5'), reading('2025-12-02', 'm³', '10'),
      reading('2026-01-01', 'kg', '6', '2026-01-03'),
      reading('2026-01-02', 'm³', '4.5'), reading('2026-01-03', 'kg', '3'),
      reading('2026-01-08', 'kg', '1.5'), reading('2026-01-15', 'kg', '99', '2026-01-15', input.userId),
    ];
    await new Consumption(rows[2]).validate();
    const find = t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
      toArray: async () => rows.filter(row => !filter.user || row.user.equals(filter.user)),
    }));
    const response = await gas();
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'gas', unit: { $in: ['m³', 'kWh', 'kg'] },
      $or: [
        { periodStart: { $gte: new Date('2026-01-01') }, periodEnd: { $lt: new Date('2026-01-16') } },
        { periodStart: { $gte: new Date('2025-12-01') }, periodEnd: { $lt: new Date('2025-12-16') } },
      ],
    });
    assert.deepEqual((await response.json()).data.byUnit, {
      kg: {
        currentMonth: 7.5, previousPeriod: 5, coveredDays: 4, averageDaily: 1.875,
        highestDay: { date: '2026-01-03', quantity: 3 }, percentageChange: 50, trend: 'increase',
      },
      'm³': {
        currentMonth: 4.5, previousPeriod: 10, coveredDays: 1, averageDaily: 4.5,
        highestDay: { date: '2026-01-02', quantity: 4.5 }, percentageChange: -55, trend: 'decrease',
      },
    });
  });
  await t.test('gas handles zero, absent periods and bills without daily readings', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-15T12:00:00Z') });
    const rows = [
      { periodStart: new Date('2025-12-01'), periodEnd: new Date('2025-12-01'), quantity: 0, unit: 'kg' },
      { periodStart: new Date('2026-01-01'), periodEnd: new Date('2026-01-04'), quantity: 8, unit: 'kg' },
    ];
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const { kg } = (await (await gas()).json()).data.byUnit;
    assert.equal(kg.averageDaily, 2);
    assert.equal(kg.highestDay, null);
    assert.equal(kg.percentageChange, null);
    assert.equal(kg.trend, 'increase');
    rows.pop();
    const missing = (await (await gas()).json()).data.byUnit.kg;
    assert.equal(missing.currentMonth, null);
    assert.equal(missing.averageDaily, null);
    assert.equal(missing.trend, null);
    rows.pop();
    assert.deepEqual((await (await gas()).json()).data.byUnit, {});
  });
  await t.test('water summary converts owner readings and counts covered days once', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-03-31T12:00:00Z') });
    const reading = (date: string, quantity: string, unit: string, end = date, owner = id) => ({
      user: new Types.ObjectId(owner), periodStart: new Date(date), periodEnd: new Date(end),
      quantity: Types.Decimal128.fromString(quantity), unit,
    });
    const rows = [
      reading('2024-02-29', '1', 'm³'),
      reading('2024-03-01', '1.2', 'kL', '2024-03-03'),
      reading('2024-03-02', '500', 'L'),
      reading('2024-03-10', '300', 'L'),
      reading('2024-03-20', '9', 'kL', '2024-03-20', input.userId),
    ];
    const find = t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
      toArray: async () => rows.filter(row => !filter.user || row.user.equals(filter.user)),
    }));
    const response = await water();
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'water', unit: { $in: ['m³', 'L', 'kL'] },
      $or: [
        { periodStart: { $gte: new Date('2024-03-01') }, periodEnd: { $lt: new Date('2024-04-01') } },
        { periodStart: { $gte: new Date('2024-02-01') }, periodEnd: { $lt: new Date('2024-03-01') } },
      ],
    });
    assert.deepEqual((await response.json()).data, {
      currentMonthLitres: 1500, currentMonthKL: 1.5, previousPeriodLitres: 1000, previousPeriodKL: 1,
      coveredDays: 4, averageDailyLitres: 375, averageDailyKL: 0.375,
      highestDay: { date: '2024-03-02', litres: 500 }, percentageChange: 50, trend: 'increase',
    });
  });
  await t.test('water summary handles zero baselines, bills without daily readings and missing data', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-03-15T12:00:00Z') });
    const rows = [
      { periodStart: new Date('2024-02-01'), periodEnd: new Date('2024-02-01'), quantity: 0, unit: 'L' },
      { periodStart: new Date('2024-03-01'), periodEnd: new Date('2024-03-02'), quantity: 1, unit: 'kL' },
    ];
    t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const bill = (await (await water()).json()).data;
    assert.equal(bill.highestDay, null);
    assert.equal(bill.averageDailyLitres, 500);
    assert.equal(bill.percentageChange, null);
    assert.equal(bill.trend, 'increase');
    rows[0].quantity = 2000;
    const decrease = (await (await water()).json()).data;
    assert.equal(decrease.percentageChange, -50);
    assert.equal(decrease.trend, 'decrease');
    rows.length = 0;
    const empty = (await (await water()).json()).data;
    assert.equal(empty.currentMonthLitres, null);
    assert.equal(empty.averageDailyLitres, null);
    assert.equal(empty.coveredDays, 0);
    assert.equal(empty.trend, null);
    assert.equal(empty.percentageChange, null);
  });
  await t.test('electricity summary scopes both UTC windows and uses real daily readings', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-03-15T12:00:00Z') });
    const reading = (date: string, quantity: string, end = date) => ({
      periodStart: new Date(date), periodEnd: new Date(end), quantity: Types.Decimal128.fromString(quantity),
    });
    let rows = [
      reading('2024-02-01', '10', '2024-02-15'),
      reading('2024-03-01', '12', '2024-03-10'),
      reading('2024-03-02', '1.5'), reading('2024-03-15', '3'),
    ];
    const find = t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => rows }));
    const response = await summary();
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0], {
      user: new Types.ObjectId(id), utility: 'electricity', unit: 'kWh',
      $or: [
        { periodStart: { $gte: new Date('2024-03-01') }, periodEnd: { $lt: new Date('2024-03-16') } },
        { periodStart: { $gte: new Date('2024-02-01') }, periodEnd: { $lt: new Date('2024-02-16') } },
      ],
    });
    assert.deepEqual((await response.json()).data, {
      unit: 'kWh', currentMonthKWh: 15, previousPeriodKWh: 10, recordedDays: 2,
      averageDailyKWh: 2.25, highestDay: { date: '2024-03-15', kWh: 3 },
      percentageChange: 50, trend: 'increase',
    });
    t.mock.timers.setTime(new Date('2024-03-31').getTime());
    rows = [reading('2024-02-01', '10'), reading('2024-03-01', '5', '2024-03-31')];
    const bill = (await (await summary()).json()).data;
    assert.deepEqual(find.mock.calls[1].arguments[0]?.$or?.[1].periodEnd, { $lt: new Date('2024-03-01') });
    assert.equal(bill.averageDailyKWh, null);
    assert.equal(bill.highestDay, null);
    assert.equal(bill.percentageChange, -50);
    assert.equal(bill.trend, 'decrease');

    rows = [reading('2024-02-01', '0'), reading('2024-03-01', '2')];
    const zero = (await (await summary()).json()).data;
    assert.equal(zero.percentageChange, null);
    assert.equal(zero.trend, 'increase');
    rows = [reading('2024-02-01', '0.0000002'), reading('2024-03-01', '0.0000001')];
    const small = (await (await summary()).json()).data;
    assert.equal(small.percentageChange, -50);
    assert.equal(small.trend, 'decrease');
    rows = [];
    const empty = (await (await summary()).json()).data;
    assert.equal(empty.currentMonthKWh, null);
    assert.equal(empty.averageDailyKWh, null);
    assert.equal(empty.highestDay, null);
    assert.equal(empty.percentageChange, null);
    assert.equal(empty.trend, null);
  });
  await t.test('DELETE validates ID and explicit boolean confirmation before writing', async t => {
    const deletion = t.mock.method(Consumption.collection, 'findOneAndDelete', async () => null);
    assert.equal((await remove({ confirm: true }, 'invalid')).status, 400);
    for (const body of [{}, { confirm: false }, { confirm: 'true' }, { confirm: 1 }]) {
      assert.equal((await remove(body)).status, 400);
    }
    assert.equal(deletion.mock.callCount(), 0);
  });
  await t.test('DELETE only removes the owned record once and hides inaccessible records', async t => {
    const other = { _id: new Types.ObjectId(), user: new Types.ObjectId(input.userId) };
    const records = [other, { _id: recordId, user: new Types.ObjectId(id) }];
    t.mock.method(Consumption.collection, 'findOneAndDelete',
      async (filter: { _id: Types.ObjectId; user: Types.ObjectId }) => {
        const index = records.findIndex(row => row._id.equals(filter._id) && row.user.equals(filter.user));
        return index < 0 ? null : records.splice(index, 1)[0];
      });
    const denied = await remove({ confirm: true, userId: input.userId }, other._id.toString());
    assert.equal(denied.status, 404);
    const response = await remove({ confirm: true });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      message: 'Consumption record deleted.', data: { id: recordId.toString() },
    });
    const repeated = await remove({ confirm: true });
    assert.equal(repeated.status, 404);
    assert.deepEqual(await repeated.json(), await denied.json());
    assert.deepEqual(records, [other]);
  });
  await t.test('PATCH validates partial updates and writes only changed owner records', async t => {
    const stored = {
      _id: recordId, user: new Types.ObjectId(id), utility: 'gas', unit: 'm³',
      quantity: Types.Decimal128.fromString('12.50'), notes: 'Meter',
      periodStart: new Date('2026-01-01'), periodEnd: new Date('2026-01-31'),
      updatedAt: new Date('2026-02-01'),
    };
    const other = { ...stored, _id: new Types.ObjectId(), user: new Types.ObjectId(input.userId) };
    t.mock.method(Consumption.collection, 'findOne', async (filter: { _id: Types.ObjectId; user: Types.ObjectId }) =>
      [stored, other].find(row => row._id.equals(filter._id) && row.user.equals(filter.user)) ?? null);
    const write = t.mock.method(Consumption.collection, 'updateOne', async () => ({
      acknowledged: true, matchedCount: 1, modifiedCount: 1,
    }));
    assert.equal((await patch({ quantity: 2 }, 'bad')).status, 400);
    assert.equal((await patch({ quantity: 2 }, other._id.toString())).status, 404);
    for (const body of [{}, { user: input.userId }, { userId: id }, { utility: 'water' },
      { quantity: 1, unit: 'L' }, { quantity: -1 }, { quantity: 'NaN' }, { quantity: null },
      { notes: {} }, { date: '2026-02-30' }, { date: '2026-01-01', periodEnd: '2026-01-03' },
      { periodStart: '2026-02-01' }, { periodEnd: '2025-12-31' }]) {
      assert.equal((await patch(body)).status, 400, JSON.stringify(body));
    }
    const unchanged = await patch({ quantity: 12.5, notes: ' Meter ', periodStart: '2026-01-01' });
    assert.equal(unchanged.status, 200);
    assert.equal((await unchanged.json()).data.updatedAt, stored.updatedAt.toISOString());
    assert.equal(write.mock.callCount(), 0);

    const response = await patch({ quantity: 0, notes: ' Updated ', periodEnd: '2026-02-02' });
    assert.equal(response.status, 200);
    const { data, message } = await response.json();
    assert.ok(message);
    assert.equal(data.notes, 'Updated');
    assert.equal(data.quantity.$numberDecimal, '0');
    assert.equal(data.periodStart, stored.periodStart.toISOString());
    assert.equal(data.periodEnd, '2026-02-02T00:00:00.000Z');
    assert.notEqual(data.updatedAt, stored.updatedAt.toISOString());
    const [filter, update] = write.mock.calls[0].arguments;
    assert.deepEqual(filter, { _id: recordId, user: stored.user, updatedAt: stored.updatedAt });
    assert.ok(update && !Array.isArray(update) && update.$set);
    assert.equal(update.$set.updatedAt.toISOString(), data.updatedAt);

    const moved = await patch({ date: '2026-03-01' });
    const movedRecord = (await moved.json()).data;
    assert.equal(movedRecord.periodStart, '2026-03-01T00:00:00.000Z');
    assert.equal(movedRecord.periodEnd, movedRecord.periodStart);
    write.mock.mockImplementationOnce(async () => {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    });
    assert.equal((await patch({ date: '2026-04-01' })).status, 409);
  });
  await t.test('GET rejects invalid filters, pagination and owner overrides', async () => {
    for (const query of ['page=0', 'limit=101', 'page=1.5', 'limit=0', 'sort=asc', 'utility=internet',
      'startDate=2026-02-30', 'startDate=2026-02-01&endDate=2026-01-31', 'search=a&search=b',
      'user=' + input.userId, 'userId=' + input.userId]) {
      assert.equal((await get(query)).status, 400, query);
    }
  });

  await t.test('GET isolates both records and totals, including empty results', async t => {
    const records = [{ user: new Types.ObjectId(id) }, { user: new Types.ObjectId(input.userId) }];
    const match = (filter: { user?: Types.ObjectId }) =>
      records.filter(record => !filter.user || record.user.equals(filter.user));
    const find = t.mock.method(Consumption.collection, 'find', (filter: Parameters<typeof match>[0]) => ({
      toArray: async () => match(filter),
    }));
    t.mock.method(Consumption.collection, 'countDocuments',
      async (filter: Parameters<typeof match>[0]) => match(filter).length);
    const response = await get();
    assert.equal(response.status, 200);
    const { data, pagination } = await response.json();
    assert.deepEqual(data, [{ user: id }]);
    assert.deepEqual(pagination, { page: 1, limit: 10, totalRecords: 1, totalPages: 1 });
    assert.deepEqual(find.mock.calls[0].arguments[1]?.sort, { periodStart: -1, _id: -1 });
    records.shift();
    assert.deepEqual(await (await get()).json(), {
      data: [], pagination: { page: 1, limit: 10, totalRecords: 0, totalPages: 0 },
    });
  });

  await t.test('GET combines literal notes, utility, inclusive dates and stable oldest-first paging', async t => {
    const find = t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => [] }));
    const count = t.mock.method(Consumption.collection, 'countDocuments', async () => 201);
    const response = await get('search=a.b&utility=gas&startDate=2026-01-01&endDate=2026-01-31&sort=oldest&page=2&limit=100');
    assert.equal(response.status, 200);
    const [filter, options] = find.mock.calls[0].arguments;
    assert.deepEqual(filter, count.mock.calls[0].arguments[0]);
    assert.deepEqual(filter, {
      user: new Types.ObjectId(id), utility: 'gas', notes: /a\.b/i,
      periodEnd: { $gte: new Date('2026-01-01') },
      periodStart: { $lte: new Date('2026-01-31T23:59:59.999Z') },
    });
    assert.deepEqual(options?.sort, { periodStart: 1, _id: 1 });
    assert.equal(options?.skip, 100);
    assert.equal(options?.limit, 100);
    assert.deepEqual((await response.json()).pagination, { page: 2, limit: 100, totalRecords: 201, totalPages: 3 });
  });
  await t.test('rejects invalid input before insertion', async () => {
    for (const fields of [{ quantity: -1 }, { quantity: 'NaN' }, { quantity: null },
      { date: '2026-02-30' }, { utility: 'internet' }, { notes: [] }]) {
      assert.equal((await post({ ...input, ...fields })).status, 400);
    }
    assert.equal(insert.mock.callCount(), 0);
  });
  await t.test('uses authenticated owner, configured units and UTC day', async () => {
    for (const [utility, unit] of [['electricity', 'kWh'], ['water', 'm³'], ['gas', 'm³']]) {
      const date = utility === 'gas' ? '2026-01-01' : undefined;
      const today = new Date().toISOString().slice(0, 10);
      const response = await post({ ...input, utility, date, user: input.userId, unit: 'L', notes: ' Reading ' });
      assert.equal(response.status, 201);
      const { data, message } = await response.json();
      assert.ok(message && data._id && data.createdAt);
      assert.equal(data.user, id);
      assert.equal(data.unit, unit);
      assert.equal(data.notes, 'Reading');
      assert.equal(data.periodStart, (date ?? today) + 'T00:00:00.000Z');
      assert.equal(data.periodEnd, data.periodStart);
    }
    assert.equal(insert.mock.callCount(), 3);
  });
  await t.test('maps duplicate key to conflict', async () => {
    assert.ok(Consumption.schema.indexes().some(([keys, options]) =>
      options.unique && Object.keys(keys).join() === 'user,utility,periodStart,periodEnd'));
    insert.mock.mockImplementationOnce(async () => {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    });
    assert.equal((await post(input)).status, 409);
  });
});
