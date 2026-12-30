import mongoose, { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import {
  ALERT_PRIORITIES, Alert, type AlertCategory, type AlertPriority, type AlertPrioritySource,
} from '../models/alert.model.js';

export const PRIORITY_RANK: Record<AlertPriority, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

export function isValidAlertPriority(value: unknown): value is AlertPriority {
  return typeof value === 'string' && (ALERT_PRIORITIES as readonly string[]).includes(value);
}

export type PriorityCalculationInput = {
  category: AlertCategory;
  daysOverdue?: number;
  daysUntilDue?: number;
  percentageDeviation?: number;
  anomalySeverity?: string;
  usageRatio?: number;
  requestedPriority?: AlertPriority;
};

/**
 * Computes alert priority deterministically from alert type, overdue duration,
 * consumption anomaly deviation, and threshold usage ratio.
 */
export function calculateAutomaticPriority(input: PriorityCalculationInput): AlertPriority {
  const { category, daysOverdue, daysUntilDue, percentageDeviation, anomalySeverity, usageRatio, requestedPriority } = input;

  if (category === 'OVERDUE_BILL') {
    const late = typeof daysOverdue === 'number' && Number.isFinite(daysOverdue) ? daysOverdue : 1;
    if (late >= 15) return 'CRITICAL';
    if (late >= 8) return 'HIGH';
    if (late >= 4) return 'MEDIUM';
    return 'LOW';
  }

  if (category === 'UPCOMING_BILL') {
    const remaining = typeof daysUntilDue === 'number' && Number.isFinite(daysUntilDue) ? daysUntilDue : 7;
    if (remaining <= 0) return 'CRITICAL';
    if (remaining <= 1) return 'HIGH';
    if (remaining <= 3) return 'MEDIUM';
    return 'LOW';
  }

  if (category === 'USAGE_ANOMALY') {
    if (typeof percentageDeviation === 'number' && Number.isFinite(percentageDeviation)) {
      const abs = Math.abs(percentageDeviation);
      if (abs >= 100) return 'CRITICAL';
      if (abs >= 70) return 'HIGH';
      if (abs >= 40) return 'MEDIUM';
      return 'LOW';
    }
    const normalized = anomalySeverity?.trim().toUpperCase();
    if (isValidAlertPriority(normalized)) return normalized;
    return 'MEDIUM';
  }

  if (category === 'HIGH_CONSUMPTION') {
    if (typeof usageRatio === 'number' && Number.isFinite(usageRatio)) {
      if (usageRatio >= 1.5) return 'CRITICAL';
      if (usageRatio >= 1.15) return 'HIGH';
      if (usageRatio >= 0.9) return 'MEDIUM';
      return 'LOW';
    }
    return 'HIGH';
  }

  return requestedPriority && isValidAlertPriority(requestedPriority) ? requestedPriority : 'MEDIUM';
}

export type PrioritySummary = {
  total: number;
  unread: number;
  byPriority: Record<AlertPriority, number>;
};

export function summarizeAlertPriorities(
  alerts: Array<{ priority?: string; isRead?: boolean }>,
): PrioritySummary {
  const byPriority: Record<AlertPriority, number> = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 };
  let unread = 0;
  for (const alert of alerts) {
    if (isValidAlertPriority(alert.priority)) {
      byPriority[alert.priority]++;
    }
    if (alert.isRead === false) unread++;
  }
  return { total: alerts.length, unread, byPriority };
}

export function sortAlertsByPriority<T extends { priority: AlertPriority; createdAt?: Date | string }>(
  alerts: T[],
  order: 'asc' | 'desc' = 'desc',
): T[] {
  const dir = order === 'asc' ? 1 : -1;
  return [...alerts].sort((a, b) => {
    const rankDiff = (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) * dir;
    if (rankDiff !== 0) return rankDiff;
    const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return bTime - aTime;
  });
}

export type EscalationDecision = {
  targetPriority: AlertPriority;
  reason: string;
  escalationKey: string;
};

const DAY_MS = 86400000;

