import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';
import { Consumption } from '../src/models/consumption.js';

const valid = {
  user: new Types.ObjectId(),
  utility: 'electricity',
  unit: 'kWh',
  quantity: '123456789012345.678901',
  periodStart: new Date('2026-01-01'),
  periodEnd: new Date('2026-01-31'),
};

test('preserves decimal precision and generates distinct IDs', async () => {
  const record = new Consumption(valid);
  await record.validate();
  assert.equal(record.quantity.toString(), valid.quantity);
  assert.ok(!record._id.equals(new Consumption(valid)._id));
});

test('accepts zero, single-day periods and optional meter readings', async () => {
  for (const [utility, unit] of [['water', 'L'], ['water', 'm³'], ['gas', 'm³'], ['gas', 'kWh']]) {
    await new Consumption({
      ...valid, utility, unit, quantity: 0, periodEnd: valid.periodStart,
      meterStart: '12.34', meterEnd: '12.34', notes: 'No change',
    }).validate();
  }
});

async function rejects(field: string, value: unknown) {
  await assert.rejects(new Consumption({ ...valid, [field]: value }).validate(),
    (error: any) => Boolean(error.errors?.[field]));
}

test('requires ownership, utility, quantity, unit and both dates', async () => {
  for (const field of Object.keys(valid)) await rejects(field, undefined);
  await rejects('user', 'invalid');
});

test('rejects negative and non-finite measurements', async () => {
  for (const field of ['quantity', 'meterStart', 'meterEnd']) {
    for (const value of ['-1E-500', 'NaN', 'Infinity']) await rejects(field, value);
  }
});

test('rejects unknown utilities, incompatible units and invalid periods', async () => {
  await rejects('utility', 'other');
  await rejects('unit', 'L');
  await rejects('periodEnd', '2025-12-31');
  await rejects('periodStart', 'invalid');
});
