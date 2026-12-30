import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validateRequest.js';
import { type NotificationCategory, type NotificationPriority } from '../models/notification.model.js';
import {
  bulkNotificationAction, createGoalNotification, createNotification, deleteNotification,
  getUnreadNotificationCount, listNotifications, markAllNotificationsRead,
  setNotificationArchiveStatus, setNotificationReadStatus, syncUserNotifications,
} from '../services/notification.service.js';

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
    const allowed = ['tab', 'category', 'priority', 'startDate', 'endDate', 'search', 'page', 'limit'];
    for (const [key, value] of Object.entries(req.query)) {
      if (!allowed.includes(key) || typeof value !== 'string') {
        throw new AppError('Unknown or repeated query parameter.', 400);
      }
    }
    const result = await listNotifications(userId, req.query as Record<string, string | undefined>);
    res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
});

router.get('/unread-count', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const unreadCount = await getUnreadNotificationCount(userId);
    res.json({ success: true, data: { unreadCount } });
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
    category: { type: 'string', required: true },
    priority: { type: 'string' },
    dedupeKey: { type: 'string' },
  }),
  async (req, res, next) => {
    try {
      const { userId } = res.locals;
      const { title, message, category, priority = 'MEDIUM', dedupeKey } = req.body as {
        title: string;
        message: string;
        category: NotificationCategory;
        priority?: NotificationPriority;
        dedupeKey?: string;
      };
      const result = await createNotification({
        userId,
        title,
        message,
        category,
        priority,
        dedupeKey,
        sourceType: 'manual',
      });
      res.status(201).json({ success: true, data: result.notification });
    } catch (error) {
      next(error);
    }
  },
);

router.post('/goal',
  (req: AuthRequest, res, next) => {
    try {
      res.locals.userId = authenticatedUser(req);
      next();
    } catch (error) {
      next(error);
    }
  },
  validateBody({
    utility: { type: 'string', required: true },
    current: { type: 'number', required: true },
    goal: { type: 'number', required: true },
    unit: { type: 'string', required: true },
    month: { type: 'string' },
  }),
  async (req, res, next) => {
    try {
      const { userId } = res.locals;
      const result = await createGoalNotification({ userId, ...req.body });
      res.status(result.created ? 201 : 200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  },
);

router.post('/sync', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const result = await syncUserNotifications(userId);
    const unreadCount = await getUnreadNotificationCount(userId);
    res.json({ success: true, data: { ...result, unreadCount } });
  } catch (error) {
    next(error);
  }
});

router.patch('/read-all', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const result = await markAllNotificationsRead(userId);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

router.post('/bulk', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const { ids, action } = (req.body ?? {}) as { ids?: unknown; action?: unknown };
    const result = await bulkNotificationAction(userId, ids, action);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/read',
  (req: AuthRequest, res, next) => {
    try {
      res.locals.userId = authenticatedUser(req);
      next();
    } catch (error) {
      next(error);
    }
  },
  validateBody({ isRead: { type: 'boolean', required: true } }),
  async (req, res, next) => {
    try {
      const { userId } = res.locals;
      const { isRead } = req.body as { isRead: boolean };
      const data = await setNotificationReadStatus(String(req.params.id ?? ''), userId, isRead);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

router.patch('/:id/archive',
  (req: AuthRequest, res, next) => {
    try {
      res.locals.userId = authenticatedUser(req);
      next();
    } catch (error) {
      next(error);
    }
  },
  validateBody({ isArchived: { type: 'boolean', required: true } }),
  async (req, res, next) => {
    try {
      const { userId } = res.locals;
      const { isArchived } = req.body as { isArchived: boolean };
      const data = await setNotificationArchiveStatus(String(req.params.id ?? ''), userId, isArchived);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

router.delete('/:id', async (req: AuthRequest, res, next) => {
  try {
    const userId = authenticatedUser(req);
    const data = await deleteNotification(String(req.params.id ?? ''), userId);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
