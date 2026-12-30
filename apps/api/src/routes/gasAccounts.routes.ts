import { Router, type Request, type Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { UtilityAccount } from '../models/utilityAccount.model.js';

const router = Router();

type AuthRequest = Request & { user?: { id?: string } };

export interface GasMetadata {
  gasType?: 'natural-gas' | 'lpg' | 'piped-png';
  ratePerUnit?: number;
  unit?: 'therms' | 'm3' | 'ccf' | 'kg';
  cylinderCapacityKg?: number;
  safetyCheckDate?: string;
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

function extractGasMetadata(input: Record<string, unknown> = {}): GasMetadata {
  const meta: GasMetadata = {};
  if (input.gasType === 'natural-gas' || input.gasType === 'lpg' || input.gasType === 'piped-png') {
    meta.gasType = input.gasType;
  }
  if (typeof input.ratePerUnit === 'number' && input.ratePerUnit >= 0) meta.ratePerUnit = input.ratePerUnit;
  if (input.unit === 'therms' || input.unit === 'm3' || input.unit === 'ccf' || input.unit === 'kg') {
    meta.unit = input.unit;
  }
  if (typeof input.cylinderCapacityKg === 'number' && input.cylinderCapacityKg > 0) {
    meta.cylinderCapacityKg = input.cylinderCapacityKg;
  }
  if (typeof input.safetyCheckDate === 'string' && input.safetyCheckDate.trim()) {
    meta.safetyCheckDate = input.safetyCheckDate.trim();
  }
  return meta;
}

/** GET /api/utility-accounts/gas */
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId query parameter is required.' });
      return;
    }

    const accounts = await UtilityAccount.find({
      userId,
      utilityType: 'gas',
    })
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({ data: accounts, count: accounts.length });
  } catch (error: unknown) {
    console.error('Failed to list gas accounts:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to list gas accounts.' });
  }
});

/** POST /api/utility-accounts/gas */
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
      utilityType: 'gas',
      provider: String(provider).trim(),
      accountNumber: String(accountNumber).trim(),
      meterNumber,
      serviceAddress,
      billingCycle,
      dueDay,
      currency,
      notes,
      metadata: extractGasMetadata((metadata ?? {}) as Record<string, unknown>),
    });

    res.status(201).json({ data: account });
  } catch (error: unknown) {
    const err = error as { code?: number; message?: string };
    if (err?.code === 11000) {
      res.status(409).json({ error: 'A gas account with this account number already exists.' });
      return;
    }
    console.error('Failed to create gas account:', err?.message ?? error);
    res.status(500).json({ error: 'Failed to create gas account.' });
  }
});

/** PATCH /api/utility-accounts/gas/:id */
router.patch('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid gas account ID.' });
      return;
    }

    const existing = await UtilityAccount.findOne({ _id: id, utilityType: 'gas' });
    if (!existing) {
      res.status(404).json({ error: 'Gas account not found.' });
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
        ...extractGasMetadata(metadata as Record<string, unknown>),
      };
    }

    await existing.save();
    res.status(200).json({ data: existing });
  } catch (error: unknown) {
    console.error('Failed to update gas account:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to update gas account.' });
  }
});

export default router;
