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
 * GET /api/bills
 * Lists bills for a user with filters, sorting, and pagination.
 */
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId query parameter is required.' });
      return;
    }

    const filter: Record<string, unknown> = { userId };

    if (typeof req.query.utilityAccountId === 'string' && req.query.utilityAccountId.trim()) {
      const accountId = req.query.utilityAccountId.trim();
      if (!isValidObjectId(accountId)) {
        res.status(400).json({ error: 'Invalid utilityAccountId.' });
        return;
      }
      filter.utilityAccountId = accountId;
    }

    const utilityType = typeof req.query.utilityType === 'string' ? req.query.utilityType.trim().toLowerCase() : '';
    if (utilityType) {
      if (!UTILITY_TYPES.includes(utilityType as (typeof UTILITY_TYPES)[number])) {
        res.status(400).json({ error: `utilityType must be one of: ${UTILITY_TYPES.join(', ')}.` });
        return;
      }
      filter.utilityType = utilityType;
    }

    const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
    if (status) {
      if (!BILL_STATUSES.includes(status as (typeof BILL_STATUSES)[number])) {
        res.status(400).json({ error: `status must be one of: ${BILL_STATUSES.join(', ')}.` });
        return;
      }
      filter.status = status;
    }

    if (typeof req.query.category === 'string' && req.query.category.trim()) {
      filter.category = req.query.category.trim();
    }

    const dueFrom = typeof req.query.dueFrom === 'string' ? req.query.dueFrom.trim() : '';
    const dueTo = typeof req.query.dueTo === 'string' ? req.query.dueTo.trim() : '';
    if (dueFrom || dueTo) {
      const range: Record<string, Date> = {};
      if (dueFrom && !Number.isNaN(Date.parse(dueFrom))) range.$gte = new Date(dueFrom);
      if (dueTo && !Number.isNaN(Date.parse(dueTo))) range.$lte = new Date(dueTo);
      if (Object.keys(range).length > 0) filter.dueDate = range;
    }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ title: regex }, { billNumber: regex }, { category: regex }, { notes: regex }];
    }

    const allowedSortFields = new Set(['dueDate', 'amount', 'issueDate', 'createdAt', 'status']);
    const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy.trim() : 'dueDate';
    const sortBy = allowedSortFields.has(sortByRaw) ? sortByRaw : 'dueDate';
    const sortOrder = req.query.sortOrder === 'desc' ? -1 : 1;

    const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20));
    const skip = (page - 1) * limit;

    const [bills, total] = await Promise.all([
      Bill.find(filter)
        .populate('utilityAccountId', 'name provider utilityType accountNumber')
        .sort({ [sortBy]: sortOrder })
        .skip(skip)
        .limit(limit)
        .lean(),
      Bill.countDocuments(filter),
    ]);

    res.status(200).json({
      data: bills,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error: unknown) {
    console.error('Failed to list bills:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to list bills.' });
  }
});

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

/**
 * GET /api/bills/due-dates
 * Returns overdue, due-today, and upcoming bills within `days` (default 30).
 */
router.get('/due-dates', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId query parameter is required.' });
      return;
    }

    const days = Math.min(365, Math.max(1, Number.parseInt(String(req.query.days ?? '30'), 10) || 30));
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const windowEnd = new Date(endOfToday.getTime() + days * 24 * 60 * 60 * 1000);

    const openBills = await Bill.find({
      userId,
      status: { $in: ['unpaid', 'pending', 'overdue'] },
      dueDate: { $lte: windowEnd },
    })
      .populate('utilityAccountId', 'name provider utilityType accountNumber')
      .sort({ dueDate: 1 })
      .lean();

    const overdue = openBills.filter((b) => new Date(b.dueDate) < startOfToday);
    const dueToday = openBills.filter((b) => {
      const d = new Date(b.dueDate);
      return d >= startOfToday && d <= endOfToday;
    });
    const upcoming = openBills.filter((b) => new Date(b.dueDate) > endOfToday);

    const sum = (items: typeof openBills) => items.reduce((acc, b) => acc + b.amount, 0);

    res.status(200).json({
      data: {
        overdue,
        dueToday,
        upcoming,
      },
      summary: {
        overdueCount: overdue.length,
        overdueTotal: sum(overdue),
        dueTodayCount: dueToday.length,
        dueTodayTotal: sum(dueToday),
        upcomingCount: upcoming.length,
        upcomingTotal: sum(upcoming),
        windowDays: days,
      },
    });
  } catch (error: unknown) {
    console.error('Failed to track bill due dates:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to track bill due dates.' });
  }
});

/**
 * GET /api/bills/history
 * Returns historical bills with optional account, type, year, or date range filters and summary stats.
 */
