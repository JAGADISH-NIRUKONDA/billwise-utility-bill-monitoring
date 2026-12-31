import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validateRequest.js';
import {
  cancelReminder, createReminder, deleteReminder, executeDueReminders,
  getReminderExecutionHistory, listReminders, pauseReminder, resumeReminder,
  scheduleUpcomingBillReminders, snoozeReminder, updateReminder,
} from '../services/reminder.service.js';

const router = Router();
type AuthRequest = Request & { user?: { id?: string } };

function authenticatedUser(req: AuthRequest): string {
  const userId = req.user?.id;
  if (typeof userId !== 'string' || !mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  return userId;
}

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const allowed = ['status', 'frequency', 'type', 'search', 'sortBy', 'sortOrder', 'page', 'limit'];
    for (const [key, value] of Object.entries(req.query)) {
      if (!allowed.includes(key) || typeof value !== 'string') {
        throw new AppError('Unknown or repeated query parameter.', 400);
      }
    }
    const result = await listReminders(userId, req.query as Record<string, string | undefined>);
    res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
});

router.get('/history', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await getReminderExecutionHistory(userId);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/',
  (req: AuthRequest, res, next) => {
    try {
      res.locals.userId = authenticatedUser(req);
      next();
    } catch (error) {
      next(error);
    }
  },
  validateBody({
    title: { type: 'string', required: true },
    message: { type: 'string', required: true },
    frequency: { type: 'string', required: true },
    scheduledAt: { type: 'string', required: true },
    type: { type: 'string' },
    priority: { type: 'string' },
    timeZone: { type: 'string' },
    billId: { type: 'string' },
  }),
  async (req, res, next) => {
    try {
      const { userId } = res.locals;
      const reminder = await createReminder(userId, req.body);
      res.status(201).json({ success: true, data: reminder });
    } catch (error) {
      next(error);
    }
  },
);

router.post('/run-due', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const [dueOutcome, billOutcome] = await Promise.all([
      executeDueReminders({ userId }),
      scheduleUpcomingBillReminders(userId),
    ]);
    res.json({ success: true, data: { ...dueOutcome, billReminders: billOutcome } });
  } catch (error) {
    next(error);
  }
});

router.post('/bills/sync', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const leadDays = req.body?.daysBeforeDue as number[] | undefined;
    const result = await scheduleUpcomingBillReminders(userId, leadDays);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

router.get('/:id/history', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await getReminderExecutionHistory(userId, String(req.params.id ?? ''));
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await updateReminder(String(req.params.id ?? ''), userId, req.body ?? {});
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/snooze', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await snoozeReminder(String(req.params.id ?? ''), userId, req.body ?? {});
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/pause', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await pauseReminder(String(req.params.id ?? ''), userId);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/resume', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await resumeReminder(String(req.params.id ?? ''), userId);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/cancel', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await cancelReminder(String(req.params.id ?? ''), userId);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await deleteReminder(String(req.params.id ?? ''), userId);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
