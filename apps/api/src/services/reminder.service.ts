import mongoose, { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { ALERT_PRIORITIES, type AlertPriority } from '../models/alert.model.js';
import { Bill } from '../models/bill.model.js';
import {
  REMINDER_FREQUENCIES, REMINDER_STATUSES, REMINDER_TYPES, Reminder,
  type ReminderFrequency, type ReminderStatus, type ReminderType,
} from '../models/reminder.model.js';
import { calculateAutomaticPriority, PRIORITY_RANK } from './alert-priority.service.js';
import { createNotification } from './notification.service.js';
import {
  buildExecutionKey, calculateNextRunAt, isValidTimeZone, validateLeadDays,
} from './reminder-schedule.util.js';
import { billCalendar } from './upcoming-bill-reminder.service.js';

function toObjectId(id: string, label = 'reminder ID') {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(`Invalid ${label}.`, 400);
  }
  return new Types.ObjectId(id);
}

function parseScheduledDate(value: unknown): Date {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError('Provide a valid scheduledAt ISO timestamp.', 400);
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new AppError('Provide a valid scheduledAt ISO timestamp.', 400);
  }
  return new Date(parsed);
}

export async function createReminder(
  userId: string,
  input: {
    title: string;
    message: string;
    type?: ReminderType;
    frequency: ReminderFrequency;
    interval?: number;
    daysBeforeDue?: number[];
    billId?: string;
    priority?: AlertPriority;
    timeZone?: string;
    scheduledAt: string;
    maxRetries?: number;
  },
) {
  const ownerId = toObjectId(userId, 'user ID');
  const title = input.title?.trim();
  const message = input.message?.trim();
  if (!title || !message) {
    throw new AppError('Reminder title and message are required.', 400);
  }
  const type = input.type ?? 'CUSTOM';
  if (!(REMINDER_TYPES as readonly string[]).includes(type)) {
    throw new AppError('Invalid reminder type.', 400);
  }
  if (!(REMINDER_FREQUENCIES as readonly string[]).includes(input.frequency)) {
    throw new AppError('Frequency must be ONCE, DAILY, WEEKLY or MONTHLY.', 400);
  }
  const interval = input.interval ?? 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) {
    throw new AppError('Recurrence interval must be an integer between 1 and 365.', 400);
  }
  const timeZone = input.timeZone?.trim() || 'UTC';
  if (!isValidTimeZone(timeZone)) {
    throw new AppError('Invalid IANA time zone.', 400);
  }
  const priority = input.priority ?? 'MEDIUM';
  if (!(ALERT_PRIORITIES as readonly string[]).includes(priority)) {
    throw new AppError('Invalid priority level.', 400);
  }
  const maxRetries = input.maxRetries ?? 3;
  if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 10) {
    throw new AppError('maxRetries must be an integer between 0 and 10.', 400);
  }

  const scheduledAt = parseScheduledDate(input.scheduledAt);
  const daysBeforeDue = type === 'BILL_DUE' ? validateLeadDays(input.daysBeforeDue) : [];

  let billObjectId: Types.ObjectId | undefined;
  if (input.billId !== undefined) {
    billObjectId = toObjectId(input.billId, 'bill ID');
    const billExists = await Bill.exists({ _id: billObjectId, userId: ownerId });
    if (!billExists) {
      throw new AppError('Bill not found.', 404);
    }
  }

  return Reminder.create({
    userId: ownerId,
    title,
    message,
    type,
    frequency: input.frequency,
    interval,
    daysBeforeDue,
    billId: billObjectId,
    priority,
    timeZone,
    scheduledAt,
    nextRunAt: scheduledAt,
    status: 'SCHEDULED',
    maxRetries,
  });
}

