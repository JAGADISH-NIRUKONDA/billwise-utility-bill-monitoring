import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { Alert } from '../src/models/alert.model.js';
import { Bill } from '../src/models/bill.model.js';
import { Notification, type INotification } from '../src/models/notification.model.js';
import router from '../src/routes/notifications.routes.js';
import { createGoalNotification, syncUserNotifications } from '../src/services/notification.service.js';

type StoredNotification = INotification & { _id: Types.ObjectId; createdAt: Date; updatedAt: Date };

function setupDbMock(t: test.TestContext, store: StoredNotification[]) {
  t.mock.method(Notification.collection, 'insertOne', async (doc: StoredNotification) => {
    if (doc.dedupeKey && store.some(n => n.userId.equals(doc.userId) && n.dedupeKey === doc.dedupeKey)) {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    }
    const now = new Date();
    const row = { ...doc, createdAt: doc.createdAt ?? now, updatedAt: doc.updatedAt ?? now };
    store.push(row);
    return { acknowledged: true, insertedId: row._id };
  });

  t.mock.method(Notification.collection, 'find', (filter: {
    userId: Types.ObjectId;
    isArchived?: boolean;
    isRead?: boolean;
    category?: string;
    priority?: string;
    createdAt?: { $gte?: Date; $lte?: Date };
    $or?: Array<{ title?: RegExp; message?: RegExp }>;
  }, options?: { skip?: number; limit?: number }) => {
    let items = store.filter(n => n.userId.equals(filter.userId));
    if (filter.isArchived !== undefined) items = items.filter(n => n.isArchived === filter.isArchived);
    if (filter.isRead !== undefined) items = items.filter(n => n.isRead === filter.isRead);
    if (filter.category) items = items.filter(n => n.category === filter.category);
    if (filter.priority) items = items.filter(n => n.priority === filter.priority);
    if (filter.createdAt?.$gte) items = items.filter(n => n.createdAt >= filter.createdAt!.$gte!);
    if (filter.createdAt?.$lte) items = items.filter(n => n.createdAt <= filter.createdAt!.$lte!);
    if (filter.$or) {
      const regex = filter.$or[0]?.title;
      if (regex) items = items.filter(n => regex.test(n.title) || regex.test(n.message));
    }
    items = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    let skipCount = options?.skip ?? 0;
    let limitCount = options?.limit ?? items.length;
    const cursor = {
      sort: () => cursor,
      skip: (s: number) => { skipCount = s; return cursor; },
      limit: (l: number) => { limitCount = l; return cursor; },
      toArray: async () => items.slice(skipCount, skipCount + limitCount),
    };
    return cursor;
  });

  t.mock.method(Notification.collection, 'countDocuments', async (filter: {
    userId: Types.ObjectId;
    isArchived?: boolean;
    isRead?: boolean;
    category?: string;
    priority?: string;
    createdAt?: { $gte?: Date; $lte?: Date };
    $or?: Array<{ title?: RegExp; message?: RegExp }>;
  }) => {
    let items = store.filter(n => n.userId.equals(filter.userId));
    if (filter.isArchived !== undefined) items = items.filter(n => n.isArchived === filter.isArchived);
    if (filter.isRead !== undefined) items = items.filter(n => n.isRead === filter.isRead);
    if (filter.category) items = items.filter(n => n.category === filter.category);
    if (filter.priority) items = items.filter(n => n.priority === filter.priority);
    if (filter.createdAt?.$gte) items = items.filter(n => n.createdAt >= filter.createdAt!.$gte!);
    if (filter.createdAt?.$lte) items = items.filter(n => n.createdAt <= filter.createdAt!.$lte!);
    if (filter.$or) {
      const regex = filter.$or[0]?.title;
      if (regex) items = items.filter(n => regex.test(n.title) || regex.test(n.message));
    }
    return items.length;
  });

  t.mock.method(Notification.collection, 'findOne', async (filter: { _id: Types.ObjectId; userId: Types.ObjectId }) =>
    store.find(n => n._id.equals(filter._id) && n.userId.equals(filter.userId)) ?? null);

  t.mock.method(Notification.collection, 'updateOne', async (
    filter: { _id: Types.ObjectId; userId: Types.ObjectId },
    update: { $set?: Partial<StoredNotification>; $unset?: Record<string, number> },
  ) => {
    const row = store.find(n => n._id.equals(filter._id) && n.userId.equals(filter.userId));
    if (!row) return { matchedCount: 0, modifiedCount: 0 };
    if (update.$set) Object.assign(row, update.$set);
    if (update.$unset?.readAt) delete row.readAt;
    if (update.$unset?.archivedAt) delete row.archivedAt;
    return { matchedCount: 1, modifiedCount: 1 };
  });

  t.mock.method(Notification.collection, 'updateMany', async (
    filter: { _id?: { $in: Types.ObjectId[] }; userId: Types.ObjectId; isRead?: boolean; isArchived?: boolean },
    update: { $set?: Partial<StoredNotification>; $unset?: Record<string, number> },
  ) => {
    const matched = store.filter(n =>
      n.userId.equals(filter.userId) &&
      (!filter._id || filter._id.$in.some(id => id.equals(n._id))) &&
      (filter.isRead === undefined || n.isRead === filter.isRead) &&
      (filter.isArchived === undefined || n.isArchived === filter.isArchived));
    for (const row of matched) {
      if (update.$set) Object.assign(row, update.$set);
      if (update.$unset?.readAt) delete row.readAt;
      if (update.$unset?.archivedAt) delete row.archivedAt;
    }
    return { matchedCount: matched.length, modifiedCount: matched.length };
  });

  t.mock.method(Notification.collection, 'findOneAndDelete', async (
    filter: { _id: Types.ObjectId; userId: Types.ObjectId },
  ) => {
    const idx = store.findIndex(n => n._id.equals(filter._id) && n.userId.equals(filter.userId));
    if (idx < 0) return null;
    const [removed] = store.splice(idx, 1);
    return removed;
  });

  t.mock.method(Notification.collection, 'deleteMany', async (
    filter: { _id: { $in: Types.ObjectId[] }; userId: Types.ObjectId },
  ) => {
    let deletedCount = 0;
    for (let i = store.length - 1; i >= 0; i--) {
      if (store[i].userId.equals(filter.userId) && filter._id.$in.some(id => id.equals(store[i]._id))) {
        store.splice(i, 1);
        deletedCount++;
      }
    }
    return { deletedCount };
  });
}

