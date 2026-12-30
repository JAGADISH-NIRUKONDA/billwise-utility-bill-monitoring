import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';

export const ALERT_CATEGORIES = [
  'UPCOMING_BILL', 'OVERDUE_BILL', 'HIGH_CONSUMPTION', 'USAGE_ANOMALY', 'GENERAL',
] as const;
export type AlertCategory = (typeof ALERT_CATEGORIES)[number];

export const ALERT_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type AlertPriority = (typeof ALERT_PRIORITIES)[number];

export const ALERT_PRIORITY_SOURCES = ['AUTO', 'MANUAL', 'ESCALATION'] as const;
export type AlertPrioritySource = (typeof ALERT_PRIORITY_SOURCES)[number];

const priorityChangeSchema = new Schema(
  {
    fromPriority: { type: String, enum: ALERT_PRIORITIES },
    toPriority: { type: String, enum: ALERT_PRIORITIES, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 300 },
    source: { type: String, enum: ALERT_PRIORITY_SOURCES, required: true },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    changedAt: { type: Date, default: Date.now, required: true },
    escalationKey: { type: String, trim: true },
  },
  { _id: false }
);

const alertSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    category: { type: String, enum: ALERT_CATEGORIES, required: true },
    priority: { type: String, enum: ALERT_PRIORITIES, required: true },
    priorityHistory: { type: [priorityChangeSchema], default: [] },
    isRead: { type: Boolean, default: false, required: true },
    readAt: { type: Date },
    expiresAt: { type: Date },
    supersededAt: { type: Date, select: false },
    reminderKey: { type: String, select: false },
    billId: { type: Schema.Types.ObjectId, ref: 'Bill' },
    consumptionId: { type: Schema.Types.ObjectId, ref: 'Consumption' },
  },
  { timestamps: true, versionKey: false }
);

alertSchema.index({ userId: 1, createdAt: -1 });
alertSchema.index({ userId: 1, isRead: 1, createdAt: -1 });
// An expired alert releases its unique slot when an equivalent alert is requested.
alertSchema.index(
  { userId: 1, category: 1, priority: 1, billId: 1, consumptionId: 1, title: 1, message: 1 },
  { unique: true, partialFilterExpression: { supersededAt: null }, name: 'unique_active_alert' }
);

alertSchema.index({ reminderKey: 1 }, { unique: true, sparse: true });

export type IAlert = InferSchemaType<typeof alertSchema>;
export const Alert: Model<IAlert> =
  (models.Alert as Model<IAlert> | undefined) ?? model<IAlert>('Alert', alertSchema);
