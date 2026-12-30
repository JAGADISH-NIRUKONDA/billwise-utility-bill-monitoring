import mongoose, { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Alert } from '../models/alert.model.js';
import { Bill } from '../models/bill.model.js';
import {
  NOTIFICATION_CATEGORIES, NOTIFICATION_PRIORITIES,
  type NotificationCategory, type NotificationPriority,
} from '../models/notification.model.js';
import {
  notificationRepository, type CreateNotificationRecordInput,
} from '../repositories/notification.repository.js';
import { calculateAutomaticPriority, isValidAlertPriority } from './alert-priority.service.js';
import { billCalendar } from './upcoming-bill-reminder.service.js';

export type NotificationTab = 'all' | 'unread' | 'read' | 'archived';
export type NotificationBulkAction = 'read' | 'unread' | 'archive' | 'unarchive' | 'delete';

export function isDuplicateNotification(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 11000;
}

function parseUtcDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value) {
    throw new AppError('Provide dates in YYYY-MM-DD format.', 400);
  }
  return new Date(value + 'T00:00:00.000Z');
}

function toObjectId(id: string, label = 'notification ID') {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(`Invalid ${label}.`, 400);
  }
  return new Types.ObjectId(id);
}

export async function createNotification(
  input: Omit<CreateNotificationRecordInput, 'userId'> & { userId: string },
  { ignoreDuplicate = false } = {},
) {
  const title = input.title?.trim();
  const message = input.message?.trim();
  if (!title || !message) {
    throw new AppError('Notification title and message are required.', 400);
  }
  if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(input.category)) {
    throw new AppError('Invalid notification category.', 400);
  }
  if (!(NOTIFICATION_PRIORITIES as readonly string[]).includes(input.priority)) {
    throw new AppError('Invalid notification priority.', 400);
  }

  try {
    const created = await notificationRepository.create({
      ...input,
      userId: toObjectId(input.userId, 'user ID'),
      title,
      message,
    });
    return { created: true, notification: created };
  } catch (error) {
    if (isDuplicateNotification(error)) {
      if (ignoreDuplicate) return { created: false, notification: null };
      throw new AppError('A duplicate notification already exists.', 409);
    }
    if (error instanceof mongoose.Error.ValidationError) {
      throw new AppError('Invalid notification payload.', 400);
    }
    throw error;
  }
}

export async function createGoalNotification(input: {
  userId: string;
  utility: string;
  current: number;
  goal: number;
  unit: string;
  month?: string;
}) {
  if (!Number.isFinite(input.current) || !Number.isFinite(input.goal) || input.goal <= 0) {
    throw new AppError('Goal must be a positive number.', 400);
  }
  const ratio = input.current / input.goal;
  if (ratio < 0.8) {
    return { created: false, notification: null };
  }
  const exceeded = input.current > input.goal;
  const pct = Number((ratio * 100).toFixed(1));
  const monthKey = input.month || new Date().toISOString().slice(0, 7);
  const milestone = exceeded ? 'exceeded' : 'near';
  const priority = calculateAutomaticPriority({ category: 'HIGH_CONSUMPTION', usageRatio: ratio });

  return createNotification(
    {
      userId: input.userId,
      category: 'GOAL_ALERT',
      priority,
      title: exceeded
        ? `${input.utility} monthly goal exceeded`
        : `${input.utility} approaching monthly goal`,
      message: `Current ${input.utility.toLowerCase()} usage is ${input.current} ${input.unit} (${pct}% of ${input.goal} ${input.unit} goal).`,
      dedupeKey: `goal:${monthKey}:${input.utility.toLowerCase()}:${milestone}`,
      sourceType: 'goal',
      metadata: { utility: input.utility, current: input.current, goal: input.goal, unit: input.unit },
    },
    { ignoreDuplicate: true },
  );
}

