import type { BudgetUtilizationSummary } from './budget-utilization.service.js';

export type BudgetWarningLevel = 'halfway_used' | 'approaching_limit' | 'nearly_exhausted' | 'exceeded';

export interface BudgetWarningThreshold {
  threshold: number;
  level: BudgetWarningLevel;
  message: string;
}

export interface BudgetWarning {
  key: string;
  budgetId: string;
  budgetName: string;
  scope: 'overall' | 'utility';
  utilityType?: string;
  threshold: number;
  level: BudgetWarningLevel;
  message: string;
  allocatedAmount: number;
  spentAmount: number;
  remainingAmount: number;
  utilizationPercentage: number;
}

export const DEFAULT_WARNING_THRESHOLDS: readonly BudgetWarningThreshold[] = [
  {
    threshold: 50,
    level: 'halfway_used',
    message: '50% of budget utilized.',
  },
  {
    threshold: 75,
    level: 'approaching_limit',
    message: 'Approaching budget limit (75%).',
  },
  {
    threshold: 90,
    level: 'nearly_exhausted',
    message: 'Budget nearly exhausted (90%).',
  },
  {
    threshold: 100,
    level: 'exceeded',
    message: 'Budget exceeded (100%+).',
  },
] as const;

function resolveHighestThreshold(
  utilizationPercentage: number,
  thresholds: readonly BudgetWarningThreshold[],
): BudgetWarningThreshold | null {
  if (!Number.isFinite(utilizationPercentage) || utilizationPercentage <= 0) {
    return null;
  }

  let matched: BudgetWarningThreshold | null = null;
  for (const entry of thresholds) {
    if (
      utilizationPercentage >= entry.threshold &&
      (!matched || entry.threshold > matched.threshold)
    ) {
      matched = entry;
    }
  }
  return matched;
}

/**
 * Generates deduplicated overall and utility-wise budget warnings for the
 * highest crossed threshold on each scope.
 *
 * Zero or negative allocations are safely skipped.
 */
export function evaluateBudgetWarnings(
  budgetName: string,
  utilization: BudgetUtilizationSummary,
  thresholds: readonly BudgetWarningThreshold[] = DEFAULT_WARNING_THRESHOLDS,
): BudgetWarning[] {
  const warnings: BudgetWarning[] = [];
  const seenKeys = new Set<string>();

  if (utilization.allocatedBudget > 0) {
    const matched = resolveHighestThreshold(utilization.utilizationPercentage, thresholds);
    if (matched) {
      const key = `${utilization.budgetId}:overall:${matched.threshold}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        warnings.push({
          key,
          budgetId: utilization.budgetId,
          budgetName,
          scope: 'overall',
          threshold: matched.threshold,
          level: matched.level,
          message: matched.message,
          allocatedAmount: utilization.allocatedBudget,
          spentAmount: utilization.totalSpent,
          remainingAmount: utilization.remainingBudget,
          utilizationPercentage: utilization.utilizationPercentage,
        });
      }
    }
  }

  for (const utility of utilization.utilities) {
    if (utility.allocatedAmount <= 0) {
      continue;
    }
    const matched = resolveHighestThreshold(utility.utilizationPercentage, thresholds);
    if (!matched) {
      continue;
    }
    const key = `${utilization.budgetId}:utility:${utility.utilityType}:${matched.threshold}`;
    if (seenKeys.has(key)) {
      continue;
    }
    seenKeys.add(key);
    warnings.push({
      key,
      budgetId: utilization.budgetId,
      budgetName,
      scope: 'utility',
      utilityType: utility.utilityType,
      threshold: matched.threshold,
      level: matched.level,
      message: matched.message,
      allocatedAmount: utility.allocatedAmount,
      spentAmount: utility.spentAmount,
      remainingAmount: utility.remainingAmount,
      utilizationPercentage: utility.utilizationPercentage,
    });
  }

  return warnings;
}
