import mongoose, { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Alert, type AlertPriority } from '../models/alert.model.js';
import { Bill } from '../models/bill.model.js';
import { Budget } from '../models/budget.model.js';
import { Consumption, units } from '../models/consumption.js';
import { Notification } from '../models/notification.model.js';
import { Reminder } from '../models/reminder.model.js';
import { UtilityAccount } from '../models/utilityAccount.model.js';
import { monthlyRange, monthlySeries } from '../routes/consumption.monthly.js';
import { coverage, round, weeklySeries, type AnalyticsGroup } from '../routes/consumption.weekly.js';
import { createAlert, isDuplicateAlert } from './alert.service.js';
import { calculateAutomaticPriority } from './alert-priority.service.js';
import { createGoalNotification, createNotification } from './notification.service.js';
import { scheduleUpcomingBillReminders } from './reminder.service.js';

export type TrackedUtility = 'electricity' | 'water' | 'gas';
const TRACKED_UTILITIES: readonly TrackedUtility[] = ['electricity', 'water', 'gas'];

export type TariffResolution = {
  ratePerUsageUnit: number;
  tariffUnit: string;
  currency: string;
  provider: string;
};

export type CostEstimate = {
  estimatedCurrentCost: number | null;
  projectedMonthlyCost: number | null;
  tariffAvailable: boolean;
  rate: number | null;
  rateUnit: string | null;
  currency: string | null;
  provider: string | null;
  isEstimate: true;
};

export type UtilityOverviewItem = {
  utility: TrackedUtility;
  unit: string;
  currentMonthTotal: number | null;
  previousMonthEquivalentTotal: number | null;
  percentageChange: number | null;
  averageDaily: number | null;
  coveredDays: number;
  projectedMonthlyTotal: number | null;
  projectionBasis: 'forecast' | 'pace' | 'unavailable';
  costEstimate: CostEstimate;
  budgetAllocation: {
    allocatedAmount: number;
    currency: string;
    utilizationPercentage: number;
    status: 'WITHIN_LIMIT' | 'NEAR_LIMIT' | 'EXCEEDED';
  } | null;
  goalStatus: {
    goal: number;
    utilizationPercentage: number;
    status: 'WITHIN_LIMIT' | 'NEAR_LIMIT' | 'EXCEEDED';
  } | null;
  healthStatus: 'healthy' | 'attention' | 'critical';
  healthReasons: string[];
};

export type SavingsOpportunity = {
  id: string;
  utility: TrackedUtility;
  title: string;
  detail: string;
  estimatedUnitSavings: number;
  unit: string;
  estimatedCostSavings: number | null;
  currency: string | null;
};

export type ForecastAlertCandidate = {
  utility: TrackedUtility;
  unit: string;
  predictedThirtyDayTotal: number;
  previousThirtyDayTotal: number | null;
  percentageChange: number | null;
  reason: string;
};

export type AnomalyCandidate = {
  utility: TrackedUtility;
  unit: string;
  date: string;
  actualUsage: number;
  expectedUsage: number;
  percentageDeviation: number;
  severity: 'low' | 'medium' | 'high';
  priority: AlertPriority;
  reason: 'spike' | 'drop';
};