export async function syncUserNotifications(userId: string, now = new Date()) {
  const ownerId = toObjectId(userId, 'user ID');
  const calendarDay = billCalendar();
  const today = calendarDay(now);
  const dayMs = 86400000;

  let created = 0;
  let skipped = 0;

  const [bills, alerts] = await Promise.all([
    Bill.find({ userId: ownerId, paidDate: null, status: { $in: ['unpaid', 'overdue'] } })
      .select('title billNumber utilityType amount currency dueDate status')
      .lean(),
    Alert.find({
      userId: ownerId,
      supersededAt: null,
      category: { $in: ['USAGE_ANOMALY', 'HIGH_CONSUMPTION'] },
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    })
      .select('title message category priority consumptionId createdAt')
      .lean(),
  ]);

  for (const bill of bills) {
    const due = calendarDay(bill.dueDate);
    const deltaDays = Math.round((due - today) / dayMs);
    const dueIso = new Date(due).toISOString().slice(0, 10);
    const name = bill.title || bill.billNumber || `${bill.utilityType} bill`;

    if (deltaDays < 0) {
      const daysOverdue = Math.abs(deltaDays);
      const priority = calculateAutomaticPriority({ category: 'OVERDUE_BILL', daysOverdue });
      const res = await createNotification(
        {
          userId,
          category: 'OVERDUE_ALERT',
          priority,
          title: `Overdue bill: ${name}`,
          message: `${name} (${bill.currency} ${bill.amount}) was due on ${dueIso} (${daysOverdue} ${daysOverdue === 1 ? 'day' : 'days'} overdue).`,
          dedupeKey: `bill-overdue:${bill._id}:${priority}`,
          sourceType: 'bill',
          sourceId: String(bill._id),
        },
        { ignoreDuplicate: true },
      );
      if (res.created) created++; else skipped++;
    } else if (deltaDays <= 7) {
      const priority = calculateAutomaticPriority({ category: 'UPCOMING_BILL', daysUntilDue: deltaDays });
      const res = await createNotification(
        {
          userId,
          category: 'BILL_REMINDER',
          priority,
          title: `Upcoming bill: ${name}`,
          message: `${name} (${bill.currency} ${bill.amount}) is due on ${dueIso}${deltaDays === 0 ? ' today' : ` in ${deltaDays} ${deltaDays === 1 ? 'day' : 'days'}`}.`,
          dedupeKey: `bill-upcoming:${bill._id}:${dueIso}:${deltaDays}`,
          sourceType: 'bill',
          sourceId: String(bill._id),
        },
        { ignoreDuplicate: true },
      );
      if (res.created) created++; else skipped++;
    }
  }

  for (const alert of alerts) {
    const category: NotificationCategory =
      alert.category === 'HIGH_CONSUMPTION' ? 'GOAL_ALERT' : 'CONSUMPTION_ANOMALY';
    const res = await createNotification(
      {
        userId,
        category,
        priority: alert.priority,
        title: alert.title,
        message: alert.message,
        dedupeKey: `alert:${alert._id}`,
        sourceType: 'alert',
        sourceId: String(alert._id),
      },
      { ignoreDuplicate: true },
    );
    if (res.created) created++; else skipped++;
  }

  return { created, skipped };
}

export async function listNotifications(
  userId: string,
  query: {
    tab?: string;
    category?: string;
    priority?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
    page?: string;
    limit?: string;
  },
) {
  const ownerId = toObjectId(userId, 'user ID');
  const {
    tab = 'all',
    category,
    priority,
    startDate,
    endDate,
    search,
    page = '1',
    limit = '10',
  } = query;

  if (!['all', 'unread', 'read', 'archived'].includes(tab)) {
    throw new AppError('Tab must be all, unread, read or archived.', 400);
  }
  if (category !== undefined && !(NOTIFICATION_CATEGORIES as readonly string[]).includes(category)) {
    throw new AppError('Invalid notification category.', 400);
  }
  if (priority !== undefined && !isValidAlertPriority(priority)) {
    throw new AppError('Choose LOW, MEDIUM, HIGH or CRITICAL priority.', 400);
  }
  if (!/^[1-9]\d*$/.test(page) || !/^[1-9]\d*$/.test(limit) || Number(limit) > 50) {
    throw new AppError('Use a positive page and limit from 1 to 50.', 400);
  }

  const start = startDate ? parseUtcDate(startDate) : undefined;
  const end = endDate ? parseUtcDate(endDate) : undefined;
  if (start && end && start > end) {
    throw new AppError('Start date must not exceed end date.', 400);
  }
  if (end) end.setUTCHours(23, 59, 59, 999);

  const term = search?.trim();
  if (term && term.length > 200) {
    throw new AppError('Search query must be 200 characters or fewer.', 400);
  }

  const filter: Record<string, unknown> = {
    userId: ownerId,
    isArchived: tab === 'archived',
  };
  if (tab === 'unread') filter.isRead = false;
  if (tab === 'read') filter.isRead = true;
  if (category) filter.category = category;
  if (priority) filter.priority = priority;
  if (start || end) {
    filter.createdAt = {
      ...(start && { $gte: start }),
      ...(end && { $lte: end }),
    };
  }
  if (term) {
    const regex = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ title: regex }, { message: regex }];
  }

  const pageNum = Number(page);
  const limitNum = Number(limit);
  const skip = (pageNum - 1) * limitNum;

  const [data, total, unreadCount] = await Promise.all([
    notificationRepository.findByFilter(filter, { skip, limit: limitNum }),
    notificationRepository.countByFilter(filter),
    notificationRepository.countUnread(ownerId),
  ]);

  return {
    data,
    unreadCount,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum),
    },
  };
}

