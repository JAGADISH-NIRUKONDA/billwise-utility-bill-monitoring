import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { Alert, type IAlert } from '../src/models/alert.model.js';
import { Consumption } from '../src/models/consumption.js';
import { MeterReading } from '../src/models/meterReading.model.js';
import { Notification, type INotification } from '../src/models/notification.model.js';
import { Reminder } from '../src/models/reminder.model.js';
import { SmartMeter } from '../src/models/smartMeter.model.js';
import router from '../src/routes/smartMeters.routes.js';
import {
  evaluateMeterHealth,
  generateInternalMeterId,
} from '../src/services/smart-meter.service.js';

test('smart meter ID generation and health evaluation detect faulty, overdue maintenance and missing readings', () => {
  const elecId = generateInternalMeterId('electricity');
  const waterId = generateInternalMeterId('water');
  assert.match(elecId, /^SM-ELEC-[A-F0-9]{8}$/);
  assert.match(waterId, /^SM-WATR-[A-F0-9]{8}$/);
  assert.notEqual(elecId, generateInternalMeterId('electricity'));

  const now = new Date('2026-03-15T12:00:00.000Z');
  const faultyHealth = evaluateMeterHealth(
    {
      status: 'faulty',
      isArchived: false,
      lastReadingDate: now,
      scheduledMaintenanceAt: null,
      maintenanceLogs: [],
    },
    [],
    now,
  );
  assert.equal(faultyHealth.status, 'critical');

  const staleHealth = evaluateMeterHealth(
    {
      status: 'active',
      isArchived: false,
      lastReadingDate: new Date('2026-01-01T00:00:00.000Z'),
      scheduledMaintenanceAt: new Date('2026-02-01T00:00:00.000Z'),
      maintenanceLogs: [],
    },
    [],
    now,
  );
  assert.equal(staleHealth.status, 'attention');
  assert.equal(staleHealth.missingReadings, true);
  assert.equal(staleHealth.maintenanceOverdue, true);
});

