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
  const fromBody = req.body?.userId;
  if (typeof fromBody === 'string' && fromBody.trim()) return fromBody.trim();
  return undefined;
}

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

export default router;
