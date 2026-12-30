import mongoose, { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { type AlertPriority } from '../models/alert.model.js';
import {
  CARBON_GOAL_PERIODS, CARBON_GOAL_UTILITIES, CarbonGoal,
  type CarbonGoalPeriod, type CarbonGoalUtility, type ICarbonGoal,
} from '../models/carbonGoal.model.js';
import { Consumption } from '../models/consumption.js';
import {
  CARBON_UTILITIES, EMISSION_FACTOR_UNITS, EmissionFactor,
  type CarbonUtility, type EmissionFactorUnit, type IEmissionFactor,
} from '../models/emissionFactor.model.js';
import { createAlert, isDuplicateAlert } from './alert.service.js';
import { calculateAutomaticPriority } from './alert-priority.service.js';
import { createNotification } from './notification.service.js';

export const CARBON_INTERVALS = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export type CarbonInterval = (typeof CARBON_INTERVALS)[number];
export type CarbonUtilityFilter = 'all' | CarbonUtility;

export type FactorSummary = {
  _id?: string;
  utility: CarbonUtility;
  unit: EmissionFactorUnit;
  kgCo2ePerUnit: number;
  source: string;
  region: string;
  effectiveDate: string;
  isCustom: boolean;
};

export type UtilityImpactItem = {
  utility: CarbonUtility;
  consumptionTotal: number;
  consumptionUnit: string;
  estimatedKgCo2e: number | null;
  previousKgCo2e: number | null;
  reductionKgCo2e: number | null;
  reductionPercentage: number | null;
  sharePercentage: number | null;
  factorAvailable: boolean;
  isEstimate: true;
  factor: FactorSummary | null;
  unavailableReason: string | null;
};

export type CarbonTrendPoint = {
  key: string;
  label: string;
  estimatedKgCo2e: number | null;
  electricityKgCo2e: number | null;
  waterKgCo2e: number | null;
  gasKgCo2e: number | null;
  coveredRecords: number;
  unavailableRecords: number;
};

export type MonthlyEnvironmentalImpact = {
  month: string;
  label: string;
  electricityKgCo2e: number | null;
  waterKgCo2e: number | null;
  gasKgCo2e: number | null;
  totalKgCo2e: number | null;
  previousTotalKgCo2e: number | null;
  reductionPercentage: number | null;
};

export type EmissionReductionEntry = {
  period: string;
  label: string;
  currentKgCo2e: number | null;
  previousKgCo2e: number | null;
  reductionKgCo2e: number | null;
  reductionPercentage: number | null;
  status: 'reduced' | 'increased' | 'unchanged' | 'unavailable';
};

export type EnrichedCarbonGoal = {
  _id: string;
  title: string;
  utility: CarbonGoalUtility;
  period: CarbonGoalPeriod;
  targetKgCo2e: number;
  baselineKgCo2e: number | null;
  region: string | null;
  isActive: boolean;
  currentKgCo2e: number | null;
  remainingKgCo2e: number | null;
  utilizationPercentage: number | null;
  exceeded: boolean;
  calculationAvailable: boolean;
};

export type SustainabilityRecommendation = {
  id: string;
  utility: CarbonUtility | 'overall';
  priority: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
};

export type CarbonFootprintDashboard = {
  generatedAt: string;
  interval: CarbonInterval;
  utilityFilter: CarbonUtilityFilter;
  regionFilter: string | null;
  startDate: string;
  endDate: string;
  summary: {
    totalEstimatedKgCo2e: number | null;
    previousPeriodKgCo2e: number | null;
    reductionKgCo2e: number | null;
    reductionPercentage: number | null;
    isEstimate: true;
    totalRecords: number;
    coveredRecords: number;
    unavailableRecords: number;
    activeGoalCount: number;
    exceededGoalCount: number;
  };
  utilityImpact: UtilityImpactItem[];
  trendSeries: CarbonTrendPoint[];
  monthlyComparison: MonthlyEnvironmentalImpact[];
  reductionHistory: EmissionReductionEntry[];
  goals: EnrichedCarbonGoal[];
  recommendations: SustainabilityRecommendation[];
  factors: FactorSummary[];
};

const round3 = (v: number) => Math.round((v + Number.EPSILON) * 1000) / 1000;
const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const dayMs = 86400000;

export function normalizeCarbonUnit(rawUnit: string): string {
  const trimmed = rawUnit.trim();
  if (trimmed === 'm3' || trimmed === 'M3') return 'm³';
  if (trimmed.toLowerCase() === 'kwh') return 'kWh';
  if (trimmed.toLowerCase() === 'mwh') return 'MWh';
  if (trimmed.toLowerCase() === 'kl') return 'kL';
  if (trimmed.toLowerCase() === 'l') return 'L';
  if (trimmed.toLowerCase() === 'kg') return 'kg';
  return trimmed;
}

/**
 * Exact physical unit conversion only. Never fabricates calorific gas conversions.
 */
export function convertUnitQuantity(
  quantity: number,
  utility: CarbonUtility,
  fromUnitRaw: string,
  toUnitRaw: string,
): number | null {
  if (!Number.isFinite(quantity) || quantity < 0) return null;
  const fromUnit = normalizeCarbonUnit(fromUnitRaw);
  const toUnit = normalizeCarbonUnit(toUnitRaw);
  if (fromUnit === toUnit) return quantity;

  if (utility === 'electricity') {
    if (fromUnit === 'kWh' && toUnit === 'MWh') return quantity / 1000;
    if (fromUnit === 'MWh' && toUnit === 'kWh') return quantity * 1000;
    return null;
  }

  if (utility === 'water') {
    const waterToLitres: Record<string, number> = { L: 1, kL: 1000, 'm³': 1000 };
    const fromFactor = waterToLitres[fromUnit];
    const toFactor = waterToLitres[toUnit];
    if (!fromFactor || !toFactor) return null;
    return (quantity * fromFactor) / toFactor;
  }

  return null;
}

export function selectEmissionFactor<
  T extends Pick<IEmissionFactor, 'userId' | 'utility' | 'unit' | 'kgCo2ePerUnit' | 'source' | 'region' | 'effectiveDate' | 'isActive'> & {
    _id?: Types.ObjectId;
    createdAt?: Date;
  },
>(
  factors: readonly T[],
  utility: CarbonUtility,
  recordUnit: string,
  recordDate: Date,
  regionFilter?: string | null,
): T | null {
  const normalizedRegion = regionFilter?.trim().toUpperCase() || null;
  const recMs = new Date(recordDate).getTime();

  const eligible = factors.filter((factor) => {
    if (factor.isActive === false) return false;
    if (factor.utility !== utility) return false;
    if (normalizedRegion && factor.region.toUpperCase() !== normalizedRegion) return false;
    if (new Date(factor.effectiveDate).getTime() > recMs) return false;
    return convertUnitQuantity(1, utility, recordUnit, factor.unit) !== null;
  });

  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const aCustom = a.userId ? 1 : 0;
    const bCustom = b.userId ? 1 : 0;
    if (bCustom !== aCustom) return bCustom - aCustom;
    const effDiff = new Date(b.effectiveDate).getTime() - new Date(a.effectiveDate).getTime();
    if (effDiff !== 0) return effDiff;
    return new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime();
  });

  return eligible[0];
}

