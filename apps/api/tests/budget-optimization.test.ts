import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { Alert, type IAlert } from '../src/models/alert.model.js';
import { Bill } from '../src/models/bill.model.js';
import { Budget, type IBudget } from '../src/models/budget.model.js';
import { Consumption } from '../src/models/consumption.js';
import { Notification, type INotification } from '../src/models/notification.model.js';
import { UtilityAccount } from '../src/models/utilityAccount.model.js';
import router from '../src/routes/budget.routes.js';
import {
  computeMonthlySavings,
  evaluateBudgetProjection,
  generateCostOptimizationRecommendations,
  getBudgetOptimizationDashboard,
  parseMonthKey,
  syncBudgetThresholdAlerts,
} from '../src/services/budget-optimization.service.js';
import { calculateBudgetUtilization } from '../src/services/budget-utilization.service.js';
import { DEFAULT_WARNING_THRESHOLDS, evaluateBudgetWarnings } from '../src/services/budget-warning.service.js';

test('budget calculations, projections, MoM savings and 50/75/90/100 thresholds work accurately', () => {
  const win = parseMonthKey('2026-03');
  assert.equal(win.daysInMonth, 31);

  const proj = evaluateBudgetProjection({
    allocatedBudget: 100,
    currentSpent: 90,
    monthStart: win.start,
    monthEnd: win.end,
    now: new Date('2026-03-15T12:00:00.000Z'),
  });
  assert.equal(proj.overrunDetected, true);
  assert.ok(proj.projectedMonthEnd > 100);
  assert.ok(proj.overrunAmount > 0);

  const mom = computeMonthlySavings(120, 150);
  assert.equal(mom.monthOverMonthSavings, 30);
  assert.equal(mom.monthOverMonthSavingsPct, 20);

  // Threshold checks at 50%, 75%, 90%, 100%
  for (const [spent, expectedThreshold] of [
    [55, 50],
    [78, 75],
    [92, 90],
    [110, 100],
  ] as const) {
    const util = calculateBudgetUtilization(
      {
        _id: 'b1',
        currency: 'USD',
        amount: 100,
        allocations: [{ utilityType: 'electricity', allocatedAmount: 100 }],
      },
      { electricity: spent },
    );
    const warnings = evaluateBudgetWarnings('Monthly Plan', util, DEFAULT_WARNING_THRESHOLDS);
    assert.equal(warnings[0]?.threshold, expectedThreshold);
  }

  const recs = generateCostOptimizationRecommendations({
    currency: 'USD',
    daysRemaining: 10,
    utilityBreakdown: [
      {
        utility: 'electricity',
        allocatedBudget: 100,
        actualSpent: 95,
        billedSpent: 95,
        estimatedSpent: 0,
        remainingBudget: 5,
        utilizationPercentage: 95,
        projectedMonthEnd: 140,
        projectedRemaining: -40,
        overrunDetected: true,
        overrunAmount: 40,
        previousMonthSpent: 70,
        monthOverMonthSavings: -25,
        monthOverMonthSavingsPct: -35.71,
        spendingSource: 'bills',
        currentUsage: 0,
        usageUnit: null,
        warningLevel: 'nearly_exhausted',
      },
    ],
  });
  assert.ok(recs.some(r => r.id === 'overrun-electricity'));
  assert.ok(recs.some(r => r.id === 'mom-spike-electricity'));
});

