import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { Alert, type IAlert } from '../src/models/alert.model.js';
import { Bill } from '../src/models/bill.model.js';
import { Budget } from '../src/models/budget.model.js';
import { Consumption } from '../src/models/consumption.js';
import { Notification, type INotification } from '../src/models/notification.model.js';
import { Reminder } from '../src/models/reminder.model.js';
import { UtilityAccount } from '../src/models/utilityAccount.model.js';
import router from '../src/routes/analyticsIntegration.routes.js';
import {
  calculateSavingsOpportunities, estimateConsumptionCost, resolveTariffRate,
  runIntegratedAlertWorkflow, validateGoalsInput,
} from '../src/services/analytics-integration.service.js';

test('cost estimation and savings calculations handle tariffs, conversions and unavailable rates', () => {
  const accounts = [
    { utilityType: 'electricity', status: 'active', currency: 'USD', provider: 'GridCo', metadata: { ratePerKwh: 0.2 } },
    { utilityType: 'water', status: 'active', currency: 'USD', provider: 'WaterCo', metadata: { ratePerUnit: 2.5, unit: 'm3' } },
  ];

  const elecTariff = resolveTariffRate('electricity', 'kWh', accounts);
  assert.equal(elecTariff?.ratePerUsageUnit, 0.2);
  const elecCost = estimateConsumptionCost({ currentUsage: 150, projectedUsage: 300, tariff: elecTariff });
  assert.equal(elecCost.estimatedCurrentCost, 30);
  assert.equal(elecCost.projectedMonthlyCost, 60);
  assert.equal(elecCost.tariffAvailable, true);

  const waterTariff = resolveTariffRate('water', 'L', accounts);
  assert.equal(waterTariff?.ratePerUsageUnit, 0.0025);
  const waterCost = estimateConsumptionCost({ currentUsage: 2000, projectedUsage: 4000, tariff: waterTariff });
  assert.equal(waterCost.estimatedCurrentCost, 5);
  assert.equal(waterCost.projectedMonthlyCost, 10);

  // Unavailable tariff for gas -> must not fabricate rates
  const gasTariff = resolveTariffRate('gas', 'kg', accounts);
  assert.equal(gasTariff, null);
  const gasCost = estimateConsumptionCost({ currentUsage: 10, projectedUsage: 20, tariff: gasTariff });
  assert.equal(gasCost.tariffAvailable, false);
  assert.equal(gasCost.estimatedCurrentCost, null);
  assert.equal(gasCost.projectedMonthlyCost, null);

  const tariffs = new Map([['electricity:kWh', elecTariff], ['gas:kg', null]]);
  const savings = calculateSavingsOpportunities({
    utilities: [{
      utility: 'electricity', unit: 'kWh', currentMonthTotal: 150, previousMonthEquivalentTotal: 100,
      percentageChange: 50, averageDaily: 10, coveredDays: 15, projectedMonthlyTotal: 300,
      projectionBasis: 'pace', costEstimate: elecCost, budgetAllocation: null, goalStatus: null,
      healthStatus: 'attention', healthReasons: [],
    }],
    anomalies: [{
      utility: 'electricity', unit: 'kWh', date: '2026-03-10', actualUsage: 30, expectedUsage: 10,
      percentageDeviation: 200, severity: 'high', priority: 'HIGH', reason: 'spike',
    }],
    tariffs,
  });
  assert.equal(savings.length, 2);
  assert.equal(savings[0].estimatedUnitSavings, 50);
  assert.equal(savings[0].estimatedCostSavings, 10);
  assert.equal(savings[1].estimatedUnitSavings, 20);
  assert.equal(savings[1].estimatedCostSavings, 4);

  assert.throws(() => validateGoalsInput({ electricity: -5 }), /positive finite number/);
  assert.throws(() => validateGoalsInput({ internet: 10 }), /Unsupported goal utility/);
});

