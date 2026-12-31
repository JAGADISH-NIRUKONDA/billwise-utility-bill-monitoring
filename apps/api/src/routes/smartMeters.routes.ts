import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import {
  archiveMeter,
  buildMeterReadingsCsv,
  completeMeterMaintenance,
  getMeterDetails,
  getMeterSummaryAnalytics,
  listMeterReadings,
  listMeters,
  registerMeter,
  scheduleMeterMaintenance,
  submitMeterReading,
  updateMeter,
} from '../services/smart-meter.service.js';

const router = Router();
type AuthRequest = Request & { user?: { id?: string } };

function authenticatedUser(req: AuthRequest): string {
  const userId = req.user?.id;
  if (typeof userId !== 'string' || !mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  return userId;
}

function qStr(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

router.get('/summary', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await getMeterSummaryAnalytics(userId, {
      utility: qStr(req.query.utility),
      meterId: qStr(req.query.meterId),
      startDate: qStr(req.query.startDate),
      endDate: qStr(req.query.endDate),
    });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get('/readings/export', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const result = await listMeterReadings(userId, {
      meterId: qStr(req.query.meterId),
      utility: qStr(req.query.utility),
      startDate: qStr(req.query.startDate),
      endDate: qStr(req.query.endDate),
      page: '1',
      limit: '200',
    });
    const csv = buildMeterReadingsCsv(result.data);
    const dateTag = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="billwise-meter-readings-${dateTag}.csv"`);
    res.send(csv);
  } catch (error) {
    next(error);
  }
});

router.get('/readings', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const result = await listMeterReadings(userId, {
      meterId: qStr(req.query.meterId),
      utility: qStr(req.query.utility),
      startDate: qStr(req.query.startDate),
      endDate: qStr(req.query.endDate),
      page: qStr(req.query.page),
      limit: qStr(req.query.limit),
    });
    res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
});

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const result = await listMeters(userId, {
      search: qStr(req.query.search),
      utility: qStr(req.query.utility),
      status: qStr(req.query.status),
      includeArchived: qStr(req.query.includeArchived),
      sortBy: qStr(req.query.sortBy),
      sortOrder: qStr(req.query.sortOrder),
      page: qStr(req.query.page),
      limit: qStr(req.query.limit),
    });
    res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await registerMeter(userId, (req.body ?? {}) as Record<string, unknown>);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get('/:id', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await getMeterDetails(userId, String(req.params.id ?? ''));
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await updateMeter(userId, String(req.params.id ?? ''), (req.body ?? {}) as Record<string, unknown>);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/archive', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await archiveMeter(userId, String(req.params.id ?? ''));
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/readings', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await submitMeterReading(
      userId,
      String(req.params.id ?? ''),
      (req.body ?? {}) as Record<string, unknown>,
    );
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/maintenance', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await scheduleMeterMaintenance(
      userId,
      String(req.params.id ?? ''),
      (req.body ?? {}) as Record<string, unknown>,
    );
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/maintenance/:logId/complete', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const restoreActive = req.body?.restoreActive !== false;
    const data = await completeMeterMaintenance(
      userId,
      String(req.params.id ?? ''),
      String(req.params.logId ?? ''),
      restoreActive,
    );
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