export function calculateRecordEmission(
  record: { utility: string; unit: string; quantity: unknown; periodStart: Date; periodEnd: Date },
  factors: readonly (IEmissionFactor & { _id?: Types.ObjectId; createdAt?: Date })[],
  regionFilter?: string | null,
) {
  if (!(CARBON_UTILITIES as readonly string[]).includes(record.utility)) {
    return {
      available: false as const,
      kgCo2e: null,
      factor: null,
      reason: `Unsupported utility type "${record.utility}".`,
    };
  }
  const utility = record.utility as CarbonUtility;
  const rawQty = Number(String(record.quantity));
  if (!Number.isFinite(rawQty) || rawQty < 0) {
    return {
      available: false as const,
      kgCo2e: null,
      factor: null,
      reason: 'Invalid consumption quantity.',
    };
  }

  const factor = selectEmissionFactor(
    factors,
    utility,
    record.unit,
    record.periodEnd ?? record.periodStart,
    regionFilter,
  );
  if (!factor) {
    return {
      available: false as const,
      kgCo2e: null,
      factor: null,
      reason: `No active emission factor configured for ${utility} (${normalizeCarbonUnit(record.unit)}${regionFilter ? `, region ${regionFilter.toUpperCase()}` : ''}).`,
    };
  }

  const converted = convertUnitQuantity(rawQty, utility, record.unit, factor.unit);
  if (converted === null) {
    return {
      available: false as const,
      kgCo2e: null,
      factor: null,
      reason: `Incompatible unit conversion from ${record.unit} to ${factor.unit}.`,
    };
  }

  return {
    available: true as const,
    kgCo2e: round3(converted * factor.kgCo2ePerUnit),
    factor,
    reason: null,
  };
}

function parseIsoDay(raw: unknown, fieldName: string): Date {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) ||
      !Number.isFinite(Date.parse(raw)) ||
      new Date(`${raw}T00:00:00.000Z`).toISOString().slice(0, 10) !== raw) {
    throw new AppError(`${fieldName} must be in YYYY-MM-DD format.`, 400);
  }
  return new Date(`${raw}T00:00:00.000Z`);
}

function resolveIntervalRange(
  interval: CarbonInterval,
  rawStart?: unknown,
  rawEnd?: unknown,
  now = new Date(),
) {
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  let end = rawEnd !== undefined && rawEnd !== '' ? parseIsoDay(rawEnd, 'endDate') : todayUtc;
  let start: Date;

  if (rawStart !== undefined && rawStart !== '') {
    start = parseIsoDay(rawStart, 'startDate');
  } else if (interval === 'daily') {
    start = new Date(end.getTime() - 29 * dayMs);
  } else if (interval === 'weekly') {
    start = new Date(end.getTime() - 83 * dayMs);
  } else if (interval === 'monthly') {
    start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1));
  } else {
    start = new Date(Date.UTC(end.getUTCFullYear() - 4, 0, 1));
  }

  if (start.getTime() > end.getTime()) {
    throw new AppError('startDate must not exceed endDate.', 400);
  }

  const endExclusive = new Date(end.getTime() + dayMs);
  const spanMs = endExclusive.getTime() - start.getTime();
  const prevStart = new Date(start.getTime() - spanMs);
  return { start, end, endExclusive, prevStart };
}

