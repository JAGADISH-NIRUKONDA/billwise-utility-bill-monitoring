import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Bill } from '../models/bill.model.js';
import { UTILITY_TYPES, type UtilityType } from '../models/utilityAccount.model.js';

interface AggregatedUtilityExpense {
  _id: UtilityType;
  totalAmount: number;
  transactionCount: number;
  paidAmount: number;
  unpaidAmount: number;
}

interface UtilityExpenseSummaryItem {
  utilityType: UtilityType;
  totalAmount: number;
  transactionCount: number;
  paidAmount: number;
  unpaidAmount: number;
}

interface MonthlyExpenseSummaryData {
  month: number;
  year: number;
  periodStart: string;
  periodEnd: string;
  totalExpenses: number;
  totalPaid: number;
  totalUnpaid: number;
  transactionCount: number;
  utilities: UtilityExpenseSummaryItem[];
}

function roundToTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function calculatePercentageChange(current: number, previous: number): number | null {
  if (previous === 0) {
    return current === 0 ? 0 : null;
  }
  return roundToTwo(((current - previous) / previous) * 100);
}

async function computeMonthlyExpenseSummary(
  month: number,
  year: number,
  userId?: mongoose.Types.ObjectId,
): Promise<MonthlyExpenseSummaryData> {
  const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
  const endDate = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));

  const match: Record<string, unknown> = {
    status: { $ne: 'cancelled' },
    dueDate: {
      $gte: startDate,
      $lt: endDate,
    },
  };

  if (userId) {
    match.userId = userId;
  }

  const aggregated = await Bill.aggregate<AggregatedUtilityExpense>([
    { $match: match },
    {
      $group: {
        _id: '$utilityType',
        totalAmount: { $sum: '$amount' },
        transactionCount: { $sum: 1 },
        paidAmount: {
          $sum: {
            $cond: [{ $eq: ['$status', 'paid'] }, '$amount', 0],
          },
        },
        unpaidAmount: {
          $sum: {
            $cond: [{ $ne: ['$status', 'paid'] }, '$amount', 0],
          },
        },
      },
    },
  ]);

  const byUtility = new Map<UtilityType, AggregatedUtilityExpense>();
  for (const row of aggregated) {
    byUtility.set(row._id, row);
  }

  let totalExpenses = 0;
  let totalPaid = 0;
  let totalUnpaid = 0;
  let transactionCount = 0;

  const utilities: UtilityExpenseSummaryItem[] = UTILITY_TYPES.map((utilityType) => {
    const entry = byUtility.get(utilityType);
    const totalAmount = roundToTwo(entry?.totalAmount ?? 0);
    const count = entry?.transactionCount ?? 0;
    const paidAmount = roundToTwo(entry?.paidAmount ?? 0);
    const unpaidAmount = roundToTwo(entry?.unpaidAmount ?? 0);

    totalExpenses += totalAmount;
    totalPaid += paidAmount;
    totalUnpaid += unpaidAmount;
    transactionCount += count;

    return {
      utilityType,
      totalAmount,
      transactionCount: count,
      paidAmount,
      unpaidAmount,
    };
  });

  return {
    month,
    year,
    periodStart: startDate.toISOString(),
    periodEnd: endDate.toISOString(),
    totalExpenses: roundToTwo(totalExpenses),
    totalPaid: roundToTwo(totalPaid),
    totalUnpaid: roundToTwo(totalUnpaid),
    transactionCount,
    utilities,
  };
}

