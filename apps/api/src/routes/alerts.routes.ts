import { Router, type Request } from 'express';
import mongoose, { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validateRequest.js';
import { ALERT_CATEGORIES, ALERT_PRIORITIES, Alert, type AlertCategory, type AlertPriority } from '../models/alert.model.js';
import { createAlert, isDuplicateAlert } from '../services/alert.service.js';
import {
  calculateAutomaticPriority, isValidAlertPriority, runAlertEscalations,
  sortAlertsByPriority, summarizeAlertPriorities, updateAlertPriority,
} from '../services/alert-priority.service.js';
import { Bill } from '../models/bill.model.js';
import { Consumption } from '../models/consumption.js';

const router = Router();
type AuthRequest = Request & { user?: { id?: string } };

function authenticatedUser(req: AuthRequest): string {
  const userId = req.user?.id;
  if (typeof userId !== 'string' || !mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  return userId;
}

function activeAlertFilter(userId: string, now = new Date()) {
  return {
    userId: new Types.ObjectId(userId),
    supersededAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  };
}

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const { priority, category, sortBy = 'createdAt', sortOrder = 'desc', limit = '50' } =
      req.query as Record<string, string | undefined>;

    if (priority !== undefined && !isValidAlertPriority(priority)) {
      throw new AppError('Choose LOW, MEDIUM, HIGH or CRITICAL priority.', 400);
    }
    if (category !== undefined && !(ALERT_CATEGORIES as readonly string[]).includes(category)) {
      throw new AppError('Invalid alert category.', 400);
    }
    if (sortBy !== 'createdAt' && sortBy !== 'priority') {
      throw new AppError('sortBy must be createdAt or priority.', 400);
    }
    if (sortOrder !== 'asc' && sortOrder !== 'desc') {
      throw new AppError('sortOrder must be asc or desc.', 400);
    }
    const parsedLimit = Number(limit);
    if (!/^[1-9]\d*$/.test(limit) || parsedLimit > 100) {
      throw new AppError('limit must be an integer from 1 to 100.', 400);
    }

    const baseFilter = activeAlertFilter(userId);
    const [allActive, unreadCount] = await Promise.all([
      Alert.find(baseFilter).sort({ createdAt: -1, _id: -1 }).lean(),
      Alert.countDocuments({ ...baseFilter, isRead: false }),
    ]);

    const summary = { ...summarizeAlertPriorities(allActive), unread: unreadCount };
    let filtered = allActive.filter(alert =>
      (!priority || alert.priority === priority) &&
      (!category || alert.category === category),
    );

    if (sortBy === 'priority') {
      filtered = sortAlertsByPriority(filtered, sortOrder);
    } else if (sortOrder === 'asc') {
      filtered = [...filtered].sort((a, b) =>
        new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime());
    }

    res.json({ success: true, data: filtered.slice(0, parsedLimit), unreadCount, summary });
  } catch (error) {
    next(error);
  }
});

router.get('/summary', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const baseFilter = activeAlertFilter(userId);
    const [allActive, unreadCount] = await Promise.all([
      Alert.find(baseFilter).select('priority isRead').lean(),
      Alert.countDocuments({ ...baseFilter, isRead: false }),
    ]);
    const summary = { ...summarizeAlertPriorities(allActive), unread: unreadCount };
    res.json({ success: true, data: summary });
  } catch (error) {
    next(error);
  }
});

router.get('/history', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const alerts = await Alert.find(activeAlertFilter(userId))
      .select('title category priority priorityHistory createdAt')
      .lean();
    const events = alerts.flatMap(alert =>
      (alert.priorityHistory ?? []).map(entry => ({
        alertId: String(alert._id),
        title: alert.title,
        category: alert.category,
        fromPriority: entry.fromPriority ?? null,
        toPriority: entry.toPriority,
        reason: entry.reason,
        source: entry.source,
        changedAt: entry.changedAt,
      })),
    ).sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime());

    res.json({ success: true, data: events.slice(0, 50) });
  } catch (error) {
    next(error);
  }
});