function bucketKeyForDate(date: Date, interval: CarbonInterval): { key: string; label: string } {
  const iso = date.toISOString().slice(0, 10);
  if (interval === 'daily') {
    return { key: iso, label: iso.slice(5) };
  }
  if (interval === 'weekly') {
    const dow = (date.getUTCDay() + 6) % 7;
    const monday = new Date(date.getTime() - dow * dayMs);
    const key = monday.toISOString().slice(0, 10);
    return { key, label: `Wk ${key.slice(5)}` };
  }
  if (interval === 'monthly') {
    const key = iso.slice(0, 7);
    return { key, label: key };
  }
  const key = iso.slice(0, 4);
  return { key, label: key };
}

function serializeFactor(
  f: IEmissionFactor & { _id?: Types.ObjectId },
): FactorSummary {
  return {
    ...(f._id ? { _id: f._id.toString() } : {}),
    utility: f.utility,
    unit: f.unit,
    kgCo2ePerUnit: f.kgCo2ePerUnit,
    source: f.source,
    region: f.region,
    effectiveDate: new Date(f.effectiveDate).toISOString().slice(0, 10),
    isCustom: Boolean(f.userId),
  };
}

export async function listEmissionFactors(
  userId: string,
  filters: { utility?: string; region?: string } = {},
) {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  const ownerId = new Types.ObjectId(userId);
  const query: Record<string, unknown> = {
    isActive: true,
    $or: [{ userId: ownerId }, { userId: null }],
  };
  if (filters.utility) {
    if (!(CARBON_UTILITIES as readonly string[]).includes(filters.utility.toLowerCase())) {
      throw new AppError('Invalid utility filter for emission factors.', 400);
    }
    query.utility = filters.utility.toLowerCase();
  }
  if (filters.region?.trim()) {
    query.region = filters.region.trim().toUpperCase();
  }

  const docs = await EmissionFactor.find(query).sort({ effectiveDate: -1, createdAt: -1 }).lean();
  return docs.map(serializeFactor);
}

export async function upsertEmissionFactor(
  userId: string,
  raw: {
    utility?: unknown;
    unit?: unknown;
    kgCo2ePerUnit?: unknown;
    source?: unknown;
    region?: unknown;
    effectiveDate?: unknown;
  },
) {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  const ownerId = new Types.ObjectId(userId);

  const utility = typeof raw.utility === 'string' ? raw.utility.trim().toLowerCase() : '';
  if (!(CARBON_UTILITIES as readonly string[]).includes(utility)) {
    throw new AppError(`Utility must be one of: ${CARBON_UTILITIES.join(', ')}.`, 400);
  }

  const rawUnit = typeof raw.unit === 'string' ? normalizeCarbonUnit(raw.unit) : '';
  if (!(EMISSION_FACTOR_UNITS as readonly string[]).includes(rawUnit)) {
    throw new AppError(`Unit must be one of: ${EMISSION_FACTOR_UNITS.join(', ')}.`, 400);
  }

  const kgCo2ePerUnit = typeof raw.kgCo2ePerUnit === 'number' ? raw.kgCo2ePerUnit : Number(raw.kgCo2ePerUnit);
  if (!Number.isFinite(kgCo2ePerUnit) || kgCo2ePerUnit <= 0) {
    throw new AppError('kgCo2ePerUnit must be a positive finite number.', 400);
  }

  const source = typeof raw.source === 'string' ? raw.source.trim() : '';
  if (!source || source.length > 160) {
    throw new AppError('Emission factor source is required (max 160 chars).', 400);
  }

  const region = typeof raw.region === 'string' ? raw.region.trim().toUpperCase() : '';
  if (!region || region.length > 60) {
    throw new AppError('Emission factor region is required (max 60 chars).', 400);
  }

  const effectiveDate = raw.effectiveDate ? parseIsoDay(String(raw.effectiveDate).slice(0, 10), 'effectiveDate') : null;
  if (!effectiveDate) {
    throw new AppError('A valid effectiveDate (YYYY-MM-DD) is required.', 400);
  }

  const created = await EmissionFactor.create({
    userId: ownerId,
    utility: utility as CarbonUtility,
    unit: rawUnit as EmissionFactorUnit,
    kgCo2ePerUnit,
    source,
    region,
    effectiveDate,
    isActive: true,
  });

  return serializeFactor(created.toObject());
}

export async function deleteEmissionFactor(userId: string, factorId: string) {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  if (!mongoose.isObjectIdOrHexString(factorId)) {
    throw new AppError('Invalid emission factor ID.', 400);
  }
  const deleted = await EmissionFactor.findOneAndDelete({
    _id: new Types.ObjectId(factorId),
    userId: new Types.ObjectId(userId),
  }).lean();
  if (!deleted) {
    throw new AppError('Custom emission factor not found.', 404);
  }
  return serializeFactor(deleted);
}

