import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { Alert, type IAlert } from '../src/models/alert.model.js';
import { CarbonGoal } from '../src/models/carbonGoal.model.js';
import { Consumption } from '../src/models/consumption.js';
import { EmissionFactor, type IEmissionFactor } from '../src/models/emissionFactor.model.js';
import { Notification, type INotification } from '../src/models/notification.model.js';
import router from '../src/routes/carbon.routes.js';
import {
  calculateRecordEmission,
  convertUnitQuantity,
  selectEmissionFactor,
  syncCarbonGoalAlerts,
} from '../src/services/carbon-footprint.service.js';

test('emission calculations handle exact unit conversions, effective dates, and missing factors without fabrication', () => {
  assert.equal(convertUnitQuantity(1500, 'electricity', 'kWh', 'MWh'), 1.5);
  assert.equal(convertUnitQuantity(2500, 'water', 'L', 'm³'), 2.5);
  assert.equal(convertUnitQuantity(2, 'water', 'kL', 'L'), 2000);
  // Gas cannot convert between mass/volume/energy units without fuel calorimetry
  assert.equal(convertUnitQuantity(10, 'gas', 'm³', 'kg'), null);

  const factors: Array<IEmissionFactor & { createdAt?: Date }> = [
    {
      userId: null,
      utility: 'electricity',
      unit: 'kWh',
      kgCo2ePerUnit: 0.4,
      source: 'EPA eGRID',
      region: 'US-AVG',
      effectiveDate: new Date('2025-01-01T00:00:00Z'),
      isActive: true,
    },
    {
      userId: null,
      utility: 'electricity',
      unit: 'kWh',
      kgCo2ePerUnit: 0.9,
      source: 'Future Grid Factor',
      region: 'US-AVG',
      effectiveDate: new Date('2027-01-01T00:00:00Z'),
      isActive: true,
    },
    {
      userId: new Types.ObjectId(),
      utility: 'water',
      unit: 'm³',
      kgCo2ePerUnit: 0.344,
      source: 'Water Utility Report',
      region: 'US-AVG',
      effectiveDate: new Date('2026-01-01T00:00:00Z'),
      isActive: true,
    },
  ];

  // Future factor is ignored; effective 2025 factor applies in 2026
  const selectedElec = selectEmissionFactor(
    factors,
    'electricity',
    'kWh',
    new Date('2026-03-10T00:00:00Z'),
    'US-AVG',
  );
  assert.equal(selectedElec?.kgCo2ePerUnit, 0.4);

  const elecCalc = calculateRecordEmission(
    {
      utility: 'electricity',
      unit: 'kWh',
      quantity: 250,
      periodStart: new Date('2026-03-10T00:00:00Z'),
      periodEnd: new Date('2026-03-10T00:00:00Z'),
    },
    factors,
    'US-AVG',
  );
  assert.equal(elecCalc.available, true);
  assert.equal(elecCalc.kgCo2e, 100);

  // Water conversion L -> m³ using configured m³ factor
  const waterCalc = calculateRecordEmission(
    {
      utility: 'water',
      unit: 'L',
      quantity: 2000,
      periodStart: new Date('2026-03-10T00:00:00Z'),
      periodEnd: new Date('2026-03-10T00:00:00Z'),
    },
    factors,
    'US-AVG',
  );
  assert.equal(waterCalc.available, true);
  assert.equal(waterCalc.kgCo2e, 0.688);

  // Gas has no configured factor -> must return unavailable & null, never fabricate
  const gasCalc = calculateRecordEmission(
    {
      utility: 'gas',
      unit: 'm³',
      quantity: 50,
      periodStart: new Date('2026-03-10T00:00:00Z'),
      periodEnd: new Date('2026-03-10T00:00:00Z'),
    },
    factors,
  );
  assert.equal(gasCalc.available, false);
  assert.equal(gasCalc.kgCo2e, null);
});

