import type { IUtilityAllocation } from '../models/budget.model.js';

export interface UtilityUtilization {
  utilityType: string;
  allocatedAmount: number;
  spentAmount: number;
  remainingAmount: number;
  utilizationPercentage: number;
}

export interface BudgetUtilizationSummary {
  budgetId: string;
  currency: string;
  allocatedBudget: number;
  totalSpent: number;
  remainingBudget: number;
  utilizationPercentage: number;
  utilities: UtilityUtilization[];
}

export interface BudgetForUtilization {
  _id: { toString(): string } | string;
  currency: string;
  amount: number;
  allocations?: IUtilityAllocation[];
}

function roundToTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Calculates utilization percentage using: (spentAmount / allocatedAmount) * 100.
 * Safely returns 0 when allocatedAmount is zero or negative.
 */
export function calculateUtilizationPercentage(
  spentAmount: number,
  allocatedAmount: number,
): number {
  if (!Number.isFinite(allocatedAmount) || allocatedAmount <= 0) {
    return 0;
  }
  if (!Number.isFinite(spentAmount) || spentAmount <= 0) {
    return 0;
  }
  return roundToTwo((spentAmount / allocatedAmount) * 100);
}

/**
 * Computes overall and utility-wise budget utilization.
 *
 * No Expense or Payment models exist in this repository yet, so `spentByUtility`
 * defaults to an empty map (0 spent) until real spending aggregation is wired in.
 */
export function calculateBudgetUtilization(
  budget: BudgetForUtilization,
  spentByUtility: Record<string, number> = {},
): BudgetUtilizationSummary {
  const normalizedSpent: Record<string, number> = {};
  for (const [key, value] of Object.entries(spentByUtility)) {
    const normalizedKey = key.trim().toLowerCase();
    const safeAmount = Number.isFinite(value) && value > 0 ? value : 0;
    normalizedSpent[normalizedKey] = (normalizedSpent[normalizedKey] ?? 0) + safeAmount;
  }

  const allocations = budget.allocations ?? [];
  const utilities: UtilityUtilization[] = allocations.map((allocation) => {
    const utilityType = allocation.utilityType.trim().toLowerCase();
    const spentAmount = roundToTwo(normalizedSpent[utilityType] ?? 0);
    const allocatedAmount = roundToTwo(allocation.allocatedAmount);
    const remainingAmount = roundToTwo(allocatedAmount - spentAmount);
    return {
      utilityType,
      allocatedAmount,
      spentAmount,
      remainingAmount,
      utilizationPercentage: calculateUtilizationPercentage(spentAmount, allocatedAmount),
    };
  });

  const totalSpent = roundToTwo(
    Object.values(normalizedSpent).reduce((sum, amount) => sum + amount, 0),
  );
  const allocatedBudget = roundToTwo(budget.amount);
  const remainingBudget = roundToTwo(allocatedBudget - totalSpent);

  return {
    budgetId: typeof budget._id === 'string' ? budget._id : budget._id.toString(),
    currency: budget.currency,
    allocatedBudget,
    totalSpent,
    remainingBudget,
    utilizationPercentage: calculateUtilizationPercentage(totalSpent, allocatedBudget),
    utilities,
  };
}
