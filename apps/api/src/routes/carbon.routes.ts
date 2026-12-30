import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import {
  buildCarbonReportCsv,
  createCarbonGoal,
  deleteCarbonGoal,
  deleteEmissionFactor,
  getCarbonFootprintDashboard,
  listCarbonGoals,
  listEmissionFactors,
  syncCarbonGoalAlerts,
  updateCarbonGoal,
  upsertEmissionFactor,
} from '../services/carbon-footprint.service.js';

const router = Router();
type AuthRequest = Request & { user?: { id?: string } };

function authenticatedUser(req: AuthRequest): string {
  const userId = req.user?.id;
  if (typeof userId !== 'string' || !mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  return userId;
}

function queryString(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

router.get('/dashboard', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await getCarbonFootprintDashboard(userId, {
      interval: queryString(req.query.interval),
      utility: queryString(req.query.utility),
      startDate: queryString(req.query.startDate),
      endDate: queryString(req.query.endDate),
      region: queryString(req.query.region),
    });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get('/breakdown', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await getCarbonFootprintDashboard(userId, {
      interval: queryString(req.query.interval),
      utility: queryString(req.query.utility),
      startDate: queryString(req.query.startDate),
      endDate: queryString(req.query.endDate),
      region: queryString(req.query.region),
    });
    res.json({
      success: true,
      data: {
        startDate: data.startDate,
        endDate: data.endDate,
        summary: data.summary,
        utilityImpact: data.utilityImpact,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/export', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const format = (queryString(req.query.format) ?? 'csv').toLowerCase();
    if (format !== 'csv' && format !== 'json') {
      throw new AppError('Export format must be csv or json.', 400);
    }
    const dashboard = await getCarbonFootprintDashboard(userId, {
      interval: queryString(req.query.interval),
      utility: queryString(req.query.utility),
      startDate: queryString(req.query.startDate),
      endDate: queryString(req.query.endDate),
      region: queryString(req.query.region),
    });

    if (format === 'json') {
      res.setHeader('Content-Disposition', `attachment; filename="billwise-carbon-report-${dashboard.endDate}.json"`);
      res.json({ success: true, data: dashboard });
      return;
    }

    const csv = buildCarbonReportCsv(dashboard);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="billwise-carbon-report-${dashboard.endDate}.csv"`);
    res.send(csv);
  } catch (error) {
    next(error);
  }
});

router.get('/factors', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await listEmissionFactors(userId, {
      utility: queryString(req.query.utility),
      region: queryString(req.query.region),
    });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/factors', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await upsertEmissionFactor(userId, (req.body ?? {}) as Record<string, unknown>);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.delete('/factors/:id', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await deleteEmissionFactor(userId, String(req.params.id ?? ''));
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get('/goals', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await listCarbonGoals(userId);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/goals', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await createCarbonGoal(userId, (req.body ?? {}) as Record<string, unknown>);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.patch('/goals/:id', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await updateCarbonGoal(userId, String(req.params.id ?? ''), (req.body ?? {}) as Record<string, unknown>);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.delete('/goals/:id', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await deleteCarbonGoal(userId, String(req.params.id ?? ''));
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/alerts/sync', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const body = (req.body ?? {}) as { region?: unknown };
    const region = typeof body.region === 'string' && body.region.trim() ? body.region.trim() : undefined;
    const data = await syncCarbonGoalAlerts(userId, { region });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
