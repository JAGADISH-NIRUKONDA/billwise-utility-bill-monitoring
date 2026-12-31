import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { setSession } from '../src/services/api';
import { TariffDashboard } from '../src/components/tariffs/TariffDashboard';
import { Comparison } from '../src/components/tariffs/Comparison';
import { PlanEditor } from '../src/components/tariffs/PlanEditor';
import { filterRows, scenario, tariffApi, type Report, type Row } from '../src/components/tariffs/data';

const scope = { currency: 'USD', utility: 'water', unit: 'L', month: '2025-01' } as const;
const points = [{ month: scope.month, total: '0.00' }, { month: '2025-02', total: null }];
const row: Row = { name: 'Standard', current: true, planId: 'a', annual: null, schedule: points,
  effectiveFrom: scope.month, revision: 1, unavailable: null,
  charges: { fixed: '0.00', variable: '0.00', total: '0.00', tax: '0.00', breakdown: [] } };
const rows = [row, { ...row, planId: 'b', name: 'Annual', annual: '12.00', current: false },
  { ...row, planId: 'c', name: 'Peak', charges: null, current: false, unavailable: 'Hourly readings required' }];
const report: Report = { ...scope, source: 'manual', detail: 'User scenario', quantity: '0', rows,
  cheapestId: 'a', annualCheapestId: 'b', annualSavings: null, recommendation: 'Current tariff is cheapest.',
  impact: [], savings: '0.00', pricingHistory: points };

test('filters on eligibility, annual coverage, plan names and current tariff without mutating rows', () => {
  assert.deepEqual(filterRows(rows, ' STAND ', 'all', 'name'), [row]);
  assert.equal(filterRows(rows, '', 'eligible', 'name').length, 2);
  assert.deepEqual(filterRows(rows, '', 'current', 'monthly'), [row]);
  assert.deepEqual(filterRows(rows, '', 'annual', 'annual'), [rows[1]]);
  assert.equal(filterRows(rows, '', 'all', 'annual')[0].name, 'Annual');
  assert.equal(rows[0].name, 'Standard');
});

test('comparison keeps zero costs visible and flags missing hourly and annual readings', () => {
  const html = renderToStaticMarkup(<Comparison report={report} busy={false} onSave={() => {}} />);
  for (const value of ['USD 0.00', 'Save comparison', 'Hourly readings required', 'No estimate',
    'Unavailable', 'historical pricing', 'charge breakdown']) assert.ok(html.includes(value), value);
});

test('dashboard starts locked and plan editor requires explicit prices', () => {
  const html = renderToStaticMarkup(<TariffDashboard apiBase="" email="owner@example.test" onNotificationsChanged={() => {}} />);
  assert.match(html, /Unlock dashboard/);
  assert.doesNotMatch(html, /Saved comparisons/);
  const editor = renderToStaticMarkup(<PlanEditor scope={scope} rates={[]} busy={false} onSave={() => {}} onCancel={() => {}} />);
  assert.match(editor, /Rate \/ L/);
  assert.match(editor, /Add slab/);
  assert.doesNotMatch(editor, /value="0"/);
});

test('scenario inputs preserve decimals and reject incomplete CSV rows', () => {
  const data = new FormData();
  data.set('source', 'intervals');
  data.set('hours', '2025-01-01T00:00:00Z,0.001001');
  assert.deepEqual(scenario(data), { source: 'intervals', intervals: [{ start: '2025-01-01T00:00:00Z', usage: '0.001001' }] });
  data.set('hours', '2025-01-01T00:00:00Z,');
  assert.throws(() => scenario(data));
});

test('tariff requests send the authenticated session and surface server validation errors', async t => {
  t.after(() => setSession(null));
  setSession({ email: 'owner@example.test', accessToken: 'test-token' });
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/tariffs/preferences');
    assert.equal(init.method, 'PUT');
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer test-token');
    return Response.json({ message: 'Plan unavailable.' }, { status: 404 });
  });
  await assert.rejects(tariffApi('')('/preferences', scope), /Plan unavailable/);
});