function validateGoalPayload(raw: {
  title?: unknown;
  utility?: unknown;
  period?: unknown;
  targetKgCo2e?: unknown;
  baselineKgCo2e?: unknown;
  region?: unknown;
  isActive?: unknown;
}) {
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title || title.length > 120) {
    throw new AppError('Goal title is required (max 120 chars).', 400);
  }

  const utility = typeof raw.utility === 'string' ? raw.utility.trim().toLowerCase() : 'all';
  if (!(CARBON_GOAL_UTILITIES as readonly string[]).includes(utility)) {
    throw new AppError(`Goal utility must be one of: ${CARBON_GOAL_UTILITIES.join(', ')}.`, 400);
  }

  const period = typeof raw.period === 'string' ? raw.period.trim().toLowerCase() : 'monthly';
  if (!(CARBON_GOAL_PERIODS as readonly string[]).includes(period)) {
    throw new AppError(`Goal period must be one of: ${CARBON_GOAL_PERIODS.join(', ')}.`, 400);
  }

  const targetKgCo2e = typeof raw.targetKgCo2e === 'number' ? raw.targetKgCo2e : Number(raw.targetKgCo2e);
  if (!Number.isFinite(targetKgCo2e) || targetKgCo2e <= 0) {
    throw new AppError('targetKgCo2e must be a positive finite number.', 400);
  }

  let baselineKgCo2e: number | undefined;
  if (raw.baselineKgCo2e !== undefined && raw.baselineKgCo2e !== null && raw.baselineKgCo2e !== '') {
    const parsed = typeof raw.baselineKgCo2e === 'number' ? raw.baselineKgCo2e : Number(raw.baselineKgCo2e);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new AppError('baselineKgCo2e must be a non-negative finite number.', 400);
    }
    baselineKgCo2e = parsed;
  }

  const region = typeof raw.region === 'string' && raw.region.trim()
    ? raw.region.trim().toUpperCase()
    : undefined;

  const isActive = typeof raw.isActive === 'boolean' ? raw.isActive : true;

  return {
    title,
    utility: utility as CarbonGoalUtility,
    period: period as CarbonGoalPeriod,
    targetKgCo2e: round2(targetKgCo2e),
    ...(baselineKgCo2e !== undefined ? { baselineKgCo2e: round2(baselineKgCo2e) } : {}),
    ...(region ? { region } : {}),
    isActive,
  };
}

export async function listCarbonGoals(userId: string) {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  return CarbonGoal.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: -1 }).lean();
}

export async function createCarbonGoal(userId: string, raw: Record<string, unknown>) {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  const clean = validateGoalPayload(raw);
  return CarbonGoal.create({ userId: new Types.ObjectId(userId), ...clean });
}

export async function updateCarbonGoal(
  userId: string,
  goalId: string,
  raw: Record<string, unknown>,
) {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  if (!mongoose.isObjectIdOrHexString(goalId)) {
    throw new AppError('Invalid carbon goal ID.', 400);
  }
  const ownerId = new Types.ObjectId(userId);
  const existing = await CarbonGoal.findOne({ _id: new Types.ObjectId(goalId), userId: ownerId });
  if (!existing) {
    throw new AppError('Sustainability goal not found.', 404);
  }
  const clean = validateGoalPayload({
    title: raw.title ?? existing.title,
    utility: raw.utility ?? existing.utility,
    period: raw.period ?? existing.period,
    targetKgCo2e: raw.targetKgCo2e ?? existing.targetKgCo2e,
    baselineKgCo2e: raw.baselineKgCo2e !== undefined ? raw.baselineKgCo2e : existing.baselineKgCo2e,
    region: raw.region !== undefined ? raw.region : existing.region,
    isActive: raw.isActive !== undefined ? raw.isActive : existing.isActive,
  });

  Object.assign(existing, clean);
  return existing.save();
}

export async function deleteCarbonGoal(userId: string, goalId: string) {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  if (!mongoose.isObjectIdOrHexString(goalId)) {
    throw new AppError('Invalid carbon goal ID.', 400);
  }
  const deleted = await CarbonGoal.findOneAndDelete({
    _id: new Types.ObjectId(goalId),
    userId: new Types.ObjectId(userId),
  }).lean();
  if (!deleted) {
    throw new AppError('Sustainability goal not found.', 404);
  }
  return deleted;
}

export function generateSustainabilityRecommendations(input: {
  utilityImpact: UtilityImpactItem[];
  goals: EnrichedCarbonGoal[];
  reductionPercentage: number | null;
}): SustainabilityRecommendation[] {
  const recs: SustainabilityRecommendation[] = [];

  for (const goal of input.goals) {
    if (goal.exceeded && goal.currentKgCo2e !== null) {
      const excess = round2(goal.currentKgCo2e - goal.targetKgCo2e);
      recs.push({
        id: `goal-exceeded-${goal._id}`,
        utility: goal.utility === 'all' ? 'overall' : goal.utility,
        priority: 'high',
        title: `Carbon goal "${goal.title}" exceeded by ${excess} kg CO2e`,
        detail: `${goal.period} emissions reached ${goal.currentKgCo2e} kg CO2e vs ${goal.targetKgCo2e} kg CO2e target. Focus on peak load reduction in ${goal.utility === 'all' ? 'your top-emitting utilities' : goal.utility}.`,
      });
    }
  }

  for (const item of input.utilityImpact) {
    if (item.consumptionTotal > 0 && !item.factorAvailable) {
      recs.push({
        id: `missing-factor-${item.utility}`,
        utility: item.utility,
        priority: 'medium',
        title: `Configure ${item.utility} emission factor`,
        detail: `${item.consumptionTotal} ${item.consumptionUnit} of ${item.utility} consumption was recorded, but no emission factor is active for calculation. Add an official source factor to include it in footprint totals.`,
      });
    }
  }

  const withEmissions = input.utilityImpact
    .filter((u): u is UtilityImpactItem & { estimatedKgCo2e: number } => u.estimatedKgCo2e !== null && u.estimatedKgCo2e > 0)
    .sort((a, b) => b.estimatedKgCo2e - a.estimatedKgCo2e);

  if (withEmissions.length > 0) {
    const top = withEmissions[0];
    recs.push({
      id: `top-emitter-${top.utility}`,
      utility: top.utility,
      priority: top.sharePercentage && top.sharePercentage >= 60 ? 'high' : 'medium',
      title: `Prioritize ${top.utility} decarbonization (${top.sharePercentage ?? 100}% of tracked footprint)`,
      detail: `${top.utility} accounts for ${top.estimatedKgCo2e} kg CO2e in this window.${top.utility === 'electricity' ? ' Shifting high-draw appliances off peak grid hours or auditing HVAC standby loads reduces grid emissions.' : top.utility === 'gas' ? ' Inspecting heating schedules and insulation lowers fuel combustion.' : ' Fixing leaks and reducing heated water demand curtails pumping and treatment energy.'}`,
    });
  }

  if (input.reductionPercentage !== null && input.reductionPercentage > 0) {
    recs.push({
      id: 'positive-reduction-trend',
      utility: 'overall',
      priority: 'low',
      title: `Maintain ${input.reductionPercentage}% carbon reduction momentum`,
      detail: 'Estimated emissions decreased compared to the prior period. Keep tracking monthly targets to sustain lower baseline output.',
    });
  }

  return recs;
}

