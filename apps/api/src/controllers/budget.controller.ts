import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import {
  BUDGET_PERIODS,
  Budget,
  type BudgetPeriod,
  type IUtilityAllocation,
} from '../models/budget.model.js';
import {
  getBudgetOptimizationDashboard,
  getBudgetUtilizationWithSpending,
  normalizeUtilityFilter,
  parseMonthKey,
  syncBudgetThresholdAlerts,
} from '../services/budget-optimization.service.js';

type AuthRequest = Request & { user?: { id?: string } };

function resolveAuthenticatedUser(req: Request, res: Response): mongoose.Types.ObjectId | null {
  const userId = (req as AuthRequest).user?.id;
  if (typeof userId !== 'string' || !mongoose.isValidObjectId(userId)) {
    res.status(401).json({
      success: false,
      message: 'Authentication required.',
    });
    return null;
  }
  return new mongoose.Types.ObjectId(userId);
}

interface CreateBudgetBody {
  user?: unknown;
  userId?: unknown;
  name?: unknown;
  description?: unknown;
  amount?: unknown;
  currency?: unknown;
  period?: unknown;
  month?: unknown;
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
    const ownerId = resolveAuthenticatedUser(req, res);
    if (!ownerId) return;

    const body = (req.body ?? {}) as CreateBudgetBody;
    const errors: string[] = [];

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

    const period = typeof body.period === 'string' ? body.period.trim().toLowerCase() : 'monthly';
    if (!BUDGET_PERIODS.includes(period as BudgetPeriod)) {
      errors.push(`Budget period must be one of: ${BUDGET_PERIODS.join(', ')}.`);
    }

    let startDate = parseDate(body.startDate);
    let endDate = parseDate(body.endDate);
    if (body.month !== undefined && !startDate && !endDate) {
      try {
        const win = parseMonthKey(body.month);
        startDate = win.start;
        endDate = new Date(win.end.getTime() - 1);
      } catch (err) {
        errors.push(err instanceof AppError ? err.message : 'Month must be in YYYY-MM format.');
      }
    }
    if (!startDate) {
      errors.push('A valid startDate is required.');
    }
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