test('integrated overview and workflow connect consumption, anomalies, forecasts, goals, bills, alerts and notifications', async t => {
  const owner = new Types.ObjectId();
  const other = new Types.ObjectId();
  const now = new Date('2026-03-15T12:00:00.000Z');
  t.mock.timers.enable({ apis: ['Date'], now });

  // Build 14 days of electricity readings: days 1..13 = 10 kWh, day 14 (2026-03-14) = 35 kWh (spike!)
  const consumptionRows = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 2, 1 + i));
    return {
      _id: new Types.ObjectId(),
      user: owner,
      utility: 'electricity',
      unit: 'kWh',
      periodStart: d,
      periodEnd: d,
      quantity: Types.Decimal128.fromString(i === 13 ? '35' : '10'),
    };
  });
  consumptionRows.push({
    _id: new Types.ObjectId(),
    user: other,
    utility: 'electricity',
    unit: 'kWh',
    periodStart: new Date('2026-03-14T00:00:00Z'),
    periodEnd: new Date('2026-03-14T00:00:00Z'),
    quantity: Types.Decimal128.fromString('999'),
  });

  const alertsStore: Array<IAlert & { _id: Types.ObjectId }> = [];
  const notificationsStore: Array<INotification & { _id: Types.ObjectId }> = [];

  t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId }) => ({
    toArray: async () => consumptionRows.filter(r => !filter.user || r.user.equals(filter.user)),
  }));
  t.mock.method(UtilityAccount.collection, 'find', () => ({
    toArray: async () => [{
      userId: owner, utilityType: 'electricity', status: 'active', currency: 'USD',
      provider: 'GridCo', metadata: { ratePerKwh: 0.25 },
    }],
  }));
  t.mock.method(Budget.collection, 'find', () => ({
    toArray: async () => [{
      _id: new Types.ObjectId(), user: owner, currency: 'USD', amount: 100, period: 'monthly', isActive: true,
      allocations: [{ utilityType: 'electricity', allocatedAmount: 50 }],
    }],
  }));
  t.mock.method(Alert.collection, 'find', () => ({ toArray: async () => alertsStore }));
  t.mock.method(Alert.collection, 'updateOne', async () => ({ matchedCount: 0 }));
  t.mock.method(Alert.collection, 'insertOne', async (doc: IAlert & { _id: Types.ObjectId }) => {
    if (alertsStore.some(a =>
      a.userId.equals(doc.userId) && a.category === doc.category && a.title === doc.title && a.message === doc.message)) {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    }
    alertsStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });
  t.mock.method(Notification.collection, 'find', () => ({ toArray: async () => notificationsStore }));
  t.mock.method(Notification.collection, 'insertOne', async (doc: INotification & { _id: Types.ObjectId }) => {
    if (doc.dedupeKey && notificationsStore.some(n => n.userId.equals(doc.userId) && n.dedupeKey === doc.dedupeKey)) {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    }
    notificationsStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });
  t.mock.method(Reminder.collection, 'find', () => ({ toArray: async () => [] }));
  const billDoc = {
    _id: new Types.ObjectId(), userId: owner, title: 'Grid Bill', utilityType: 'electricity',
    amount: 65, currency: 'USD', dueDate: new Date('2026-03-18T00:00:00Z'), status: 'unpaid', paidDate: null,
  };
  t.mock.method(Bill.collection, 'find', () => ({ toArray: async () => [billDoc] }));

  let currentUser: string | null = null;
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    if (currentUser) Object.assign(req, { user: { id: currentUser } });
    next();
  });
  app.use('/api/analytics', router);
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/analytics`;

  // Auth & validation checks
  assert.equal((await fetch(`${baseUrl}/overview`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/sync-alerts`, { method: 'POST' })).status, 401);

  currentUser = owner.toString();
  assert.equal((await fetch(`${baseUrl}/reports?period=daily`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/overview?goals=bad-json`)).status, 400);

  // Overview endpoint
  const overviewRes = await fetch(`${baseUrl}/overview?goals=${encodeURIComponent(JSON.stringify({ electricity: 150 }))}`);
  assert.equal(overviewRes.status, 200);
  const overview = (await overviewRes.json()).data;
  const elec = overview.utilities.find((u: { utility: string }) => u.utility === 'electricity');
  assert.equal(elec.currentMonthTotal, 165);
  assert.equal(elec.costEstimate.estimatedCurrentCost, 41.25);
  assert.equal(elec.goalStatus.status, 'EXCEEDED');
  assert.equal(elec.healthStatus, 'critical');

  const gas = overview.utilities.find((u: { utility: string }) => u.utility === 'gas');
  assert.equal(gas.costEstimate.tariffAvailable, false);
  assert.equal(gas.costEstimate.estimatedCurrentCost, null);

  // Cross-module sync workflow + duplicate prevention
  const sync1 = await runIntegratedAlertWorkflow(owner.toString(), { goals: { electricity: 150 }, now });
  assert.ok(sync1.alertsCreated >= 2);
  assert.ok(sync1.notificationsCreated >= 3);
  assert.equal(sync1.remindersTriggered, 1);

  const sync2 = await runIntegratedAlertWorkflow(owner.toString(), { goals: { electricity: 150 }, now });
  assert.equal(sync2.alertsCreated, 0);
  assert.equal(sync2.notificationsCreated, 0);
  assert.equal(sync2.remindersTriggered, 0);
  assert.ok(sync2.skippedDuplicates >= 3);

  // Reports endpoint
  const reportRes = await fetch(`${baseUrl}/reports?period=weekly`);
  assert.equal(reportRes.status, 200);
  assert.equal((await reportRes.json()).data.period, 'weekly');
});
