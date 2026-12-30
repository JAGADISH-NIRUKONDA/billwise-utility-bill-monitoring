import { Router, type Request, type Response } from 'express';
import { isValidObjectId } from 'mongoose';
import {
  BILLING_CYCLES,
  UTILITY_ACCOUNT_STATUSES,
  UTILITY_TYPES,
  UtilityAccount,
} from '../models/utilityAccount.model.js';

const router = Router();

type AuthRequest = Request & { user?: { id?: string } };

function getUserId(req: AuthRequest): string | undefined {
  const fromAuth = req.user?.id;
  if (typeof fromAuth === 'string' && fromAuth.trim()) return fromAuth.trim();
  const fromQuery = req.query?.userId;
  if (typeof fromQuery === 'string' && fromQuery.trim()) return fromQuery.trim();
  const fromBody = req.body?.userId;
  if (typeof fromBody === 'string' && fromBody.trim()) return fromBody.trim();
  return undefined;
}

/**
 * GET /api/utility-accounts
 * Lists utility accounts for a user with optional type, status, and search filters.
 */
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId query parameter is required.' });
      return;
    }

    const filter: Record<string, unknown> = { userId };

    const utilityType = typeof req.query.utilityType === 'string' ? req.query.utilityType.trim().toLowerCase() : '';
    if (utilityType) {
      if (!UTILITY_TYPES.includes(utilityType as (typeof UTILITY_TYPES)[number])) {
        res.status(400).json({
          error: `utilityType must be one of: ${UTILITY_TYPES.join(', ')}.`,
        });
        return;
      }
      filter.utilityType = utilityType;
    }

    const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
    if (status) {
      if (!UTILITY_ACCOUNT_STATUSES.includes(status as (typeof UTILITY_ACCOUNT_STATUSES)[number])) {
        res.status(400).json({
          error: `status must be one of: ${UTILITY_ACCOUNT_STATUSES.join(', ')}.`,
        });
        return;
      }
      filter.status = status;
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: regex }, { provider: regex }, { accountNumber: regex }];
    }

    const accounts = await UtilityAccount.find(filter).sort({ createdAt: -1 }).lean();
    res.status(200).json({ data: accounts, count: accounts.length });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Failed to list utility accounts:', message);
    res.status(500).json({ error: 'Failed to list utility accounts.' });
  }
});

/**
 * POST /api/utility-accounts
 * Creates a new utility account for the user.
 */
router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId is required.' });
      return;
    }

    const {
      name,
      utilityType,
      provider,
      accountNumber,
      meterNumber,
      serviceAddress,
      billingCycle,
      dueDay,
      currency,
      status,
      notes,
      metadata,
    } = req.body ?? {};

    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Account name is required.' });
      return;
    }
    if (!provider || typeof provider !== 'string' || !provider.trim()) {
      res.status(400).json({ error: 'Provider name is required.' });
      return;
    }
    if (!accountNumber || typeof accountNumber !== 'string' || !accountNumber.trim()) {
      res.status(400).json({ error: 'Account number is required.' });
      return;
    }
    if (!utilityType || !UTILITY_TYPES.includes(String(utilityType).toLowerCase() as (typeof UTILITY_TYPES)[number])) {
      res.status(400).json({
        error: `utilityType must be one of: ${UTILITY_TYPES.join(', ')}.`,
      });
      return;
    }
    if (
      billingCycle !== undefined &&
      !BILLING_CYCLES.includes(String(billingCycle) as (typeof BILLING_CYCLES)[number])
    ) {
      res.status(400).json({
        error: `billingCycle must be one of: ${BILLING_CYCLES.join(', ')}.`,
      });
      return;
    }
    if (
      status !== undefined &&
      !UTILITY_ACCOUNT_STATUSES.includes(String(status) as (typeof UTILITY_ACCOUNT_STATUSES)[number])
    ) {
      res.status(400).json({
        error: `status must be one of: ${UTILITY_ACCOUNT_STATUSES.join(', ')}.`,
      });
      return;
    }

    const account = await UtilityAccount.create({
      userId,
      name: name.trim(),
      utilityType: String(utilityType).toLowerCase(),
      provider: provider.trim(),
      accountNumber: accountNumber.trim(),
      meterNumber,
      serviceAddress,
      billingCycle,
      dueDay,
      currency,
      status,
      notes,
      metadata,
    });

    res.status(201).json({ data: account });
  } catch (error: unknown) {
    const err = error as { code?: number; name?: string; message?: string; errors?: Record<string, { message: string }> };
    if (err?.code === 11000) {
      res.status(409).json({
        error: 'A utility account with the same type and account number already exists.',
      });
      return;
    }
    if (err?.name === 'ValidationError' && err.errors) {
      const details = Object.values(err.errors).map((e) => e.message);
      res.status(400).json({ error: 'Validation failed.', details });
      return;
    }
    console.error('Failed to create utility account:', err?.message ?? error);
    res.status(500).json({ error: 'Failed to create utility account.' });
  }
});

