import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';
import { Alert } from '../src/models/alert.model.js';

const valid = {
  userId: new Types.ObjectId(),
  title: '  Usage change  ',
  message: '  Check your latest reading.  ',
  category: 'GENERAL',
  priority: 'LOW',
};

test('alerts receive distinct IDs, trimmed text and unread defaults', async () => {
  const alert = new Alert(valid);
  await alert.validate();
  assert.ok(!alert._id.equals(new Alert(valid)._id));
  assert.equal(alert.title, 'Usage change');
  assert.equal(alert.message, 'Check your latest reading.');
  assert.equal(alert.isRead, false);
  for (const field of ['readAt', 'expiresAt', 'billId', 'consumptionId']) {
    assert.equal(alert.get(field), undefined);
  }
});

test('all supported categories and priorities validate', async () => {
  for (const category of ['UPCOMING_BILL', 'OVERDUE_BILL', 'HIGH_CONSUMPTION', 'USAGE_ANOMALY', 'GENERAL']) {
    for (const priority of ['LOW', 'MEDIUM', 'HIGH']) {
      await new Alert({ ...valid, category, priority }).validate();
    }
  }
});

test('rejects missing required fields, blank text and invalid enum values', async () => {
  for (const field of Object.keys(valid)) {
    await assert.rejects(new Alert({ ...valid, [field]: undefined }).validate(), new RegExp(field));
  }
  for (const [field, value] of Object.entries({
    title: ' ', message: '  ', category: 'OTHER', priority: 'URGENT', isRead: null,
  })) {
    await assert.rejects(new Alert({ ...valid, [field]: value }).validate(), new RegExp(field));
  }
});

test('validates optional dates and references to existing models', async () => {
  const now = new Date();
  await new Alert({ ...valid, isRead: true, readAt: now, expiresAt: now, billId: new Types.ObjectId() }).validate();
  await new Alert({ ...valid, consumptionId: new Types.ObjectId() }).validate();
  for (const [field, ref] of Object.entries({ userId: 'User', billId: 'Bill', consumptionId: 'Consumption' })) {
    assert.equal(Alert.schema.path(field).options.ref, ref);
  }
  for (const field of ['userId', 'billId', 'consumptionId', 'readAt', 'expiresAt']) {
    await assert.rejects(new Alert({ ...valid, [field]: 'invalid' }).validate(), new RegExp(field));
  }
});

test('timestamps are set on save and indexes cover owner and read-status queries', async t => {
  t.mock.method(Alert.collection, 'insertOne', async () => ({ acknowledged: true }));
  const alert = await new Alert(valid).save();
  assert.ok(alert.createdAt instanceof Date);
  assert.ok(alert.updatedAt instanceof Date);
  const keys = Alert.schema.indexes().filter(([, options]) => !options.unique).map(([fields]) => fields);
  assert.deepEqual(keys, [{ userId: 1, createdAt: -1 }, { userId: 1, isRead: 1, createdAt: -1 }]);
  const unique = Alert.schema.indexes().find(([, options]) => options.unique);
  assert.deepEqual(unique?.[0], { userId: 1, category: 1, priority: 1, billId: 1, consumptionId: 1, title: 1, message: 1 });
  assert.deepEqual(unique?.[1].partialFilterExpression, { supersededAt: null });
});