export async function listReminders(
  userId: string,
  query: {
    status?: string;
    frequency?: string;
    type?: string;
    search?: string;
    sortBy?: string;
    sortOrder?: string;
    page?: string;
    limit?: string;
  },
) {
  const ownerId = toObjectId(userId, 'user ID');
  const {
    status = 'ALL',
    frequency = 'ALL',
    type,
    search,
    sortBy = 'nextRunAt',
    sortOrder = 'asc',
    page = '1',
    limit = '20',
  } = query;

  if (status !== 'ALL' && !(REMINDER_STATUSES as readonly string[]).includes(status)) {
    throw new AppError('Invalid reminder status filter.', 400);
  }
  if (frequency !== 'ALL' && !(REMINDER_FREQUENCIES as readonly string[]).includes(frequency)) {
    throw new AppError('Invalid reminder frequency filter.', 400);
  }
  if (type !== undefined && !(REMINDER_TYPES as readonly string[]).includes(type)) {
    throw new AppError('Invalid reminder type filter.', 400);
  }
  if (!['nextRunAt', 'createdAt', 'priority'].includes(sortBy)) {
    throw new AppError('sortBy must be nextRunAt, createdAt or priority.', 400);
  }
  if (sortOrder !== 'asc' && sortOrder !== 'desc') {
    throw new AppError('sortOrder must be asc or desc.', 400);
  }
  if (!/^[1-9]\d*$/.test(page) || !/^[1-9]\d*$/.test(limit) || Number(limit) > 100) {
    throw new AppError('Use a positive page and limit from 1 to 100.', 400);
  }

  const allUserReminders = await Reminder.find({ userId: ownerId }).lean();
  const summary = {
    total: allUserReminders.length,
    upcoming: 0,
    completed: 0,
    paused: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const r of allUserReminders) {
    if (r.status === 'SCHEDULED') summary.upcoming++;
    else if (r.status === 'COMPLETED') summary.completed++;
    else if (r.status === 'PAUSED') summary.paused++;
    else if (r.status === 'FAILED') summary.failed++;
    else if (r.status === 'CANCELLED') summary.cancelled++;
  }

  const term = search?.trim().toLowerCase();
  let filtered = allUserReminders.filter(r =>
    (status === 'ALL' || r.status === status) &&
    (frequency === 'ALL' || r.frequency === frequency) &&
    (!type || r.type === type) &&
    (!term || r.title.toLowerCase().includes(term) || r.message.toLowerCase().includes(term)),
  );

  const dir = sortOrder === 'desc' ? -1 : 1;
  filtered = [...filtered].sort((a, b) => {
    if (sortBy === 'priority') {
      const diff = (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) * dir;
      if (diff !== 0) return diff;
    }
    if (sortBy === 'createdAt') {
      return (new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime()) * dir;
    }
    const aTime = a.nextRunAt ? new Date(a.nextRunAt).getTime() : Number.MAX_SAFE_INTEGER;
    const bTime = b.nextRunAt ? new Date(b.nextRunAt).getTime() : Number.MAX_SAFE_INTEGER;
    return (aTime - bTime) * dir;
  });

  const pageNum = Number(page);
  const limitNum = Number(limit);
  const skip = (pageNum - 1) * limitNum;

  return {
    data: filtered.slice(skip, skip + limitNum),
    summary,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total: filtered.length,
      totalPages: Math.ceil(filtered.length / limitNum),
    },
  };
}

