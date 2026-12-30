import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import {
  BUDGET_PERIODS,
  Budget,
  type BudgetPeriod,
  type IUtilityAllocation,
} from '../models/budget.model.js';

interface CreateBudgetBody {
  user?: unknown;
  userId?: unknown;
  name?: unknown;
  description?: unknown;
  amount?: unknown;
  currency?: unknown;
  period?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  allocations?: unknown;
  isActive?: unknown;
}

function parseDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function createBudget(req: Request, res: Response): Promise<void> {
  try {
    const body = (req.body ?? {}) as CreateBudgetBody;
    const errors: string[] = [];

    const rawUserId = body.user ?? body.userId;
    if (typeof rawUserId !== 'string' || !mongoose.isValidObjectId(rawUserId)) {
      errors.push('A valid user ObjectId is required.');
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      errors.push('Budget name is required.');
    } else if (name.length > 120) {
      errors.push('Budget name cannot exceed 120 characters.');
    }

    let description = '';
    if (body.description !== undefined) {
      if (typeof body.description !== 'string') {
        errors.push('Budget description must be a string.');
      } else {
        description = body.description.trim();
        if (description.length > 500) {
          errors.push('Budget description cannot exceed 500 characters.');
        }
      }
    }

    const amount = typeof body.amount === 'number' ? body.amount : Number.NaN;
    if (!Number.isFinite(amount) || amount <= 0) {
      errors.push('Budget amount must be a positive finite number.');
    }

    let currency = 'USD';
    if (body.currency !== undefined) {
      if (typeof body.currency !== 'string') {
        errors.push('Currency must be a 3-letter ISO 4217 code.');
      } else {
        currency = body.currency.trim().toUpperCase();
        if (!/^[A-Z]{3}$/.test(currency)) {
          errors.push('Currency must be a valid 3-letter ISO 4217 code.');
        }
      }
    }

    const period = typeof body.period === 'string' ? body.period.trim().toLowerCase() : '';
    if (!BUDGET_PERIODS.includes(period as BudgetPeriod)) {
      errors.push(`Budget period must be one of: ${BUDGET_PERIODS.join(', ')}.`);
    }

    const startDate = parseDate(body.startDate);
    if (!startDate) {
      errors.push('A valid startDate is required.');
    }

    const endDate = parseDate(body.endDate);
    if (!endDate) {
      errors.push('A valid endDate is required.');
    }

    if (startDate && endDate && endDate.getTime() <= startDate.getTime()) {
      errors.push('endDate must be after startDate.');
    }

    const allocations: IUtilityAllocation[] = [];
    if (body.allocations !== undefined) {
      if (!Array.isArray(body.allocations)) {
        errors.push('allocations must be an array.');
      } else {
        const seenUtilities = new Set<string>();
        let totalAllocated = 0;

        for (let i = 0; i < body.allocations.length; i += 1) {
          const item = body.allocations[i] as Record<string, unknown> | null;
          if (!item || typeof item !== 'object') {
            errors.push(`allocations[${i}] must be an object.`);
            continue;
          }

          const utilityType =
            typeof item.utilityType === 'string' ? item.utilityType.trim().toLowerCase() : '';
          if (!utilityType) {
            errors.push(`allocations[${i}].utilityType is required.`);
            continue;
          }
          if (utilityType.length > 50) {
            errors.push(`allocations[${i}].utilityType cannot exceed 50 characters.`);
            continue;
          }
          if (seenUtilities.has(utilityType)) {
            errors.push(`Duplicate utilityType "${utilityType}" in allocations.`);
            continue;
          }
          seenUtilities.add(utilityType);

          const allocatedAmount =
            typeof item.allocatedAmount === 'number' ? item.allocatedAmount : Number.NaN;
          if (!Number.isFinite(allocatedAmount) || allocatedAmount < 0) {
            errors.push(`allocations[${i}].allocatedAmount must be a non-negative finite number.`);
            continue;
          }

          const allocation: IUtilityAllocation = {
            utilityType,
            allocatedAmount,
          };

          if (item.percentage !== undefined) {
            const percentage = typeof item.percentage === 'number' ? item.percentage : Number.NaN;
            if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
              errors.push(`allocations[${i}].percentage must be a number between 0 and 100.`);
              continue;
            }
            allocation.percentage = percentage;
          }

          totalAllocated += allocatedAmount;
          allocations.push(allocation);
        }

        if (Number.isFinite(amount) && amount > 0 && totalAllocated > amount) {
          errors.push('Total utility allocations cannot exceed the budget amount.');
        }
      }
    }

    let isActive = true;
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== 'boolean') {
        errors.push('isActive must be a boolean.');
      } else {
        isActive = body.isActive;
      }
    }

    if (errors.length > 0) {
      res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors,
      });
      return;
    }

    const userId = new mongoose.Types.ObjectId(rawUserId as string);

    const existingBudget = await Budget.findOne({
      user: userId,
      period: period as BudgetPeriod,
      isActive: true,
      name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
      startDate: { $lt: endDate as Date },
      endDate: { $gt: startDate as Date },
    }).lean();

    if (existingBudget) {
      res.status(409).json({
        success: false,
        message: 'An active budget with the same name and period already overlaps this date range.',
      });
      return;
    }

    const budget = await Budget.create({
      user: userId,
      name,
      description,
      amount,
      currency,
      period: period as BudgetPeriod,
      startDate: startDate as Date,
      endDate: endDate as Date,
      allocations,
      isActive,
    });

    res.status(201).json({
      success: true,
      message: 'Budget created successfully',
      data: budget,
    });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      const validationErrors = Object.values(error.errors).map((err) => err.message);
      res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: validationErrors,
      });
      return;
    }

    if (error instanceof mongoose.Error.CastError) {
      res.status(400).json({
        success: false,
        message: `Invalid value for field "${error.path}".`,
      });
      return;
    }

    console.error('Error creating budget:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}
