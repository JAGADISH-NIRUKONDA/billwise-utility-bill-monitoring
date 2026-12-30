import { Types } from 'mongoose';
import {
  Notification, type INotification, type NotificationCategory, type NotificationPriority,
} from '../models/notification.model.js';

export type CreateNotificationRecordInput = {
  userId: Types.ObjectId;
  title: string;
  message: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  dedupeKey?: string;
  sourceType?: 'bill' | 'alert' | 'consumption' | 'goal' | 'manual';
  sourceId?: string;
  metadata?: Record<string, unknown>;
};

export const notificationRepository = {
  async findByFilter(
    filter: Record<string, unknown>,
    { skip, limit }: { skip: number; limit: number },
  ) {
    return Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
  },

  async countByFilter(filter: Record<string, unknown>) {
    return Notification.countDocuments(filter);
  },

  async countUnread(userId: Types.ObjectId) {
    return Notification.countDocuments({ userId, isRead: false, isArchived: false });
  },

  async findOwnedById(id: Types.ObjectId, userId: Types.ObjectId) {
    return Notification.findOne({ _id: id, userId }).lean();
  },

  async create(input: CreateNotificationRecordInput) {
    return Notification.create(input);
  },

  async updateOwned(
    id: Types.ObjectId,
    userId: Types.ObjectId,
    update: Record<string, unknown>,
  ) {
    const result = await Notification.updateOne({ _id: id, userId }, update);
    if (result.matchedCount === 0) return null;
    return Notification.findOne({ _id: id, userId }).lean();
  },

  async bulkUpdateOwned(
    ids: Types.ObjectId[],
    userId: Types.ObjectId,
    update: Record<string, unknown>,
  ) {
    return Notification.updateMany({ _id: { $in: ids }, userId }, update);
  },

  async markAllRead(userId: Types.ObjectId, now = new Date()) {
    return Notification.updateMany(
      { userId, isRead: false, isArchived: false },
      { $set: { isRead: true, readAt: now } },
    );
  },

  async deleteOwned(id: Types.ObjectId, userId: Types.ObjectId) {
    return Notification.findOneAndDelete({ _id: id, userId }).lean();
  },

  async bulkDeleteOwned(ids: Types.ObjectId[], userId: Types.ObjectId) {
    return Notification.deleteMany({ _id: { $in: ids }, userId });
  },
};

export type NotificationDoc = INotification & { _id: Types.ObjectId };
