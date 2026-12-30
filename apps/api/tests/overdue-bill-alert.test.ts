import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Types } from 'mongoose';
import { Alert, type IAlert } from '../src/models/alert.model.js';
import { Bill } from '../src/models/bill.model.js';
import { Payment } from '../src/models/payment.model.js';
import { runOverdueBillAlerts } from '../src/services/overdue-bill-alert.service.js';

function bill(due: string, status = 'unpaid') {
  return { _id: new Types.ObjectId(), userId: new Types.ObjectId(), title: 'Water',
    currency: 'USD', amount: 60, dueDate: new Date(due), status, paidDate: null as Date | null };
}

function database(t: TestContext, bills: ReturnType<typeof bill>[]) {
  const alerts: (IAlert & { _id: Types.ObjectId })[] = [];
  const payments: { billId: Types.ObjectId; userId: Types.ObjectId; amount: number; currency: string }[] = [];
  t.mock.method(Bill.collection, 'find', () => ({ toArray: async () => bills }));
  const paymentQuery = t.mock.method(Payment.collection, 'find', () => ({ toArray: async () => payments }));
  t.mock.method(Alert.collection, 'find', () => ({ toArray: async () => alerts.filter(a => !a.supersededAt) }));
  const insert = t.mock.method(Alert.collection, 'insertOne', async (doc: typeof alerts[number]) => {
    alerts.push(doc);
    return { acknowledged: true };
  });
  t.mock.method(Alert.collection, 'updateOne', async (
    filter: { _id?: Types.ObjectId; userId: Types.ObjectId; category: string },
    update: { $set: Partial<IAlert>; $unset?: { reminderKey?: number } }
  ) => {
    const alert = alerts.find(a => a._id.equals(filter._id) && a.userId.equals(filter.userId) &&
      a.category === filter.category);
    if (!alert) return { modifiedCount: 0 };
    Object.assign(alert, update.$set);
    if (update.$unset?.reminderKey) delete alert.reminderKey;
    return { modifiedCount: 1 };
  });
  return { alerts, payments, paymentQuery, insert };
}

test('local calendar days across DST exclude today, future and settled bills', async t => {
  const rows = [
    bill('2026-03-09T03:59Z', 'overdue'), bill('2026-03-09T04:00Z'), bill('2026-03-10T04:00Z'),
    bill('2026-03-01', 'paid'), bill('2026-03-01', 'cancelled'),
    { ...bill('2026-03-01'), paidDate: new Date('2026-03-02') },
  ];
  const { alerts, payments, paymentQuery } = database(t, rows);
  const payment = { userId: rows[0].userId, billId: rows[0]._id, amount: 12.25, currency: 'USD' };
  payments.push(payment, { ...payment, userId: rows[1].userId }, { ...payment, currency: 'EUR' });
  await runOverdueBillAlerts(new Date('2026-03-09T04:01Z'), 'America/New_York');
  assert.equal(paymentQuery.mock.calls[0].arguments[0]?.status, 'successful');
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].userId.equals(rows[0].userId));
  assert.ok(alerts[0].billId?.equals(rows[0]._id));
  assert.equal(alerts[0].category, 'OVERDUE_BILL');
  assert.match(alerts[0].message, /Water.*2026-03-08.*1 day overdue.*USD 47\.75/);
});

test('retries are idempotent and escalation updates the original alert at days 4 and 8', async t => {
  const { alerts } = database(t, [bill('2024-02-29')]);
  for (const [day, priority] of [[1, 'LOW'], [3, 'LOW'], [4, 'MEDIUM'], [7, 'MEDIUM'], [8, 'HIGH']] as const) {
    const now = new Date(Date.UTC(2024, 2, day));
    const result = await runOverdueBillAlerts(now, 'UTC');
    assert.equal(result.created, day === 1 ? 1 : 0);
    assert.equal(result.updated, day === 1 ? 0 : 1);
    assert.equal(alerts[0].priority, priority);
    assert.ok(alerts[0].message.includes(day + ' day'));
    assert.deepEqual(await runOverdueBillAlerts(now, 'UTC'), { created: 0, updated: 0, expired: 0 });
    assert.equal(alerts.length, 1);
  }
});

test('payment, cancellation and full balance settlement expire only the affected alerts', async t => {
  const rows = Array.from({ length: 4 }, () => bill('2026-01-01'));
  const { alerts, payments } = database(t, rows);
  const now = new Date('2026-01-10');
  await runOverdueBillAlerts(now, 'UTC');
  rows[0].status = 'paid';
  rows[1].status = 'cancelled';
  payments.push({ userId: rows[2].userId, billId: rows[2]._id, currency: 'USD', amount: 60 });
  assert.equal((await runOverdueBillAlerts(now, 'UTC')).expired, 3);
  for (const alert of alerts.slice(0, 3)) {
    assert.deepEqual(alert.expiresAt, now);
    assert.equal(alert.reminderKey, undefined);
  }
  assert.equal(alerts[3].expiresAt, undefined);
  assert.equal((await runOverdueBillAlerts(now, 'UTC')).expired, 0);
});

test('a concurrent duplicate insert is skipped without blocking later bills', async t => {
  const { insert } = database(t, [bill('2026-01-01'), bill('2026-01-02')]);
  insert.mock.mockImplementationOnce(async () => {
    throw Object.assign(new Error('duplicate'), { code: 11000 });
  });
  assert.equal((await runOverdueBillAlerts(new Date('2026-01-05'), 'UTC')).created, 1);
});