export type TimelineEvent = {
  id: string;
  kind: 'alert' | 'notification' | 'reminder' | 'forecast' | 'bill';
  title: string;
  detail: string;
  priority: AlertPriority;
  timestamp: string;
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function normalizeUnit(unit: string | undefined): string {
  if (!unit) return '';
  const clean = unit.trim().toLowerCase();
  if (clean === 'liters' || clean === 'l') return 'l';
  if (clean === 'm3' || clean === 'm³') return 'm³';
  if (clean === 'kl') return 'kl';
  if (clean === 'kwh') return 'kwh';
  if (clean === 'kg') return 'kg';
  return clean;
}

/**
 * Resolves a compatible per-unit tariff from the user's utility accounts.
 * Never fabricates rates when account tariff metadata is absent or incompatible.
 */
export function resolveTariffRate(
  utility: TrackedUtility,
  usageUnit: string,
  accounts: Array<{
    utilityType: string;
    status?: string;
    currency?: string;
    provider?: string;
    metadata?: Record<string, unknown>;
  }>,
): TariffResolution | null {
  const candidates = accounts
    .filter(a => a.utilityType === utility)
    .sort((a, b) => (a.status === 'active' ? -1 : 1) - (b.status === 'active' ? -1 : 1));

  const targetUnit = normalizeUnit(usageUnit);
  for (const account of candidates) {
    const meta = account.metadata ?? {};
    const currency = account.currency || 'USD';
    const provider = account.provider || 'Utility provider';

    if (utility === 'electricity') {
      const rate = meta.ratePerKwh;
      if (typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 && targetUnit === 'kwh') {
        return { ratePerUsageUnit: rate, tariffUnit: 'kWh', currency, provider };
      }
    } else if (utility === 'water') {
      const rate = meta.ratePerUnit;
      const metaUnit = normalizeUnit(typeof meta.unit === 'string' ? meta.unit : 'liters');
      if (typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 && targetUnit === 'l') {
        if (metaUnit === 'l') {
          return { ratePerUsageUnit: rate, tariffUnit: 'L', currency, provider };
        }
        if (metaUnit === 'm³' || metaUnit === 'kl') {
          return { ratePerUsageUnit: rate / 1000, tariffUnit: 'm³', currency, provider };
        }
        if (metaUnit === 'gallons') {
          return { ratePerUsageUnit: rate / 3.785411784, tariffUnit: 'gal', currency, provider };
        }
      }
    } else if (utility === 'gas') {
      const rate = meta.ratePerUnit;
      const metaUnit = normalizeUnit(typeof meta.unit === 'string' ? meta.unit : 'm3');
      if (typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 && metaUnit === targetUnit) {
        return { ratePerUsageUnit: rate, tariffUnit: usageUnit, currency, provider };
      }
    }
  }

  return null;
}

export function estimateConsumptionCost(input: {
  currentUsage: number | null;
  projectedUsage: number | null;
  tariff: TariffResolution | null;
}): CostEstimate {
  const { currentUsage, projectedUsage, tariff } = input;
  if (!tariff) {
    return {
      estimatedCurrentCost: null,
      projectedMonthlyCost: null,
      tariffAvailable: false,
      rate: null,
      rateUnit: null,
      currency: null,
      provider: null,
      isEstimate: true,
    };
  }
  return {
    estimatedCurrentCost: currentUsage !== null ? round2(currentUsage * tariff.ratePerUsageUnit) : null,
    projectedMonthlyCost: projectedUsage !== null ? round2(projectedUsage * tariff.ratePerUsageUnit) : null,
    tariffAvailable: true,
    rate: Number(tariff.ratePerUsageUnit.toPrecision(6)),
    rateUnit: tariff.tariffUnit,
    currency: tariff.currency,
    provider: tariff.provider,
    isEstimate: true,
  };
}

export function calculateSavingsOpportunities(input: {
  utilities: UtilityOverviewItem[];
  anomalies: AnomalyCandidate[];
  tariffs: Map<string, TariffResolution | null>;
}): SavingsOpportunity[] {
  const opportunities: SavingsOpportunity[] = [];

  for (const item of input.utilities) {
    const tariff = input.tariffs.get(`${item.utility}:${item.unit}`) ?? null;
    if (
      item.percentageChange !== null &&
      item.percentageChange >= 10 &&
      item.currentMonthTotal !== null &&
      item.previousMonthEquivalentTotal !== null
    ) {
      const excessUnits = round(Math.max(0, item.currentMonthTotal - item.previousMonthEquivalentTotal));
      if (excessUnits > 0) {
        opportunities.push({
          id: `mom-excess:${item.utility}:${item.unit}`,
          utility: item.utility,
          title: `Reverse ${item.utility} usage increase (+${round2(item.percentageChange)}%)`,
          detail: `Reducing ${item.utility} back to last month's pace could save ${excessUnits} ${item.unit} this month.`,
          estimatedUnitSavings: excessUnits,
          unit: item.unit,
          estimatedCostSavings: tariff ? round2(excessUnits * tariff.ratePerUsageUnit) : null,
          currency: tariff?.currency ?? null,
        });
      }
    }

    const spikes = input.anomalies.filter(a => a.utility === item.utility && a.unit === item.unit && a.reason === 'spike');
    if (spikes.length > 0) {
      const top = spikes.sort((a, b) => b.percentageDeviation - a.percentageDeviation)[0];
      const excess = round(Math.max(0, top.actualUsage - top.expectedUsage));
      if (excess > 0) {
        opportunities.push({
          id: `spike-savings:${item.utility}:${top.date}`,
          utility: item.utility,
          title: `Eliminate ${item.utility} peak spike on ${top.date}`,
          detail: `Smoothing peak spikes like ${top.date} (${top.percentageDeviation}% above baseline) saves ~${excess} ${item.unit} per event.`,
          estimatedUnitSavings: excess,
          unit: item.unit,
          estimatedCostSavings: tariff ? round2(excess * tariff.ratePerUsageUnit) : null,
          currency: tariff?.currency ?? null,
        });
      }
    }
  }

  return opportunities;
}

export function validateGoalsInput(raw: unknown): Record<string, number> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AppError('Goals must be an object keyed by utility.', 400);
  }
  const clean: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!TRACKED_UTILITIES.includes(key as TrackedUtility)) {
      throw new AppError(`Unsupported goal utility: ${key}.`, 400);
    }
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
      throw new AppError(`Goal for ${key} must be a positive finite number.`, 400);
    }
    clean[key] = val;
  }
  return clean;
}