router.get('/:id/history', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const id = String(req.params.id ?? '');
    if (!mongoose.isObjectIdOrHexString(id)) {
      throw new AppError('Invalid alert ID.', 400);
    }
    const alert = await Alert.findOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
      supersededAt: null,
    }).select('title priority priorityHistory').lean();
    if (!alert) {
      throw new AppError('Alert not found.', 404);
    }
    res.json({ success: true, data: alert.priorityHistory ?? [] });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/priority',
  (req: AuthRequest, res, next) => {
    try {
      res.locals.userId = authenticatedUser(req);
      next();
    } catch (error) {
      next(error);
    }
  },
  validateBody({
    priority: { type: 'string', required: true },
    reason: { type: 'string' },
  }),
  async (req, res, next) => {
    try {
      const { userId } = res.locals;
      const { priority, reason } = req.body as { priority: AlertPriority; reason?: string };
      const result = await updateAlertPriority({
        alertId: String(req.params.id ?? ''),
        userId,
        priority,
        reason,
        source: 'MANUAL',
      });
      res.json({ success: true, data: result.alert, changed: result.changed });
    } catch (error) {
      next(error);
    }
  },
);

router.post('/escalate', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const result = await runAlertEscalations(userId);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

function futureTimestamp(value: unknown) {
  if (value === undefined) return undefined;
  const timestamp = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
  const match = typeof value === 'string' && timestamp.exec(value);
  if (!match || !Number.isFinite(Date.parse(match[1])) ||
      new Date(match[1]).toISOString().slice(0, 10) !== match[1] || !(Date.parse(match[0]) > Date.now())) {
    throw new AppError('expiresAt must be a future ISO timestamp with a time zone.', 400);
  }
  return new Date(match[0]);
}

router.post('/',
  (req: AuthRequest, res, next) => {
    const userId = req.user?.id;
    if (!mongoose.isObjectIdOrHexString(userId)) return next(new AppError('Authentication required.', 401));
    res.locals.userId = userId;
    next();
  },
  validateBody({
    title: { type: 'string', required: true },
    message: { type: 'string', required: true },
    category: { type: 'string', required: true },
    priority: { type: 'string' },
  }),
  async (req, res, next) => {
    try {
      const { userId } = res.locals;
      const {
        title, message, category, priority, billId, consumptionId,
        daysOverdue, daysUntilDue, percentageDeviation, anomalySeverity, usageRatio,
      } = req.body as {
        title: string;
        message: string;
        category: AlertCategory;
        priority?: AlertPriority;
        billId?: string;
        consumptionId?: string;
        daysOverdue?: number;
        daysUntilDue?: number;
        percentageDeviation?: number;
        anomalySeverity?: string;
        usageRatio?: number;
      };
      if (!ALERT_CATEGORIES.includes(category) ||
          (priority !== undefined && !ALERT_PRIORITIES.includes(priority))) {
        throw new AppError('Invalid alert category or priority.', 400);
      }
      if (category !== 'GENERAL' && res.locals.trustedAlertService !== true) {
        throw new AppError('Only trusted services can create system alerts.', 403);
      }
      const resolvedPriority = priority ?? calculateAutomaticPriority({
        category, daysOverdue, daysUntilDue, percentageDeviation, anomalySeverity, usageRatio,
      });
      const expiresAt = futureTimestamp(req.body.expiresAt);
      for (const id of [billId, consumptionId]) {
        if (id !== undefined && !mongoose.isObjectIdOrHexString(id)) {
          throw new AppError('Invalid related record ID.', 400);
        }
      }
      if (billId && !await Bill.exists({ _id: billId, userId })) {
        throw new AppError('Bill not found.', 404);
      }
      if (consumptionId && !await Consumption.exists({ _id: consumptionId, user: userId })) {
        throw new AppError('Consumption record not found.', 404);
      }

      const alert = await createAlert({
        userId: new Types.ObjectId(userId),
        title,
        message,
        category,
        priority: resolvedPriority,
        billId: billId ? new Types.ObjectId(billId) : undefined,
        consumptionId: consumptionId ? new Types.ObjectId(consumptionId) : undefined,
        expiresAt,
      });
      res.status(201).json({ success: true, data: alert });
    } catch (error) {
      if (isDuplicateAlert(error)) {
        return next(new AppError('An identical active alert already exists.', 409));
      }
      if (error instanceof mongoose.Error.ValidationError) {
        return next(new AppError('Invalid alert.', 400));
      }
      next(error);
    }
  }
);

export default router;