router.get('/history', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId query parameter is required.' });
      return;
    }

    const filter: Record<string, unknown> = { userId };

    if (typeof req.query.utilityAccountId === 'string' && req.query.utilityAccountId.trim()) {
      const accountId = req.query.utilityAccountId.trim();
      if (!isValidObjectId(accountId)) {
        res.status(400).json({ error: 'Invalid utilityAccountId.' });
        return;
      }
      filter.utilityAccountId = accountId;
    }

    const utilityType = typeof req.query.utilityType === 'string' ? req.query.utilityType.trim().toLowerCase() : '';
    if (utilityType) {
      if (!UTILITY_TYPES.includes(utilityType as (typeof UTILITY_TYPES)[number])) {
        res.status(400).json({ error: `utilityType must be one of: ${UTILITY_TYPES.join(', ')}.` });
        return;
      }
      filter.utilityType = utilityType;
    }

    const dateRange: Record<string, Date> = {};
    const year = typeof req.query.year === 'string' ? Number.parseInt(req.query.year, 10) : NaN;
    if (!Number.isNaN(year) && year >= 1970 && year <= 2100) {
      dateRange.$gte = new Date(Date.UTC(year, 0, 1));
      dateRange.$lte = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));
    } else {
      const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
      const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
      if (from && !Number.isNaN(Date.parse(from))) dateRange.$gte = new Date(from);
      if (to && !Number.isNaN(Date.parse(to))) dateRange.$lte = new Date(to);
    }
    if (Object.keys(dateRange).length > 0) filter.dueDate = dateRange;

    const history = await Bill.find(filter)
      .populate('utilityAccountId', 'name provider utilityType accountNumber')
      .sort({ dueDate: -1 })
      .lean();

    const totalAmount = history.reduce((acc, b) => acc + b.amount, 0);
    const paidAmount = history.filter((b) => b.status === 'paid').reduce((acc, b) => acc + b.amount, 0);
    const averageAmount = history.length > 0 ? Number((totalAmount / history.length).toFixed(2)) : 0;

    res.status(200).json({
      data: history,
      summary: {
        count: history.length,
        totalAmount: Number(totalAmount.toFixed(2)),
        paidAmount: Number(paidAmount.toFixed(2)),
        averageAmount,
      },
    });
  } catch (error: unknown) {
    console.error('Failed to fetch bill history:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to fetch bill history.' });
  }
});

/**
 * GET /api/bills/:id
 * Fetches details for a single bill by ID.
 */
router.get('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid bill ID.' });
      return;
    }

    const filter: Record<string, unknown> = { _id: id };
    const userId = getUserId(req);
    if (userId && isValidObjectId(userId)) {
      filter.userId = userId;
    }

    const bill = await Bill.findOne(filter)
      .populate('utilityAccountId', 'name provider utilityType accountNumber meterNumber serviceAddress billingCycle')
      .lean();

    if (!bill) {
      res.status(404).json({ error: 'Bill not found.' });
      return;
    }

    res.status(200).json({ data: bill });
  } catch (error: unknown) {
    console.error('Failed to fetch bill details:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to fetch bill details.' });
  }
});

/**
 * PATCH /api/bills/:id
 * Updates an existing bill by ID.
 */
router.patch('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid bill ID.' });
      return;
    }

    const allowedFields = [
      'billNumber',
      'title',
      'category',
      'amount',
      'currency',
      'billingPeriodStart',
      'billingPeriodEnd',
      'issueDate',
      'dueDate',
      'paidDate',
      'status',
      'usageAmount',
      'usageUnit',
      'isRecurring',
      'recurrenceFrequency',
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

    if (updates.amount !== undefined && (typeof updates.amount !== 'number' || updates.amount < 0)) {
      res.status(400).json({ error: 'amount must be a non-negative number.' });
      return;
    }
    if (
      updates.status !== undefined &&
      !BILL_STATUSES.includes(String(updates.status) as (typeof BILL_STATUSES)[number])
    ) {
      res.status(400).json({ error: `status must be one of: ${BILL_STATUSES.join(', ')}.` });
      return;
    }
    if (updates.status === 'paid' && !updates.paidDate) {
      updates.paidDate = new Date();
    }
    if (
      updates.recurrenceFrequency !== undefined &&
      !BILLING_CYCLES.includes(String(updates.recurrenceFrequency) as (typeof BILLING_CYCLES)[number])
    ) {
      res.status(400).json({ error: `recurrenceFrequency must be one of: ${BILLING_CYCLES.join(', ')}.` });
      return;
    }

    for (const dateField of ['billingPeriodStart', 'billingPeriodEnd', 'issueDate', 'dueDate', 'paidDate'] as const) {
      if (updates[dateField] !== undefined && updates[dateField] !== null) {
        const parsed = Date.parse(String(updates[dateField]));
        if (Number.isNaN(parsed)) {
          res.status(400).json({ error: `Invalid date format for ${dateField}.` });
          return;
        }
        updates[dateField] = new Date(parsed);
      }
    }

    const filter: Record<string, unknown> = { _id: id };
    const userId = getUserId(req);
    if (userId && isValidObjectId(userId)) {
      filter.userId = userId;
    }

    const updated = await Bill.findOneAndUpdate(filter, { $set: updates }, { new: true, runValidators: true });
    if (!updated) {
      res.status(404).json({ error: 'Bill not found.' });
      return;
    }

    res.status(200).json({ data: updated });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string; errors?: Record<string, { message: string }> };
    if (err?.name === 'ValidationError' && err.errors) {
      res.status(400).json({
        error: 'Validation failed.',
        details: Object.values(err.errors).map((e) => e.message),
      });
      return;
    }
    console.error('Failed to update bill:', err?.message ?? error);
    res.status(500).json({ error: 'Failed to update bill.' });
  }
});