/**
 * GET /api/utility-accounts/:id
 * Fetches details for a single utility account by ID.
 */
router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid utility account ID.' });
      return;
    }

    const filter: Record<string, unknown> = { _id: id };
    const userId = getUserId(req);
    if (userId && isValidObjectId(userId)) {
      filter.userId = userId;
    }

    const account = await UtilityAccount.findOne(filter).lean();
    if (!account) {
      res.status(404).json({ error: 'Utility account not found.' });
      return;
    }

    res.status(200).json({ data: account });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Failed to fetch utility account details:', message);
    res.status(500).json({ error: 'Failed to fetch utility account details.' });
  }
});

/**
 * PATCH /api/utility-accounts/:id
 * Updates an existing utility account by ID.
 */
router.patch('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid utility account ID.' });
      return;
    }

    const allowedFields = [
      'name',
      'utilityType',
      'provider',
      'accountNumber',
      'meterNumber',
      'serviceAddress',
      'billingCycle',
      'dueDay',
      'currency',
      'status',
      'notes',
      'metadata',
    ] as const;

    const updates: Record<string, unknown> = {};
    const body = (req.body ?? {}) as Record<string, unknown>;
    for (const field of allowedFields) {
      if (field in body) {
        updates[field] = body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: 'No valid fields provided for update.' });
      return;
    }

    if (
      updates.utilityType !== undefined &&
      !UTILITY_TYPES.includes(String(updates.utilityType).toLowerCase() as (typeof UTILITY_TYPES)[number])
    ) {
      res.status(400).json({
        error: `utilityType must be one of: ${UTILITY_TYPES.join(', ')}.`,
      });
      return;
    }
    if (updates.utilityType !== undefined) {
      updates.utilityType = String(updates.utilityType).toLowerCase();
    }

    if (
      updates.billingCycle !== undefined &&
      !BILLING_CYCLES.includes(String(updates.billingCycle) as (typeof BILLING_CYCLES)[number])
    ) {
      res.status(400).json({
        error: `billingCycle must be one of: ${BILLING_CYCLES.join(', ')}.`,
      });
      return;
    }

    if (
      updates.status !== undefined &&
      !UTILITY_ACCOUNT_STATUSES.includes(String(updates.status) as (typeof UTILITY_ACCOUNT_STATUSES)[number])
    ) {
      res.status(400).json({
        error: `status must be one of: ${UTILITY_ACCOUNT_STATUSES.join(', ')}.`,
      });
      return;
    }

    const filter: Record<string, unknown> = { _id: id };
    const userId = getUserId(req);
    if (userId && isValidObjectId(userId)) {
      filter.userId = userId;
    }

    const updated = await UtilityAccount.findOneAndUpdate(
      filter,
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (!updated) {
      res.status(404).json({ error: 'Utility account not found.' });
      return;
    }

    res.status(200).json({ data: updated });
  } catch (error: unknown) {
    const err = error as { code?: number; name?: string; message?: string; errors?: Record<string, { message: string }> };
    if (err?.code === 11000) {
      res.status(409).json({
        error: 'A utility account with the same type and account number already exists.',
      });
      return;
    }
    if (err?.name === 'ValidationError' && err.errors) {
      const details = Object.values(err.errors).map((e) => e.message);
      res.status(400).json({ error: 'Validation failed.', details });
      return;
    }
    console.error('Failed to update utility account:', err?.message ?? error);
    res.status(500).json({ error: 'Failed to update utility account.' });
  }
});

/**
 * DELETE /api/utility-accounts/:id
 * Deletes a utility account by ID.
 */
router.delete('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid utility account ID.' });
      return;
    }

    const filter: Record<string, unknown> = { _id: id };
    const userId = getUserId(req);
    if (userId && isValidObjectId(userId)) {
      filter.userId = userId;
    }

    const deleted = await UtilityAccount.findOneAndDelete(filter);
    if (!deleted) {
      res.status(404).json({ error: 'Utility account not found.' });
      return;
    }

    res.status(200).json({ message: 'Utility account deleted.', data: { id: deleted._id } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Failed to delete utility account:', message);
    res.status(500).json({ error: 'Failed to delete utility account.' });
  }
});

export default router;
