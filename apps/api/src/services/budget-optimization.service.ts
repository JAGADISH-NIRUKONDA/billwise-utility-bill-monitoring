import mongoose, { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { type AlertPriority } from '../models/alert.model.js';
import { Bill, type IBill } from '../models/bill.model.js';
import { Budget, type IBudget } from '../models/budget.model.js';
import { Consumption } from '../models/consumption.js';
import { UtilityAccount, type IUtilityAccount } from '../models/utilityAccount.model.js';
import { estimateConsumptionCost, resolveTariffRate } from './analytics-integration.service.js';
import { createAlert, isDuplicateAlert } from './alert.service.js';
import { calculateBudgetUtilization, calculateUtilizationPercentage, type BudgetUtilizationSummary } from './budget-utilization.service.js';
import { DEFAULT_WARNING_THRESHOLDS, evaluateBudgetWarnings, type BudgetWarning } from './budget-warning.service.js';
import { createNotification } from './notification.service.js';

export const BUDGET_UTILITIES = ['electricity', 'water', 'gas'] as const;
export type BudgetUtility = (typeof BUDGET_UTILITIES)[number];
export type BudgetUtilityFilter = 'all' | BudgetUtility;
export const BUDGET_ALERT_THRESHOLDS = [50, 75, 90, 100] as const;

export interface MonthWindow {
  monthKey: string;
  year: number;
  month: number;
  start: Date;
  end: Date;
  daysInMonth: number;
}

export interface UtilitySpendingMetrics {
  billedSpent: number;
  paidSpent: number;
  unpaidSpent: number;
  estimatedSpent: number;
  actualSpent: number;
  spendingSource: 'bills' | 'tariff_estimate' | 'none';
  currentUsage: number;
  usageUnit: string | null;
  currency: string | null;
}

export interface UtilityBudgetBreakdownItem {
  utility: BudgetUtility;
  allocatedBudget: number;
  actualSpent: number;
  billedSpent: number;
  estimatedSpent: number;
  remainingBudget: number;
  utilizationPercentage: number;
  projectedMonthEnd: number;
  projectedRemaining: number;
  overrunDetected: boolean;
  overrunAmount: number;
  previousMonthSpent: number | null;
  monthOverMonthSavings: number | null;
  monthOverMonthSavingsPct: number | null;
  spendingSource: 'bills' | 'tariff_estimate' | 'none';
  currentUsage: number;
  usageUnit: string | null;
  warningLevel: BudgetWarning['level'] | null;
}

export interface HistoricalBudgetPoint {
  month: string;
  label: string;
  allocatedBudget: number;
  actualSpent: number;
  remainingBudget: number;
  utilizationPercentage: number;
  overrunDetected: boolean;
  monthOverMonthSavings: number | null;
  monthOverMonthSavingsPct: number | null;
}

export interface CostOptimizationRecommendation {
  id: string;
  utility: BudgetUtility | 'overall';
  priority: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  potentialMonthlySavings: number | null;
  currency: string;
}

export interface EnrichedBudgetItem {
  _id: string;
  user: string;
  name: string;
  description: string;
  amount: number;
  currency: string;
  period: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  allocations: Array<{ utilityType: string; allocatedAmount: number; percentage?: number }>;
  utilization: BudgetUtilizationSummary;
  projectedMonthEnd: number;
  projectedRemaining: number;
  overrunDetected: boolean;
  overrunAmount: number;
  warnings: BudgetWarning[];
}

export interface BudgetOptimizationDashboard {
  generatedAt: string;
  selectedMonth: string;
  utilityFilter: BudgetUtilityFilter;
  summary: {
    currency: string;
    totalMonthlyBudget: number;
    actualSpending: number;
    remainingBudget: number;
    utilizationPercentage: number;
    projectedMonthEnd: number;
    projectedRemaining: number;
    overrunDetected: boolean;
    overrunAmount: number;
    monthOverMonthSavings: number | null;
    monthOverMonthSavingsPct: number | null;
    activeBudgetCount: number;
  };
  utilityBreakdown: UtilityBudgetBreakdownItem[];
  budgets: EnrichedBudgetItem[];
  historicalPerformance: HistoricalBudgetPoint[];
  recommendations: CostOptimizationRecommendation[];
  warnings: BudgetWarning[];
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseMonthKey(raw?: unknown, fallbackNow = new Date()): MonthWindow {
  let year = fallbackNow.getUTCFullYear();
  let month = fallbackNow.getUTCMonth() + 1;

  if (raw !== undefined && raw !== null && raw !== '') {
    if (typeof raw !== 'string' || !/^\d{4}-\d{2}$/.test(raw.trim())) {
      throw new AppError('Month must be in YYYY-MM format.', 400);
    }
    const [yStr, mStr] = raw.trim().split('-');
    const parsedYear = Number(yStr);
    const parsedMonth = Number(mStr);
    if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100 ||
        !Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12) {
      throw new AppError('Month must be a valid YYYY-MM calendar month.', 400);
    }
    year = parsedYear;
    month = parsedMonth;
  }

  const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const daysInMonth = Math.round((end.getTime() - start.getTime()) / 86400000);
  const monthKey = `${year}-${String(month).padStart(2, '0')}`;

  return { monthKey, year, month, start, end, daysInMonth };
}

export function shiftMonthWindow(window: MonthWindow, deltaMonths: number): MonthWindow {
  const shifted = new Date(Date.UTC(window.year, window.month - 1 + deltaMonths, 1));
  const key = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
  return parseMonthKey(key);
}

export function normalizeUtilityFilter(raw?: unknown): BudgetUtilityFilter {
  if (raw === undefined || raw === null || raw === '') return 'all';
  if (typeof raw !== 'string') {
    throw new AppError('Invalid utility filter.', 400);
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'all' || (BUDGET_UTILITIES as readonly string[]).includes(normalized)) {
    return normalized as BudgetUtilityFilter;
  }
  throw new AppError(`Utility filter must be one of: all, ${BUDGET_UTILITIES.join(', ')}.`, 400);
}

export function computeMonthlySavings(currentSpent: number, previousSpent: number | null) {
  if (previousSpent === null || !Number.isFinite(previousSpent)) {
    return { monthOverMonthSavings: null, monthOverMonthSavingsPct: null };
  }
  const savings = round2(previousSpent - currentSpent);
  const pct = previousSpent > 0
    ? round2((savings / previousSpent) * 100)
    : currentSpent === 0
      ? 0
      : null;
  return { monthOverMonthSavings: savings, monthOverMonthSavingsPct: pct };
}

export function evaluateBudgetProjection(input: {
  allocatedBudget: number;
  currentSpent: number;
  monthStart: Date;
  monthEnd: Date;
  now?: Date;
  tariffProjectedSpend?: number | null;
}) {
  const now = input.now ?? new Date();
  const allocated = round2(Math.max(0, input.allocatedBudget));
  const spent = round2(Math.max(0, input.currentSpent));
  const dayMs = 86400000;
  const daysInMonth = Math.max(1, Math.round((input.monthEnd.getTime() - input.monthStart.getTime()) / dayMs));

  let projectedMonthEnd = spent;
  if (now.getTime() >= input.monthEnd.getTime()) {
    projectedMonthEnd = spent;
  } else if (now.getTime() <= input.monthStart.getTime()) {
    projectedMonthEnd = input.tariffProjectedSpend && input.tariffProjectedSpend > 0
      ? round2(input.tariffProjectedSpend)
      : spent;
  } else {
    const todayEnd = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    const elapsedDays = Math.min(
      daysInMonth,
      Math.max(1, Math.round((todayEnd - input.monthStart.getTime()) / dayMs)),
    );
    const paceProjection = round2((spent / elapsedDays) * daysInMonth);
    if (input.tariffProjectedSpend && input.tariffProjectedSpend > 0 && spent === 0) {
      projectedMonthEnd = round2(input.tariffProjectedSpend);
    } else if (input.tariffProjectedSpend && input.tariffProjectedSpend > paceProjection) {
      projectedMonthEnd = round2((paceProjection + input.tariffProjectedSpend) / 2);
    } else {
      projectedMonthEnd = round2(Math.max(spent, paceProjection));
    }
  }

  const projectedRemaining = round2(allocated - projectedMonthEnd);
  const overrunDetected = allocated > 0 && projectedMonthEnd > allocated;
  const overrunAmount = overrunDetected ? round2(projectedMonthEnd - allocated) : 0;

  return {
    projectedMonthEnd,
    projectedRemaining,
    overrunDetected,
    overrunAmount,
  };
}

export function thresholdToAlertPriority(threshold: number): AlertPriority {
  if (threshold >= 100) return 'CRITICAL';
  if (threshold >= 90) return 'HIGH';
  if (threshold >= 75) return 'MEDIUM';
  return 'LOW';
}

function summarizeMonthSpendFromRecords(
  window: MonthWindow,
  bills: Array<Pick<IBill, 'utilityType' | 'amount' | 'status' | 'dueDate' | 'currency'>>,
  consumptions: Array<{ utility: string; unit: string; quantity: unknown; periodStart: Date; periodEnd: Date }>,
  accounts: Array<Pick<IUtilityAccount, 'utilityType' | 'status' | 'currency' | 'provider' | 'metadata'>>,
) {
  const byUtility = new Map<BudgetUtility, UtilitySpendingMetrics>();
  for (const utility of BUDGET_UTILITIES) {
    byUtility.set(utility, {
      billedSpent: 0,
      paidSpent: 0,
      unpaidSpent: 0,
      estimatedSpent: 0,
      actualSpent: 0,
      spendingSource: 'none',
      currentUsage: 0,
      usageUnit: null,
      currency: null,
    });
  }

  const startMs = window.start.getTime();
  const endMs = window.end.getTime();

  for (const bill of bills) {
    if (bill.status === 'cancelled') continue;
    const dueMs = new Date(bill.dueDate).getTime();
    if (!Number.isFinite(dueMs) || dueMs < startMs || dueMs >= endMs) continue;
    const utility = bill.utilityType as BudgetUtility;
    const entry = byUtility.get(utility);
    if (!entry) continue;
    const amt = Number.isFinite(bill.amount) && bill.amount > 0 ? bill.amount : 0;
    entry.billedSpent = round2(entry.billedSpent + amt);
    if (bill.status === 'paid') entry.paidSpent = round2(entry.paidSpent + amt);
    else entry.unpaidSpent = round2(entry.unpaidSpent + amt);
    entry.currency = entry.currency ?? bill.currency;
  }

  for (const rec of consumptions) {
    const recStart = new Date(rec.periodStart).getTime();
    if (!Number.isFinite(recStart) || recStart < startMs || recStart >= endMs) continue;
    const utility = rec.utility as BudgetUtility;
    const entry = byUtility.get(utility);
    if (!entry) continue;
    const rawQty = Number(String(rec.quantity));
    if (!Number.isFinite(rawQty) || rawQty < 0) continue;
    const normalizedQty = utility === 'water' && rec.unit === 'kL' ? rawQty * 1000 : rawQty;
    const unit = utility === 'water' ? 'L' : rec.unit;
    entry.currentUsage = round2(entry.currentUsage + normalizedQty);
    entry.usageUnit = entry.usageUnit ?? unit;
  }

  for (const utility of BUDGET_UTILITIES) {
    const entry = byUtility.get(utility)!;
    if (entry.usageUnit && entry.currentUsage > 0) {
      const tariff = resolveTariffRate(utility, entry.usageUnit, accounts);
      const estimate = estimateConsumptionCost({
        currentUsage: entry.currentUsage,
        projectedUsage: entry.currentUsage,
        tariff,
      });
      if (estimate.tariffAvailable && estimate.estimatedCurrentCost !== null) {
        entry.estimatedSpent = estimate.estimatedCurrentCost;
        entry.currency = entry.currency ?? estimate.currency;
      }
    }

    if (entry.billedSpent > 0) {
      entry.actualSpent = entry.billedSpent;
      entry.spendingSource = 'bills';
    } else if (entry.estimatedSpent > 0) {
      entry.actualSpent = entry.estimatedSpent;
      entry.spendingSource = 'tariff_estimate';
    }
  }

  return byUtility;
}

function budgetOverlapsWindow(budget: Pick<IBudget, 'startDate' | 'endDate'>, window: MonthWindow): boolean {
  const bStart = new Date(budget.startDate).getTime();
  const bEnd = new Date(budget.endDate).getTime();
  return bStart < window.end.getTime() && bEnd > window.start.getTime();
}

function effectiveMonthlyBudgetAmount(budget: Pick<IBudget, 'amount' | 'period' | 'startDate' | 'endDate'>): number {
  if (budget.period === 'yearly') return round2(budget.amount / 12);
  return round2(budget.amount);
}

function effectiveMonthlyAllocationAmount(
  budget: Pick<IBudget, 'period'>,
  allocatedAmount: number,
): number {
  return budget.period === 'yearly' ? round2(allocatedAmount / 12) : round2(allocatedAmount);
}

export function generateCostOptimizationRecommendations(input: {
  currency: string;
  utilityBreakdown: UtilityBudgetBreakdownItem[];
  daysRemaining: number;
}): CostOptimizationRecommendation[] {
  const recs: CostOptimizationRecommendation[] = [];

  for (const item of input.utilityBreakdown) {
    const label = item.utility.charAt(0).toUpperCase() + item.utility.slice(1);
    if (item.overrunDetected && item.overrunAmount > 0) {
      const dailyTarget = input.daysRemaining > 0 && item.remainingBudget > 0
        ? ` Keep daily spend under ${input.currency} ${round2(item.remainingBudget / input.daysRemaining)} for the remaining ${input.daysRemaining} days.`
        : '';
      recs.push({
        id: `overrun-${item.utility}`,
        utility: item.utility,
        priority: 'high',
        title: `Curb projected ${label.toLowerCase()} overrun`,
        detail: `${label} is projected at ${input.currency} ${item.projectedMonthEnd} against ${input.currency} ${item.allocatedBudget} budgeted (${item.overrunAmount} projected overrun).${dailyTarget}`,
        potentialMonthlySavings: item.overrunAmount,
        currency: input.currency,
      });
    } else if (item.allocatedBudget > 0 && item.utilizationPercentage >= 75) {
      const bufferPct = round2(100 - item.utilizationPercentage);
      const suggestedTrim = round2(item.actualSpent * 0.1);
      recs.push({
        id: `limit-${item.utility}`,
        utility: item.utility,
        priority: item.utilizationPercentage >= 90 ? 'high' : 'medium',
        title: `Protect remaining ${label.toLowerCase()} headroom`,
        detail: `${label} budget is ${item.utilizationPercentage}% used with ${Math.max(0, bufferPct)}% buffer left. Shifting 10% of peak usage saves roughly ${input.currency} ${suggestedTrim}/mo.`,
        potentialMonthlySavings: suggestedTrim > 0 ? suggestedTrim : null,
        currency: input.currency,
      });
    }

    if (
      item.monthOverMonthSavings !== null &&
      item.monthOverMonthSavings < 0 &&
      item.monthOverMonthSavingsPct !== null &&
      item.monthOverMonthSavingsPct <= -15
    ) {
      const increase = Math.abs(item.monthOverMonthSavings);
      recs.push({
        id: `mom-spike-${item.utility}`,
        utility: item.utility,
        priority: 'medium',
        title: `Investigate ${Math.abs(item.monthOverMonthSavingsPct)}% ${label.toLowerCase()} cost jump`,
        detail: `${label} spending rose by ${input.currency} ${increase} compared to last month. Review recurring meter readings or tariff tier charges.`,
        potentialMonthlySavings: round2(increase * 0.5),
        currency: input.currency,
      });
    }
  }

  // Reallocation opportunity if one utility is under-utilized and another is tight
  const tight = input.utilityBreakdown.find(u => u.allocatedBudget > 0 && (u.overrunDetected || u.utilizationPercentage >= 85));
  const slack = input.utilityBreakdown.find(u => u.allocatedBudget > 0 && u.utilizationPercentage < 45 && u.remainingBudget >= 10);
  if (tight && slack && tight.utility !== slack.utility) {
    const transferable = round2(Math.min(slack.remainingBudget * 0.5, tight.overrunAmount || tight.allocatedBudget * 0.15));
    if (transferable > 0) {
      recs.push({
        id: `rebalance-${slack.utility}-${tight.utility}`,
        utility: 'overall',
        priority: 'low',
        title: `Rebalance ${slack.utility} surplus toward ${tight.utility}`,
        detail: `${slack.utility} uses only ${slack.utilizationPercentage}% of its allocation while ${tight.utility} is at ${tight.utilizationPercentage}%. Reallocating ${input.currency} ${transferable} keeps overall utility spend within plan.`,
        potentialMonthlySavings: transferable,
        currency: input.currency,
      });
    }
  }

  const order = { high: 0, medium: 1, low: 2 };
  return recs.sort((a, b) => order[a.priority] - order[b.priority]);
}

export async function getBudgetOptimizationDashboard(
  userId: string,
  options: { month?: string; utility?: string; now?: Date } = {},
): Promise<BudgetOptimizationDashboard> {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  const ownerId = new Types.ObjectId(userId);
  const now = options.now ?? new Date();
  const selectedWindow = parseMonthKey(options.month, now);
  const utilityFilter = normalizeUtilityFilter(options.utility);

  // History spans 6 months (selectedWindow - 5 .. selectedWindow); fetch 7 months of bills to compute MoM for month 0.
  const oldestHistoryWindow = shiftMonthWindow(selectedWindow, -5);
  const oldestBillsWindow = shiftMonthWindow(selectedWindow, -6);

  const [budgets, bills, consumptions, accounts] = await Promise.all([
    Budget.find({
      user: ownerId,
      isActive: true,
      startDate: { $lt: selectedWindow.end },
      endDate: { $gt: oldestHistoryWindow.start },
    })
      .sort({ createdAt: -1 })
      .lean(),
    Bill.find({
      userId: ownerId,
      status: { $ne: 'cancelled' },
      dueDate: { $gte: oldestBillsWindow.start, $lt: selectedWindow.end },
    })
      .select('utilityType amount status dueDate currency')
      .lean(),
    Consumption.find({
      user: ownerId,
      periodStart: { $gte: oldestBillsWindow.start, $lt: selectedWindow.end },
    })
      .select('utility unit quantity periodStart periodEnd')
      .lean(),
    UtilityAccount.find({ userId: ownerId })
      .select('utilityType status currency provider metadata')
      .lean(),
  ]);

  const monthSpendCache = new Map<string, Map<BudgetUtility, UtilitySpendingMetrics>>();
  for (let delta = -6; delta <= 0; delta++) {
    const win = shiftMonthWindow(selectedWindow, delta);
    monthSpendCache.set(win.monthKey, summarizeMonthSpendFromRecords(win, bills, consumptions, accounts));
  }

  const currentSpendMap = monthSpendCache.get(selectedWindow.monthKey)!;
  const previousWindow = shiftMonthWindow(selectedWindow, -1);
  const previousSpendMap = monthSpendCache.get(previousWindow.monthKey)!;

  const overlappingBudgets = budgets.filter(b => budgetOverlapsWindow(b, selectedWindow));
  const spentRecordForUtil: Record<string, number> = {};
  for (const util of BUDGET_UTILITIES) {
    spentRecordForUtil[util] = currentSpendMap.get(util)!.actualSpent;
  }

  // Enrich individual budget items matching selected month & utility filter
  const enrichedBudgets: EnrichedBudgetItem[] = [];
  const allWarnings: BudgetWarning[] = [];
  const seenWarningKeys = new Set<string>();

  for (const budget of overlappingBudgets) {
    const matchesFilter = utilityFilter === 'all' ||
      (budget.allocations ?? []).some(a => a.utilityType.toLowerCase() === utilityFilter);
    if (!matchesFilter) continue;

    const scopedBudget = {
      _id: budget._id,
      currency: budget.currency,
      amount: effectiveMonthlyBudgetAmount(budget),
      allocations: (budget.allocations ?? []).map(a => ({
        utilityType: a.utilityType,
        allocatedAmount: effectiveMonthlyAllocationAmount(budget, a.allocatedAmount),
        percentage: a.percentage,
      })),
    };

    // If budget specifies allocations, calculateBudgetUtilization aggregates all spentByUtility for overall;
    // when budget targets specific utilities only, attribute only matching utilities unless allocations empty.
    const allocatedUtilities = scopedBudget.allocations.map(a => a.utilityType.toLowerCase());
    const relevantSpend: Record<string, number> = allocatedUtilities.length > 0
      ? Object.fromEntries(allocatedUtilities.map(u => [u, spentRecordForUtil[u] ?? 0]))
      : spentRecordForUtil;

    const utilization = calculateBudgetUtilization(scopedBudget, relevantSpend);
    const warnings = evaluateBudgetWarnings(budget.name, utilization, DEFAULT_WARNING_THRESHOLDS);
    for (const w of warnings) {
      if (!seenWarningKeys.has(w.key)) {
        seenWarningKeys.add(w.key);
        allWarnings.push(w);
      }
    }

    const projection = evaluateBudgetProjection({
      allocatedBudget: utilization.allocatedBudget,
      currentSpent: utilization.totalSpent,
      monthStart: selectedWindow.start,
      monthEnd: selectedWindow.end,
      now,
    });

    enrichedBudgets.push({
      _id: budget._id.toString(),
      user: budget.user.toString(),
      name: budget.name,
      description: budget.description ?? '',
      amount: utilization.allocatedBudget,
      currency: budget.currency,
      period: budget.period,
      startDate: new Date(budget.startDate).toISOString(),
      endDate: new Date(budget.endDate).toISOString(),
      isActive: budget.isActive,
      allocations: scopedBudget.allocations,
      utilization,
      projectedMonthEnd: projection.projectedMonthEnd,
      projectedRemaining: projection.projectedRemaining,
      overrunDetected: projection.overrunDetected,
      overrunAmount: projection.overrunAmount,
      warnings,
    });
  }

  // Per-utility breakdown for selected month
  const currency = overlappingBudgets[0]?.currency ??
    accounts.find(a => a.currency)?.currency ??
    bills.find(b => b.currency)?.currency ??
    'USD';

  const allocatedByUtility: Record<BudgetUtility, number> = { electricity: 0, water: 0, gas: 0 };
  let unallocatedMonthlyPool = 0;

  for (const budget of overlappingBudgets) {
    const allocs = budget.allocations ?? [];
    if (allocs.length === 0) {
      unallocatedMonthlyPool = round2(unallocatedMonthlyPool + effectiveMonthlyBudgetAmount(budget));
      continue;
    }
    let allocatedInThisBudget = 0;
    for (const alloc of allocs) {
      const util = alloc.utilityType.trim().toLowerCase() as BudgetUtility;
      const amt = effectiveMonthlyAllocationAmount(budget, alloc.allocatedAmount);
      if ((BUDGET_UTILITIES as readonly string[]).includes(util)) {
        allocatedByUtility[util] = round2(allocatedByUtility[util] + amt);
      }
      allocatedInThisBudget = round2(allocatedInThisBudget + amt);
    }
    const monthlyAmt = effectiveMonthlyBudgetAmount(budget);
    if (monthlyAmt > allocatedInThisBudget) {
      unallocatedMonthlyPool = round2(unallocatedMonthlyPool + (monthlyAmt - allocatedInThisBudget));
    }
  }

  const utilityBreakdownAll: UtilityBudgetBreakdownItem[] = BUDGET_UTILITIES.map((utility) => {
    const current = currentSpendMap.get(utility)!;
    const prev = previousSpendMap.get(utility)!;
    const allocatedBudget = allocatedByUtility[utility];
    const remainingBudget = round2(allocatedBudget - current.actualSpent);
    const utilizationPercentage = calculateUtilizationPercentage(current.actualSpent, allocatedBudget);

    const projection = evaluateBudgetProjection({
      allocatedBudget,
      currentSpent: current.actualSpent,
      monthStart: selectedWindow.start,
      monthEnd: selectedWindow.end,
      now,
      tariffProjectedSpend: current.estimatedSpent > 0 ? current.estimatedSpent : null,
    });

    const mom = computeMonthlySavings(current.actualSpent, prev.actualSpent > 0 || current.actualSpent > 0 ? prev.actualSpent : null);
    const highestWarning = allWarnings
      .filter(w => w.scope === 'utility' && w.utilityType === utility)
      .sort((a, b) => b.threshold - a.threshold)[0]?.level ?? null;

    return {
      utility,
      allocatedBudget,
      actualSpent: current.actualSpent,
      billedSpent: current.billedSpent,
      estimatedSpent: current.estimatedSpent,
      remainingBudget,
      utilizationPercentage,
      projectedMonthEnd: projection.projectedMonthEnd,
      projectedRemaining: projection.projectedRemaining,
      overrunDetected: projection.overrunDetected,
      overrunAmount: projection.overrunAmount,
      previousMonthSpent: prev.actualSpent > 0 || current.actualSpent > 0 ? prev.actualSpent : null,
      monthOverMonthSavings: mom.monthOverMonthSavings,
      monthOverMonthSavingsPct: mom.monthOverMonthSavingsPct,
      spendingSource: current.spendingSource,
      currentUsage: current.currentUsage,
      usageUnit: current.usageUnit,
      warningLevel: highestWarning,
    };
  });

  const filteredBreakdown = utilityFilter === 'all'
    ? utilityBreakdownAll
    : utilityBreakdownAll.filter(u => u.utility === utilityFilter);

  const totalAllocatedRaw = utilityFilter === 'all'
    ? round2(utilityBreakdownAll.reduce((s, u) => s + u.allocatedBudget, 0) + unallocatedMonthlyPool)
    : round2(filteredBreakdown.reduce((s, u) => s + u.allocatedBudget, 0));

  const totalSpent = round2(filteredBreakdown.reduce((s, u) => s + u.actualSpent, 0));
  const previousTotalSpentRaw = round2(
    filteredBreakdown.reduce((s, u) => s + (u.previousMonthSpent ?? 0), 0),
  );
  const hasPrevData = filteredBreakdown.some(u => u.previousMonthSpent !== null);
  const totalMom = computeMonthlySavings(totalSpent, hasPrevData ? previousTotalSpentRaw : null);

  const summaryProjection = evaluateBudgetProjection({
    allocatedBudget: totalAllocatedRaw,
    currentSpent: totalSpent,
    monthStart: selectedWindow.start,
    monthEnd: selectedWindow.end,
    now,
  });

  // Historical performance (6 months)
  const monthLabelFmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const historicalPerformance: HistoricalBudgetPoint[] = [];

  for (let delta = -5; delta <= 0; delta++) {
    const win = shiftMonthWindow(selectedWindow, delta);
    const prevWin = shiftMonthWindow(win, -1);
    const spendMap = monthSpendCache.get(win.monthKey)!;
    const prevSpendMap = monthSpendCache.get(prevWin.monthKey)!;

    const matchingBudgets = budgets.filter(b => budgetOverlapsWindow(b, win));
    let monthAllocated = 0;
    for (const budget of matchingBudgets) {
      if (utilityFilter === 'all') {
        monthAllocated = round2(monthAllocated + effectiveMonthlyBudgetAmount(budget));
      } else {
        for (const alloc of budget.allocations ?? []) {
          if (alloc.utilityType.trim().toLowerCase() === utilityFilter) {
            monthAllocated = round2(monthAllocated + effectiveMonthlyAllocationAmount(budget, alloc.allocatedAmount));
          }
        }
      }
    }

    const utilsToSum: readonly BudgetUtility[] =
      utilityFilter === 'all' ? BUDGET_UTILITIES : [utilityFilter];
    const monthSpent = round2(utilsToSum.reduce((s, u) => s + spendMap.get(u)!.actualSpent, 0));
    const prevSpent = round2(utilsToSum.reduce((s, u) => s + prevSpendMap.get(u)!.actualSpent, 0));
    const hasMonthPrev = prevSpent > 0 || monthSpent > 0;
    const mom = computeMonthlySavings(monthSpent, hasMonthPrev ? prevSpent : null);

    historicalPerformance.push({
      month: win.monthKey,
      label: monthLabelFmt.format(win.start),
      allocatedBudget: monthAllocated,
      actualSpent: monthSpent,
      remainingBudget: round2(monthAllocated - monthSpent),
      utilizationPercentage: calculateUtilizationPercentage(monthSpent, monthAllocated),
      overrunDetected: monthAllocated > 0 && monthSpent > monthAllocated,
      monthOverMonthSavings: mom.monthOverMonthSavings,
      monthOverMonthSavingsPct: mom.monthOverMonthSavingsPct,
    });
  }

  const daysRemaining = now.getTime() < selectedWindow.end.getTime()
    ? Math.max(0, Math.ceil((selectedWindow.end.getTime() - Math.max(now.getTime(), selectedWindow.start.getTime())) / 86400000))
    : 0;

  const recommendations = generateCostOptimizationRecommendations({
    currency,
    utilityBreakdown: filteredBreakdown,
    daysRemaining,
  });

  return {
    generatedAt: now.toISOString(),
    selectedMonth: selectedWindow.monthKey,
    utilityFilter,
    summary: {
      currency,
      totalMonthlyBudget: totalAllocatedRaw,
      actualSpending: totalSpent,
      remainingBudget: round2(totalAllocatedRaw - totalSpent),
      utilizationPercentage: calculateUtilizationPercentage(totalSpent, totalAllocatedRaw),
      projectedMonthEnd: summaryProjection.projectedMonthEnd,
      projectedRemaining: summaryProjection.projectedRemaining,
      overrunDetected: summaryProjection.overrunDetected,
      overrunAmount: summaryProjection.overrunAmount,
      monthOverMonthSavings: totalMom.monthOverMonthSavings,
      monthOverMonthSavingsPct: totalMom.monthOverMonthSavingsPct,
      activeBudgetCount: enrichedBudgets.length,
    },
    utilityBreakdown: filteredBreakdown,
    budgets: enrichedBudgets,
    historicalPerformance,
    recommendations,
    warnings: utilityFilter === 'all'
      ? allWarnings
      : allWarnings.filter(w => w.scope === 'overall' || w.utilityType === utilityFilter),
  };
}

export async function syncBudgetThresholdAlerts(
  userId: string,
  options: { month?: string; now?: Date } = {},
) {
  const dashboard = await getBudgetOptimizationDashboard(userId, options);
  const ownerId = new Types.ObjectId(userId);

  let alertsCreated = 0;
  let notificationsCreated = 0;
  let skippedDuplicates = 0;

  for (const warning of dashboard.warnings) {
    const priority = thresholdToAlertPriority(warning.threshold);
    const scopeLabel = warning.scope === 'utility' && warning.utilityType
      ? `${warning.utilityType} allocation`
      : 'overall budget';
    const title = `${warning.budgetName}: ${warning.threshold}% ${scopeLabel} threshold reached`;
    const message = `${warning.message} (${warning.utilizationPercentage}% used: ${warning.spentAmount} of ${warning.allocatedAmount}).`;

    try {
      await createAlert({
        userId: ownerId,
        category: 'HIGH_CONSUMPTION',
        priority,
        title,
        message,
        priorityReason: `Budget utilization reached ${warning.utilizationPercentage}% (threshold ${warning.threshold}%).`,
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
        dedupeKey: `budget-threshold:${warning.budgetId}:${dashboard.selectedMonth}:${warning.scope}:${warning.utilityType ?? 'overall'}:${warning.threshold}`,
        sourceType: 'goal',
        sourceId: warning.budgetId,
      },
      { ignoreDuplicate: true },
    );
    if (notif.created) notificationsCreated++;
    else skippedDuplicates++;
  }

  return {
    selectedMonth: dashboard.selectedMonth,
    alertsCreated,
    notificationsCreated,
    skippedDuplicates,
    warnings: dashboard.warnings,
  };
}

export async function getBudgetUtilizationWithSpending(
  budget: IBudget & { _id: Types.ObjectId },
  now = new Date(),
) {
  const window = parseMonthKey(
    `${new Date(budget.startDate).getUTCFullYear()}-${String(new Date(budget.startDate).getUTCMonth() + 1).padStart(2, '0')}`,
    now,
  );
  const start = new Date(budget.startDate);
  const end = new Date(budget.endDate);

  const [bills, consumptions, accounts] = await Promise.all([
    Bill.find({
      userId: budget.user,
      status: { $ne: 'cancelled' },
      dueDate: { $gte: start, $lt: end },
    }).select('utilityType amount status dueDate currency').lean(),
    Consumption.find({
      user: budget.user,
      periodStart: { $gte: start, $lt: end },
    }).select('utility unit quantity periodStart periodEnd').lean(),
    UtilityAccount.find({ userId: budget.user })
      .select('utilityType status currency provider metadata').lean(),
  ]);

  const spendMap = summarizeMonthSpendFromRecords(
    { ...window, start, end },
    bills,
    consumptions,
    accounts,
  );
  const spentByUtility: Record<string, number> = {};
  for (const [u, metrics] of spendMap) {
    spentByUtility[u] = metrics.actualSpent;
  }

  const utilization = calculateBudgetUtilization(budget, spentByUtility);
  const warnings = evaluateBudgetWarnings(budget.name, utilization, DEFAULT_WARNING_THRESHOLDS);
  const projection = evaluateBudgetProjection({
    allocatedBudget: utilization.allocatedBudget,
    currentSpent: utilization.totalSpent,
    monthStart: start,
    monthEnd: end,
    now,
  });

  return {
    ...utilization,
    projectedMonthEnd: projection.projectedMonthEnd,
    projectedRemaining: projection.projectedRemaining,
    overrunDetected: projection.overrunDetected,
    overrunAmount: projection.overrunAmount,
    warnings,
  };
}
