import { Router, type Request, type Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { BILL_STATUSES, Bill } from '../models/bill.model.js';
import { BILLING_CYCLES, UTILITY_TYPES, UtilityAccount } from '../models/utilityAccount.model.js';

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
 * POST /api/bills
 * Creates a new bill linked to a utility account.
 */
router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId is required.' });
      return;
    }

    const {
      utilityAccountId,
      utilityType,
      billNumber,
      title,
      category,
      amount,
      currency,
      billingPeriodStart,
      billingPeriodEnd,
      issueDate,
      dueDate,
      paidDate,
      status,
      usageAmount,
      usageUnit,
      isRecurring,
      recurrenceFrequency,
      notes,
      metadata,
    } = req.body ?? {};

    if (!utilityAccountId || !isValidObjectId(utilityAccountId)) {
      res.status(400).json({ error: 'A valid utilityAccountId is required.' });
      return;
    }
    if (typeof amount !== 'number' || Number.isNaN(amount) || amount < 0) {
      res.status(400).json({ error: 'amount must be a non-negative number.' });
      return;
    }
    if (!dueDate || Number.isNaN(Date.parse(String(dueDate)))) {
      res.status(400).json({ error: 'A valid dueDate is required.' });
      return;
    }

    const account = await UtilityAccount.findOne({ _id: utilityAccountId, userId }).lean();
    if (!account) {
      res.status(404).json({ error: 'Utility account not found for this user.' });
      return;
    }

    const resolvedUtilityType = utilityType ? String(utilityType).toLowerCase() : account.utilityType;
    if (!UTILITY_TYPES.includes(resolvedUtilityType as (typeof UTILITY_TYPES)[number])) {
      res.status(400).json({ error: `utilityType must be one of: ${UTILITY_TYPES.join(', ')}.` });
      return;
    }

    if (status !== undefined && !BILL_STATUSES.includes(String(status) as (typeof BILL_STATUSES)[number])) {
      res.status(400).json({ error: `status must be one of: ${BILL_STATUSES.join(', ')}.` });
      return;
    }

    if (
      recurrenceFrequency !== undefined &&
      !BILLING_CYCLES.includes(String(recurrenceFrequency) as (typeof BILLING_CYCLES)[number])
    ) {
      res.status(400).json({ error: `recurrenceFrequency must be one of: ${BILLING_CYCLES.join(', ')}.` });
      return;
    }

    const bill = await Bill.create({
      userId,
      utilityAccountId,
      utilityType: resolvedUtilityType,
      billNumber,
      title: title ? String(title).trim() : `${account.name} Bill`,
      category,
      amount,
      currency: currency ?? account.currency,
      billingPeriodStart: billingPeriodStart ? new Date(billingPeriodStart) : undefined,
      billingPeriodEnd: billingPeriodEnd ? new Date(billingPeriodEnd) : undefined,
      issueDate: issueDate ? new Date(issueDate) : new Date(),
      dueDate: new Date(dueDate),
      paidDate: paidDate ? new Date(paidDate) : status === 'paid' ? new Date() : undefined,
      status,
      usageAmount,
      usageUnit,
      isRecurring: Boolean(isRecurring),
      recurrenceFrequency,
      notes,
      metadata,
    });

    res.status(201).json({ data: bill });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string; errors?: Record<string, { message: string }> };
    if (err?.name === 'ValidationError' && err.errors) {
      res.status(400).json({
        error: 'Validation failed.',
        details: Object.values(err.errors).map((e) => e.message),
      });
      return;
    }
    console.error('Failed to create bill:', err?.message ?? error);
    res.status(500).json({ error: 'Failed to create bill.' });
  }
});

export default router;