export async function getUnreadNotificationCount(userId: string) {
  const ownerId = toObjectId(userId, 'user ID');
  return notificationRepository.countUnread(ownerId);
}

export async function setNotificationReadStatus(id: string, userId: string, isRead: boolean) {
  const ownerId = toObjectId(userId, 'user ID');
  const notificationId = toObjectId(id);
  const update = isRead
    ? { $set: { isRead: true, readAt: new Date() } }
    : { $set: { isRead: false }, $unset: { readAt: 1 } };
  const updated = await notificationRepository.updateOwned(notificationId, ownerId, update);
  if (!updated) throw new AppError('Notification not found.', 404);
  return updated;
}

export async function markAllNotificationsRead(userId: string) {
  const ownerId = toObjectId(userId, 'user ID');
  const result = await notificationRepository.markAllRead(ownerId);
  return { modifiedCount: result.modifiedCount };
}

export async function setNotificationArchiveStatus(id: string, userId: string, isArchived: boolean) {
  const ownerId = toObjectId(userId, 'user ID');
  const notificationId = toObjectId(id);
  const update = isArchived
    ? { $set: { isArchived: true, archivedAt: new Date() } }
    : { $set: { isArchived: false }, $unset: { archivedAt: 1 } };
  const updated = await notificationRepository.updateOwned(notificationId, ownerId, update);
  if (!updated) throw new AppError('Notification not found.', 404);
  return updated;
}

export async function deleteNotification(id: string, userId: string) {
  const ownerId = toObjectId(userId, 'user ID');
  const notificationId = toObjectId(id);
  const deleted = await notificationRepository.deleteOwned(notificationId, ownerId);
  if (!deleted) throw new AppError('Notification not found.', 404);
  return { id: String(deleted._id) };
}

export async function bulkNotificationAction(
  userId: string,
  ids: unknown,
  action: unknown,
) {
  const ownerId = toObjectId(userId, 'user ID');
  if (!Array.isArray(ids) || !ids.length || ids.length > 100) {
    throw new AppError('Provide between 1 and 100 notification IDs.', 400);
  }
  if (!['read', 'unread', 'archive', 'unarchive', 'delete'].includes(String(action))) {
    throw new AppError('Action must be read, unread, archive, unarchive or delete.', 400);
  }
  const objectIds = ids.map(id => {
    if (typeof id !== 'string') throw new AppError('Invalid notification ID.', 400);
    return toObjectId(id);
  });

  const now = new Date();
  if (action === 'delete') {
    const res = await notificationRepository.bulkDeleteOwned(objectIds, ownerId);
    return { affectedCount: res.deletedCount ?? 0 };
  }
  const updateMap: Record<Exclude<NotificationBulkAction, 'delete'>, Record<string, unknown>> = {
    read: { $set: { isRead: true, readAt: now } },
    unread: { $set: { isRead: false }, $unset: { readAt: 1 } },
    archive: { $set: { isArchived: true, archivedAt: now } },
    unarchive: { $set: { isArchived: false }, $unset: { archivedAt: 1 } },
  };
  const res = await notificationRepository.bulkUpdateOwned(
    objectIds,
    ownerId,
    updateMap[action as Exclude<NotificationBulkAction, 'delete'>],
  );
  return { affectedCount: res.modifiedCount ?? 0 };
}
