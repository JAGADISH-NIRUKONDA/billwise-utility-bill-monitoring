import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { Alert } from '../src/models/alert.model.js';
import { Bill } from '../src/models/bill.model.js';
import { Consumption } from '../src/models/consumption.js';
import router from '../src/routes/alerts.routes.js';

test('POST /api/alerts', async t => {
  const user = new Types.ObjectId();
  const other = new Types.ObjectId();
  let authenticated = false;
  let trusted = false;
  const app = express();
  app.use(express.json(), (req, res, next) => {
    if (authenticated) Object.assign(req, { user: { id: user.toString() } });
    res.locals.trustedAlertService = trusted;
    next();
  });
  app.use('/api/alerts', router);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const post = (fields: object = {}) => fetch(`http://127.0.0.1:${address.port}/api/alerts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '  Reminder ', message: ' Check usage ', category: 'GENERAL', ...fields }),
  });
  const release = t.mock.method(Alert.collection, 'updateOne', async () => ({ matchedCount: 0 }));
  const insert = t.mock.method(Alert.collection, 'insertOne', async () => ({ acknowledged: true }));

  await t.test('requires authentication even with a body user ID', async () => {
    assert.equal((await post({ userId: user })).status, 401);
  });
  authenticated = true;
  await t.test('rejects invalid content, expiration timestamps and related IDs', async () => {
    for (const fields of [{ title: ' ' }, { message: 12 }, { category: 'OTHER' }, { priority: 'URGENT' },
      { priority: null }, { expiresAt: '2020-01-01T00:00:00Z' }, { expiresAt: '2099-02-30T12:00:00Z' },
      { expiresAt: 'invalid' }, { billId: 'bad' }, { consumptionId: null }]) {
      assert.equal((await post(fields)).status, 400, JSON.stringify(fields));
    }
  });
  await t.test('body flags cannot authorize system categories', async () => {
    for (const category of ['UPCOMING_BILL', 'OVERDUE_BILL', 'HIGH_CONSUMPTION', 'USAGE_ANOMALY']) {
      assert.equal((await post({ category, trustedAlertService: true })).status, 403);
    }
    assert.equal(insert.mock.callCount(), 0);
  });
  await t.test('creates a trimmed, unread alert for the session owner', async () => {
    const expiresAt = new Date(Date.now() + 3600000).toISOString();
    const response = await post({ expiresAt, userId: other, isRead: true, readAt: expiresAt });
    assert.equal(response.status, 201);
    const { data } = await response.json();
    assert.ok(data._id && data.createdAt);
    assert.equal(data.userId, user.toString());
    assert.equal(data.title, 'Reminder');
    assert.equal(data.message, 'Check usage');
    assert.equal(data.priority, 'MEDIUM');
    assert.equal(data.isRead, false);
    assert.equal(data.readAt, undefined);
    assert.equal(data.expiresAt, expiresAt);
  });
  await t.test('only expired matches release their slot and duplicate inserts return conflict', async () => {
    const [filter] = release.mock.calls[0].arguments;
    assert.ok(filter?.expiresAt.$lte instanceof Date);
    assert.deepEqual(filter, {
      userId: user, category: 'GENERAL', priority: 'MEDIUM', title: 'Reminder', message: 'Check usage',
      billId: null, consumptionId: null, supersededAt: null, expiresAt: { $lte: filter.expiresAt.$lte },
    });
    insert.mock.mockImplementationOnce(async () => { throw Object.assign(new Error('duplicate'), { code: 11000 }); });
    assert.equal((await post({ priority: 'MEDIUM' })).status, 409);
    release.mock.mockImplementationOnce(async () => ({ matchedCount: 1 }));
    assert.equal((await post()).status, 201);
  });
  await t.test('trusted services must also own both related records', async t => {
    trusted = true;
    const billId = new Types.ObjectId();
    const consumptionId = new Types.ObjectId();
    const bills = t.mock.method(Bill.collection, 'findOne', async () => null);
    const readings = t.mock.method(Consumption.collection, 'findOne', async () => null);
    assert.equal((await post({ billId })).status, 404);
    assert.equal((await post({ consumptionId })).status, 404);
    assert.deepEqual(bills.mock.calls[0].arguments[0], { _id: billId, userId: user });
    assert.deepEqual(readings.mock.calls[0].arguments[0], { _id: consumptionId, user });
    bills.mock.mockImplementationOnce(async () => ({ _id: billId }));
    readings.mock.mockImplementationOnce(async () => ({ _id: consumptionId }));
    const response = await post({ category: 'USAGE_ANOMALY', consumptionId, billId, priority: 'HIGH' });
    assert.equal(response.status, 201);
    const { data } = await response.json();
    assert.equal(data.billId, billId.toString());
    assert.equal(data.consumptionId, consumptionId.toString());
  });
});

test('GET /api/alerts', async t => {
  const user = new Types.ObjectId();
  let authenticated = false;
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    if (authenticated) Object.assign(req, { user: { id: user.toString() } });
    next();
  });
  app.use('/api/alerts', router);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const get = () => fetch(`http://127.0.0.1:${address.port}/api/alerts`);

  await t.test('requires authentication', async () => {
    assert.equal((await get()).status, 401);
  });

  authenticated = true;
  await t.test('returns active alerts and unread count for the authenticated owner', async () => {
    const docs = [{
      _id: new Types.ObjectId().toString(),
      userId: user.toString(),
      title: 'Overdue bill: Water',
      message: 'Water bill is 5 days overdue.',
      category: 'OVERDUE_BILL',
      priority: 'HIGH',
      isRead: false,
      createdAt: '2026-03-15T10:00:00.000Z',
    }];
    const find = t.mock.method(Alert.collection, 'find', () => ({ toArray: async () => docs }));
    const count = t.mock.method(Alert.collection, 'countDocuments', async () => 1);
    const response = await get();
    assert.equal(response.status, 200);
    assert.deepEqual(find.mock.calls[0].arguments[0]?.userId, user);
    assert.equal(count.mock.calls[0].arguments[0]?.isRead, false);
    const body = await response.json();
    assert.equal(body.unreadCount, 1);
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].category, 'OVERDUE_BILL');
  });
});