function waterLitres(quantity: number, unit: string) {
  return quantity * (unit === 'L' ? 1 : 1000);
}

async function loadAnalyticsGroups(userId: Types.ObjectId, since: Date, until: Date) {
  const day = 86400000;
  const records = await Consumption.find({
    user: userId,
    periodStart: { $gte: since, $lt: until },
  }).select('periodStart periodEnd utility unit quantity').lean();

  const groups = new Map<string, AnalyticsGroup>();
  for (const record of records) {
    const utcDay = Math.floor(record.periodStart.getTime() / day);
    const span = Math.floor(record.periodEnd.getTime() / day) - utcDay + 1;
    if (span < 1 || span > 366) continue;
    const index = utcDay - Math.floor(since.getTime() / day);
    const water = record.utility === 'water';
    const quantity = Number(record.quantity.toString());
    const value = water ? waterLitres(quantity, record.unit) : quantity;
    if (!Number.isFinite(value) || value < 0) continue;
    const unit = water ? 'L' : record.unit;
    const key = `${record.utility}:${unit}`;
    const group: AnalyticsGroup = groups.get(key) ?? {
      utility: record.utility,
      unit,
      totals: new Map(),
      bills: new Map(),
    };
    if (span === 1) {
      group.totals.set(index, (group.totals.get(index) ?? 0) + value);
    } else {
      const bills = group.bills.get(index) ?? [];
      bills.push({ span, value });
      group.bills.set(index, bills);
    }
    groups.set(key, group);
  }
  return groups;
}