export async function updateReminder(
  id: string,
  userId: string,
  patch: {
    title?: string;
    message?: string;
    frequency?: ReminderFrequency;
    interval?: number;
    daysBeforeDue?: number[];
    priority?: AlertPriority;
    timeZone?: string;
    scheduledAt?: string;
  },
) {
  const ownerId = toObjectId(userId, 'user ID');
  const reminderId = toObjectId(id);
  const existing = await Reminder.findOne({ _id: reminderId, userId: ownerId }).lean();
  if (!existing) throw new AppError('Reminder not found.', 404);
  if (existing.status === 'CANCELLED') {
    throw new AppError('Cancelled reminders cannot be edited.', 400);
  }

  const update: Record<string, unknown> = {};
  if (patch.title !== undefined) {
    const t = patch.title.trim();
    if (!t) throw new AppError('Reminder title cannot be empty.', 400);
    update.title = t;
  }
  if (patch.message !== undefined) {
    const m = patch.message.trim();
    if (!m) throw new AppError('Reminder message cannot be empty.', 400);
    update.message = m;
  }
  const frequency = patch.frequency ?? existing.frequency;
  if (!(REMINDER_FREQUENCIES as readonly string[]).includes(frequency)) {
    throw new AppError('Frequency must be ONCE, DAILY, WEEKLY or MONTHLY.', 400);
  }
  update.frequency = frequency;

  const interval = patch.interval ?? existing.interval;
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) {
    throw new AppError('Recurrence interval must be an integer between 1 and 365.', 400);
  }
  update.interval = interval;

  const timeZone = patch.timeZone?.trim() || existing.timeZone;
  if (!isValidTimeZone(timeZone)) {
    throw new AppError('Invalid IANA time zone.', 400);
  }
  update.timeZone = timeZone;

  if (patch.priority !== undefined) {
    if (!(ALERT_PRIORITIES as readonly string[]).includes(patch.priority)) {
      throw new AppError('Invalid priority level.', 400);
    }
    update.priority = patch.priority;
  }
  if (patch.daysBeforeDue !== undefined && existing.type === 'BILL_DUE') {
    update.daysBeforeDue = validateLeadDays(patch.daysBeforeDue);
  }
  if (patch.scheduledAt !== undefined) {
    const nextDate = parseScheduledDate(patch.scheduledAt);
    update.scheduledAt = nextDate;
    if (existing.status !== 'PAUSED') {
      update.nextRunAt = nextDate;
      update.status = 'SCHEDULED';
      update.retryCount = 0;
    }
  } else if (
    (patch.frequency !== undefined || patch.interval !== undefined || patch.timeZone !== undefined) &&
    existing.status === 'SCHEDULED'
  ) {
    const anchor = existing.lastRunAt ? new Date(existing.lastRunAt) : new Date(existing.scheduledAt);
    update.nextRunAt = frequency === 'ONCE'
      ? anchor
      : calculateNextRunAt({ anchor, frequency, interval, timeZone, after: new Date() });
  }

  const res = await Reminder.updateOne({ _id: reminderId, userId: ownerId }, { $set: update });
  if (res.matchedCount === 0) throw new AppError('Reminder not found.', 404);
  return Reminder.findOne({ _id: reminderId, userId: ownerId }).lean();
}

export async function snoozeReminder(
  id: string,
  userId: string,
  input: { minutes?: number; until?: string },
  now = new Date(),
) {
  const ownerId = toObjectId(userId, 'user ID');
  const reminderId = toObjectId(id);
  const existing = await Reminder.findOne({ _id: reminderId, userId: ownerId }).lean();
  if (!existing) throw new AppError('Reminder not found.', 404);
  if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED') {
    throw new AppError('Completed or cancelled reminders cannot be snoozed.', 400);
  }

  let snoozedUntil: Date;
  if (input.until !== undefined) {
    snoozedUntil = parseScheduledDate(input.until);
    if (snoozedUntil.getTime() <= now.getTime()) {
      throw new AppError('Snooze timestamp must be in the future.', 400);
    }
  } else {
    const mins = input.minutes ?? 60;
    if (!Number.isFinite(mins) || mins < 5 || mins > 10080) {
      throw new AppError('Snooze duration must be between 5 and 10080 minutes.', 400);
    }
    snoozedUntil = new Date(now.getTime() + mins * 60000);
  }

  await Reminder.updateOne(
    { _id: reminderId, userId: ownerId },
    { $set: { snoozedUntil, nextRunAt: snoozedUntil, status: 'SCHEDULED', retryCount: 0 } },
  );
  return Reminder.findOne({ _id: reminderId, userId: ownerId }).lean();
}

export async function pauseReminder(id: string, userId: string) {
  const ownerId = toObjectId(userId, 'user ID');
  const reminderId = toObjectId(id);
  const existing = await Reminder.findOne({ _id: reminderId, userId: ownerId }).lean();
  if (!existing) throw new AppError('Reminder not found.', 404);
  if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED') {
    throw new AppError('Completed or cancelled reminders cannot be paused.', 400);
  }
  await Reminder.updateOne({ _id: reminderId, userId: ownerId }, { $set: { status: 'PAUSED' } });
  return Reminder.findOne({ _id: reminderId, userId: ownerId }).lean();
}