test('smart meter routes enforce auth, validation, consecutive deltas, duplicates, resets, maintenance and syncs', async t => {
  const owner = new Types.ObjectId();
  const other = new Types.ObjectId();
  const now = new Date('2026-03-15T12:00:00.000Z');
  t.mock.timers.enable({ apis: ['Date'], now });

  const metersStore: Array<Record<string, unknown> & { _id: Types.ObjectId; userId: Types.ObjectId }> = [];
  const readingsStore: Array<Record<string, unknown> & { _id: Types.ObjectId; userId: Types.ObjectId; meterId: Types.ObjectId }> = [];
  const consumptionStore: Array<Record<string, unknown> & { _id: Types.ObjectId; user: Types.ObjectId }> = [];
  const alertsStore: Array<IAlert & { _id: Types.ObjectId }> = [];
  const notificationsStore: Array<INotification & { _id: Types.ObjectId }> = [];
  const remindersStore: Array<Record<string, unknown> & { _id: Types.ObjectId }> = [];

  t.mock.method(SmartMeter.collection, 'find', (filter: Record<string, unknown>) => {
    const filtered = metersStore.filter(m =>
      (!filter.userId || m.userId.equals(filter.userId as Types.ObjectId)) &&
      (filter.isArchived === undefined || m.isArchived === filter.isArchived) &&
      (!filter.utility || m.utility === filter.utility) &&
      (!filter.status || m.status === filter.status),
    );
    const cursor = {
      sort: () => cursor,
      skip: () => cursor,
      limit: () => cursor,
      toArray: async () => filtered,
    };
    return cursor;
  });
  t.mock.method(SmartMeter.collection, 'countDocuments', async (filter: Record<string, unknown>) =>
    metersStore.filter(m =>
      (!filter.userId || m.userId.equals(filter.userId as Types.ObjectId)) &&
      (filter.isArchived === undefined || m.isArchived === filter.isArchived),
    ).length,
  );
  t.mock.method(SmartMeter.collection, 'findOne', async (filter: { _id?: Types.ObjectId; userId?: Types.ObjectId }) =>
    metersStore.find(m =>
      (!filter._id || m._id.equals(filter._id)) &&
      (!filter.userId || m.userId.equals(filter.userId)),
    ) ?? null,
  );
  t.mock.method(SmartMeter.collection, 'insertOne', async (doc: Record<string, unknown> & { _id: Types.ObjectId; userId: Types.ObjectId }) => {
    metersStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });
  t.mock.method(SmartMeter.collection, 'updateOne', async (filter: { _id: Types.ObjectId }, update: { $set?: Record<string, unknown> }) => {
    const target = metersStore.find(m => m._id.equals(filter._id));
    if (target && update.$set) {
      Object.assign(target, update.$set);
      return { matchedCount: 1, modifiedCount: 1 };
    }
    return { matchedCount: 0, modifiedCount: 0 };
  });

  t.mock.method(MeterReading.collection, 'find', (filter: { userId?: Types.ObjectId; meterId?: unknown }) => {
    const filtered = readingsStore.filter(r => {
      if (filter.userId && !r.userId.equals(filter.userId)) return false;
      if (filter.meterId instanceof Types.ObjectId && !r.meterId.equals(filter.meterId)) return false;
      return true;
    });
    const cursor = {
      sort: () => cursor,
      skip: () => cursor,
      limit: () => cursor,
      toArray: async () => [...filtered].sort((a, b) => new Date(b.readingDate as Date).getTime() - new Date(a.readingDate as Date).getTime()),
    };
    return cursor;
  });
  t.mock.method(MeterReading.collection, 'countDocuments', async () => readingsStore.length);
  t.mock.method(MeterReading.collection, 'insertOne', async (doc: Record<string, unknown> & { _id: Types.ObjectId; userId: Types.ObjectId; meterId: Types.ObjectId }) => {
    readingsStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });

  t.mock.method(Consumption.collection, 'insertOne', async (doc: Record<string, unknown> & { _id: Types.ObjectId; user: Types.ObjectId }) => {
    if (consumptionStore.some(c =>
      c.user.equals(doc.user) &&
      c.utility === doc.utility &&
      new Date(c.periodStart as Date).getTime() === new Date(doc.periodStart as Date).getTime(),
    )) {
      throw Object.assign(new Error('duplicate consumption'), { code: 11000 });
    }
    consumptionStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });

  t.mock.method(Alert.collection, 'find', () => {
    const cursor = { sort: () => cursor, limit: () => cursor, toArray: async () => alertsStore };
    return cursor;
  });
  t.mock.method(Alert.collection, 'updateOne', async () => ({ matchedCount: 0 }));
  t.mock.method(Alert.collection, 'insertOne', async (doc: IAlert & { _id: Types.ObjectId }) => {
    alertsStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });

  t.mock.method(Notification.collection, 'insertOne', async (doc: INotification & { _id: Types.ObjectId }) => {
    if (doc.dedupeKey && notificationsStore.some(n => n.userId.equals(doc.userId) && n.dedupeKey === doc.dedupeKey)) {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    }
    notificationsStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });

  t.mock.method(Reminder.collection, 'insertOne', async (doc: Record<string, unknown> & { _id: Types.ObjectId }) => {
    remindersStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });

  let currentUser: string | null = null;
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    if (currentUser) Object.assign(req, { user: { id: currentUser } });
    next();
  });
  app.use('/api/meters', router);
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/meters`;

  // Auth enforcement
  assert.equal((await fetch(baseUrl)).status, 401);
  assert.equal((await fetch(baseUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);

  currentUser = owner.toString();

  // Registration validation
  assert.equal((await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bad', utility: 'electricity', unit: 'L' }),
  })).status, 400);

  const regRes = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Main Panel',
      utility: 'electricity',
      unit: 'kWh',
      initialReading: 100,
      location: 'Basement',
    }),
  });
  assert.equal(regRes.status, 201);
  const createdMeter = (await regRes.json()).data;
  assert.match(createdMeter.internalMeterId, /^SM-ELEC-/);
  const meterId = createdMeter._id as string;

  // Consecutive readings & consumption delta + Consumption sync
  const r1 = await fetch(`${baseUrl}/${meterId}/readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readingDate: '2026-03-10', readingValue: 110, readingType: 'regular' }),
  });
  assert.equal(r1.status, 201);
  const r1Data = (await r1.json()).data;
  assert.equal(r1Data.reading.consumptionDelta, 10);
  assert.equal(r1Data.consumptionSynced, true);

  // Duplicate reading on same day -> 409
  const dupRes = await fetch(`${baseUrl}/${meterId}/readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readingDate: '2026-03-10', readingValue: 112, readingType: 'regular' }),
  });
  assert.equal(dupRes.status, 409);

  // Negative or lower regular reading -> 400
  assert.equal((await fetch(`${baseUrl}/${meterId}/readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readingDate: '2026-03-11', readingValue: -5, readingType: 'regular' }),
  })).status, 400);
  assert.equal((await fetch(`${baseUrl}/${meterId}/readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readingDate: '2026-03-11', readingValue: 90, readingType: 'regular' }),
  })).status, 400);

  // Second normal reading + third abnormal spike reading triggers alert + notification
  await fetch(`${baseUrl}/${meterId}/readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readingDate: '2026-03-11', readingValue: 120, readingType: 'regular' }),
  });
  const spikeRes = await fetch(`${baseUrl}/${meterId}/readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readingDate: '2026-03-12', readingValue: 170, readingType: 'regular' }),
  });
  assert.equal(spikeRes.status, 201);
  const spikeData = (await spikeRes.json()).data;
  assert.equal(spikeData.reading.consumptionDelta, 50);
  assert.equal(spikeData.reading.isAbnormal, true);
  assert.equal(spikeData.alertCreated, true);
  assert.equal(alertsStore.length, 1);

  // Meter replacement resets baseline and computes final old leg + new counter leg
  const replaceRes = await fetch(`${baseUrl}/${meterId}/readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      readingDate: '2026-03-14',
      readingValue: 5,
      readingType: 'replacement',
      finalOldReading: 180,
    }),
  });
  assert.equal(replaceRes.status, 201);
  const replaceData = (await replaceRes.json()).data;
  assert.equal(replaceData.reading.consumptionDelta, 15);
  assert.equal(replaceData.meter.replacementCount, 1);

  // Duplicate Consumption date handled gracefully if Consumption already exists for that day
  const sameDayReset = await fetch(`${baseUrl}/${meterId}/readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readingDate: '2026-03-14', readingValue: 2, readingType: 'reset' }),
  });
  assert.equal(sameDayReset.status, 201);
  assert.equal((await sameDayReset.json()).data.consumptionDuplicateSkipped, true);

  // Maintenance scheduling creates Reminder + Notification
  const maintRes = await fetch(`${baseUrl}/${meterId}/maintenance`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Calibration Check', scheduledAt: '2026-04-01T09:00:00Z', technician: 'Tech A' }),
  });
  assert.equal(maintRes.status, 201);
  assert.equal(remindersStore.length, 1);

  // Ownership check: other user cannot access or mutate owner meter
  currentUser = other.toString();
  assert.equal((await fetch(`${baseUrl}/${meterId}`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/${meterId}/archive`, { method: 'POST' })).status, 404);
  assert.equal((await fetch(`${baseUrl}/${meterId}/readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readingDate: '2026-03-15', readingValue: 10, readingType: 'regular' }),
  })).status, 404);

  // CSV Export
  currentUser = owner.toString();
  const exportRes = await fetch(`${baseUrl}/readings/export`);
  assert.equal(exportRes.status, 200);
  const csv = await exportRes.text();
  assert.match(csv, /Main Panel/);
  assert.match(csv, /SM-ELEC-/);
});
