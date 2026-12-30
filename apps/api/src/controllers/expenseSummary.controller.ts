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

function roundToTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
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

    const match: Record<string, unknown> = {
      status: { $ne: 'cancelled' },
    };

    const rawUserId = req.query.userId ?? req.query.user;
    if (rawUserId !== undefined) {
      if (typeof rawUserId !== 'string' || !mongoose.isValidObjectId(rawUserId)) {
        errors.push('userId query parameter must be a valid ObjectId.');
      } else {
        match.userId = new mongoose.Types.ObjectId(rawUserId);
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

    const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
    const endDate = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));

    match.dueDate = {
      $gte: startDate,
      $lt: endDate,
    };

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

    const utilities = UTILITY_TYPES.map((utilityType) => {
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

    res.status(200).json({
      success: true,
      message: 'Monthly expense summary retrieved successfully',
      data: {
        month,
        year,
        periodStart: startDate.toISOString(),
        periodEnd: endDate.toISOString(),
        totalExpenses: roundToTwo(totalExpenses),
        totalPaid: roundToTwo(totalPaid),
        totalUnpaid: roundToTwo(totalUnpaid),
        transactionCount,
        utilities,
      },
    });
  } catch (error) {
    console.error('Error fetching monthly expense summary:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}