export async function resumeReminder(id: string, userId: string, now = new Date()) {
  const ownerId = toObjectId(userId, 'user ID');
  const reminderId = toObjectId(id);
  const existing = await Reminder.findOne({ _id: reminderId, userId: ownerId }).lean();
  if (!existing) throw new AppError('Reminder not found.', 404);
  if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED') {
    throw new AppError('Completed or cancelled reminders cannot be resumed.', 400);
  }

  let nextRunAt = existing.nextRunAt ? new Date(existing.nextRunAt) : new Date(existing.scheduledAt);
  if (nextRunAt.getTime() <= now.getTime()) {
    nextRunAt = existing.frequency === 'ONCE'
      ? now
      : calculateNextRunAt({
          anchor: new Date(existing.scheduledAt),
          frequency: existing.frequency,
          interval: existing.interval,
          timeZone: existing.timeZone,
          after: now,
        }) ?? now;
  }

  await Reminder.updateOne(
    { _id: reminderId, userId: ownerId },
    { $set: { status: 'SCHEDULED', nextRunAt, retryCount: 0 } },
  );
  return Reminder.findOne({ _id: reminderId, userId: ownerId }).lean();
}

export async function cancelReminder(id: string, userId: string) {
  const ownerId = toObjectId(userId, 'user ID');
  const reminderId = toObjectId(id);
  const res = await Reminder.updateOne(
    { _id: reminderId, userId: ownerId },
    { $set: { status: 'CANCELLED', nextRunAt: null } },
  );
  if (res.matchedCount === 0) throw new AppError('Reminder not found.', 404);
  return Reminder.findOne({ _id: reminderId, userId: ownerId }).lean();
}

export async function deleteReminder(id: string, userId: string) {
  const ownerId = toObjectId(userId, 'user ID');
  const reminderId = toObjectId(id);
  const deleted = await Reminder.findOneAndDelete({ _id: reminderId, userId: ownerId }).lean();
  if (!deleted) throw new AppError('Reminder not found.', 404);
  return { id: String(deleted._id) };
}

