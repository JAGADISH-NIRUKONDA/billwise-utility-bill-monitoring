import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';
import { ALERT_PRIORITIES, type AlertPriority } from './alert.model.js';

export const NOTIFICATION_CATEGORIES = [
  'BILL_REMINDER',
  'OVERDUE_ALERT',
  'CONSUMPTION_ANOMALY',
  'GOAL_ALERT',
  'SYSTEM',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_PRIORITIES = ALERT_PRIORITIES;
export type NotificationPriority = AlertPriority;

const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 1000 },
    category: { type: String, enum: NOTIFICATION_CATEGORIES, required: true },
    priority: { type: String, enum: NOTIFICATION_PRIORITIES, default: 'MEDIUM', required: true },
    isRead: { type: Boolean, default: false, required: true },
    readAt: { type: Date },
    isArchived: { type: Boolean, default: false, required: true },
    archivedAt: { type: Date },
    dedupeKey: { type: String, trim: true, select: false },
    sourceType: { type: String, enum: ['bill', 'alert', 'consumption', 'goal', 'manual'] },
    sourceId: { type: String, trim: true },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: true, versionKey: false }
);

notificationSchema.index({ userId: 1, isArchived: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, isRead: 1, isArchived: 1, createdAt: -1 });
notificationSchema.index(
  { userId: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } }, name: 'unique_user_notification_dedupe' }
);

export type INotification = InferSchemaType<typeof notificationSchema>;
export const Notification: Model<INotification> =
  (models.Notification as Model<INotification> | undefined) ??
  model<INotification>('Notification', notificationSchema);
