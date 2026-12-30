import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Types } from 'mongoose';
import { Alert, type IAlert } from '../src/models/alert.model.js';
import { Bill } from '../src/models/bill.model.js';
import { runUpcomingBillReminders } from '../src/services/upcoming-bill-reminder.service.js';

function bill(due: string, status = 'unpaid') {
  return {
    _id: new Types.ObjectId(), userId: new Types.ObjectId(), title: 'Water', amount: 45.25,
    currency: 'USD', dueDate: new Date(due), status, paidDate: null as Date | null,
  };
}

function database(t: TestContext, rows: ReturnType<typeof bill>[]) {
  const saved: IAlert[] = [];
  const find = t.mock.method(Bill.collection, 'find',
    (filter: { status: string; paidDate: null; dueDate: { $gte: Date; $lt: Date } }) => ({
      toArray: async () => rows.filter(row => row.status === filter.status && row.paidDate === filter.paidDate &&
        row.dueDate >= filter.dueDate.$gte && row.dueDate < filter.dueDate.$lt),
    }));
  t.mock.method(Alert.collection, 'updateOne', async () => ({ matchedCount: 0 }));
  t.mock.method(Alert.collection, 'insertOne', async (doc: IAlert) => {
    if (saved.some(item => item.reminderKey === doc.reminderKey)) {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    }
    saved.push(doc);
    return { acknowledged: true };
  });
  return { saved, find };
}

test('only unpaid bills at seven, three and one days generate owner-specific reminders', async t => {
  const rows = [
    bill('2027-01-07'), bill('2027-01-03'), bill('2027-01-01'),
    bill('2027-01-02'), bill('2026-12-31'), bill('2026-12-30'),
    ...['paid', 'cancelled', 'overdue', 'pending'].map(status => bill('2027-01-01', status)),
    { ...bill('2027-01-01'), paidDate: new Date('2026-12-20') },
  ];
  const { saved, find } = database(t, rows);
  assert.deepEqual(await runUpcomingBillReminders(new Date('2026-12-31T23:59Z'), 'UTC'), { created: 3, duplicates: 0 });
  assert.equal(find.mock.calls[0].arguments[0]?.status, 'unpaid');
  assert.deepEqual(saved.map(a => a.priority), ['LOW', 'MEDIUM', 'HIGH']);
  saved.forEach((alert, i) => {
    assert.ok(alert.userId.equals(rows[i].userId));
    assert.ok(alert.billId?.equals(rows[i]._id));
    assert.equal(alert.category, 'UPCOMING_BILL');
    assert.equal(alert.isRead, false);
    assert.match(alert.title, /Water/);
    assert.ok(alert.message.includes('USD 45.25'));
    assert.ok(alert.message.includes(rows[i].dueDate.toISOString().slice(0, 10)));
    assert.ok(alert.message.endsWith(['7 days.', '3 days.', '1 day.'][i]));
  });
});

test('local midnight and spring DST boundaries use calendar days', async t => {
  // New York moves from UTC-5 to UTC-4 on March 8, 2026.
  const { saved } = database(t, [bill('2026-03-09T03:59Z'), bill('2026-03-09T04:00Z')]);
  await runUpcomingBillReminders(new Date('2026-03-08T04:59Z'), 'America/New_York');
  assert.equal(saved.length, 1);
  assert.match(saved[0].message, /2026-03-08 in 1 day/);
  await runUpcomingBillReminders(new Date('2026-03-08T05:00Z'), 'America/New_York');
  assert.equal(saved.length, 2);
  assert.match(saved[1].message, /2026-03-09 in 1 day/);
});

test('unique reminder key ignores content edits but distinguishes bill, due date and milestone', async t => {
  const entry = bill('2024-02-29');
  const { saved } = database(t, [entry, bill('2024-02-29')]);
  const run = (date: string) => runUpcomingBillReminders(new Date(date), 'UTC');
  assert.equal((await run('2024-02-22')).created, 2);
  entry.title = 'Changed';
  entry.amount = 99;
  assert.deepEqual(await run('2024-02-22'), { created: 0, duplicates: 2 });
  assert.equal((await run('2024-02-26')).created, 2);
  entry.dueDate = new Date('2024-03-01');
  assert.equal((await run('2024-02-27')).created, 1);
  assert.equal(saved.length, 5);
  assert.ok(Alert.schema.indexes().some(([keys, opts]) => keys.reminderKey === 1 && opts.unique && opts.sparse));
});