/**
 * DELETE /api/bills/:id
 * Deletes a bill by ID.
 */
router.delete('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid bill ID.' });
      return;
    }

    const filter: Record<string, unknown> = { _id: id };
    const userId = getUserId(req);
    if (userId && isValidObjectId(userId)) {
      filter.userId = userId;
    }

    const deleted = await Bill.findOneAndDelete(filter);
    if (!deleted) {
      res.status(404).json({ error: 'Bill not found.' });
      return;
    }

    res.status(200).json({ message: 'Bill deleted.', data: { id: deleted._id } });
  } catch (error: unknown) {
    console.error('Failed to delete bill:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to delete bill.' });
  }
});

/**
 * PATCH /api/bills/:id/status
 * Updates a bill's payment status with transition handling.
 */
router.patch('/:id/status', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid bill ID.' });
      return;
    }

    const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';
    if (!BILL_STATUSES.includes(nextStatus as (typeof BILL_STATUSES)[number])) {
      res.status(400).json({ error: `status must be one of: ${BILL_STATUSES.join(', ')}.` });
      return;
    }

    const filter: Record<string, unknown> = { _id: id };
    const userId = getUserId(req);
    if (userId && isValidObjectId(userId)) {
      filter.userId = userId;
    }

    const bill = await Bill.findOne(filter);
    if (!bill) {
      res.status(404).json({ error: 'Bill not found.' });
      return;
    }

    if (bill.status === 'cancelled' && nextStatus === 'paid') {
      res.status(409).json({ error: 'Cannot mark a cancelled bill as paid.' });
      return;
    }

    bill.status = nextStatus as (typeof BILL_STATUSES)[number];
    if (nextStatus === 'paid') {
      const providedPaidDate = req.body?.paidDate;
      bill.paidDate =
        providedPaidDate && !Number.isNaN(Date.parse(String(providedPaidDate)))
          ? new Date(String(providedPaidDate))
          : new Date();
    } else if (nextStatus === 'unpaid' || nextStatus === 'pending' || nextStatus === 'overdue') {
      bill.paidDate = undefined;
    }

    await bill.save();
    res.status(200).json({ data: bill });
  } catch (error: unknown) {
    console.error('Failed to update bill status:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to update bill status.' });
  }
});

const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);
const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * POST /api/bills/:id/document
 * Attaches or replaces a bill document (URL or base64 data URI metadata).
 */
router.post('/:id/document', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid bill ID.' });
      return;
    }

    const { url, filename, mimeType, sizeBytes } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Document url is required.' });
      return;
    }
    if (typeof filename !== 'string' || !filename.trim()) {
      res.status(400).json({ error: 'Document filename is required.' });
      return;
    }
    if (mimeType !== undefined && !ALLOWED_DOCUMENT_MIME_TYPES.has(String(mimeType).toLowerCase())) {
      res.status(400).json({
        error: `mimeType must be one of: ${Array.from(ALLOWED_DOCUMENT_MIME_TYPES).join(', ')}.`,
      });
      return;
    }
    if (sizeBytes !== undefined && (typeof sizeBytes !== 'number' || sizeBytes < 0 || sizeBytes > MAX_DOCUMENT_SIZE_BYTES)) {
      res.status(400).json({ error: 'Document size must not exceed 10 MB.' });
      return;
    }

    const filter: Record<string, unknown> = { _id: id };
    const userId = getUserId(req);
    if (userId && isValidObjectId(userId)) {
      filter.userId = userId;
    }

    const bill = await Bill.findOneAndUpdate(
      filter,
      {
        $set: {
          document: {
            url: url.trim(),
            filename: filename.trim(),
            mimeType: mimeType ? String(mimeType).toLowerCase() : undefined,
            sizeBytes,
            uploadedAt: new Date(),
          },
        },
      },
      { new: true, runValidators: true }
    );

    if (!bill) {
      res.status(404).json({ error: 'Bill not found.' });
      return;
    }

    res.status(200).json({ data: bill });
  } catch (error: unknown) {
    console.error('Failed to upload bill document:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to upload bill document.' });
  }
});

/**
 * DELETE /api/bills/:id/document
 * Removes the attached document from a bill.
 */
router.delete('/:id/document', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid bill ID.' });
      return;
    }

    const filter: Record<string, unknown> = { _id: id };
    const userId = getUserId(req);
    if (userId && isValidObjectId(userId)) {
      filter.userId = userId;
    }

    const bill = await Bill.findOneAndUpdate(filter, { $unset: { document: 1 } }, { new: true });
    if (!bill) {
      res.status(404).json({ error: 'Bill not found.' });
      return;
    }

    res.status(200).json({ message: 'Bill document removed.', data: bill });
  } catch (error: unknown) {
    console.error('Failed to remove bill document:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to remove bill document.' });
  }
});

export default router;