test('budget CRUD, dashboard, ownership, validation and duplicate alert prevention work end-to-end', async t => {
  const owner = new Types.ObjectId();
  const other = new Types.ObjectId();
  const now = new Date('2026-03-15T12:00:00.000Z');
  t.mock.timers.enable({ apis: ['Date'], now });

  const budgetsStore: Array<Record<string, unknown> & { _id: Types.ObjectId; user: Types.ObjectId }> = [
    {
      _id: new Types.ObjectId(),
      user: owner,
      name: 'March Home Plan',
      description: 'Monthly limits',
      amount: 200,
      currency: 'USD',
      period: 'monthly',
      startDate: new Date('2026-03-01T00:00:00.000Z'),
      endDate: new Date('2026-03-31T23:59:59.999Z'),
      allocations: [
        { utilityType: 'electricity', allocatedAmount: 100 },
        { utilityType: 'water', allocatedAmount: 50 },
        { utilityType: 'gas', allocatedAmount: 50 },
      ],
      isActive: true,
      createdAt: now,
    },
    {
      _id: new Types.ObjectId(),
      user: other,
      name: 'Other User Secret Plan',
      description: '',
      amount: 999,
      currency: 'USD',
      period: 'monthly',
      startDate: new Date('2026-03-01T00:00:00.000Z'),
      endDate: new Date('2026-03-31T23:59:59.999Z'),
      allocations: [{ utilityType: 'electricity', allocatedAmount: 999 }],
      isActive: true,
      createdAt: now,
    },
  ];

  const bills = [
    {
      _id: new Types.ObjectId(), userId: owner, utilityType: 'electricity',
      amount: 92, currency: 'USD', status: 'paid', dueDate: new Date('2026-03-10T00:00:00Z'),
    },
    {
      _id: new Types.ObjectId(), userId: owner, utilityType: 'electricity',
      amount: 120, currency: 'USD', status: 'paid', dueDate: new Date('2026-02-10T00:00:00Z'),
    },
    {
      _id: new Types.ObjectId(), userId: owner, utilityType: 'water',
      amount: 28, currency: 'USD', status: 'unpaid', dueDate: new Date('2026-03-12T00:00:00Z'),
    },
  ];

  const alertsStore: Array<IAlert & { _id: Types.ObjectId }> = [];
  const notificationsStore: Array<INotification & { _id: Types.ObjectId }> = [];

  t.mock.method(Budget.collection, 'find', (filter: Record<string, unknown>) => {
    const filtered = budgetsStore.filter(b => !filter.user || b.user.equals(filter.user as Types.ObjectId));
    const cursor = {
      sort: () => cursor,
      skip: () => cursor,
      limit: () => cursor,
      toArray: async () => filtered,
    };
    return cursor;
  });
  t.mock.method(Budget.collection, 'countDocuments', async (filter: Record<string, unknown>) =>
    budgetsStore.filter(b => !filter.user || b.user.equals(filter.user as Types.ObjectId)).length,
  );
  t.mock.method(Budget.collection, 'findOne', async (filter: Record<string, unknown>) =>
    budgetsStore.find(b => {
      if (filter._id && !b._id.equals(new Types.ObjectId(String(filter._id)))) return false;
      if (filter.user && !b.user.equals(filter.user as Types.ObjectId)) return false;
      if (filter.name && typeof filter.name === 'object' && '$regex' in filter.name) {
        const rx = new RegExp(String((filter.name as { $regex: string }).$regex), 'i');
        if (!rx.test(String(b.name))) return false;
      }
      if (filter.startDate && typeof filter.startDate === 'object' && '$lt' in filter.startDate) {
        const lt = (filter.startDate as { $lt: Date }).$lt.getTime();
        if (!((b.startDate as Date).getTime() < lt)) return false;
      }
      if (filter.endDate && typeof filter.endDate === 'object' && '$gt' in filter.endDate) {
        const gt = (filter.endDate as { $gt: Date }).$gt.getTime();
        if (!((b.endDate as Date).getTime() > gt)) return false;
      }
      return true;
    }) ?? null,
  );
  t.mock.method(Budget.collection, 'insertOne', async (doc: Record<string, unknown> & { _id: Types.ObjectId; user: Types.ObjectId }) => {
    budgetsStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });
  t.mock.method(Budget.collection, 'findOneAndDelete', async (filter: Record<string, unknown>) => {
    const idx = budgetsStore.findIndex(b =>
      b._id.equals(new Types.ObjectId(String(filter._id))) &&
      (!filter.user || b.user.equals(filter.user as Types.ObjectId)),
    );
    if (idx < 0) return null;
    const [removed] = budgetsStore.splice(idx, 1);
    return removed;
  });

  t.mock.method(Bill.collection, 'find', (filter: { userId?: Types.ObjectId }) => ({
    toArray: async () => bills.filter(b => !filter.userId || b.userId.equals(filter.userId)),
  }));
  t.mock.method(Consumption.collection, 'find', () => ({ toArray: async () => [] }));
  t.mock.method(UtilityAccount.collection, 'find', () => ({ toArray: async () => [] }));

  t.mock.method(Alert.collection, 'updateOne', async () => ({ matchedCount: 0 }));
  t.mock.method(Alert.collection, 'insertOne', async (doc: IAlert & { _id: Types.ObjectId }) => {
    if (alertsStore.some(a =>
      a.userId.equals(doc.userId) && a.category === doc.category && a.title === doc.title && a.message === doc.message)) {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    }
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

  let currentUser: string | null = null;
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    if (currentUser) Object.assign(req, { user: { id: currentUser } });
    next();
  });
  app.use('/api/budgets', router);
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/budgets`;

  // Unauthenticated access rejected
  assert.equal((await fetch(`${baseUrl}/dashboard`)).status, 401);
  assert.equal((await fetch(baseUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);

  currentUser = owner.toString();

  // Validation checks
  assert.equal((await fetch(`${baseUrl}/dashboard?month=bad`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/dashboard?utility=internet`)).status, 400);
  assert.equal((await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '', amount: -10, period: 'monthly', month: '2026-03' }),
  })).status, 400);

  // Dashboard endpoint scopes strictly to owner and computes spend/MoM/overrun
  const dashRes = await fetch(`${baseUrl}/dashboard?month=2026-03`);
  assert.equal(dashRes.status, 200);
  const dash = (await dashRes.json()).data;
  assert.equal(dash.summary.totalMonthlyBudget, 200);
  assert.equal(dash.summary.actualSpending, 120);
  assert.equal(dash.summary.remainingBudget, 80);
  assert.equal(dash.summary.monthOverMonthSavings, 0);
  assert.equal(dash.summary.overrunDetected, true);
  assert.equal(dash.budgets.length, 1);

  const elec = dash.utilityBreakdown.find((u: { utility: string }) => u.utility === 'electricity');
  assert.equal(elec.allocatedBudget, 100);
  assert.equal(elec.actualSpent, 92);
  assert.equal(elec.monthOverMonthSavings, 28);
  assert.equal(elec.warningLevel, 'nearly_exhausted');

  // Cross-user ownership enforcement (other user's budget cannot be deleted or read)
  const otherId = budgetsStore[1]._id.toString();
  assert.equal((await fetch(`${baseUrl}/${otherId}`, { method: 'DELETE' })).status, 404);
  assert.equal((await fetch(`${baseUrl}/${otherId}/utilization`)).status, 404);

  // Create and delete owner budget
  const createRes = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Gas Boost',
      amount: 40,
      currency: 'USD',
      period: 'monthly',
      month: '2026-04',
      allocations: [{ utilityType: 'gas', allocatedAmount: 40 }],
    }),
  });
  assert.equal(createRes.status, 201);
  const createdId = (await createRes.json()).data._id as string;
  assert.equal((await fetch(`${baseUrl}/${createdId}`, { method: 'DELETE' })).status, 200);

  // Alert sync & duplicate prevention
  const sync1 = await syncBudgetThresholdAlerts(owner.toString(), { month: '2026-03', now });
  assert.ok(sync1.alertsCreated >= 2);
  assert.ok(sync1.notificationsCreated >= 2);

  const sync2 = await syncBudgetThresholdAlerts(owner.toString(), { month: '2026-03', now });
  assert.equal(sync2.alertsCreated, 0);
  assert.equal(sync2.notificationsCreated, 0);
  assert.ok(sync2.skippedDuplicates >= 4);

  // Direct service invocation matches
  const direct = await getBudgetOptimizationDashboard(owner.toString(), { month: '2026-03', utility: 'water', now });
  assert.equal(direct.utilityBreakdown.length, 1);
  assert.equal(direct.utilityBreakdown[0].utility, 'water');
  assert.equal(direct.utilityBreakdown[0].utilizationPercentage, 56);
});
