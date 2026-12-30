import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { Bill } from '../src/models/bill.model.js';
import { Notification, type INotification } from '../src/models/notification.model.js';
import { Reminder, type IReminder } from '../src/models/reminder.model.js';
import router from '../src/routes/reminders.routes.js';
import { calculateNextRunAt } from '../src/services/reminder-schedule.util.js';
import { executeDueReminders, scheduleUpcomingBillReminders } from '../src/services/reminder.service.js';

type StoredReminder = IReminder & { _id: Types.ObjectId; createdAt: Date; updatedAt: Date };

function setupReminderDbMock(t: test.TestContext, store: StoredReminder[], notifications: Array<INotification & { _id: Types.ObjectId }>) {
  t.mock.method(Reminder.collection, 'insertOne', async (doc: StoredReminder) => {
    const now = new Date();
    const row = { ...doc, createdAt: doc.createdAt ?? now, updatedAt: doc.updatedAt ?? now };
    store.push(row);
    return { acknowledged: true, insertedId: row._id };
  });

  t.mock.method(Reminder.collection, 'find', (filter: {
    userId?: Types.ObjectId;
    status?: string;
    nextRunAt?: { $lte?: Date };
  }) => {
    let items = store.filter(r =>
      (!filter.userId || r.userId.equals(filter.userId)) &&
      (!filter.status || r.status === filter.status) &&
      (!filter.nextRunAt?.$lte || (r.nextRunAt && r.nextRunAt <= filter.nextRunAt.$lte)),
    );
    return { toArray: async () => items };
  });

  t.mock.method(Reminder.collection, 'findOne', async (filter: { _id: Types.ObjectId; userId: Types.ObjectId }) =>
    store.find(r => r._id.equals(filter._id) && r.userId.equals(filter.userId)) ?? null);

  t.mock.method(Reminder.collection, 'updateOne', async (
    filter: { _id: Types.ObjectId; userId: Types.ObjectId; status?: string; 'executionHistory.executionKey'?: { $ne: string } },
    update: {
      $set?: Partial<StoredReminder>;
      $unset?: Record<string, number>;
      $push?: { executionHistory: StoredReminder['executionHistory'][number] };
    },
  ) => {
    const row = store.find(r =>
      r._id.equals(filter._id) &&
      r.userId.equals(filter.userId) &&
      (!filter.status || r.status === filter.status));
    if (!row) return { matchedCount: 0, modifiedCount: 0 };
    const key = filter['executionHistory.executionKey']?.$ne;
    if (key && row.executionHistory.some(h => h.executionKey === key)) {
      return { matchedCount: 0, modifiedCount: 0 };
    }
    if (update.$set) Object.assign(row, update.$set);
    if (update.$unset?.lastError) delete row.lastError;
    if (update.$push?.executionHistory) row.executionHistory.push(update.$push.executionHistory);
    return { matchedCount: 1, modifiedCount: 1 };
  });

  t.mock.method(Reminder.collection, 'findOneAndDelete', async (filter: { _id: Types.ObjectId; userId: Types.ObjectId }) => {
    const idx = store.findIndex(r => r._id.equals(filter._id) && r.userId.equals(filter.userId));
    if (idx < 0) return null;
    const [removed] = store.splice(idx, 1);
    return removed;
  });

  t.mock.method(Notification.collection, 'insertOne', async (doc: INotification & { _id: Types.ObjectId }) => {
    if (doc.dedupeKey && notifications.some(n => n.userId.equals(doc.userId) && n.dedupeKey === doc.dedupeKey)) {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    }
    notifications.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });
}

