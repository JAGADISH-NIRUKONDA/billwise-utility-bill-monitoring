import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import {
  getUnifiedAnalyticsOverview, runIntegratedAlertWorkflow, validateGoalsInput,
} from '../services/analytics-integration.service.js';

const router = Router();
type AuthRequest = Request & { user?: { id?: string } };

function authenticatedUser(req: AuthRequest): string {
  const userId = req.user?.id;
  if (typeof userId !== 'string' || !mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  return userId;
}

function parseGoalsQuery(raw: unknown): Record<string, number> | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new AppError('Invalid goals query parameter.', 400);
  try {
    return validateGoalsInput(JSON.parse(raw));
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('Goals query parameter must be valid JSON.', 400);
  }
}

router.get('/overview', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const goals = parseGoalsQuery(req.query.goals);
    const data = await getUnifiedAnalyticsOverview(userId, { goals });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get('/reports', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const period = String(req.query.period ?? 'monthly').toLowerCase();
    if (period !== 'weekly' && period !== 'monthly') {
      throw new AppError('Report period must be weekly or monthly.', 400);
    }
    const overview = await getUnifiedAnalyticsOverview(userId);
    res.json({
      success: true,
      data: {
        period,
        generatedAt: overview.generatedAt,
        summary: period === 'weekly' ? overview.weeklySummary : overview.monthlySummary,
        utilities: overview.utilities,
        savingsOpportunities: overview.savingsOpportunities,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/sync-alerts', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const goals = validateGoalsInput(req.body?.goals);
    const data = await runIntegratedAlertWorkflow(userId, { goals });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
