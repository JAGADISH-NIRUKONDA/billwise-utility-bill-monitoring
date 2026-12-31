import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import mongoose, { Types } from 'mongoose';
import tariffs from '../src/routes/tariffs.routes.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requireActiveUser } from '../src/middleware/activeUser.js';
import notifications from '../src/routes/notifications.routes.js';
import { User } from '../src/models/user.model.js';
import { Bill } from '../src/models/bill.model.js';
import { SmartMeter } from '../src/models/smartMeter.model.js';
import { MeterReading } from '../src/models/meterReading.model.js';
import { Consumption } from '../src/models/consumption.js';
import { Alert } from '../src/models/alert.model.js';
import { Notification } from '../src/models/notification.model.js';
import { Budget } from '../src/models/budget.model.js';
import { TariffPlan, TariffPreference, TariffComparison } from '../src/models/tariff.model.js';
import { hashPassword } from '../src/utils/password.js';

const uri = process.env.BILLWISE_TEST_MONGO;
test('tariff API with isolated MongoDB', { skip: !uri && 'Set BILLWISE_TEST_MONGO to a local test instance' }, async t => {
  assert.ok(uri && /^mongodb:\/\/(localhost|127\.0\.0\.1):\d+$/.test(uri));
  process.env.MONGODB_URI = uri;
  process.env.JWT_SECRET = new Types.ObjectId().toString();
  const dbName = 'billwise_tariff_test_' + new Types.ObjectId();
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await Promise.all([TariffPlan.init(), TariffPreference.init(), TariffComparison.init(), Alert.init(), Notification.init()]);
  const app = express();
  app.use(express.json());
  app.use('/notifications', requireActiveUser, notifications);
  app.use(tariffs, errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = 'http://127.0.0.1:' + address.port;
  async function call(path: string, token = '', body?: object, status = 200, method = body ? 'POST' : 'GET') {
    const res = await fetch(url + path, { method, headers: { Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json();
    assert.equal(res.status, status, path + ' ' + JSON.stringify(json));
    if (path.endsWith('/export') && res.ok) assert.match(res.headers.get('content-disposition') ?? '', /attachment/);
    return json.data;
  }
  const password = 'local test password';
  const passwordHash = await hashPassword(password);
  const owner = await User.create({ name: 'Owner', email: 'owner@example.test', passwordHash });
  const other = await User.create({ name: 'Other', email: 'other@example.test', passwordHash });
  const { accessToken: a } = await call('/session', '', { email: owner.email, password });
  const { accessToken: b } = await call('/session', '', { email: other.email, password });
  const key = { utility: 'electricity', unit: 'kWh', currency: 'USD' } as const;
  const query = '?' + new URLSearchParams(key) + '&month=2025-01';
  const inputs = { ...key, month: '2025-01', source: 'consumption' };
  const plan = { ...key, name: 'Standard', effectiveFrom: '2025-01', fixed: '2',
    taxPercent: '10', slabs: [{ upTo: null, rate: '1' }] };
  const { planId } = await call('/plans', a, plan, 201);
  const path = '/plans/' + planId;
  const userId = owner._id;
  await t.test('requires active credentials and validates IDs, pagination and amounts', async () => {
    await call('/session', '', { email: owner.email, password: 'wrong' }, 401);
    await call(path, '', undefined, 401);
    await call(path, 'invalid', undefined, 401);
    await call('/plans/abc', a, undefined, 400);
    await call('/plans' + query + '&limit=101', a, undefined, 400);
    await call('/plans', a, { ...plan, fixed: -1 }, 400);
    await call('/compare', a, { ...inputs, month: '2025-13' }, 400);
    await call('/compare', a, inputs, 400);
    await call('/compare', a, { ...inputs, source: 'forecast', quantity: 0 }, 400);
    await call('/simulate', a, { ...inputs, source: 'manual', quantity: -1 }, 400);
  });
  await t.test('revisions are append-only and preferences cannot reference another owner', async () => {
    await call(path, b, undefined, 404);
    await call(path + '/revisions', b, plan, 404);
    await call('/preferences', b, { ...key, planId }, 404, 'PUT');
    assert.equal((await call('/plans' + query, b)).total, 0);
    await call(path + '/revisions', a, plan, 400);
    await call(path + '/revisions', a, { ...plan, effectiveFrom: '2025-12', fixed: '3' }, 201);
    assert.equal((await call(path, a)).revision, 2);
    assert.equal((await call(path + '/revisions?page=2&limit=1', a)).items[0].revision, 1);
    await call('/plans', a, { ...plan, name: 'Saver', fixed: '0' }, 201);
    assert.equal((await call('/plans' + query + '&search=stand', a)).items[0].fixed, '2');
    await call('/preferences', a, { ...key, planId }, 200, 'PUT');
    assert.equal((await call('/preferences' + query, a)).planId, planId);
    assert.equal(await call('/preferences' + query, b), null);
  });
  await Consumption.create({ user: userId, ...key, quantity: '10', periodStart: new Date('2025-01-01'),
    periodEnd: new Date('2025-01-31') });
  await Budget.create({ user: userId, name: 'Monthly', amount: 20, currency: 'USD', period: 'monthly',
    startDate: new Date('2025-01-01'), endDate: new Date('2025-01-31'),
    allocations: [{ utilityType: 'electricity', allocatedAmount: 10 }] });
  await t.test('recorded usage drives projections, budgets and savings without leaking data', async () => {
    const result = await call('/compare', a, inputs);
    assert.equal(result.rows[1].charges.total, '13.20');
    assert.equal(result.rows[1].annual, '159.50');
    assert.equal(result.savings, '2.20');
    assert.equal(result.annualSavings, '27.50');
    assert.equal(result.impact[0].remaining, '-3.20');
    assert.equal(result.pricingHistory[10].total, null);
    await call('/compare', b, { ...inputs, userId }, 400);
    const zero = await call('/simulate', a, { ...inputs, source: 'manual', quantity: 0 });
    assert.equal(zero.rows[0].annual, '0.00');
    await call('/comparisons', a, { ...inputs, source: 'manual', quantity: 100 }, 201);
    assert.equal(await Alert.countDocuments(), 0);
  });
  await t.test('saves snapshots and deduplicates high-cost alerts and notifications', async () => {
    const first = await call('/comparisons', a, inputs, 201);
    assert.equal(first.notified, true);
    assert.equal((await call('/comparisons', a, inputs, 201)).notified, false);
    assert.equal(await Alert.countDocuments({ userId }), 1);
    assert.equal(await Notification.countDocuments({ userId }), 1);
    assert.equal((await call('/notifications/unread-count', a)).unreadCount, 1);
    assert.equal((await call('/notifications/unread-count', b)).unreadCount, 0);
    const history = await call('/comparisons' + query + '&limit=1', a);
    assert.equal(history.total, 3);
    assert.equal(history.items.length, 1);
    assert.equal((await call('/comparisons' + query, b)).total, 0);
    const report = '/comparisons/' + first.id;
    assert.equal((await call(report + '/export', a)).quantity, '10');
    await call(report, b, undefined, 404);
    await call(report + '/export', b, undefined, 404);
  });
  await t.test('bill and meter sources require owned records with compatible units and coverage', async () => {
    const billId = new Types.ObjectId();
    await Bill.collection.insertOne({ _id: billId, userId, utilityType: 'electricity', currency: 'USD',
      status: 'unpaid', title: 'January', amount: 5, usageAmount: 4, usageUnit: 'kWh' });
    const meter = await SmartMeter.create({ userId, name: 'Home', internalMeterId: 'HOME', ...key });
    const meterInput = { ...inputs, source: 'meter', meterId: meter._id };
    await call('/compare', a, meterInput, 400);
    for (const [date, value] of [['2025-01-01', 0], ['2025-02-01', 6]] as const) {
      await MeterReading.create({ userId, ...key, meterId: meter._id, readingDate: new Date(date),
        readingValue: value, consumptionDelta: value });
    }
    assert.equal((await call('/sources' + query, a)).bills.length, 1);
    assert.equal((await call('/sources' + query, b)).meters.length, 0);
    const bill = { ...inputs, source: 'bill', billId };
    assert.equal((await call('/estimate', a, bill)).estimates[0].charges.total, '4.40');
    assert.equal((await call('/projections', a, meterInput)).projections[0].annual, '79.20');
    await call('/compare', b, meterInput, 400);
    await call('/compare', b, bill, 400);
  });
  await t.test('water and gas plans remain isolated by utility, unit and currency', async () => {
    const water = { utility: 'water', unit: 'm³', currency: 'USD' };
    const gas = { ...water, utility: 'gas' };
    const savedWater = await call('/plans', a, { ...plan, ...water, name: 'Water' }, 201);
    await call('/plans', a, { ...plan, ...gas, name: 'Gas' }, 201);
    await call('/preferences', a, { ...gas, planId: savedWater.planId }, 404, 'PUT');
    const input = { ...inputs, ...gas, source: 'manual', quantity: '3.5' };
    const comparison = await call('/simulate', a, input);
    assert.equal(comparison.rows.length, 1);
    assert.equal(comparison.rows[0].name, 'Gas');
    assert.equal(comparison.rows[0].charges.total, '6.05');
    for (const change of [{ unit: 'kg' }, { currency: 'EUR' }]) {
      assert.equal((await call('/simulate', a, { ...input, ...change })).rows.length, 0);
    }
    await Consumption.create({ user: userId, ...water, periodStart: new Date('2025-01-01'),
      periodEnd: new Date('2025-01-30'), quantity: '0' });
    await call('/compare', a, { ...inputs, ...water }, 400);
    await Consumption.create({ user: userId, ...water, periodStart: new Date('2025-01-31'),
      periodEnd: new Date('2025-01-31'), quantity: '0' });
    const complete = await call('/compare', a, { ...inputs, ...water });
    assert.equal(complete.rows[0].charges.total, '2.20');
    assert.equal(complete.quantity, '0');
  });
  await t.test('forecasts require sufficient actual daily readings', async () => {
    const params = { ...inputs, source: 'forecast' };
    await call('/compare', a, params, 400);
    for (let i = 1; i <= 7; i++) {
      const date = new Date(Date.now() - i * 86400000);
      await Consumption.create({ user: userId, ...key, periodStart: date, periodEnd: date, quantity: '2' });
    }
    assert.equal((await call('/savings', a, params)).quantity, '60');
    await call('/compare', b, params, 400);
    await User.updateOne({ _id: other._id }, { status: 'inactive' });
    await call('/plans' + query, b, undefined, 403);
  });
});