export async function getReminderExecutionHistory(userId: string, reminderId?: string) {
  const ownerId = toObjectId(userId, 'user ID');
  if (reminderId !== undefined) {
    const rid = toObjectId(reminderId);
    const doc = await Reminder.findOne({ _id: rid, userId: ownerId })
      .select('title frequency executionHistory')
      .lean();
    if (!doc) throw new AppError('Reminder not found.', 404);
    return [...(doc.executionHistory ?? [])]
      .sort((a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime())
      .map(entry => ({
        reminderId: String(doc._id),
        title: doc.title,
        frequency: doc.frequency,
        ...entry,
      }));
  }

  const docs = await Reminder.find({ userId: ownerId }).select('title frequency executionHistory').lean();
  return docs.flatMap(doc =>
    (doc.executionHistory ?? []).map(entry => ({
      reminderId: String(doc._id),
      title: doc.title,
      frequency: doc.frequency,
      ...entry,
    })),
  )
    .sort((a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime())
    .slice(0, 50);
}

export async function scheduleUpcomingBillReminders(
  userId: string,
  leadDaysInput?: number[],
  now = new Date(),
) {
  const ownerId = toObjectId(userId, 'user ID');
  const leadDays = validateLeadDays(leadDaysInput);
  const calendarDay = billCalendar();
  const today = calendarDay(now);
  const dayMs = 86400000;

  const bills = await Bill.find({
    userId: ownerId,
    status: 'unpaid',
    paidDate: null,
    dueDate: { $gte: new Date(today) },
  }).select('title billNumber utilityType amount currency dueDate').lean();

  let triggered = 0;
  let skipped = 0;

  for (const bill of bills) {
    const due = calendarDay(bill.dueDate);
    const remaining = Math.round((due - today) / dayMs);
    if (!leadDays.includes(remaining)) continue;

    const dueIso = new Date(due).toISOString().slice(0, 10);
    const name = bill.title || bill.billNumber || `${bill.utilityType} bill`;
    const priority = calculateAutomaticPriority({ category: 'UPCOMING_BILL', daysUntilDue: remaining });
    const res = await createNotification(
      {
        userId,
        category: 'BILL_REMINDER',
        priority,
        title: `Upcoming bill: ${name}`,
        message: `${name} (${bill.currency} ${bill.amount}) is due on ${dueIso} in ${remaining} ${remaining === 1 ? 'day' : 'days'}.`,
        dedupeKey: `bill-lead:${bill._id}:${dueIso}:${remaining}`,
        sourceType: 'bill',
        sourceId: String(bill._id),
      },
      { ignoreDuplicate: true },
    );
    if (res.created) triggered++;
    else skipped++;
  }

  return { triggered, skipped };
}

export async function executeDueReminders(options: {
  userId?: string;
  now?: Date;
  notify?: (input: {
    userId: string;
    title: string;
    message: string;
    priority: AlertPriority;
    dedupeKey: string;
    sourceType: 'bill' | 'manual';
    sourceId: string;
    category: 'BILL_REMINDER' | 'SYSTEM';
  }) => Promise<{ created: boolean; notification: { _id: Types.ObjectId } | null }>;
} = {}) {
  const now = options.now ?? new Date();
  const filter: Record<string, unknown> = {
    status: 'SCHEDULED',
    nextRunAt: { $lte: now },
  };
  if (options.userId) {
    filter.userId = toObjectId(options.userId, 'user ID');
  }

  const due = await Reminder.find(filter).lean();
  let executed = 0;
  let failed = 0;
  let skipped = 0;

  const deliver = options.notify ?? (input => createNotification(input, { ignoreDuplicate: true }));

  for (const reminder of due) {
    if (!reminder.nextRunAt) {
      skipped++;
      continue;
    }
    const runAt = new Date(reminder.nextRunAt);
    const executionKey = buildExecutionKey(String(reminder._id), runAt);
    if (reminder.executionHistory?.some(entry => entry.executionKey === executionKey && entry.status === 'SUCCEEDED')) {
      skipped++;
      continue;
    }

    const attempt = (reminder.retryCount ?? 0) + 1;
    try {
      const outcome = await deliver({
        userId: String(reminder.userId),
        category: reminder.type === 'BILL_DUE' ? 'BILL_REMINDER' : 'SYSTEM',
        priority: reminder.priority,
        title: reminder.title,
        message: reminder.message,
        dedupeKey: `reminder:${executionKey}`,
        sourceType: reminder.billId ? 'bill' : 'manual',
        sourceId: String(reminder.billId ?? reminder._id),
      });

      const nextRunAt = calculateNextRunAt({
        anchor: new Date(reminder.scheduledAt),
        frequency: reminder.frequency,
        interval: reminder.interval,
        timeZone: reminder.timeZone,
        after: now,
      });

      const nextStatus: ReminderStatus = nextRunAt === null ? 'COMPLETED' : 'SCHEDULED';
      const result = await Reminder.updateOne(
        {
          _id: reminder._id,
          userId: reminder.userId,
          status: 'SCHEDULED',
          'executionHistory.executionKey': { $ne: executionKey },
        },
        {
          $set: {
            status: nextStatus,
            nextRunAt,
            lastRunAt: now,
            snoozedUntil: null,
            retryCount: 0,
          },
          $unset: { lastError: 1 },
          $push: {
            executionHistory: {
              executedAt: now,
              status: 'SUCCEEDED',
              attempt,
              executionKey,
              ...(outcome.notification?._id ? { notificationId: outcome.notification._id } : {}),
            },
          },
        },
      );
      if (result.modifiedCount > 0) executed++;
      else skipped++;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message.slice(0, 500) : 'Reminder execution failed.';
      const exhausted = attempt > (reminder.maxRetries ?? 3);
      const retryDelayMs = Math.min(60, 5 * attempt) * 60000;
      const nextStatus: ReminderStatus = exhausted ? 'FAILED' : 'SCHEDULED';
      const nextRetryAt = exhausted ? null : new Date(now.getTime() + retryDelayMs);

      await Reminder.updateOne(
        { _id: reminder._id, userId: reminder.userId },
        {
          $set: {
            status: nextStatus,
            nextRunAt: nextRetryAt,
            retryCount: attempt,
            lastError: errorMessage,
          },
          $push: {
            executionHistory: {
              executedAt: now,
              status: 'FAILED',
              attempt,
              executionKey: `${executionKey}:try:${attempt}`,
              error: errorMessage,
            },
          },
        },
      );
      failed++;
    }
  }

  return { checked: due.length, executed, failed, skipped };
}
