import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import router from '../src/routes/consumption.routes.js';
import { Consumption } from '../src/models/consumption.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

test('POST /api/consumption', async t => {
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
  await t.test('body cannot supply authentication', async () => {
    assert.equal((await post(input)).status, 401);
  });
  signedIn = true;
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