export function evaluateAlertEscalation(
  alert: {
    _id: unknown;
    category: AlertCategory;
    priority: AlertPriority;
    isRead?: boolean;
    createdAt?: Date | string;
    priorityHistory?: Array<{ escalationKey?: string | null }>;
  },
  now = new Date(),
): EscalationDecision | null {
  if (alert.isRead) return null;
  const createdMs = alert.createdAt ? new Date(alert.createdAt).getTime() : now.getTime();
  const ageDays = Math.max(0, (now.getTime() - createdMs) / DAY_MS);

  let targetPriority: AlertPriority | null = null;
  let ruleId = '';
  let reason = '';

  if (alert.category === 'OVERDUE_BILL' && ageDays >= 7 && PRIORITY_RANK[alert.priority] < PRIORITY_RANK.CRITICAL) {
    targetPriority = 'CRITICAL';
    ruleId = 'overdue-unread-7d';
    reason = 'Escalated to CRITICAL after 7 days unread on an overdue bill.';
  } else if (
    (alert.category === 'HIGH_CONSUMPTION' || alert.category === 'USAGE_ANOMALY') &&
    ageDays >= 7 &&
    alert.priority === 'HIGH'
  ) {
    targetPriority = 'CRITICAL';
    ruleId = 'consumption-unread-7d';
    reason = 'Escalated to CRITICAL after 7 days unread on a high-priority usage alert.';
  } else if (
    (alert.category === 'HIGH_CONSUMPTION' || alert.category === 'USAGE_ANOMALY') &&
    ageDays >= 3 &&
    (alert.priority === 'LOW' || alert.priority === 'MEDIUM')
  ) {
    targetPriority = alert.priority === 'LOW' ? 'MEDIUM' : 'HIGH';
    ruleId = 'consumption-unread-3d';
    reason = `Escalated to ${targetPriority} after 3 days unread on a consumption alert.`;
  } else if (
    alert.category === 'UPCOMING_BILL' &&
    ageDays >= 5 &&
    (alert.priority === 'LOW' || alert.priority === 'MEDIUM')
  ) {
    targetPriority = alert.priority === 'LOW' ? 'MEDIUM' : 'HIGH';
    ruleId = 'upcoming-unread-5d';
    reason = `Escalated to ${targetPriority} after 5 days unread on an upcoming bill reminder.`;
  }

  if (!targetPriority || PRIORITY_RANK[targetPriority] <= PRIORITY_RANK[alert.priority]) {
    return null;
  }

  const escalationKey = `${String(alert._id)}:${ruleId}:${targetPriority}`;
  if (alert.priorityHistory?.some(entry => entry.escalationKey === escalationKey)) {
    return null;
  }

  return { targetPriority, reason, escalationKey };
}

export async function updateAlertPriority(input: {
  alertId: string;
  userId: string;
  priority: AlertPriority;
  reason?: string;
  source?: AlertPrioritySource;
}) {
  const { alertId, userId, priority, source = 'MANUAL' } = input;
  if (!mongoose.isObjectIdOrHexString(alertId)) {
    throw new AppError('Invalid alert ID.', 400);
  }
  if (!isValidAlertPriority(priority)) {
    throw new AppError('Choose LOW, MEDIUM, HIGH or CRITICAL priority.', 400);
  }
  const cleanReason = input.reason?.trim() || `Priority updated manually to ${priority}.`;
  if (cleanReason.length > 300) {
    throw new AppError('Priority change reason must be 300 characters or fewer.', 400);
  }

  const ownerId = new Types.ObjectId(userId);
  const id = new Types.ObjectId(alertId);
  const alert = await Alert.findOne({ _id: id, userId: ownerId, supersededAt: null }).lean();
  if (!alert) {
    throw new AppError('Alert not found.', 404);
  }

  if (alert.priority === priority) {
    return { alert, changed: false };
  }

  const changeEntry = {
    fromPriority: alert.priority,
    toPriority: priority,
    reason: cleanReason,
    source,
    changedBy: ownerId,
    changedAt: new Date(),
  };

  const result = await Alert.updateOne(
    { _id: id, userId: ownerId, supersededAt: null },
    { $set: { priority }, $push: { priorityHistory: changeEntry } },
  );
  if (result.matchedCount === 0) {
    throw new AppError('Alert not found.', 404);
  }

  const updated = {
    ...alert,
    priority,
    priorityHistory: [...(alert.priorityHistory ?? []), changeEntry],
  };
  return { alert: updated, changed: true };
}

export async function runAlertEscalations(userId?: string, now = new Date()) {
  const filter: Record<string, unknown> = {
    isRead: false,
    supersededAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  };
  if (userId) {
    filter.userId = new Types.ObjectId(userId);
  }

  const alerts = await Alert.find(filter).lean();
  let escalated = 0;
  let skipped = 0;
  const events: Array<{
    alertId: string;
    title: string;
    fromPriority: AlertPriority;
    toPriority: AlertPriority;
    reason: string;
    changedAt: Date;
  }> = [];

  for (const alert of alerts) {
    const decision = evaluateAlertEscalation(alert, now);
    if (!decision) {
      skipped++;
      continue;
    }

    const entry = {
      fromPriority: alert.priority,
      toPriority: decision.targetPriority,
      reason: decision.reason,
      source: 'ESCALATION' as const,
      changedAt: now,
      escalationKey: decision.escalationKey,
    };

    const result = await Alert.updateOne(
      {
        _id: alert._id,
        userId: alert.userId,
        supersededAt: null,
        'priorityHistory.escalationKey': { $ne: decision.escalationKey },
      },
      {
        $set: { priority: decision.targetPriority },
        $push: { priorityHistory: entry },
      },
    );

    if (result.modifiedCount > 0) {
      escalated++;
      events.push({
        alertId: String(alert._id),
        title: alert.title,
        fromPriority: alert.priority,
        toPriority: decision.targetPriority,
        reason: decision.reason,
        changedAt: now,
      });
    } else {
      skipped++;
    }
  }

  return { checked: alerts.length, escalated, skipped, events };
}
