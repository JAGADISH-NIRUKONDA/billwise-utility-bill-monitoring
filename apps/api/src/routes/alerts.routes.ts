import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validateRequest.js';
import { ALERT_CATEGORIES, ALERT_PRIORITIES, Alert } from '../models/alert.model.js';
import { createAlert, isDuplicateAlert } from '../services/alert.service.js';
import { Bill } from '../models/bill.model.js';
import { Consumption } from '../models/consumption.js';

const router = Router();
type AuthRequest = Request & { user?: { id?: string } };

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const userId = req.user?.id;
    if (!mongoose.isObjectIdOrHexString(userId)) {
      throw new AppError('Authentication required.', 401);
    }
    const now = new Date();
    const filter = {
      userId,
      supersededAt: null,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    };
    const [data, unreadCount] = await Promise.all([
      Alert.find(filter).sort({ createdAt: -1, _id: -1 }).limit(20).lean(),
      Alert.countDocuments({ ...filter, isRead: false }),
    ]);
    res.json({ success: true, data, unreadCount });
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
      const { title, message, category, priority = 'MEDIUM', billId, consumptionId } = req.body;
      if (!ALERT_CATEGORIES.includes(category) || !ALERT_PRIORITIES.includes(priority)) {
        throw new AppError('Invalid alert category or priority.', 400);
      }
      if (category !== 'GENERAL' && res.locals.trustedAlertService !== true) {
        throw new AppError('Only trusted services can create system alerts.', 403);
      }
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

      const alert = await createAlert({ userId, title, message, category, priority, billId, consumptionId, expiresAt });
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