function detectRecentAnomalies(groups: Map<string, AnalyticsGroup>, since: Date, totalDays: number): AnomalyCandidate[] {
  const day = 86400000;
  const low = Number(process.env.CONSUMPTION_ANOMALY_LOW ?? 20);
  const medium = Number(process.env.CONSUMPTION_ANOMALY_MEDIUM ?? 40);
  const high = Number(process.env.CONSUMPTION_ANOMALY_HIGH ?? 70);
  const out: AnomalyCandidate[] = [];

  for (const group of groups.values()) {
    const startOffset = Math.max(7, totalDays - 30);
    for (let index = startOffset; index < totalDays; index++) {
      const actualUsage = group.totals.get(index);
      if (actualUsage === undefined) continue;
      let sum = 0;
      let validWindow = true;
      for (let prev = index - 7; prev <= index - 1; prev++) {
        const val = group.totals.get(prev);
        if (val === undefined) {
          validWindow = false;
          break;
        }
        sum += val;
      }
      if (!validWindow) continue;
      const expectedUsage = round(sum / 7);
      if (expectedUsage <= 0) continue;
      const percentageDeviation = round(Math.abs(actualUsage - expectedUsage) / expectedUsage * 100);
      if (!Number.isFinite(percentageDeviation) || percentageDeviation < low) continue;

      const severity = percentageDeviation >= high ? 'high' : percentageDeviation >= medium ? 'medium' : 'low';
      const date = new Date(since.getTime() + index * day).toISOString().slice(0, 10);
      const priority = calculateAutomaticPriority({ category: 'USAGE_ANOMALY', percentageDeviation });

      out.push({
        utility: group.utility as TrackedUtility,
        unit: group.unit,
        date,
        actualUsage: round(actualUsage),
        expectedUsage,
        percentageDeviation,
        severity,
        priority,
        reason: actualUsage > expectedUsage ? 'spike' : 'drop',
      });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

function computeForecastAlerts(groups: Map<string, AnalyticsGroup>, since: Date, todayIndex: number): ForecastAlertCandidate[] {
  const candidates: ForecastAlertCandidate[] = [];
  for (const group of groups.values()) {
    const weekdays = Array.from({ length: 7 }, () => ({ sum: 0, count: 0 }));
    let sum = 0;
    let recordedDays = 0;
    for (let offset = -28; offset < 0; offset++) {
      const idx = todayIndex + offset;
      const val = group.totals.get(idx);
      if (val === undefined) continue;
      const date = new Date(since.getTime() + idx * 86400000);
      const wd = weekdays[date.getUTCDay()];
      wd.sum += val;
      wd.count++;
      sum += val;
      recordedDays++;
    }
    if (recordedDays < 7) continue;

    let predictedThirtyDayTotal = 0;
    for (let i = 0; i < 30; i++) {
      const date = new Date(since.getTime() + (todayIndex + i) * 86400000);
      const wd = weekdays[date.getUTCDay()];
      predictedThirtyDayTotal += wd.count >= 2 ? wd.sum / wd.count : sum / recordedDays;
    }
    predictedThirtyDayTotal = round(predictedThirtyDayTotal);

    let prevSum = 0;
    let completePrev = true;
    for (let offset = -30; offset < 0; offset++) {
      const val = group.totals.get(todayIndex + offset);
      if (val === undefined) {
        completePrev = false;
        break;
      }
      prevSum += val;
    }
    const previousThirtyDayTotal = completePrev ? round(prevSum) : null;
    const percentageChange = previousThirtyDayTotal && previousThirtyDayTotal > 0
      ? Number(((predictedThirtyDayTotal - previousThirtyDayTotal) / previousThirtyDayTotal * 100).toFixed(2))
      : null;

    candidates.push({
      utility: group.utility as TrackedUtility,
      unit: group.unit,
      predictedThirtyDayTotal,
      previousThirtyDayTotal,
      percentageChange,
      reason: percentageChange !== null && percentageChange >= 20
        ? `30-day forecast predicts +${percentageChange}% higher ${group.utility} usage.`
        : `30-day forecast based on ${recordedDays} recorded days.`,
    });
  }
  return candidates;
}

export async function getUnifiedAnalyticsOverview(
  userId: string,
  options: { goals?: Record<string, number>; now?: Date } = {},
) {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  const ownerId = new Types.ObjectId(userId);
  const now = options.now ?? new Date();
  const goals = validateGoalsInput(options.goals);

  const day = 86400000;
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const tomorrowUtc = new Date(todayUtc.getTime() + day);
  const currentMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const prevMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const prevMonthEquivEnd = new Date(Math.min(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, now.getUTCDate() + 1),
    currentMonthStart.getTime(),
  ));
  const daysInMonth = Math.round((Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - currentMonthStart.getTime()) / day);

  // Query 12 months back (covers monthly summary, weekly summary, MoM comparison, forecast & anomalies).
  const { start: yearStart, baseline: yearBaseline } = monthlyRange(undefined);
  const since = yearBaseline;

  const [groups, accounts, activeBudgets, activeAlerts, recentNotifications, upcomingReminders, unpaidBills] =
    await Promise.all([
      loadAnalyticsGroups(ownerId, since, tomorrowUtc),
      UtilityAccount.find({ userId: ownerId }).select('utilityType status currency provider metadata').lean(),
      Budget.find({ user: ownerId, isActive: true, period: 'monthly', endDate: { $gte: currentMonthStart } })
        .sort({ startDate: -1 })
        .limit(1)
        .lean(),
      Alert.find({ userId: ownerId, supersededAt: null, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      Notification.find({ userId: ownerId, isArchived: false }).sort({ createdAt: -1 }).limit(15).lean(),
      Reminder.find({ userId: ownerId, status: 'SCHEDULED' }).sort({ nextRunAt: 1 }).limit(15).lean(),
      Bill.find({ userId: ownerId, status: { $in: ['unpaid', 'overdue'] }, paidDate: null })
        .sort({ dueDate: 1 })
        .limit(15)
        .lean(),
    ]);

  const activeBudget = activeBudgets[0] ?? null;
  const sinceDay = Math.floor(since.getTime() / day);
  const todayIndex = Math.floor(todayUtc.getTime() / day) - sinceDay;
  const currStartIdx = Math.floor(currentMonthStart.getTime() / day) - sinceDay;
  const currDays = Math.max(1, Math.floor((tomorrowUtc.getTime() - currentMonthStart.getTime()) / day));
  const prevStartIdx = Math.floor(prevMonthStart.getTime() / day) - sinceDay;
  const prevDays = Math.max(0, Math.floor((prevMonthEquivEnd.getTime() - prevMonthStart.getTime()) / day));

  const totalDays = Math.max(1, Math.floor((tomorrowUtc.getTime() - since.getTime()) / day));
  const anomalies = detectRecentAnomalies(groups, since, totalDays);
  const forecasts = computeForecastAlerts(groups, since, todayIndex);

  const tariffs = new Map<string, TariffResolution | null>();
  const utilitiesOverview: UtilityOverviewItem[] = [];

  for (const utility of TRACKED_UTILITIES) {
    const matchingGroups = Array.from(groups.values()).filter(g => g.utility === utility);
    const defaultUnit = units[utility][0];
    const targetGroups = matchingGroups.length ? matchingGroups : [{
      utility, unit: defaultUnit, totals: new Map(), bills: new Map(),
    }];

    for (const group of targetGroups) {
      const currCov = coverage(group, currStartIdx, Array.from({ length: currDays }, (_, i) => i));
      const prevCov = prevDays > 0
        ? coverage(group, prevStartIdx, Array.from({ length: prevDays }, (_, i) => i))
        : { covered: [], total: null };

      const currentMonthTotal = currCov.total;
      const previousMonthEquivalentTotal = prevCov.total;
      const coveredDays = currCov.covered.length;
      const averageDaily = currentMonthTotal !== null && coveredDays > 0 ? round(currentMonthTotal / coveredDays) : null;
      const percentageChange = currentMonthTotal !== null && previousMonthEquivalentTotal !== null && previousMonthEquivalentTotal > 0
        ? Number(((currentMonthTotal - previousMonthEquivalentTotal) / previousMonthEquivalentTotal * 100).toFixed(2))
        : null;

      const forecast = forecasts.find(f => f.utility === utility && f.unit === group.unit);
      let projectedMonthlyTotal: number | null = null;
      let projectionBasis: 'forecast' | 'pace' | 'unavailable' = 'unavailable';
      if (forecast) {
        const remainingDays = Math.max(0, daysInMonth - currDays);
        const dailyForecastAvg = forecast.predictedThirtyDayTotal / 30;
        projectedMonthlyTotal = round((currentMonthTotal ?? 0) + dailyForecastAvg * remainingDays);
        projectionBasis = 'forecast';
      } else if (averageDaily !== null) {
        projectedMonthlyTotal = round(averageDaily * daysInMonth);
        projectionBasis = 'pace';
      }

      const tariff = resolveTariffRate(utility, group.unit, accounts);
      tariffs.set(`${utility}:${group.unit}`, tariff);
      const costEstimate = estimateConsumptionCost({
        currentUsage: currentMonthTotal,
        projectedUsage: projectedMonthlyTotal,
        tariff,
      });

      const alloc = activeBudget?.allocations.find(a => a.utilityType === utility);
      let budgetAllocation: UtilityOverviewItem['budgetAllocation'] = null;
      if (alloc && alloc.allocatedAmount > 0 && costEstimate.projectedMonthlyCost !== null) {
        const pct = round2((costEstimate.projectedMonthlyCost / alloc.allocatedAmount) * 100);
        budgetAllocation = {
          allocatedAmount: alloc.allocatedAmount,
          currency: activeBudget.currency,
          utilizationPercentage: pct,
          status: pct > 100 ? 'EXCEEDED' : pct >= 80 ? 'NEAR_LIMIT' : 'WITHIN_LIMIT',
        };
      }

      const goalVal = goals[utility];
      let goalStatus: UtilityOverviewItem['goalStatus'] = null;
      if (goalVal && goalVal > 0 && currentMonthTotal !== null) {
        const pct = round2((currentMonthTotal / goalVal) * 100);
        goalStatus = {
          goal: goalVal,
          utilizationPercentage: pct,
          status: currentMonthTotal > goalVal ? 'EXCEEDED' : pct >= 80 ? 'NEAR_LIMIT' : 'WITHIN_LIMIT',
        };
      }

      const utilityAnomalies = anomalies.filter(a => a.utility === utility && a.unit === group.unit);
      const hasOverdueBill = unpaidBills.some(b => b.utilityType === utility && b.dueDate < now);
      const healthReasons: string[] = [];
      let healthStatus: 'healthy' | 'attention' | 'critical' = 'healthy';

      if (goalStatus?.status === 'EXCEEDED' || budgetAllocation?.status === 'EXCEEDED' ||
          utilityAnomalies.some(a => a.severity === 'high') || hasOverdueBill) {
        healthStatus = 'critical';
        if (goalStatus?.status === 'EXCEEDED') healthReasons.push('Monthly consumption goal exceeded.');
        if (budgetAllocation?.status === 'EXCEEDED') healthReasons.push('Projected expense exceeds budget allocation.');
        if (utilityAnomalies.some(a => a.severity === 'high')) healthReasons.push('High-severity usage anomaly detected.');
        if (hasOverdueBill) healthReasons.push('Overdue bill pending payment.');
      } else if (goalStatus?.status === 'NEAR_LIMIT' || budgetAllocation?.status === 'NEAR_LIMIT' ||
                 utilityAnomalies.length > 0 || (forecast?.percentageChange !== null && (forecast?.percentageChange ?? 0) >= 20)) {
        healthStatus = 'attention';
        if (goalStatus?.status === 'NEAR_LIMIT') healthReasons.push('Approaching monthly consumption goal (>= 80%).');
        if (budgetAllocation?.status === 'NEAR_LIMIT') healthReasons.push('Approaching budget allocation (>= 80%).');
        if (utilityAnomalies.length > 0) healthReasons.push('Abnormal consumption pattern detected.');
        if (forecast?.percentageChange && forecast.percentageChange >= 20) healthReasons.push('Forecast predicts >= 20% usage increase.');
      } else {
        healthReasons.push('Usage and scheduled obligations are within expected ranges.');
      }

      utilitiesOverview.push({
        utility,
        unit: group.unit,
        currentMonthTotal,
        previousMonthEquivalentTotal,
        percentageChange,
        averageDaily,
        coveredDays,
        projectedMonthlyTotal,
        projectionBasis,
        costEstimate,
        budgetAllocation,
        goalStatus,
        healthStatus,
        healthReasons,
      });
    }
  }

  // Weekly & Monthly summaries using existing series engines
  const weeklyLookback = 49 + (todayUtc.getUTCDay() + 6) % 7;
  const weeklyStart = new Date(todayUtc.getTime() - weeklyLookback * day);
  const weeklyStartIdx = Math.floor(weeklyStart.getTime() / day) - sinceDay;
  const weeklySummary = Array.from(groups.values())
    .map(g => weeklySeries(
      { ...g, totals: shiftMap(g.totals, -weeklyStartIdx), bills: shiftMap(g.bills, -weeklyStartIdx) },
      weeklyStart,
      weeklyLookback + 1,
    ))
    .filter((s): s is NonNullable<typeof s> => s !== null);

  const yearStartIdx = Math.floor(yearStart.getTime() / day) - sinceDay;
  const yearDays = Math.floor((tomorrowUtc.getTime() - yearStart.getTime()) / day);
  const monthlySummary = Array.from(groups.values())
    .map(g => monthlySeries(
      { ...g, totals: shiftMap(g.totals, -yearStartIdx), bills: shiftMap(g.bills, -yearStartIdx) },
      yearStart,
      yearDays,
    ))
    .filter((s): s is NonNullable<typeof s> => s !== null);

  const savingsOpportunities = calculateSavingsOpportunities({
    utilities: utilitiesOverview,
    anomalies,
    tariffs,
  });

  const timeline: TimelineEvent[] = [
    ...activeAlerts.map(a => ({
      id: `alert:${a._id}`,
      kind: 'alert' as const,
      title: a.title,
      detail: a.message,
      priority: a.priority,
      timestamp: (a.createdAt ?? now).toISOString(),
    })),
    ...recentNotifications.map(n => ({
      id: `notif:${n._id}`,
      kind: 'notification' as const,
      title: n.title,
      detail: n.message,
      priority: n.priority,
      timestamp: (n.createdAt ?? now).toISOString(),
    })),
    ...upcomingReminders.filter(r => r.nextRunAt).map(r => ({
      id: `rem:${r._id}`,
      kind: 'reminder' as const,
      title: r.title,
      detail: `Scheduled reminder (${r.frequency})`,
      priority: r.priority,
      timestamp: new Date(r.nextRunAt!).toISOString(),
    })),
    ...forecasts.filter(f => f.percentageChange !== null && f.percentageChange >= 20).map(f => ({
      id: `fc:${f.utility}:${f.unit}`,
      kind: 'forecast' as const,
      title: `Preventive ${f.utility} forecast warning`,
      detail: f.reason,
      priority: (f.percentageChange! >= 40 ? 'HIGH' : 'MEDIUM') as AlertPriority,
      timestamp: now.toISOString(),
    })),
  ].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 20);

  const totalEstimatedCurrent = utilitiesOverview.some(u => u.costEstimate.estimatedCurrentCost !== null)
    ? round2(utilitiesOverview.reduce((sum, u) => sum + (u.costEstimate.estimatedCurrentCost ?? 0), 0))
    : null;
  const totalProjectedMonthly = utilitiesOverview.some(u => u.costEstimate.projectedMonthlyCost !== null)
    ? round2(utilitiesOverview.reduce((sum, u) => sum + (u.costEstimate.projectedMonthlyCost ?? 0), 0))
    : null;

  return {
    generatedAt: now.toISOString(),
    period: {
      currentMonthStart: currentMonthStart.toISOString().slice(0, 10),
      today: todayUtc.toISOString().slice(0, 10),
      daysInMonth,
    },
    expenses: {
      currency: activeBudget?.currency ?? utilitiesOverview.find(u => u.costEstimate.currency)?.costEstimate.currency ?? null,
      estimatedCurrentTotal: totalEstimatedCurrent,
      projectedMonthlyTotal: totalProjectedMonthly,
      activeBudgetAmount: activeBudget?.amount ?? null,
      isEstimate: true,
    },
    utilities: utilitiesOverview,
    forecasts,
    anomalies,
    savingsOpportunities,
    weeklySummary,
    monthlySummary,
    timeline,
    calculationRules: [
      'Estimated & projected costs use active UtilityAccount tariff metadata when available; unavailable rates are never fabricated.',
      'Projections combine 28-day weekday forecast averages (when >= 7 days recorded) or current-month daily pace.',
      'Health status escalates to Critical on exceeded goals/budgets, high-severity anomalies (>= 70% deviation), or overdue bills.',
    ],
  };
}

function shiftMap<V>(source: Map<number, V>, delta: number): Map<number, V> {
  const shifted = new Map<number, V>();
  for (const [k, v] of source) shifted.set(k + delta, v);
  return shifted;
}

export async function runIntegratedAlertWorkflow(
  userId: string,
  options: { goals?: Record<string, number>; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const overview = await getUnifiedAnalyticsOverview(userId, options);
  const ownerId = new Types.ObjectId(userId);
  const monthKey = now.toISOString().slice(0, 7);

  let alertsCreated = 0;
  let notificationsCreated = 0;
  let skippedDuplicates = 0;

  // 1. Anomalies -> Alert Priority Management -> Notification Center
  for (const anomaly of overview.anomalies.slice(0, 10)) {
    const title = `Abnormal ${anomaly.utility} usage (${anomaly.reason})`;
    const message = `${anomaly.actualUsage} ${anomaly.unit} recorded on ${anomaly.date} vs ${anomaly.expectedUsage} ${anomaly.unit} expected (${anomaly.percentageDeviation}% deviation).`;
    try {
      await createAlert({
        userId: ownerId,
        category: 'USAGE_ANOMALY',
        priority: anomaly.priority,
        title,
        message,
        priorityReason: `Anomaly deviation of ${anomaly.percentageDeviation}% on ${anomaly.date}.`,
      });
      alertsCreated++;
    } catch (err) {
      if (isDuplicateAlert(err)) skippedDuplicates++;
      else throw err;
    }

    const notif = await createNotification(
      {
        userId,
        category: 'CONSUMPTION_ANOMALY',
        priority: anomaly.priority,
        title,
        message,
        dedupeKey: `anomaly:${anomaly.utility}:${anomaly.unit}:${anomaly.date}`,
        sourceType: 'consumption',
      },
      { ignoreDuplicate: true },
    );
    if (notif.created) notificationsCreated++;
    else skippedDuplicates++;
  }

  // 2. Forecast -> Preventive consumption alerts
  for (const fc of overview.forecasts) {
    if (fc.percentageChange === null || fc.percentageChange < 20) continue;
    const priority = calculateAutomaticPriority({
      category: 'HIGH_CONSUMPTION',
      usageRatio: 1 + fc.percentageChange / 100,
    });
    const title = `Preventive ${fc.utility} forecast alert`;
    const message = `Projected 30-day ${fc.utility} usage (${fc.predictedThirtyDayTotal} ${fc.unit}) is ${fc.percentageChange}% above the prior 30 days.`;
    try {
      await createAlert({
        userId: ownerId,
        category: 'HIGH_CONSUMPTION',
        priority,
        title,
        message,
        priorityReason: `Forecast projects +${fc.percentageChange}% usage increase.`,
      });
      alertsCreated++;
    } catch (err) {
      if (isDuplicateAlert(err)) skippedDuplicates++;
      else throw err;
    }

    const notif = await createNotification(
      {
        userId,
        category: 'GOAL_ALERT',
        priority,
        title,
        message,
        dedupeKey: `forecast:${monthKey}:${fc.utility}:${fc.unit}`,
        sourceType: 'consumption',
      },
      { ignoreDuplicate: true },
    );
    if (notif.created) notificationsCreated++;
    else skippedDuplicates++;
  }

  // 3. Consumption goals & budget thresholds -> Automatic threshold alerts
  for (const util of overview.utilities) {
    if (util.goalStatus && util.goalStatus.status !== 'WITHIN_LIMIT' && util.currentMonthTotal !== null) {
      const ratio = util.currentMonthTotal / util.goalStatus.goal;
      const priority = calculateAutomaticPriority({ category: 'HIGH_CONSUMPTION', usageRatio: ratio });
      const title = util.goalStatus.status === 'EXCEEDED'
        ? `${util.utility} consumption goal exceeded`
        : `${util.utility} approaching consumption goal`;
      const message = `${util.currentMonthTotal} ${util.unit} used (${util.goalStatus.utilizationPercentage}% of ${util.goalStatus.goal} ${util.unit} goal).`;

      try {
        await createAlert({
          userId: ownerId,
          category: 'HIGH_CONSUMPTION',
          priority,
          title,
          message,
          priorityReason: `Goal utilization at ${util.goalStatus.utilizationPercentage}%.`,
        });
        alertsCreated++;
      } catch (err) {
        if (isDuplicateAlert(err)) skippedDuplicates++;
        else throw err;
      }

      const goalNotif = await createGoalNotification({
        userId,
        utility: util.utility,
        current: util.currentMonthTotal,
        goal: util.goalStatus.goal,
        unit: util.unit,
        month: monthKey,
      });
      if (goalNotif.created) notificationsCreated++;
      else skippedDuplicates++;
    }

    if (util.budgetAllocation && util.budgetAllocation.status !== 'WITHIN_LIMIT') {
      const priority = calculateAutomaticPriority({
        category: 'HIGH_CONSUMPTION',
        usageRatio: util.budgetAllocation.utilizationPercentage / 100,
      });
      const notif = await createNotification(
        {
          userId,
          category: 'GOAL_ALERT',
          priority,
          title: `${util.utility} budget threshold (${util.budgetAllocation.status.replace('_', ' ').toLowerCase()})`,
          message: `Projected ${util.utility} expense is ${util.budgetAllocation.utilizationPercentage}% of allocated ${util.budgetAllocation.currency} ${util.budgetAllocation.allocatedAmount}.`,
          dedupeKey: `budget-threshold:${monthKey}:${util.utility}:${util.budgetAllocation.status}`,
          sourceType: 'consumption',
        },
        { ignoreDuplicate: true },
      );
      if (notif.created) notificationsCreated++;
      else skippedDuplicates++;
    }
  }

  // 4. Bill due dates -> Reminder scheduling (1, 3, 5, 7 days)
  const billSync = await scheduleUpcomingBillReminders(userId, [1, 3, 5, 7], now);

  return {
    alertsCreated,
    notificationsCreated: notificationsCreated + billSync.triggered,
    remindersTriggered: billSync.triggered,
    skippedDuplicates: skippedDuplicates + billSync.skipped,
    overview,
  };
}