test('carbon routes enforce auth, isolation, validation, goals CRUD, CSV export and deduplicated alerts', async t => {
  const owner = new Types.ObjectId();
  const other = new Types.ObjectId();
  const now = new Date('2026-03-15T12:00:00.000Z');
  t.mock.timers.enable({ apis: ['Date'], now });

  const consumptionRows = [
    {
      _id: new Types.ObjectId(), user: owner, utility: 'electricity', unit: 'kWh',
      periodStart: new Date('2026-03-10T00:00:00Z'), periodEnd: new Date('2026-03-10T00:00:00Z'),
      quantity: Types.Decimal128.fromString('300'),
    },
    {
      _id: new Types.ObjectId(), user: owner, utility: 'electricity', unit: 'kWh',
      periodStart: new Date('2026-02-10T00:00:00Z'), periodEnd: new Date('2026-02-10T00:00:00Z'),
      quantity: Types.Decimal128.fromString('400'),
    },
    {
      _id: new Types.ObjectId(), user: owner, utility: 'water', unit: 'L',
      periodStart: new Date('2026-03-11T00:00:00Z'), periodEnd: new Date('2026-03-11T00:00:00Z'),
      quantity: Types.Decimal128.fromString('5000'),
    },
    {
      _id: new Types.ObjectId(), user: other, utility: 'electricity', unit: 'kWh',
      periodStart: new Date('2026-03-12T00:00:00Z'), periodEnd: new Date('2026-03-12T00:00:00Z'),
      quantity: Types.Decimal128.fromString('9999'),
    },
  ];

  const factorsStore: Array<Record<string, unknown> & { _id: Types.ObjectId; userId: Types.ObjectId | null }> = [
    {
      _id: new Types.ObjectId(),
      userId: null,
      utility: 'electricity',
      unit: 'kWh',
      kgCo2ePerUnit: 0.5,
      source: 'EPA eGRID',
      region: 'US-AVG',
      effectiveDate: new Date('2025-01-01T00:00:00Z'),
      isActive: true,
    },
    {
      _id: new Types.ObjectId(),
      userId: other,
      utility: 'water',
      unit: 'm³',
      kgCo2ePerUnit: 0.99,
      source: 'Other Private Factor',
      region: 'US-AVG',
      effectiveDate: new Date('2025-01-01T00:00:00Z'),
      isActive: true,
    },
  ];

  const goalsStore: Array<Record<string, unknown> & { _id: Types.ObjectId; userId: Types.ObjectId }> = [
    {
      _id: new Types.ObjectId(),
      userId: owner,
      title: 'March Grid Cap',
      utility: 'electricity',
      period: 'monthly',
      targetKgCo2e: 100,
      isActive: true,
    },
    {
      _id: new Types.ObjectId(),
      userId: other,
      title: 'Other User Goal',
      utility: 'all',
      period: 'monthly',
      targetKgCo2e: 50,
      isActive: true,
    },
  ];

  const alertsStore: Array<IAlert & { _id: Types.ObjectId }> = [];
  const notificationsStore: Array<INotification & { _id: Types.ObjectId }> = [];

  t.mock.method(Consumption.collection, 'find', (filter: { user?: Types.ObjectId; utility?: string }) => ({
    toArray: async () => consumptionRows.filter(r =>
      (!filter.user || r.user.equals(filter.user)) &&
      (!filter.utility || r.utility === filter.utility),
    ),
  }));

  t.mock.method(EmissionFactor.collection, 'find', (filter: { $or?: Array<{ userId?: Types.ObjectId | null }> }) => {
    const allowedUsers = filter.$or?.map(c => c.userId) ?? [];
    const cursor = {
      sort: () => cursor,
      toArray: async () => factorsStore.filter(f =>
        allowedUsers.some(u => (u === null ? f.userId === null : f.userId && f.userId.equals(u))),
      ),
    };
    return cursor;
  });
  t.mock.method(EmissionFactor.collection, 'insertOne', async (doc: Record<string, unknown> & { _id: Types.ObjectId; userId: Types.ObjectId | null }) => {
    factorsStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });
  t.mock.method(EmissionFactor.collection, 'findOneAndDelete', async (filter: { _id: Types.ObjectId; userId: Types.ObjectId }) => {
    const idx = factorsStore.findIndex(f =>
      f._id.equals(filter._id) && f.userId && f.userId.equals(filter.userId),
    );
    if (idx < 0) return null;
    const [removed] = factorsStore.splice(idx, 1);
    return removed;
  });

  t.mock.method(CarbonGoal.collection, 'find', (filter: { userId?: Types.ObjectId }) => {
    const cursor = {
      sort: () => cursor,
      toArray: async () => goalsStore.filter(g => !filter.userId || g.userId.equals(filter.userId)),
    };
    return cursor;
  });
  t.mock.method(CarbonGoal.collection, 'findOne', async (filter: { _id?: Types.ObjectId; userId?: Types.ObjectId }) =>
    goalsStore.find(g =>
      (!filter._id || g._id.equals(filter._id)) &&
      (!filter.userId || g.userId.equals(filter.userId)),
    ) ?? null,
  );
  t.mock.method(CarbonGoal.collection, 'insertOne', async (doc: Record<string, unknown> & { _id: Types.ObjectId; userId: Types.ObjectId }) => {
    goalsStore.push(doc);
    return { acknowledged: true, insertedId: doc._id };
  });
  t.mock.method(CarbonGoal.collection, 'findOneAndDelete', async (filter: { _id: Types.ObjectId; userId: Types.ObjectId }) => {
    const idx = goalsStore.findIndex(g => g._id.equals(filter._id) && g.userId.equals(filter.userId));
    if (idx < 0) return null;
    const [removed] = goalsStore.splice(idx, 1);
    return removed;
  });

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
  app.use('/api/carbon', router);
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/carbon`;

  // Unauthenticated access rejected
  assert.equal((await fetch(`${baseUrl}/dashboard`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/goals`)).status, 401);

  currentUser = owner.toString();

  // Validation checks
  assert.equal((await fetch(`${baseUrl}/dashboard?interval=hourly`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/dashboard?startDate=2026-03-10&endDate=2026-03-01`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/factors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ utility: 'electricity', unit: 'kWh', kgCo2ePerUnit: -1, source: 'Bad', region: 'US', effectiveDate: '2026-01-01' }),
  })).status, 400);

  // Dashboard calculates electricity (150 kg CO2e vs 200 prior -> 25% reduction) and leaves water/gas unavailable
  const dashRes = await fetch(`${baseUrl}/dashboard?interval=monthly&startDate=2026-03-01&endDate=2026-03-31`);
  assert.equal(dashRes.status, 200);
  const dash = (await dashRes.json()).data;
  assert.equal(dash.summary.totalEstimatedKgCo2e, 150);
  assert.equal(dash.summary.previousPeriodKgCo2e, 200);
  assert.equal(dash.summary.reductionKgCo2e, 50);
  assert.equal(dash.summary.reductionPercentage, 25);
  assert.equal(dash.summary.coveredRecords, 1);
  assert.equal(dash.summary.unavailableRecords, 1); // water missing owner/shared factor!
  assert.equal(dash.summary.exceededGoalCount, 1);

  const waterItem = dash.utilityImpact.find((u: { utility: string }) => u.utility === 'water');
  assert.equal(waterItem.factorAvailable, false);
  assert.equal(waterItem.estimatedKgCo2e, null);

  // Cross-user isolation: cannot delete other user's goal or custom factor
  assert.equal((await fetch(`${baseUrl}/goals/${goalsStore[1]._id.toString()}`, { method: 'DELETE' })).status, 404);
  assert.equal((await fetch(`${baseUrl}/factors/${factorsStore[1]._id.toString()}`, { method: 'DELETE' })).status, 404);

  // Create/delete owner sustainability goal & custom factor
  const goalRes = await fetch(`${baseUrl}/goals`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Water Carbon Target', utility: 'water', period: 'monthly', targetKgCo2e: 10 }),
  });
  assert.equal(goalRes.status, 201);
  const newGoalId = (await goalRes.json()).data._id as string;
  assert.equal((await fetch(`${baseUrl}/goals/${newGoalId}`, { method: 'DELETE' })).status, 200);

  // Export CSV endpoint
  const exportRes = await fetch(`${baseUrl}/export?format=csv&startDate=2026-03-01&endDate=2026-03-31`);
  assert.equal(exportRes.status, 200);
  const csvText = await exportRes.text();
  assert.match(csvText, /UtilityImpact,water,5000,L,Unavailable/);

  // Exceeded goal alert sync & duplicate prevention
  const sync1 = await syncCarbonGoalAlerts(owner.toString(), { now });
  assert.equal(sync1.alertsCreated, 1);
  assert.equal(sync1.notificationsCreated, 1);

  const sync2 = await syncCarbonGoalAlerts(owner.toString(), { now });
  assert.equal(sync2.alertsCreated, 0);
  assert.equal(sync2.notificationsCreated, 0);
  assert.ok(sync2.skippedDuplicates >= 2);
});
