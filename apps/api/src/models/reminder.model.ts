import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';
import { ALERT_PRIORITIES, type AlertPriority } from './alert.model.js';

export const REMINDER_FREQUENCIES = ['ONCE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;
export type ReminderFrequency = (typeof REMINDER_FREQUENCIES)[number];

export const REMINDER_STATUSES = ['SCHEDULED', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED'] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export const REMINDER_TYPES = ['BILL_DUE', 'CUSTOM', 'CONSUMPTION_CHECK'] as const;
export type ReminderType = (typeof REMINDER_TYPES)[number];

export const UPCOMING_BILL_LEAD_DAYS = [1, 3, 5, 7] as const;

const executionLogSchema = new Schema(
  {
    executedAt: { type: Date, default: Date.now, required: true },
    status: { type: String, enum: ['SUCCEEDED', 'FAILED', 'SKIPPED'], required: true },
    attempt: { type: Number, required: true, min: 1 },
    executionKey: { type: String, required: true, trim: true },
    notificationId: { type: Schema.Types.ObjectId, ref: 'Notification' },
    error: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false }
);

const reminderSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 1000 },
    type: { type: String, enum: REMINDER_TYPES, default: 'CUSTOM', required: true },
    frequency: { type: String, enum: REMINDER_FREQUENCIES, required: true },
    interval: { type: Number, default: 1, min: 1, max: 365, required: true },
    daysBeforeDue: { type: [Number], default: [] },
    billId: { type: Schema.Types.ObjectId, ref: 'Bill' },
    priority: { type: String, enum: ALERT_PRIORITIES, default: 'MEDIUM', required: true },
    timeZone: { type: String, default: 'UTC', trim: true, required: true },
    scheduledAt: { type: Date, required: true },
    nextRunAt: { type: Date, default: null },
    snoozedUntil: { type: Date, default: null },
    lastRunAt: { type: Date },
    status: { type: String, enum: REMINDER_STATUSES, default: 'SCHEDULED', required: true },
    retryCount: { type: Number, default: 0, min: 0, required: true },
    maxRetries: { type: Number, default: 3, min: 0, max: 10, required: true },
    lastError: { type: String, trim: true, maxlength: 500 },
    executionHistory: { type: [executionLogSchema], default: [] },
  },
  { timestamps: true, versionKey: false }
);

reminderSchema.index({ userId: 1, status: 1, nextRunAt: 1 });
reminderSchema.index({ userId: 1, createdAt: -1 });

export type ReminderPriority = AlertPriority;
export type IReminder = InferSchemaType<typeof reminderSchema>;
export const Reminder: Model<IReminder> =
  (models.Reminder as Model<IReminder> | undefined) ??
  model<IReminder>('Reminder', reminderSchema);