export async function getCarbonFootprintDashboard(
  userId: string,
  options: {
    interval?: string;
    utility?: string;
    startDate?: string;
    endDate?: string;
    region?: string;
    now?: Date;
  } = {},
): Promise<CarbonFootprintDashboard> {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  const ownerId = new Types.ObjectId(userId);
  const now = options.now ?? new Date();

  const rawInterval = (options.interval ?? 'monthly').toLowerCase();
  if (!(CARBON_INTERVALS as readonly string[]).includes(rawInterval)) {
    throw new AppError(`Interval must be one of: ${CARBON_INTERVALS.join(', ')}.`, 400);
  }
  const interval = rawInterval as CarbonInterval;

  const rawUtil = (options.utility ?? 'all').toLowerCase();
  if (rawUtil !== 'all' && !(CARBON_UTILITIES as readonly string[]).includes(rawUtil)) {
    throw new AppError(`Utility must be one of: all, ${CARBON_UTILITIES.join(', ')}.`, 400);
  }
  const utilityFilter = rawUtil as CarbonUtilityFilter;
  const regionFilter = options.region?.trim() ? options.region.trim().toUpperCase() : null;

  const { start, end, endExclusive, prevStart } = resolveIntervalRange(
    interval,
    options.startDate,
    options.endDate,
    now,
  );

  // Also ensure we load at least 7 months of history for monthly comparison + yearly goals
  const currentMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const currentYearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const sevenMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 6, 1));
  const minQueryStart = new Date(Math.min(prevStart.getTime(), sevenMonthsAgo.getTime(), currentYearStart.getTime()));
  const maxQueryEnd = new Date(Math.max(endExclusive.getTime(), new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).getTime()));

  const [records, factors, goals] = await Promise.all([
    Consumption.find({
      user: ownerId,
      periodStart: { $gte: minQueryStart, $lt: maxQueryEnd },
      ...(utilityFilter !== 'all' ? { utility: utilityFilter } : {}),
    })
      .select('utility unit quantity periodStart periodEnd')
      .lean(),
    EmissionFactor.find({
      isActive: true,
      $or: [{ userId: ownerId }, { userId: null }],
    })
      .sort({ effectiveDate: -1, createdAt: -1 })
      .lean(),
    CarbonGoal.find({ userId: ownerId, isActive: true }).sort({ createdAt: -1 }).lean(),
  ]);

  const currentRecords = records.filter(r => {
    const t = new Date(r.periodStart).getTime();
    return t >= start.getTime() && t < endExclusive.getTime();
  });
  const previousRecords = records.filter(r => {
    const t = new Date(r.periodStart).getTime();
    return t >= prevStart.getTime() && t < start.getTime();
  });

  // Aggregate per-utility impact and trend buckets
  const buckets = new Map<string, {
    key: string;
    label: string;
    coveredRecords: number;
    unavailableRecords: number;
    byUtility: Record<CarbonUtility, { sum: number; covered: number }>;
  }>();

  let coveredRecords = 0;
  let unavailableRecords = 0;

  const utilTotals: Record<CarbonUtility, {
    qty: number;
    unit: string;
    kg: number;
    covered: number;
    unavailableReason: string | null;
    factor: FactorSummary | null;
    prevKg: number;
    prevCovered: number;
  }> = {
    electricity: { qty: 0, unit: 'kWh', kg: 0, covered: 0, unavailableReason: null, factor: null, prevKg: 0, prevCovered: 0 },
    water: { qty: 0, unit: 'L', kg: 0, covered: 0, unavailableReason: null, factor: null, prevKg: 0, prevCovered: 0 },
    gas: { qty: 0, unit: 'm³', kg: 0, covered: 0, unavailableReason: null, factor: null, prevKg: 0, prevCovered: 0 },
  };

  for (const rec of currentRecords) {
    const utility = rec.utility as CarbonUtility;
    if (!utilTotals[utility]) continue;

    const rawQty = Number(String(rec.quantity));
    if (Number.isFinite(rawQty) && rawQty >= 0) {
      if (utility === 'water') {
        const liters = convertUnitQuantity(rawQty, 'water', rec.unit, 'L');
        if (liters !== null) utilTotals.water.qty = round3(utilTotals.water.qty + liters);
      } else {
        utilTotals[utility].qty = round3(utilTotals[utility].qty + rawQty);
        utilTotals[utility].unit = normalizeCarbonUnit(rec.unit);
      }
    }

    const calc = calculateRecordEmission(rec, factors, regionFilter);
    const { key, label } = bucketKeyForDate(new Date(rec.periodStart), interval);
    const bucket = buckets.get(key) ?? {
      key,
      label,
      coveredRecords: 0,
      unavailableRecords: 0,
      byUtility: {
        electricity: { sum: 0, covered: 0 },
        water: { sum: 0, covered: 0 },
        gas: { sum: 0, covered: 0 },
      },
    };

    if (calc.available && calc.kgCo2e !== null && calc.factor) {
      coveredRecords++;
      utilTotals[utility].kg = round3(utilTotals[utility].kg + calc.kgCo2e);
      utilTotals[utility].covered++;
      utilTotals[utility].factor = utilTotals[utility].factor ?? serializeFactor(calc.factor);
      bucket.coveredRecords++;
      bucket.byUtility[utility].sum = round3(bucket.byUtility[utility].sum + calc.kgCo2e);
      bucket.byUtility[utility].covered++;
    } else {
      unavailableRecords++;
      utilTotals[utility].unavailableReason = utilTotals[utility].unavailableReason ?? calc.reason;
      bucket.unavailableRecords++;
    }
    buckets.set(key, bucket);
  }

  for (const rec of previousRecords) {
    const utility = rec.utility as CarbonUtility;
    if (!utilTotals[utility]) continue;
    const calc = calculateRecordEmission(rec, factors, regionFilter);
    if (calc.available && calc.kgCo2e !== null) {
      utilTotals[utility].prevKg = round3(utilTotals[utility].prevKg + calc.kgCo2e);
      utilTotals[utility].prevCovered++;
    }
  }

  const totalEstimatedKgCo2e = coveredRecords > 0
    ? round2(CARBON_UTILITIES.reduce((s, u) => s + (utilTotals[u].covered > 0 ? utilTotals[u].kg : 0), 0))
    : null;
  const anyPrevCovered = CARBON_UTILITIES.some(u => utilTotals[u].prevCovered > 0);
  const previousPeriodKgCo2e = anyPrevCovered
    ? round2(CARBON_UTILITIES.reduce((s, u) => s + (utilTotals[u].prevCovered > 0 ? utilTotals[u].prevKg : 0), 0))
    : null;

  const reductionKgCo2e = totalEstimatedKgCo2e !== null && previousPeriodKgCo2e !== null
    ? round2(previousPeriodKgCo2e - totalEstimatedKgCo2e)
    : null;
  const reductionPercentage = reductionKgCo2e !== null && previousPeriodKgCo2e && previousPeriodKgCo2e > 0
    ? round2((reductionKgCo2e / previousPeriodKgCo2e) * 100)
    : null;

  const targetUtils: readonly CarbonUtility[] = utilityFilter === 'all' ? CARBON_UTILITIES : [utilityFilter];
  const utilityImpact: UtilityImpactItem[] = targetUtils.map((utility) => {
    const info = utilTotals[utility];
    const factorAvailable = info.covered > 0;
    const estimatedKgCo2e = factorAvailable ? round2(info.kg) : null;
    const previousKgCo2e = info.prevCovered > 0 ? round2(info.prevKg) : null;
    const redKg = estimatedKgCo2e !== null && previousKgCo2e !== null
      ? round2(previousKgCo2e - estimatedKgCo2e)
      : null;
    const redPct = redKg !== null && previousKgCo2e && previousKgCo2e > 0
      ? round2((redKg / previousKgCo2e) * 100)
      : null;
    const sharePercentage = estimatedKgCo2e !== null && totalEstimatedKgCo2e && totalEstimatedKgCo2e > 0
      ? round2((estimatedKgCo2e / totalEstimatedKgCo2e) * 100)
      : null;

    // If user had 0 consumption in this utility, still look up whether an active factor exists
    const sampleFactor = info.factor ??
      (() => {
        const match = selectEmissionFactor(factors, utility, info.unit, end, regionFilter);
        return match ? serializeFactor(match) : null;
      })();

    return {
      utility,
      consumptionTotal: round2(info.qty),
      consumptionUnit: info.unit,
      estimatedKgCo2e,
      previousKgCo2e,
      reductionKgCo2e: redKg,
      reductionPercentage: redPct,
      sharePercentage,
      factorAvailable: factorAvailable || Boolean(sampleFactor && info.qty === 0),
      isEstimate: true,
      factor: sampleFactor,
      unavailableReason: info.qty > 0 && !factorAvailable
        ? (info.unavailableReason ?? `No emission factor configured for ${utility}.`)
        : !sampleFactor
          ? `No emission factor configured for ${utility}.`
          : null,
    };
  });

  const trendSeries: CarbonTrendPoint[] = Array.from(buckets.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((b) => {
      const e = b.byUtility.electricity.covered > 0 ? round2(b.byUtility.electricity.sum) : null;
      const w = b.byUtility.water.covered > 0 ? round2(b.byUtility.water.sum) : null;
      const g = b.byUtility.gas.covered > 0 ? round2(b.byUtility.gas.sum) : null;
      const total = b.coveredRecords > 0 ? round2((e ?? 0) + (w ?? 0) + (g ?? 0)) : null;
      return {
        key: b.key,
        label: b.label,
        estimatedKgCo2e: total,
        electricityKgCo2e: e,
        waterKgCo2e: w,
        gasKgCo2e: g,
        coveredRecords: b.coveredRecords,
        unavailableRecords: b.unavailableRecords,
      };
    });

  // Monthly environmental impact summaries (6 months)
  const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const monthlyComparison: MonthlyEnvironmentalImpact[] = [];
  let prevMonthTotal: number | null = null;

  for (let offset = -5; offset <= 0; offset++) {
    const mStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
    const mEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset + 1, 1));
    const mRecords = records.filter(r => {
      const t = new Date(r.periodStart).getTime();
      return t >= mStart.getTime() && t < mEnd.getTime();
    });

    const mSums: Record<CarbonUtility, { sum: number; covered: number }> = {
      electricity: { sum: 0, covered: 0 },
      water: { sum: 0, covered: 0 },
      gas: { sum: 0, covered: 0 },
    };
    let mCovered = 0;

    for (const rec of mRecords) {
      const utility = rec.utility as CarbonUtility;
      if (!mSums[utility]) continue;
      const calc = calculateRecordEmission(rec, factors, regionFilter);
      if (calc.available && calc.kgCo2e !== null) {
        mCovered++;
        mSums[utility].sum = round3(mSums[utility].sum + calc.kgCo2e);
        mSums[utility].covered++;
      }
    }

    const totalKg = mCovered > 0
      ? round2(CARBON_UTILITIES.reduce((s, u) => s + (mSums[u].covered > 0 ? mSums[u].sum : 0), 0))
      : null;
    const redPct = totalKg !== null && prevMonthTotal !== null && prevMonthTotal > 0
      ? round2(((prevMonthTotal - totalKg) / prevMonthTotal) * 100)
      : null;

    monthlyComparison.push({
      month: mStart.toISOString().slice(0, 7),
      label: monthFmt.format(mStart),
      electricityKgCo2e: mSums.electricity.covered > 0 ? round2(mSums.electricity.sum) : null,
      waterKgCo2e: mSums.water.covered > 0 ? round2(mSums.water.sum) : null,
      gasKgCo2e: mSums.gas.covered > 0 ? round2(mSums.gas.sum) : null,
      totalKgCo2e: totalKg,
      previousTotalKgCo2e: prevMonthTotal,
      reductionPercentage: redPct,
    });

    prevMonthTotal = totalKg;
  }

  const reductionHistory: EmissionReductionEntry[] = monthlyComparison.map((m) => {
    if (m.totalKgCo2e === null || m.previousTotalKgCo2e === null) {
      return {
        period: m.month,
        label: m.label,
        currentKgCo2e: m.totalKgCo2e,
        previousKgCo2e: m.previousTotalKgCo2e,
        reductionKgCo2e: null,
        reductionPercentage: null,
        status: 'unavailable',
      };
    }
    const diff = round2(m.previousTotalKgCo2e - m.totalKgCo2e);
    return {
      period: m.month,
      label: m.label,
      currentKgCo2e: m.totalKgCo2e,
      previousKgCo2e: m.previousTotalKgCo2e,
      reductionKgCo2e: diff,
      reductionPercentage: m.reductionPercentage,
      status: diff > 0 ? 'reduced' : diff < 0 ? 'increased' : 'unchanged',
    };
  });

  // Evaluate sustainability goals against matching current period consumption
  const tomorrowUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const enrichedGoals: EnrichedCarbonGoal[] = goals.map((goal) => {
    const gStart = goal.period === 'yearly' ? currentYearStart : currentMonthStart;
    const goalRecords = records.filter((r) => {
      const t = new Date(r.periodStart).getTime();
      if (t < gStart.getTime() || t >= tomorrowUtc.getTime()) return false;
      return goal.utility === 'all' || r.utility === goal.utility;
    });

    let goalKg = 0;
    let goalCovered = 0;
    const effectiveRegion = goal.region ?? regionFilter;
    for (const rec of goalRecords) {
      const calc = calculateRecordEmission(rec, factors, effectiveRegion);
      if (calc.available && calc.kgCo2e !== null) {
        goalKg = round3(goalKg + calc.kgCo2e);
        goalCovered++;
      }
    }

    const calculationAvailable = goalCovered > 0;
    const currentKgCo2e = calculationAvailable ? round2(goalKg) : null;
    const remainingKgCo2e = currentKgCo2e !== null ? round2(goal.targetKgCo2e - currentKgCo2e) : null;
    const utilizationPercentage = currentKgCo2e !== null && goal.targetKgCo2e > 0
      ? round2((currentKgCo2e / goal.targetKgCo2e) * 100)
      : null;

    return {
      _id: goal._id.toString(),
      title: goal.title,
      utility: goal.utility,
      period: goal.period,
      targetKgCo2e: goal.targetKgCo2e,
      baselineKgCo2e: goal.baselineKgCo2e ?? null,
      region: goal.region ?? null,
      isActive: goal.isActive,
      currentKgCo2e,
      remainingKgCo2e,
      utilizationPercentage,
      exceeded: currentKgCo2e !== null && currentKgCo2e > goal.targetKgCo2e,
      calculationAvailable,
    };
  });

  const exceededGoalCount = enrichedGoals.filter(g => g.exceeded).length;
  const recommendations = generateSustainabilityRecommendations({
    utilityImpact,
    goals: enrichedGoals,
    reductionPercentage,
  });

  return {
    generatedAt: now.toISOString(),
    interval,
    utilityFilter,
    regionFilter,
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
    summary: {
      totalEstimatedKgCo2e,
      previousPeriodKgCo2e,
      reductionKgCo2e,
      reductionPercentage,
      isEstimate: true,
      totalRecords: currentRecords.length,
      coveredRecords,
      unavailableRecords,
      activeGoalCount: enrichedGoals.length,
      exceededGoalCount,
    },
    utilityImpact,
    trendSeries,
    monthlyComparison,
    reductionHistory,
    goals: enrichedGoals,
    recommendations,
    factors: factors.map(serializeFactor),
  };
}