    const userId = ownerId;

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

const SORTABLE_FIELDS = ['createdAt', 'amount'] as const;
type SortableField = (typeof SORTABLE_FIELDS)[number];

export async function listBudgets(req: Request, res: Response): Promise<void> {
  try {
    const ownerId = resolveAuthenticatedUser(req, res);
    if (!ownerId) return;

    const errors: string[] = [];
    const filter: Record<string, unknown> = { user: ownerId };

    if (req.query.month !== undefined && req.query.month !== '') {
      try {
        const win = parseMonthKey(req.query.month);
        filter.startDate = { $lt: win.end };
        filter.endDate = { $gt: win.start };
      } catch (err) {
        errors.push(err instanceof AppError ? err.message : 'Invalid month parameter.');
      }
    }

    if (req.query.utility !== undefined && req.query.utility !== '') {
      try {
        const utility = normalizeUtilityFilter(req.query.utility);
        if (utility !== 'all') {
          filter['allocations.utilityType'] = utility;
        }
      } catch (err) {
        errors.push(err instanceof AppError ? err.message : 'Invalid utility parameter.');
      }
    }

    let page = 1;
    if (req.query.page !== undefined) {
      const parsedPage = Number(req.query.page);
      if (!Number.isInteger(parsedPage) || parsedPage < 1) {
        errors.push('page must be a positive integer.');
      } else {
        page = parsedPage;
      }
    }

    let limit = 10;
    if (req.query.limit !== undefined) {
      const parsedLimit = Number(req.query.limit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
        errors.push('limit must be an integer between 1 and 100.');
      } else {
        limit = parsedLimit;
      }
    }

    if (req.query.period !== undefined) {
      if (typeof req.query.period !== 'string') {
        errors.push(`period must be one of: ${BUDGET_PERIODS.join(', ')}.`);
      } else {
        const period = req.query.period.trim().toLowerCase();
        if (!BUDGET_PERIODS.includes(period as BudgetPeriod)) {
          errors.push(`period must be one of: ${BUDGET_PERIODS.join(', ')}.`);
        } else {
          filter.period = period;
        }
      }
    }

    if (req.query.status !== undefined) {
      if (typeof req.query.status !== 'string') {
        errors.push('status must be either "active" or "inactive".');
      } else {
        const status = req.query.status.trim().toLowerCase();
        if (status === 'active') {
          filter.isActive = true;
        } else if (status === 'inactive') {
          filter.isActive = false;
        } else {
          errors.push('status must be either "active" or "inactive".');
        }
      }
    } else if (req.query.isActive !== undefined) {
      if (req.query.isActive === 'true') {
        filter.isActive = true;
      } else if (req.query.isActive === 'false') {
        filter.isActive = false;
      } else {
        errors.push('isActive must be either "true" or "false".');
      }
    }

    if (req.query.search !== undefined) {
      if (typeof req.query.search !== 'string') {
        errors.push('search must be a string.');
      } else {
        const search = req.query.search.trim();
        if (search) {
          filter.name = { $regex: escapeRegex(search), $options: 'i' };
        }
      }
    }

    let sortBy: SortableField = 'createdAt';
    if (req.query.sortBy !== undefined) {
      if (
        typeof req.query.sortBy !== 'string' ||
        !SORTABLE_FIELDS.includes(req.query.sortBy as SortableField)
      ) {
        errors.push(`sortBy must be one of: ${SORTABLE_FIELDS.join(', ')}.`);
      } else {
        sortBy = req.query.sortBy as SortableField;
      }
    }

    let sortOrder: 1 | -1 = -1;
    if (req.query.sortOrder !== undefined) {
      if (req.query.sortOrder === 'asc') {
        sortOrder = 1;
      } else if (req.query.sortOrder === 'desc') {
        sortOrder = -1;
      } else {
        errors.push('sortOrder must be either "asc" or "desc".');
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

    const skip = (page - 1) * limit;
    const [budgets, totalRecords] = await Promise.all([
      Budget.find(filter)
        .sort({ [sortBy]: sortOrder })
        .skip(skip)
        .limit(limit)
        .lean(),
      Budget.countDocuments(filter),
    ]);

    const totalPages = totalRecords === 0 ? 0 : Math.ceil(totalRecords / limit);

    res.status(200).json({
      success: true,
      message: 'Budgets retrieved successfully',
      data: budgets,
      pagination: {
        totalRecords,
        currentPage: page,
        totalPages,
        limit,
      },
    });
  } catch (error) {
    console.error('Error listing budgets:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}

export async function updateBudget(req: Request, res: Response): Promise<void> {
  try {
    const ownerId = resolveAuthenticatedUser(req, res);
    if (!ownerId) return;

    const id = typeof req.params.id === 'string' ? req.params.id : '';
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(400).json({
        success: false,
        message: 'Invalid budget ID.',
      });
      return;
    }

    const body = (req.body ?? {}) as CreateBudgetBody;
    const filter: Record<string, unknown> = { _id: id, user: ownerId };

    const existingBudget = await Budget.findOne(filter);
    if (!existingBudget) {
      res.status(404).json({
        success: false,
        message: 'Budget not found.',
      });
      return;
    }

    const errors: string[] = [];

    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim()) {
        errors.push('Budget name must be a non-empty string.');
      } else if (body.name.trim().length > 120) {
        errors.push('Budget name cannot exceed 120 characters.');
      } else {
        existingBudget.name = body.name.trim();
      }
    }

    if (body.description !== undefined) {
      if (typeof body.description !== 'string') {
        errors.push('Budget description must be a string.');
      } else if (body.description.trim().length > 500) {
        errors.push('Budget description cannot exceed 500 characters.');
      } else {
        existingBudget.description = body.description.trim();
      }
    }

    if (body.amount !== undefined) {
      if (typeof body.amount !== 'number' || !Number.isFinite(body.amount) || body.amount <= 0) {
        errors.push('Budget amount must be a positive finite number.');
      } else {
        existingBudget.amount = body.amount;
      }
    }

    if (body.currency !== undefined) {
      if (typeof body.currency !== 'string') {
        errors.push('Currency must be a 3-letter ISO 4217 code.');
      } else {
        const currency = body.currency.trim().toUpperCase();
        if (!/^[A-Z]{3}$/.test(currency)) {
          errors.push('Currency must be a valid 3-letter ISO 4217 code.');
        } else {
          existingBudget.currency = currency;
        }
      }
    }

    if (body.period !== undefined) {
      const period = typeof body.period === 'string' ? body.period.trim().toLowerCase() : '';
      if (!BUDGET_PERIODS.includes(period as BudgetPeriod)) {
        errors.push(`Budget period must be one of: ${BUDGET_PERIODS.join(', ')}.`);
      } else {
        existingBudget.period = period as BudgetPeriod;
      }
    }

    if (body.startDate !== undefined) {
      const startDate = parseDate(body.startDate);
      if (!startDate) {
        errors.push('startDate must be a valid date.');
      } else {
        existingBudget.startDate = startDate;
      }
    }

    if (body.endDate !== undefined) {
      const endDate = parseDate(body.endDate);
      if (!endDate) {
        errors.push('endDate must be a valid date.');
      } else {
        existingBudget.endDate = endDate;
      }
    }

    if (existingBudget.endDate.getTime() <= existingBudget.startDate.getTime()) {
      errors.push('endDate must be after startDate.');
    }

    if (body.allocations !== undefined) {
      if (!Array.isArray(body.allocations)) {
        errors.push('allocations must be an array.');
      } else {
        const seenUtilities = new Set<string>();
        const allocations: IUtilityAllocation[] = [];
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

        if (totalAllocated > existingBudget.amount) {
          errors.push('Total utility allocations cannot exceed the budget amount.');
        } else {
          existingBudget.allocations = allocations;
        }
      }
    } else if (body.amount !== undefined) {
      const totalAllocated = existingBudget.allocations.reduce(
        (sum, item) => sum + item.allocatedAmount,
        0,
      );
      if (totalAllocated > existingBudget.amount) {
        errors.push('Total utility allocations cannot exceed the budget amount.');
      }
    }

    if (body.isActive !== undefined) {
      if (typeof body.isActive !== 'boolean') {
        errors.push('isActive must be a boolean.');
      } else {
        existingBudget.isActive = body.isActive;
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

    const updatedBudget = await existingBudget.save();

    res.status(200).json({
      success: true,
      message: 'Budget updated successfully',
      data: updatedBudget,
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

    console.error('Error updating budget:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}

export async function deleteBudget(req: Request, res: Response): Promise<void> {
  try {
    const ownerId = resolveAuthenticatedUser(req, res);
    if (!ownerId) return;

    const id = typeof req.params.id === 'string' ? req.params.id : '';
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(400).json({
        success: false,
        message: 'Invalid budget ID.',
      });
      return;
    }

    const filter: Record<string, unknown> = { _id: id, user: ownerId };

    const deletedBudget = await Budget.findOneAndDelete(filter).lean();
    if (!deletedBudget) {
      res.status(404).json({
        success: false,
        message: 'Budget not found.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Budget deleted successfully',
      data: deletedBudget,
    });
  } catch (error) {
    if (error instanceof mongoose.Error.CastError) {
      res.status(400).json({
        success: false,
        message: `Invalid value for field "${error.path}".`,
      });
      return;
    }

    console.error('Error deleting budget:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}

export async function getBudgetUtilization(req: Request, res: Response): Promise<void> {
  try {
    const ownerId = resolveAuthenticatedUser(req, res);
    if (!ownerId) return;

    const id = typeof req.params.id === 'string' ? req.params.id : '';
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(400).json({
        success: false,
        message: 'Invalid budget ID.',
      });
      return;
    }

    const filter: Record<string, unknown> = { _id: id, user: ownerId };

    const budget = await Budget.findOne(filter).lean();
    if (!budget) {
      res.status(404).json({
        success: false,
        message: 'Budget not found.',
      });
      return;
    }

    const utilization = await getBudgetUtilizationWithSpending(budget);

    res.status(200).json({
      success: true,
      message: 'Budget utilization retrieved successfully',
      data: utilization,
    });
  } catch (error) {
    if (error instanceof mongoose.Error.CastError) {
      res.status(400).json({
        success: false,
        message: `Invalid value for field "${error.path}".`,
      });
      return;
    }

    console.error('Error calculating budget utilization:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}

export async function getBudgetDashboard(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const ownerId = resolveAuthenticatedUser(req, res);
    if (!ownerId) return;

    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    const utility = typeof req.query.utility === 'string' ? req.query.utility : undefined;
    const data = await getBudgetOptimizationDashboard(ownerId.toString(), { month, utility });

    res.status(200).json({
      success: true,
      message: 'Budget optimization dashboard retrieved successfully',
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function syncBudgetAlertsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const ownerId = resolveAuthenticatedUser(req, res);
    if (!ownerId) return;

    const body = (req.body ?? {}) as { month?: unknown };
    const month = typeof body.month === 'string'
      ? body.month
      : typeof req.query.month === 'string'
        ? req.query.month
        : undefined;

    const data = await syncBudgetThresholdAlerts(ownerId.toString(), { month });

    res.status(200).json({
      success: true,
      message: 'Budget threshold alerts synchronized successfully',
      data,
    });
  } catch (error) {
    next(error);
  }
}