test('recurring schedule calculation handles once, daily, weekly, monthly clamping and timezone validation', () => {
  const anchor = new Date('2026-01-31T09:00:00.000Z');
  assert.equal(calculateNextRunAt({ anchor, frequency: 'ONCE', after: anchor }), null);

  const nextDay = calculateNextRunAt({ anchor, frequency: 'DAILY', interval: 2, after: anchor });
  assert.equal(nextDay?.toISOString(), '2026-02-02T09:00:00.000Z');

  const nextWeek = calculateNextRunAt({ anchor, frequency: 'WEEKLY', interval: 1, after: anchor });
  assert.equal(nextWeek?.toISOString(), '2026-02-07T09:00:00.000Z');

  const nextMonth = calculateNextRunAt({ anchor, frequency: 'MONTHLY', interval: 1, after: anchor });
  assert.equal(nextMonth?.toISOString(), '2026-02-28T09:00:00.000Z');

  assert.throws(
    () => calculateNextRunAt({ anchor, frequency: 'DAILY', timeZone: 'Mars/Olympus', after: anchor }),
    /Invalid IANA time zone/,
  );
});

test('reminder APIs enforce auth, ownership, validation, snooze, pause, resume and deletion', async t => {
  const owner = new Types.ObjectId();
  const other = new Types.ObjectId();
  const store: StoredReminder[] = [];
  const notifications: Array<INotification & { _id: Types.ObjectId }> = [];
  setupReminderDbMock(t, store, notifications);

  let currentUser: string | null = null;
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    if (currentUser) Object.assign(req, { user: { id: currentUser } });
    next();
  });
  app.use('/api/reminders', router);
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/reminders`;

  // Unauthorized
  assert.equal((await fetch(baseUrl)).status, 401);
  assert.equal((await fetch(baseUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Test', message: 'Body', frequency: 'ONCE', scheduledAt: '2026-04-01T10:00:00Z' }),
  })).status, 401);

  currentUser = owner.toString();

  // Validation errors
  assert.equal((await fetch(baseUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Bad TZ', message: 'Body', frequency: 'DAILY', timeZone: 'Bad/Zone', scheduledAt: '2026-04-01T10:00:00Z' }),
  })).status, 400);
  assert.equal((await fetch(baseUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Bad Lead', message: 'Body', type: 'BILL_DUE', daysBeforeDue: [2], frequency: 'ONCE', scheduledAt: '2026-04-01T10:00:00Z' }),
  })).status, 400);

  // Create valid reminder
  const createRes = await fetch(baseUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Electricity Check',
      message: 'Check meter reading',
      type: 'CUSTOM',
      frequency: 'WEEKLY',
      interval: 1,
      priority: 'HIGH',
      timeZone: 'UTC',
      scheduledAt: '2026-04-01T08:00:00.000Z',
    }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).data as StoredReminder;
  const id = String(created._id);

  // Other user's reminder cannot be modified
  store.push({
    ...created,
    _id: new Types.ObjectId(),
    userId: other,
    title: 'Other Reminder',
  });
  const otherId = String(store[1]._id);
  assert.equal((await fetch(`${baseUrl}/${otherId}/pause`, { method: 'POST' })).status, 404);

  // Pause & resume
  const pauseRes = await fetch(`${baseUrl}/${id}/pause`, { method: 'POST' });
  assert.equal((await pauseRes.json()).data.status, 'PAUSED');

  const resumeRes = await fetch(`${baseUrl}/${id}/resume`, { method: 'POST' });
  assert.equal((await resumeRes.json()).data.status, 'SCHEDULED');

  // Snooze
  const snoozeRes = await fetch(`${baseUrl}/${id}/snooze`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ minutes: 30 }),
  });
  assert.equal(snoozeRes.status, 200);
  assert.ok((await snoozeRes.json()).data.snoozedUntil);

  // List & summary
  const listRes = await (await fetch(baseUrl)).json();
  assert.equal(listRes.data.length, 1);
  assert.equal(listRes.summary.upcoming, 1);

  // Delete
  assert.equal((await fetch(`${baseUrl}/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await (await fetch(baseUrl)).json()).data.length, 0);
});