export async function getMonthlyExpenseSummary(req: Request, res: Response): Promise<void> {
  try {
    const errors: string[] = [];

    const month = Number(req.query.month);
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      errors.push('month query parameter is required and must be an integer between 1 and 12.');
    }

    const year = Number(req.query.year);
    if (!Number.isInteger(year) || year < 1970 || year > 2100) {
      errors.push('year query parameter is required and must be an integer between 1970 and 2100.');
    }

    let userId: mongoose.Types.ObjectId | undefined;
    const rawUserId = req.query.userId ?? req.query.user;
    if (rawUserId !== undefined) {
      if (typeof rawUserId !== 'string' || !mongoose.isValidObjectId(rawUserId)) {
        errors.push('userId query parameter must be a valid ObjectId.');
      } else {
        userId = new mongoose.Types.ObjectId(rawUserId);
      }
    }

    if (errors.length > 0) {
      res.status(400).json({
        success: false,
        message: 'Invalid query parameters',
        errors,
      });
      return;
    }

    const summary = await computeMonthlyExpenseSummary(month, year, userId);

    res.status(200).json({
      success: true,
      message: 'Monthly expense summary retrieved successfully',
      data: summary,
    });
  } catch (error) {
    console.error('Error fetching monthly expense summary:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}

export async function compareMonthlyExpenses(req: Request, res: Response): Promise<void> {
  try {
    const errors: string[] = [];

    const currentMonth = Number(req.query.currentMonth);
    if (!Number.isInteger(currentMonth) || currentMonth < 1 || currentMonth > 12) {
      errors.push('currentMonth query parameter is required and must be an integer between 1 and 12.');
    }

    const currentYear = Number(req.query.currentYear);
    if (!Number.isInteger(currentYear) || currentYear < 1970 || currentYear > 2100) {
      errors.push('currentYear query parameter is required and must be an integer between 1970 and 2100.');
    }

    const previousMonth = Number(req.query.previousMonth);
    if (!Number.isInteger(previousMonth) || previousMonth < 1 || previousMonth > 12) {
      errors.push('previousMonth query parameter is required and must be an integer between 1 and 12.');
    }

    const previousYear = Number(req.query.previousYear);
    if (!Number.isInteger(previousYear) || previousYear < 1970 || previousYear > 2100) {
      errors.push('previousYear query parameter is required and must be an integer between 1970 and 2100.');
    }

    let userId: mongoose.Types.ObjectId | undefined;
    const rawUserId = req.query.userId ?? req.query.user;
    if (rawUserId !== undefined) {
      if (typeof rawUserId !== 'string' || !mongoose.isValidObjectId(rawUserId)) {
        errors.push('userId query parameter must be a valid ObjectId.');
      } else {
        userId = new mongoose.Types.ObjectId(rawUserId);
      }
    }

    if (errors.length > 0) {
      res.status(400).json({
        success: false,
        message: 'Invalid query parameters',
        errors,
      });
      return;
    }

    const [current, previous] = await Promise.all([
      computeMonthlyExpenseSummary(currentMonth, currentYear, userId),
      computeMonthlyExpenseSummary(previousMonth, previousYear, userId),
    ]);

    const currentByUtility = new Map(current.utilities.map((u) => [u.utilityType, u]));
    const previousByUtility = new Map(previous.utilities.map((u) => [u.utilityType, u]));

    const utilities = UTILITY_TYPES.map((utilityType) => {
      const currentAmount = currentByUtility.get(utilityType)?.totalAmount ?? 0;
      const previousAmount = previousByUtility.get(utilityType)?.totalAmount ?? 0;
      return {
        utilityType,
        currentAmount,
        previousAmount,
        absoluteDifference: roundToTwo(currentAmount - previousAmount),
        percentageChange: calculatePercentageChange(currentAmount, previousAmount),
      };
    });

    const absoluteDifference = roundToTwo(current.totalExpenses - previous.totalExpenses);
    const percentageChange = calculatePercentageChange(current.totalExpenses, previous.totalExpenses);

    res.status(200).json({
      success: true,
      message: 'Expense comparison retrieved successfully',
      data: {
        current: {
          month: current.month,
          year: current.year,
          totalExpenses: current.totalExpenses,
          transactionCount: current.transactionCount,
        },
        previous: {
          month: previous.month,
          year: previous.year,
          totalExpenses: previous.totalExpenses,
          transactionCount: previous.transactionCount,
        },
        absoluteDifference,
        percentageChange,
        utilities,
      },
    });
  } catch (error) {
    console.error('Error comparing monthly expenses:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}
