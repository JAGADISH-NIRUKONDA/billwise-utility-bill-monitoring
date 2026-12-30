import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { Alert, type AlertPriority } from '../src/models/alert.model.js';
import router from '../src/routes/alerts.routes.js';
import {
  calculateAutomaticPriority, evaluateAlertEscalation, runAlertEscalations,
  sortAlertsByPriority, summarizeAlertPriorities,
} from '../src/services/alert-priority.service.js';

test('automatic priority calculation covers overdue bills, upcoming bills, anomalies and usage thresholds', () => {
  assert.equal(calculateAutomaticPriority({ category: 'OVERDUE_BILL', daysOverdue: 1 }), 'LOW');
  assert.equal(calculateAutomaticPriority({ category: 'OVERDUE_BILL', daysOverdue: 4 }), 'MEDIUM');
  assert.equal(calculateAutomaticPriority({ category: 'OVERDUE_BILL', daysOverdue: 8 }), 'HIGH');
  assert.equal(calculateAutomaticPriority({ category: 'OVERDUE_BILL', daysOverdue: 15 }), 'CRITICAL');

  assert.equal(calculateAutomaticPriority({ category: 'UPCOMING_BILL', daysUntilDue: 7 }), 'LOW');
  assert.equal(calculateAutomaticPriority({ category: 'UPCOMING_BILL', daysUntilDue: 3 }), 'MEDIUM');
  assert.equal(calculateAutomaticPriority({ category: 'UPCOMING_BILL', daysUntilDue: 1 }), 'HIGH');
  assert.equal(calculateAutomaticPriority({ category: 'UPCOMING_BILL', daysUntilDue: 0 }), 'CRITICAL');

  assert.equal(calculateAutomaticPriority({ category: 'USAGE_ANOMALY', percentageDeviation: 25 }), 'LOW');
  assert.equal(calculateAutomaticPriority({ category: 'USAGE_ANOMALY', percentageDeviation: 45 }), 'MEDIUM');
  assert.equal(calculateAutomaticPriority({ category: 'USAGE_ANOMALY', percentageDeviation: 75 }), 'HIGH');
  assert.equal(calculateAutomaticPriority({ category: 'USAGE_ANOMALY', percentageDeviation: 120 }), 'CRITICAL');

  assert.equal(calculateAutomaticPriority({ category: 'HIGH_CONSUMPTION', usageRatio: 0.8 }), 'LOW');
  assert.equal(calculateAutomaticPriority({ category: 'HIGH_CONSUMPTION', usageRatio: 0.95 }), 'MEDIUM');
  assert.equal(calculateAutomaticPriority({ category: 'HIGH_CONSUMPTION', usageRatio: 1.2 }), 'HIGH');
  assert.equal(calculateAutomaticPriority({ category: 'HIGH_CONSUMPTION', usageRatio: 1.6 }), 'CRITICAL');

  assert.equal(calculateAutomaticPriority({ category: 'GENERAL', requestedPriority: 'CRITICAL' }), 'CRITICAL');
});