test('notification APIs enforce auth, ownership, duplicate prevention, filtering, pagination and unread counts', async t => {
  const owner = new Types.ObjectId();
  const other = new Types.ObjectId();
  const store: StoredNotification[] = [];
  setupDbMock(t, store);

  let currentUser: string | null = null;
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    if (currentUser) Object.assign(req, { user: { id: currentUser } });
    next();
  });
  app.use('/api/notifications', router);
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/notifications`;

  // Unauthorized checks
  assert.equal((await fetch(baseUrl)).status, 401);
  assert.equal((await fetch(`${baseUrl}/unread-count`)).status, 401);
  assert.equal((await fetch(baseUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Hi', message: 'Test', category: 'SYSTEM' }),
  })).status, 401);

  currentUser = owner.toString();

  // Creation + duplicate prevention
  const createRes = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Electricity Spike',
      message: 'Usage exceeded expected baseline.',
      category: 'CONSUMPTION_ANOMALY',
      priority: 'HIGH',
      dedupeKey: 'anomaly:2026-03-15',
    }),
  });
  assert.equal(createRes.status, 201);
  const createdId = (await createRes.json()).data._id as string;

  const dupRes = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Electricity Spike',
      message: 'Usage exceeded expected baseline.',
      category: 'CONSUMPTION_ANOMALY',
      priority: 'HIGH',
      dedupeKey: 'anomaly:2026-03-15',
    }),
  });
  assert.equal(dupRes.status, 409);

  // Goal notification creation + idempotency
  const goal1 = await createGoalNotification({
    userId: owner.toString(), utility: 'Water', current: 1200, goal: 1000, unit: 'L', month: '2026-03',
  });
  assert.equal(goal1.created, true);
  const goal2 = await createGoalNotification({
    userId: owner.toString(), utility: 'Water', current: 1200, goal: 1000, unit: 'L', month: '2026-03',
  });
  assert.equal(goal2.created, false);

  // Add another user's notification + extra owner notifications for pagination/filtering
  store.push({
    _id: new Types.ObjectId(),
    userId: other,
    title: 'Other user secret',
    message: 'Private',
    category: 'SYSTEM',
    priority: 'CRITICAL',
    isRead: false,
    isArchived: false,
    createdAt: new Date('2026-03-15T12:00:00Z'),
    updatedAt: new Date('2026-03-15T12:00:00Z'),
  });
  const extra = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Upcoming Water Bill',
      message: 'Due in 3 days',
      category: 'BILL_REMINDER',
      priority: 'MEDIUM',
    }),
  });
  const extraId = (await extra.json()).data._id as string;

  // Unread count should only count owner's non-archived unread notifications (3)
  const countRes = await fetch(`${baseUrl}/unread-count`);
  assert.equal((await countRes.json()).data.unreadCount, 3);

  // Pagination & filtering
  const page1 = await (await fetch(`${baseUrl}?page=1&limit=2`)).json();
  assert.equal(page1.data.length, 2);
  assert.equal(page1.pagination.total, 3);
  assert.equal(page1.pagination.totalPages, 2);

  const filtered = await (await fetch(`${baseUrl}?category=BILL_REMINDER&priority=MEDIUM&search=Water`)).json();
  assert.equal(filtered.data.length, 1);
  assert.equal(filtered.data[0].title, 'Upcoming Water Bill');

  // Read/unread + ownership check
  assert.equal((await fetch(`${baseUrl}/${store.find(n => n.userId.equals(other))!._id}/read`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isRead: true }),
  })).status, 404);

  const markRead = await fetch(`${baseUrl}/${createdId}/read`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isRead: true }),
  });
  assert.equal(markRead.status, 200);
  assert.equal((await (await fetch(`${baseUrl}/unread-count`)).json()).data.unreadCount, 2);

  // Mark unread
  await fetch(`${baseUrl}/${createdId}/read`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isRead: false }),
  });
  assert.equal((await (await fetch(`${baseUrl}/unread-count`)).json()).data.unreadCount, 3);

  // Archive excludes from unread count & shows in archived tab
  await fetch(`${baseUrl}/${extraId}/archive`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isArchived: true }),
  });
  assert.equal((await (await fetch(`${baseUrl}/unread-count`)).json()).data.unreadCount, 2);
  const archivedList = await (await fetch(`${baseUrl}?tab=archived`)).json();
  assert.equal(archivedList.data.length, 1);

  // Mark all read
  await fetch(`${baseUrl}/read-all`, { method: 'PATCH' });
  assert.equal((await (await fetch(`${baseUrl}/unread-count`)).json()).data.unreadCount, 0);

  // Bulk delete
  const bulkRes = await fetch(`${baseUrl}/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [createdId, extraId], action: 'delete' }),
  });
  assert.equal((await bulkRes.json()).data.affectedCount, 2);

  // Sync bill reminders, overdue alerts, and anomaly alerts idempotently
  const billId = new Types.ObjectId();
  const alertId = new Types.ObjectId();
  t.mock.method(Bill.collection, 'find', () => ({
    toArray: async () => [{
      _id: billId, userId: owner, title: 'Gas', utilityType: 'gas',
      amount: 55, currency: 'USD', dueDate: new Date('2026-03-01T00:00:00Z'), status: 'unpaid', paidDate: null,
    }],
  }));
  t.mock.method(Alert.collection, 'find', () => ({
    toArray: async () => [{
      _id: alertId, userId: owner, title: 'Anomaly', message: 'Spike detected',
      category: 'USAGE_ANOMALY', priority: 'HIGH', createdAt: new Date('2026-03-14T00:00:00Z'),
    }],
  }));
  const sync1 = await syncUserNotifications(owner.toString(), new Date('2026-03-10T12:00:00Z'));
  assert.equal(sync1.created, 2);
  const sync2 = await syncUserNotifications(owner.toString(), new Date('2026-03-10T12:00:00Z'));
  assert.equal(sync2.created, 0);
  assert.equal(sync2.skipped, 2);
});
