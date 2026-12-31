import test from 'node:test';
import assert from 'node:assert/strict';
import { Types } from 'mongoose';
import { parsePlan, estimate, hourlyUsage, decimal } from '../src/services/tariff-calculation.js';
import { comparePlans } from '../src/services/tariff-optimization.service.js';
import { TariffPlan } from '../src/models/tariff.model.js';

const plan = parsePlan({ name: 'Tiered', utility: 'electricity', unit: 'kWh', currency: 'USD',
  effectiveFrom: '2025-01', fixed: '3.45', taxPercent: '5',
  slabs: [{ upTo: '100', rate: '0.1' }, { upTo: null, rate: '0.25' }] });

test('progressive slabs bill only excess usage at the higher rate', () => {
  for (const [quantity, variable] of [['0', '0.00'], ['99', '9.90'], ['100', '10.00'], ['101', '10.25']]) {
    assert.equal(estimate(plan, { quantity })?.variable, variable);
  }
  const bill = estimate(plan, { quantity: '110' })!;
  assert.deepEqual(bill.breakdown.map(b => b.usage), ['100', '10']);
  assert.equal(bill.fixed, '3.45');
  assert.equal(bill.tax, '0.80');
  assert.equal(bill.total, '16.75');
  assert.equal(estimate(plan, { quantity: '0' })?.total, '3.62');
});

test('decimal half-up rounding occurs at the currency precision without double rounding', () => {
  const simple = { ...plan, fixed: '0', taxPercent: '0', slabs: [{ upTo: null, rate: '1.005' }] };
  assert.equal(estimate(simple, { quantity: '1' })?.total, '1.01');
  assert.equal(estimate(simple, { quantity: '0.999999' })?.total, '1.00');
  assert.equal(estimate({ ...simple, currency: 'KWD' }, { quantity: '1' })?.total, '1.005');
});

test('invalid quantities, unsupported units, absent rates and malformed plans are rejected', async () => {
  for (const value of [null, undefined, '', -1, '1e7', NaN, Infinity, '0.0000001']) assert.throws(() => decimal(value));
  for (const change of [{ fixed: undefined }, { unit: 'L' }, { currency: 'XYZ' }, { taxPercent: 101 },
    { slabs: [] }, { slabs: [{ upTo: 20, rate: 1 }] }, { slabs: [{ upTo: null }] },
    { effectiveFrom: '2025-13' }, { expiresBefore: '2025-01' }]) assert.throws(() => parsePlan({ ...plan, ...change }));
  await assert.rejects(new TariffPlan({ ...plan, slabs: [], userId: new Types.ObjectId(),
    planId: new Types.ObjectId(), revision: 1 }).validate());
});

test('time-of-use honors UTC boundaries and refuses to invent hourly splits', () => {
  const tou = parsePlan({ ...plan, fixed: 0, taxPercent: 0, slabs: [],
    timeOfUse: { startHour: 9, endHour: 17, peakRate: '3', offPeakRate: '1' } });
  assert.equal(estimate(tou, { quantity: '3' }), null);
  const hours = ['08', '09', '17'].map(h => ({ start: '2025-01-01T' + h + ':00:00Z', usage: 1 }));
  assert.equal(estimate(tou, hourlyUsage(hours, '2025-01'))?.total, '5.00');
  assert.throws(() => hourlyUsage([...hours, hours[0]], '2025-01'));
});

test('annual projections respect new revisions, expiry and missing current plans', () => {
  const base = { ...plan, userId: new Types.ObjectId(), planId: new Types.ObjectId(), revision: 1,
    taxPercent: '0', fixed: '10' };
  const revision = { ...base, revision: 2, effectiveFrom: '2025-07', fixed: '12' };
  const alternative = { ...base, name: 'Other', planId: new Types.ObjectId(), fixed: '5', expiresBefore: '2025-03' };
  const result = comparePlans([revision, base, alternative], '2025-01', { quantity: '0' }, String(base.planId));
  assert.equal(result.rows[0].annual, null);
  assert.equal(result.rows[1].annual, '132.00');
  assert.equal(result.savings, '5.00');
  assert.equal(result.annualSavings, '0.00');
  assert.equal(result.annualCheapestId, String(base.planId));
  assert.equal(result.cheapestId, String(alternative.planId));
  assert.equal(comparePlans([], '2025-01', { quantity: '1' }).savings, null);
});
