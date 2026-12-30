import { Router, type Request, type Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { UtilityAccount } from '../models/utilityAccount.model.js';

const router = Router();

type AuthRequest = Request & { user?: { id?: string } };

export interface InternetMetadata {
  planName?: string;
  speedMbps?: number;
  uploadSpeedMbps?: number;
  dataCapGb?: number | null;
  connectionType?: 'fiber' | 'cable' | 'dsl' | 'wireless' | 'satellite';
  staticIp?: boolean;
}

function getUserId(req: AuthRequest): string | undefined {
  const fromAuth = req.user?.id;
  if (typeof fromAuth === 'string' && fromAuth.trim()) return fromAuth.trim();
  const fromQuery = req.query?.userId;
  if (typeof fromQuery === 'string' && fromQuery.trim()) return fromQuery.trim();
  const fromBody = req.body?.userId;
  if (typeof fromBody === 'string' && fromBody.trim()) return fromBody.trim();
  return undefined;
}

function extractInternetMetadata(input: Record<string, unknown> = {}): InternetMetadata {
  const meta: InternetMetadata = {};
  if (typeof input.planName === 'string' && input.planName.trim()) meta.planName = input.planName.trim();
  if (typeof input.speedMbps === 'number' && input.speedMbps > 0) meta.speedMbps = input.speedMbps;
  if (typeof input.uploadSpeedMbps === 'number' && input.uploadSpeedMbps > 0) {
    meta.uploadSpeedMbps = input.uploadSpeedMbps;
  }
  if (input.dataCapGb === null || (typeof input.dataCapGb === 'number' && input.dataCapGb >= 0)) {
    meta.dataCapGb = input.dataCapGb;
  }
  if (
    input.connectionType === 'fiber' ||
    input.connectionType === 'cable' ||
    input.connectionType === 'dsl' ||
    input.connectionType === 'wireless' ||
    input.connectionType === 'satellite'
  ) {
    meta.connectionType = input.connectionType;
  }
  if (typeof input.staticIp === 'boolean') meta.staticIp = input.staticIp;
  return meta;
}

/** GET /api/utility-accounts/internet */
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId query parameter is required.' });
      return;
    }

    const accounts = await UtilityAccount.find({
      userId,
      utilityType: 'internet',
    })
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({ data: accounts, count: accounts.length });
  } catch (error: unknown) {
    console.error('Failed to list internet accounts:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to list internet accounts.' });
  }
});

/** POST /api/utility-accounts/internet */
router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId is required.' });
      return;
    }

    const { name, provider, accountNumber, meterNumber, serviceAddress, billingCycle, dueDay, currency, notes, metadata } =
      req.body ?? {};

    if (!name || !provider || !accountNumber) {
      res.status(400).json({ error: 'name, provider, and accountNumber are required.' });
      return;
    }

    const account = await UtilityAccount.create({
      userId,
      name: String(name).trim(),
      utilityType: 'internet',
      provider: String(provider).trim(),
      accountNumber: String(accountNumber).trim(),
      meterNumber,
      serviceAddress,
      billingCycle,
      dueDay,
      currency,
      notes,
      metadata: extractInternetMetadata((metadata ?? {}) as Record<string, unknown>),
    });

    res.status(201).json({ data: account });
  } catch (error: unknown) {
    const err = error as { code?: number; message?: string };
    if (err?.code === 11000) {
      res.status(409).json({ error: 'An internet account with this account number already exists.' });
      return;
    }
    console.error('Failed to create internet account:', err?.message ?? error);
    res.status(500).json({ error: 'Failed to create internet account.' });
  }
});

/** PATCH /api/utility-accounts/internet/:id */
router.patch('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid internet account ID.' });
      return;
    }

    const existing = await UtilityAccount.findOne({ _id: id, utilityType: 'internet' });
    if (!existing) {
      res.status(404).json({ error: 'Internet account not found.' });
      return;
    }

    const { name, provider, accountNumber, meterNumber, serviceAddress, billingCycle, dueDay, status, notes, metadata } =
      req.body ?? {};

    if (name !== undefined) existing.name = String(name).trim();
    if (provider !== undefined) existing.provider = String(provider).trim();
    if (accountNumber !== undefined) existing.accountNumber = String(accountNumber).trim();
    if (meterNumber !== undefined) existing.meterNumber = String(meterNumber).trim();
    if (serviceAddress !== undefined) existing.serviceAddress = String(serviceAddress).trim();
    if (billingCycle !== undefined) existing.billingCycle = billingCycle;
    if (dueDay !== undefined) existing.dueDay = dueDay;
    if (status !== undefined) existing.status = status;
    if (notes !== undefined) existing.notes = String(notes).trim();
    if (metadata && typeof metadata === 'object') {
      existing.metadata = {
        ...(existing.metadata ?? {}),
        ...extractInternetMetadata(metadata as Record<string, unknown>),
      };
    }

    await existing.save();
    res.status(200).json({ data: existing });
  } catch (error: unknown) {
    console.error('Failed to update internet account:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to update internet account.' });
  }
});

export default router;