test('reminder execution prevents duplicates, handles bounded retries and syncs 1, 3, 5, 7 day bill reminders', async t => {
  const owner = new Types.ObjectId();
  const store: StoredReminder[] = [];
  const notifications: Array<INotification & { _id: Types.ObjectId }> = [];
  setupReminderDbMock(t, store, notifications);

  const now = new Date('2026-03-10T10:00:00.000Z');
  const dueOneId = new Types.ObjectId();
  const failingId = new Types.ObjectId();

  store.push(
    {
      _id: dueOneId,
      userId: owner,
      title: 'One-Time Check',
      message: 'Check water tank',
      type: 'CUSTOM',
      frequency: 'ONCE',
      interval: 1,
      daysBeforeDue: [],
      priority: 'HIGH',
      timeZone: 'UTC',
      scheduledAt: new Date('2026-03-10T09:00:00.000Z'),
      nextRunAt: new Date('2026-03-10T09:00:00.000Z'),
      snoozedUntil: null,
      status: 'SCHEDULED',
      retryCount: 0,
      maxRetries: 1,
      executionHistory: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      _id: failingId,
      userId: owner,
      title: 'Failing Reminder',
      message: 'Should fail after maxRetries',
      type: 'CUSTOM',
      frequency: 'DAILY',
      interval: 1,
      daysBeforeDue: [],
      priority: 'MEDIUM',
      timeZone: 'UTC',
      scheduledAt: new Date('2026-03-10T08:00:00.000Z'),
      nextRunAt: new Date('2026-03-10T08:00:00.000Z'),
      snoozedUntil: null,
      status: 'SCHEDULED',
      retryCount: 1,
      maxRetries: 1,
      executionHistory: [],
      createdAt: now,
      updatedAt: now,
    },
  );

  const res = await executeDueReminders({
    userId: owner.toString(),
    now,
    notify: async input => {
      if (input.title === 'Failing Reminder') throw new Error('Transient delivery error');
      const id = new Types.ObjectId();
      notifications.push({
        _id: id,
        userId: owner,
        title: input.title,
        message: input.message,
        category: input.category,
        priority: input.priority,
        isRead: false,
        isArchived: false,
        dedupeKey: input.dedupeKey,
      } as INotification & { _id: Types.ObjectId });
      return { created: true, notification: { _id: id } };
    },
  });

  assert.equal(res.executed, 1);
  assert.equal(res.failed, 1);
  assert.equal(store[0].status, 'COMPLETED');
  assert.equal(store[0].executionHistory.length, 1);
  assert.equal(store[1].status, 'FAILED');
  assert.equal(store[1].retryCount, 2);

  // Duplicate execution prevention on re-run
  store[0].status = 'SCHEDULED';
  store[0].nextRunAt = new Date('2026-03-10T09:00:00.000Z');
  const dupRun = await executeDueReminders({ userId: owner.toString(), now });
  assert.equal(dupRun.executed, 0);
  assert.equal(notifications.length, 1);

  // 1, 3, 5, 7 day bill lead reminders
  const bills = [1, 3, 5, 7, 2].map((days, idx) => ({
    _id: new Types.ObjectId(),
    userId: owner,
    title: `Bill ${idx}`,
    utilityType: 'electricity',
    amount: 50,
    currency: 'USD',
    dueDate: new Date(Date.UTC(2026, 2, 10 + days)),
    status: 'unpaid',
    paidDate: null,
  }));
  t.mock.method(Bill.collection, 'find', () => ({ toArray: async () => bills }));

  const billSync1 = await scheduleUpcomingBillReminders(owner.toString(), [1, 3, 5, 7], now);
  assert.equal(billSync1.triggered, 4);
  const billSync2 = await scheduleUpcomingBillReminders(owner.toString(), [1, 3, 5, 7], now);
  assert.equal(billSync2.triggered, 0);
  assert.equal(billSync2.skipped, 4);
});
