import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CarbonGoalModal, EmissionFactorModal } from '../src/components/CarbonGoalModal';
import { CarbonSustainabilityDashboard } from '../src/components/CarbonSustainabilityDashboard';
import {
  buildCarbonSustainabilityCsv,
  fetchCarbonDashboard,
  removeCarbonGoal,
  saveCarbonGoal,
  saveEmissionFactor,
  syncCarbonAlerts,
  type CarbonFootprintDashboard,
} from '../src/services/carbonApi';

(globalThis as Record<string, unknown>).React = React;

const sampleDashboard: CarbonFootprintDashboard = {
  generatedAt: '2026-03-15T12:00:00.000Z',
  interval: 'monthly',
  utilityFilter: 'all',
  regionFilter: null,
  startDate: '2026-03-01',
  endDate: '2026-03-31',
  summary: {
    totalEstimatedKgCo2e: 150,
    previousPeriodKgCo2e: 200,
    reductionKgCo2e: 50,
    reductionPercentage: 25,
    isEstimate: true,
    totalRecords: 2,
    coveredRecords: 1,
    unavailableRecords: 1,
    activeGoalCount: 1,
    exceededGoalCount: 1,
  },
  utilityImpact: [
    {
      utility: 'electricity',
      consumptionTotal: 300,
      consumptionUnit: 'kWh',
      estimatedKgCo2e: 150,
      previousKgCo2e: 200,
      reductionKgCo2e: 50,
      reductionPercentage: 25,
      sharePercentage: 100,
      factorAvailable: true,
      isEstimate: true,
      factor: {
        utility: 'electricity',
        unit: 'kWh',
        kgCo2ePerUnit: 0.5,
        source: 'EPA eGRID',
        region: 'US-AVG',
        effectiveDate: '2025-01-01',
        isCustom: false,
      },
      unavailableReason: null,
    },
    {
      utility: 'water',
      consumptionTotal: 5000,
      consumptionUnit: 'L',
      estimatedKgCo2e: null,
      previousKgCo2e: null,
      reductionKgCo2e: null,
      reductionPercentage: null,
      sharePercentage: null,
      factorAvailable: false,
      isEstimate: true,
      factor: null,
      unavailableReason: 'No active emission factor configured for water.',
    },
    {
      utility: 'gas',
      consumptionTotal: 0,
      consumptionUnit: 'm³',
      estimatedKgCo2e: null,
      previousKgCo2e: null,
      reductionKgCo2e: null,
      reductionPercentage: null,
      sharePercentage: null,
      factorAvailable: false,
      isEstimate: true,
      factor: null,
      unavailableReason: 'No active emission factor configured for gas.',
    },
  ],
  trendSeries: [
    {
      key: '2026-03',
      label: '2026-03',
      estimatedKgCo2e: 150,
      electricityKgCo2e: 150,
      waterKgCo2e: null,
      gasKgCo2e: null,
      coveredRecords: 1,
      unavailableRecords: 1,
    },
  ],
  monthlyComparison: [
    {
      month: '2026-02',
      label: 'Feb 2026',
      electricityKgCo2e: 200,
      waterKgCo2e: null,
      gasKgCo2e: null,
      totalKgCo2e: 200,
      previousTotalKgCo2e: null,
      reductionPercentage: null,
    },
    {
      month: '2026-03',
      label: 'Mar 2026',
      electricityKgCo2e: 150,
      waterKgCo2e: null,
      gasKgCo2e: null,
      totalKgCo2e: 150,
      previousTotalKgCo2e: 200,
      reductionPercentage: 25,
    },
  ],
  reductionHistory: [
    {
      period: '2026-03',
      label: 'Mar 2026',
      currentKgCo2e: 150,
      previousKgCo2e: 200,
      reductionKgCo2e: 50,
      reductionPercentage: 25,
      status: 'reduced',
    },
  ],
  goals: [
    {
      _id: 'g1',
      title: 'March Grid Cap',
      utility: 'electricity',
      period: 'monthly',
      targetKgCo2e: 120,
      baselineKgCo2e: 200,
      region: 'US-AVG',
      isActive: true,
      currentKgCo2e: 150,
      remainingKgCo2e: -30,
      utilizationPercentage: 125,
      exceeded: true,
      calculationAvailable: true,
    },
  ],
  recommendations: [
    {
      id: 'top-emitter-electricity',
      utility: 'electricity',
      priority: 'high',
      title: 'Prioritize electricity decarbonization (100% of tracked footprint)',
      detail: 'Electricity accounts for 150 kg CO2e in this window.',
    },
  ],
  factors: [],
};

