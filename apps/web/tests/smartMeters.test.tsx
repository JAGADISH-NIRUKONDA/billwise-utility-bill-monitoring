import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MeterStatusBadge } from '../src/components/MeterStatusBadge';
import { SmartMeterDashboard } from '../src/components/SmartMeterDashboard';
import {
  MeterFormModal,
  MeterMaintenanceModal,
  MeterReadingModal,
} from '../src/components/SmartMeterModals';
import {
  buildSmartMeterReadingsCsv,
  fetchMeterSummary,
  listSmartMeters,
  registerSmartMeter,
  scheduleSmartMeterMaintenance,
  submitSmartMeterReading,
  type SmartMeterItem,
} from '../src/services/smartMeterApi';

(globalThis as Record<string, unknown>).React = React;

const sampleMeter: SmartMeterItem = {
  _id: 'm1',
  internalMeterId: 'SM-ELEC-A1B2C3D4',
  serialNumber: 'SN-9901',
  name: 'Main Panel Meter',
  utility: 'electricity',
  unit: 'kWh',
  location: 'Utility Room',
  manufacturer: 'GridSense',
  status: 'active',
  isArchived: false,
  initialReading: 100,
  lastReadingValue: 170,
  lastReadingDate: '2026-03-14T00:00:00.000Z',
  replacementCount: 1,
  scheduledMaintenanceAt: '2026-04-01T09:00:00.000Z',
  lastMaintenanceAt: null,
  maintenanceLogs: [
    {
      _id: 'ml1',
      title: 'Annual Calibration',
      scheduledAt: '2026-04-01T09:00:00.000Z',
      status: 'scheduled',
      technician: 'J. Doe',
    },
  ],
  health: {
    status: 'attention',
    reasons: ['1 abnormal reading(s) detected.'],
    missingReadings: false,
    maintenanceOverdue: false,
    recentAnomalyCount: 1,
    daysSinceLastReading: 1,
  },
  readingCount: 3,
};

const sampleReading = {
  _id: 'r1',
  meterId: 'm1',
  meterName: 'Main Panel Meter',
  internalMeterId: 'SM-ELEC-A1B2C3D4',
  utility: 'electricity' as const,
  unit: 'kWh',
  readingDate: '2026-03-14T00:00:00.000Z',
  readingValue: 170,
  previousReadingValue: 120,
  consumptionDelta: 50,
  readingType: 'regular' as const,
  isAbnormal: true,
  anomalyReason: 'Consumption 50 kWh exceeded average.',
};

test('smartMeterApi handles CRUD, reading submission, maintenance, summary and safe CSV export', async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('/api/meters/summary')) {
      return Response.json({
        success: true,
        data: { counts: { total: 1, active: 1, inactive: 0, faulty: 0, maintenance: 0 }, meters: [], abnormalAlerts: [] },
      });
    }
    if (url.includes('/api/meters/m1/readings')) {
      return Response.json({
        success: true,
        data: { reading: sampleReading, consumptionSynced: true, alertCreated: true },
      }, { status: 201 });
    }
    if (url.includes('/api/meters/m1/maintenance')) {
      return Response.json({ success: true, data: { meter: sampleMeter } }, { status: 201 });
    }
    return Response.json({
      success: true,
      data: url.endsWith('/api/meters') ? sampleMeter : [sampleMeter],
      summary: { total: 1, active: 1, inactive: 0, faulty: 0, maintenance: 0 },
      pagination: { totalRecords: 1, currentPage: 1, totalPages: 1, limit: 12 },
    });
  });

  const base = 'http://localhost:4000/';
  await listSmartMeters(base, { utility: 'electricity', status: 'active', search: 'Main' });
  assert.match(urls[0], /utility=electricity&status=active/);

  await registerSmartMeter(base, { name: 'Water Main', utility: 'water', unit: 'L' });
  await submitSmartMeterReading(base, 'm1', { readingDate: '2026-03-14', readingValue: 170, readingType: 'regular' });
  await scheduleSmartMeterMaintenance(base, 'm1', { title: 'Inspect', scheduledAt: '2026-04-01T09:00:00Z' });
  await fetchMeterSummary(base, { utility: 'electricity' });

  const csv = buildSmartMeterReadingsCsv([
    { ...sampleReading, notes: '=cmd()' },
  ]);
  assert.match(csv, /'=cmd\(\)/);
  assert.match(csv, /SM-ELEC-A1B2C3D4/);
});

test('smart meter dashboard, cards, badges, charts, modals and states render properly', () => {
  for (const status of ['active', 'inactive', 'faulty', 'maintenance'] as const) {
    assert.match(renderToStaticMarkup(<MeterStatusBadge status={status} />), new RegExp(status, 'i'));
  }

  const html = renderToStaticMarkup(
    <SmartMeterDashboard
      initialState={{
        meters: [sampleMeter],
        readings: [sampleReading],
        pagination: { totalRecords: 1, currentPage: 1, totalPages: 1, limit: 12 },
        summary: {
          counts: { total: 1, active: 1, inactive: 0, faulty: 0, maintenance: 0 },
          meters: [
            {
              meterId: 'm1',
              internalMeterId: 'SM-ELEC-A1B2C3D4',
              name: 'Main Panel Meter',
              utility: 'electricity',
              unit: 'kWh',
              status: 'active',
              readingCount: 3,
              totalConsumption: 70,
              averageDelta: 23.33,
              abnormalCount: 1,
              health: sampleMeter.health,
            },
          ],
          abnormalAlerts: [
            {
              id: 'a1',
              title: 'Abnormal meter reading on Main Panel Meter',
              message: 'Consumption 50 kWh spike.',
              priority: 'HIGH',
              createdAt: '2026-03-14T10:00:00Z',
            },
          ],
        },
      }}
    />,
  );

  assert.match(html, /Total Meters/);
  assert.match(html, /Main Panel Meter/);
  assert.match(html, /SM-ELEC-A1B2C3D4/);
  assert.match(html, /Meter-Wise Consumption Summary/);
  assert.match(html, /Meter Reading History/);
  assert.match(html, /Annual Calibration/);
  assert.match(html, /Abnormal meter reading/);
  assert.match(html, /Export Readings CSV/);

  assert.match(renderToStaticMarkup(<SmartMeterDashboard initialLoading />), /aria-busy="true"/);
  assert.match(
    renderToStaticMarkup(<SmartMeterDashboard initialError="Meters service down" />),
    /Meters service down/,
  );

  const formHtml = renderToStaticMarkup(
    <MeterFormModal initialMeter={sampleMeter} submitting={false} onCancel={() => undefined} onSubmit={async () => undefined} />,
  );
  assert.match(formHtml, /Edit Smart Meter/);

  const readModalHtml = renderToStaticMarkup(
    <MeterReadingModal meter={sampleMeter} submitting={false} onCancel={() => undefined} onSubmit={async () => undefined} />,
  );
  assert.match(readModalHtml, /Submit Manual Reading/);
  assert.match(readModalHtml, /Meter Replacement/);

  const maintModalHtml = renderToStaticMarkup(
    <MeterMaintenanceModal meter={sampleMeter} submitting={false} onCancel={() => undefined} onSubmit={async () => undefined} />,
  );
  assert.match(maintModalHtml, /Schedule Maintenance/);
});
