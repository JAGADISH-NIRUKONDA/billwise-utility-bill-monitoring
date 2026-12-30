import { Router, type Request, type Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { UtilityAccount } from '../models/utilityAccount.model.js';

const router = Router();

type AuthRequest = Request & { user?: { id?: string } };

export interface WaterMetadata {
  supplyType?: 'municipal' | 'borewell' | 'tanker' | 'mixed';
  ratePerUnit?: number;
  unit?: 'liters' | 'gallons' | 'm3';
  pipeSizeMm?: number;
  sewerageIncluded?: boolean;
  connectionType?: 'residential' | 'commercial';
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

function extractWaterMetadata(input: Record<string, unknown> = {}): WaterMetadata {
  const meta: WaterMetadata = {};
  if (
    input.supplyType === 'municipal' ||
    input.supplyType === 'borewell' ||
    input.supplyType === 'tanker' ||
    input.supplyType === 'mixed'
  ) {
    meta.supplyType = input.supplyType;
  }
  if (typeof input.ratePerUnit === 'number' && input.ratePerUnit >= 0) meta.ratePerUnit = input.ratePerUnit;
  if (input.unit === 'liters' || input.unit === 'gallons' || input.unit === 'm3') meta.unit = input.unit;
  if (typeof input.pipeSizeMm === 'number' && input.pipeSizeMm > 0) meta.pipeSizeMm = input.pipeSizeMm;
  if (typeof input.sewerageIncluded === 'boolean') meta.sewerageIncluded = input.sewerageIncluded;
  if (input.connectionType === 'residential' || input.connectionType === 'commercial') {
    meta.connectionType = input.connectionType;
  }
  return meta;
}

/** GET /api/utility-accounts/water */
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId query parameter is required.' });
      return;
    }

    const accounts = await UtilityAccount.find({
      userId,
      utilityType: 'water',
    })
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({ data: accounts, count: accounts.length });
  } catch (error: unknown) {
    console.error('Failed to list water accounts:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to list water accounts.' });
  }
});

/** POST /api/utility-accounts/water */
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
      utilityType: 'water',
      provider: String(provider).trim(),
      accountNumber: String(accountNumber).trim(),
      meterNumber,
      serviceAddress,
      billingCycle,
      dueDay,
      currency,
      notes,
      metadata: extractWaterMetadata((metadata ?? {}) as Record<string, unknown>),
    });

    res.status(201).json({ data: account });
  } catch (error: unknown) {
    const err = error as { code?: number; message?: string };
    if (err?.code === 11000) {
      res.status(409).json({ error: 'A water account with this account number already exists.' });
      return;
    }
    console.error('Failed to create water account:', err?.message ?? error);
    res.status(500).json({ error: 'Failed to create water account.' });
  }
});

/** PATCH /api/utility-accounts/water/:id */
router.patch('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid water account ID.' });
      return;
    }

    const existing = await UtilityAccount.findOne({ _id: id, utilityType: 'water' });
    if (!existing) {
      res.status(404).json({ error: 'Water account not found.' });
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
        ...extractWaterMetadata(metadata as Record<string, unknown>),
      };
    }

    await existing.save();
    res.status(200).json({ data: existing });
  } catch (error: unknown) {
    console.error('Failed to update water account:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to update water account.' });
  }
});

export default router;