export async function syncCarbonGoalAlerts(
  userId: string,
  options: { now?: Date; region?: string } = {},
) {
  const now = options.now ?? new Date();
  const dashboard = await getCarbonFootprintDashboard(userId, {
    interval: 'monthly',
    region: options.region,
    now,
  });
  const ownerId = new Types.ObjectId(userId);
  const monthKey = now.toISOString().slice(0, 7);
  const yearKey = now.toISOString().slice(0, 4);

  let alertsCreated = 0;
  let notificationsCreated = 0;
  let skippedDuplicates = 0;

  for (const goal of dashboard.goals) {
    if (!goal.calculationAvailable || goal.currentKgCo2e === null || !goal.exceeded) continue;

    const ratio = goal.currentKgCo2e / goal.targetKgCo2e;
    const priority: AlertPriority = calculateAutomaticPriority({
      category: 'HIGH_CONSUMPTION',
      usageRatio: ratio,
    });
    const periodKey = goal.period === 'yearly' ? yearKey : monthKey;
    const title = `Carbon goal "${goal.title}" exceeded`;
    const message = `Estimated ${goal.period} emissions reached ${goal.currentKgCo2e} kg CO2e vs target ${goal.targetKgCo2e} kg CO2e (${goal.utilizationPercentage}%).`;

    try {
      await createAlert({
        userId: ownerId,
        category: 'HIGH_CONSUMPTION',
        priority,
        title,
        message,
        priorityReason: `Carbon goal utilization at ${goal.utilizationPercentage}% (${periodKey}).`,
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
        dedupeKey: `carbon-goal:${goal._id}:${periodKey}:exceeded`,
        sourceType: 'goal',
        sourceId: goal._id,
      },
      { ignoreDuplicate: true },
    );
    if (notif.created) notificationsCreated++;
    else skippedDuplicates++;
  }

  return {
    alertsCreated,
    notificationsCreated,
    skippedDuplicates,
    exceededGoals: dashboard.goals.filter(g => g.exceeded),
  };
}

function escapeCsvCellBackend(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.replace(/^[\s\u00A0]+/, '');
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCarbonReportCsv(dashboard: CarbonFootprintDashboard): string {
  const rows: string[] = [
    ['Section', 'Item', 'Consumption', 'Unit', 'EstimatedKgCO2e', 'ReductionPct', 'FactorSource', 'Notes']
      .map(escapeCsvCellBackend)
      .join(','),
  ];

  rows.push([
    'Summary',
    `${dashboard.startDate} to ${dashboard.endDate}`,
    '',
    '',
    dashboard.summary.totalEstimatedKgCo2e ?? 'Unavailable',
    dashboard.summary.reductionPercentage ?? 'N/A',
    'Aggregate (Estimated)',
    `Covered: ${dashboard.summary.coveredRecords}, Unavailable: ${dashboard.summary.unavailableRecords}`,
  ].map(escapeCsvCellBackend).join(','));

  for (const item of dashboard.utilityImpact) {
    rows.push([
      'UtilityImpact',
      item.utility,
      item.consumptionTotal,
      item.consumptionUnit,
      item.estimatedKgCo2e ?? 'Unavailable',
      item.reductionPercentage ?? 'N/A',
      item.factor ? `${item.factor.source} (${item.factor.region}, ${item.factor.effectiveDate})` : 'None',
      item.unavailableReason ?? 'Estimated',
    ].map(escapeCsvCellBackend).join(','));
  }

  for (const row of dashboard.monthlyComparison) {
    rows.push([
      'MonthlyComparison',
      row.month,
      '',
      '',
      row.totalKgCo2e ?? 'Unavailable',
      row.reductionPercentage ?? 'N/A',
      '',
      `Elec: ${row.electricityKgCo2e ?? 'N/A'}, Water: ${row.waterKgCo2e ?? 'N/A'}, Gas: ${row.gasKgCo2e ?? 'N/A'}`,
    ].map(escapeCsvCellBackend).join(','));
  }

  for (const goal of dashboard.goals) {
    rows.push([
      'SustainabilityGoal',
      goal.title,
      goal.targetKgCo2e,
      'kg CO2e',
      goal.currentKgCo2e ?? 'Unavailable',
      goal.utilizationPercentage ?? 'N/A',
      goal.period,
      goal.exceeded ? 'Exceeded' : 'Within Target',
    ].map(escapeCsvCellBackend).join(','));
  }

  return rows.join('\r\n');
}