test('carbon API client handles dashboard, goals, factors, alert sync and safe CSV export', async t => {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('/api/carbon/dashboard')) {
      return Response.json({ success: true, data: sampleDashboard });
    }
    if (url.includes('/api/carbon/alerts/sync')) {
      return Response.json({
        success: true,
        data: { alertsCreated: 1, notificationsCreated: 1, skippedDuplicates: 0, exceededGoals: [] },
      });
    }
    return Response.json({ success: true, data: {} });
  });

  const base = 'http://localhost:4000/';
  const loaded = await fetchCarbonDashboard(base, { interval: 'monthly', utility: 'electricity' });
  assert.equal(loaded.summary.totalEstimatedKgCo2e, 150);
  assert.equal(calls[0], 'http://localhost:4000/api/carbon/dashboard?interval=monthly&utility=electricity');

  await saveCarbonGoal(base, { title: 'Test Cap', utility: 'all', period: 'monthly', targetKgCo2e: 100 });
  await removeCarbonGoal(base, 'g1');
  await saveEmissionFactor(base, {
    utility: 'gas', unit: 'm³', kgCo2ePerUnit: 2.02, source: 'DEFRA', region: 'UK', effectiveDate: '2026-01-01',
  });
  const syncRes = await syncCarbonAlerts(base);
  assert.equal(syncRes.alertsCreated, 1);

  const csv = buildCarbonSustainabilityCsv({
    ...sampleDashboard,
    goals: [{ ...sampleDashboard.goals[0], title: '=SUM(1,2)' }],
  });
  assert.match(csv, /'=SUM\(1,2\)/);
  assert.match(csv, /UtilityImpact,water,5000,L,Unavailable/);
});

test('carbon sustainability dashboard renders summary, impact cards, unavailable factors, charts, goals, modals and states', () => {
  const html = renderToStaticMarkup(
    <CarbonSustainabilityDashboard initialDashboard={sampleDashboard} />,
  );

  assert.match(html, /Total Estimated Carbon Emissions/);
  assert.match(html, /150 kg CO2e/);
  assert.match(html, /EPA eGRID/);
  assert.match(html, /No active emission factor configured for water/);
  assert.match(html, /Carbon Emission Trend/);
  assert.match(html, /Utility-Wise Emission Breakdown/);
  assert.match(html, /Monthly Emission Comparison/);
  assert.match(html, /March Grid Cap/);
  assert.match(html, /Target Exceeded/);
  assert.match(html, /Prioritize electricity decarbonization/);
  assert.match(html, /Emission Reduction History/);
  assert.match(html, /Download Report CSV/);

  const loadingHtml = renderToStaticMarkup(<CarbonSustainabilityDashboard initialLoading />);
  assert.match(loadingHtml, /aria-busy="true"/);

  const errorHtml = renderToStaticMarkup(
    <CarbonSustainabilityDashboard initialError="Carbon service unavailable" />,
  );
  assert.match(errorHtml, /Carbon service unavailable/);

  const goalModalHtml = renderToStaticMarkup(
    <CarbonGoalModal
      initialGoal={sampleDashboard.goals[0]}
      submitting={false}
      onCancel={() => undefined}
      onSubmit={async () => undefined}
    />,
  );
  assert.match(goalModalHtml, /Edit Sustainability Goal/);

  const factorModalHtml = renderToStaticMarkup(
    <EmissionFactorModal submitting={false} onCancel={() => undefined} onSubmit={async () => undefined} />,
  );
  assert.match(factorModalHtml, /Configure Emission Factor/);
});
