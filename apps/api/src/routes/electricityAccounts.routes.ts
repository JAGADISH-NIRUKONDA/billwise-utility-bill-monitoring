import { Router, type Request, type Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { UtilityAccount } from '../models/utilityAccount.model.js';

const router = Router();

type AuthRequest = Request & { user?: { id?: string } };

export interface ElectricityMetadata {
  tariffPlan?: string;
  ratePerKwh?: number;
  sanctionedLoadKw?: number;
  phaseType?: 'single-phase' | 'three-phase';
  connectionType?: 'residential' | 'commercial' | 'industrial';
  solarNetMetering?: boolean;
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

function extractElectricityMetadata(input: Record<string, unknown> = {}): ElectricityMetadata {
  const meta: ElectricityMetadata = {};
  if (typeof input.tariffPlan === 'string') meta.tariffPlan = input.tariffPlan.trim();
  if (typeof input.ratePerKwh === 'number' && input.ratePerKwh >= 0) meta.ratePerKwh = input.ratePerKwh;
  if (typeof input.sanctionedLoadKw === 'number' && input.sanctionedLoadKw > 0) {
    meta.sanctionedLoadKw = input.sanctionedLoadKw;
  }
  if (input.phaseType === 'single-phase' || input.phaseType === 'three-phase') {
    meta.phaseType = input.phaseType;
  }
  if (
    input.connectionType === 'residential' ||
    input.connectionType === 'commercial' ||
    input.connectionType === 'industrial'
  ) {
    meta.connectionType = input.connectionType;
  }
  if (typeof input.solarNetMetering === 'boolean') {
    meta.solarNetMetering = input.solarNetMetering;
  }
  return meta;
}

/** GET /api/utility-accounts/electricity */
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const userId = getUserId(req);
    if (!userId || !isValidObjectId(userId)) {
      res.status(400).json({ error: 'A valid userId query parameter is required.' });
      return;
    }

    const accounts = await UtilityAccount.find({
      userId,
      utilityType: 'electricity',
    })
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({ data: accounts, count: accounts.length });
  } catch (error: unknown) {
    console.error('Failed to list electricity accounts:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to list electricity accounts.' });
  }
});

/** POST /api/utility-accounts/electricity */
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
      utilityType: 'electricity',
      provider: String(provider).trim(),
      accountNumber: String(accountNumber).trim(),
      meterNumber,
      serviceAddress,
      billingCycle,
      dueDay,
      currency,
      notes,
      metadata: extractElectricityMetadata((metadata ?? {}) as Record<string, unknown>),
    });

    res.status(201).json({ data: account });
  } catch (error: unknown) {
    const err = error as { code?: number; message?: string };
    if (err?.code === 11000) {
      res.status(409).json({ error: 'An electricity account with this account number already exists.' });
      return;
    }
    console.error('Failed to create electricity account:', err?.message ?? error);
    res.status(500).json({ error: 'Failed to create electricity account.' });
  }
});

/** PATCH /api/utility-accounts/electricity/:id */
router.patch('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      res.status(400).json({ error: 'Invalid electricity account ID.' });
      return;
    }

    const existing = await UtilityAccount.findOne({ _id: id, utilityType: 'electricity' });
    if (!existing) {
      res.status(404).json({ error: 'Electricity account not found.' });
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
        ...extractElectricityMetadata(metadata as Record<string, unknown>),
      };
    }

    await existing.save();
    res.status(200).json({ data: existing });
  } catch (error: unknown) {
    console.error('Failed to update electricity account:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Failed to update electricity account.' });
  }
});

export default router;