test('priority sorting and summary counts handle all four levels', () => {
  const sample = [
    { priority: 'LOW' as AlertPriority, isRead: false, createdAt: '2026-03-01T00:00:00Z' },
    { priority: 'CRITICAL' as AlertPriority, isRead: false, createdAt: '2026-03-02T00:00:00Z' },
    { priority: 'MEDIUM' as AlertPriority, isRead: true, createdAt: '2026-03-03T00:00:00Z' },
    { priority: 'HIGH' as AlertPriority, isRead: false, createdAt: '2026-03-04T00:00:00Z' },
  ];
  assert.deepEqual(summarizeAlertPriorities(sample), {
    total: 4,
    unread: 3,
    byPriority: { LOW: 1, MEDIUM: 1, HIGH: 1, CRITICAL: 1 },
  });
  assert.deepEqual(sortAlertsByPriority(sample, 'desc').map(a => a.priority), ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
  assert.deepEqual(sortAlertsByPriority(sample, 'asc').map(a => a.priority), ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
});

test('escalation rules evaluate age and prevent duplicate escalations', async t => {
  const userId = new Types.ObjectId();
  const alertId = new Types.ObjectId();
  const now = new Date('2026-03-15T12:00:00.000Z');
  const createdOld = new Date('2026-03-05T12:00:00.000Z');

  const docs: Array<{
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    title: string;
    category: 'OVERDUE_BILL' | 'HIGH_CONSUMPTION';
    priority: AlertPriority;
    isRead: boolean;
    createdAt: Date;
    supersededAt?: Date;
    priorityHistory: Array<{ escalationKey?: string; toPriority: AlertPriority; reason: string; source: string }>;
  }> = [
    {
      _id: alertId,
      userId,
      title: 'Overdue Water Bill',
      category: 'OVERDUE_BILL',
      priority: 'HIGH',
      isRead: false,
      createdAt: createdOld,
      priorityHistory: [],
    },
    {
      _id: new Types.ObjectId(),
      userId,
      title: 'Read Consumption Alert',
      category: 'HIGH_CONSUMPTION',
      priority: 'LOW',
      isRead: true,
      createdAt: createdOld,
      priorityHistory: [],
    },
  ];

  assert.equal(evaluateAlertEscalation(docs[1], now), null);
  const decision = evaluateAlertEscalation(docs[0], now);
  assert.equal(decision?.targetPriority, 'CRITICAL');

  t.mock.method(Alert.collection, 'find', () => ({ toArray: async () => docs.filter(d => !d.isRead) }));
  t.mock.method(Alert.collection, 'updateOne', async (
    filter: { _id: Types.ObjectId; 'priorityHistory.escalationKey'?: { $ne: string } },
    update: { $set: { priority: AlertPriority }; $push: { priorityHistory: { escalationKey?: string; toPriority: AlertPriority; reason: string; source: string } } },
  ) => {
    const doc = docs.find(d => d._id.equals(filter._id));
    if (!doc) return { modifiedCount: 0 };
    const key = filter['priorityHistory.escalationKey']?.$ne;
    if (key && doc.priorityHistory.some(h => h.escalationKey === key)) {
      return { modifiedCount: 0 };
    }
    doc.priority = update.$set.priority;
    doc.priorityHistory.push(update.$push.priorityHistory);
    return { modifiedCount: 1 };
  });

  const firstRun = await runAlertEscalations(userId.toString(), now);
  assert.equal(firstRun.escalated, 1);
  assert.equal(docs[0].priority, 'CRITICAL');
  assert.equal(docs[0].priorityHistory.length, 1);

  const secondRun = await runAlertEscalations(userId.toString(), now);
  assert.equal(secondRun.escalated, 0);
  assert.equal(docs[0].priorityHistory.length, 1);
});

test('alert priority endpoints enforce auth, ownership, validation, filtering and sorting', async t => {
  const owner = new Types.ObjectId();
  const other = new Types.ObjectId();
  let currentUser: string | null = null;

  const app = express();
  app.use(express.json(), (req, _res, next) => {
    if (currentUser) Object.assign(req, { user: { id: currentUser } });
    next();
  });
  app.use('/api/alerts', router);
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/alerts`;

  const docs = [
    {
      _id: new Types.ObjectId(),
      userId: owner,
      title: 'Low Notice',
      message: 'Check meter',
      category: 'GENERAL',
      priority: 'LOW' as AlertPriority,
      isRead: false,
      createdAt: new Date('2026-03-10T10:00:00Z'),
      priorityHistory: [{ toPriority: 'LOW', reason: 'Init', source: 'AUTO', changedAt: new Date('2026-03-10T10:00:00Z') }],
    },
    {
      _id: new Types.ObjectId(),
      userId: owner,
      title: 'Critical Overdue',
      message: 'Bill 16 days overdue',
      category: 'OVERDUE_BILL',
      priority: 'CRITICAL' as AlertPriority,
      isRead: false,
      createdAt: new Date('2026-03-09T10:00:00Z'),
      priorityHistory: [{ toPriority: 'CRITICAL', reason: 'Overdue', source: 'AUTO', changedAt: new Date('2026-03-09T10:00:00Z') }],
    },
    {
      _id: new Types.ObjectId(),
      userId: other,
      title: 'Other User Alert',
      message: 'Private',
      category: 'GENERAL',
      priority: 'HIGH' as AlertPriority,
      isRead: false,
      createdAt: new Date('2026-03-11T10:00:00Z'),
      priorityHistory: [],
    },
  ];

  t.mock.method(Alert.collection, 'find', (filter: { userId?: Types.ObjectId }) => ({
    toArray: async () => docs.filter(d => !filter.userId || d.userId.equals(filter.userId)),
  }));
  t.mock.method(Alert.collection, 'countDocuments', async (filter: { userId?: Types.ObjectId; isRead?: boolean }) =>
    docs.filter(d => (!filter.userId || d.userId.equals(filter.userId)) && (filter.isRead === undefined || d.isRead === filter.isRead)).length);
  t.mock.method(Alert.collection, 'findOne', async (filter: { _id: Types.ObjectId; userId: Types.ObjectId }) =>
    docs.find(d => d._id.equals(filter._id) && d.userId.equals(filter.userId)) ?? null);
  t.mock.method(Alert.collection, 'updateOne', async (
    filter: { _id: Types.ObjectId; userId: Types.ObjectId },
    update: { $set?: { priority: AlertPriority }; $push?: { priorityHistory: typeof docs[number]['priorityHistory'][number] } },
  ) => {
    const doc = docs.find(d => d._id.equals(filter._id) && d.userId.equals(filter.userId));
    if (!doc) return { matchedCount: 0, modifiedCount: 0 };
    if (update.$set) doc.priority = update.$set.priority;
    if (update.$push) doc.priorityHistory.push(update.$push.priorityHistory);
    return { matchedCount: 1, modifiedCount: 1 };
  });

  // Auth enforcement
  assert.equal((await fetch(`${baseUrl}/summary`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/${docs[0]._id}/priority`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ priority: 'HIGH' }),
  })).status, 401);
  assert.equal((await fetch(`${baseUrl}/escalate`, { method: 'POST' })).status, 401);

  currentUser = owner.toString();

  // Invalid inputs
  assert.equal((await fetch(`${baseUrl}?priority=URGENT`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/not-an-id/priority`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ priority: 'HIGH' }),
  })).status, 400);
  assert.equal((await fetch(`${baseUrl}/${docs[0]._id}/priority`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ priority: 'URGENT' }),
  })).status, 400);

  // Ownership check on another user's alert
  assert.equal((await fetch(`${baseUrl}/${docs[2]._id}/priority`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ priority: 'CRITICAL' }),
  })).status, 404);
  assert.equal((await fetch(`${baseUrl}/${docs[2]._id}/history`)).status, 404);

  // Filtering and priority sorting
  const sortedRes = await fetch(`${baseUrl}?sortBy=priority&sortOrder=desc`);
  assert.equal(sortedRes.status, 200);
  const sortedBody = await sortedRes.json();
  assert.deepEqual(sortedBody.data.map((d: { priority: string }) => d.priority), ['CRITICAL', 'LOW']);
  assert.deepEqual(sortedBody.summary, { total: 2, unread: 2, byPriority: { LOW: 1, MEDIUM: 0, HIGH: 0, CRITICAL: 1 } });

  const filteredRes = await fetch(`${baseUrl}?priority=CRITICAL`);
  assert.equal((await filteredRes.json()).data.length, 1);

  // Manual priority update & history
  const patchRes = await fetch(`${baseUrl}/${docs[0]._id}/priority`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ priority: 'HIGH', reason: 'Escalated by manager' }),
  });
  assert.equal(patchRes.status, 200);
  const patchBody = await patchRes.json();
  assert.equal(patchBody.changed, true);
  assert.equal(patchBody.data.priority, 'HIGH');
  assert.equal(docs[0].priorityHistory.length, 2);

  const histRes = await fetch(`${baseUrl}/history`);
  assert.equal(histRes.status, 200);
  assert.equal((await histRes.json()).data.length, 3);
});
