import { Alert } from '../models/alert.model.js';
import { Bill } from '../models/bill.model.js';
import { Payment } from '../models/payment.model.js';
import { createAlert, isDuplicateAlert } from './alert.service.js';
import { calculateAutomaticPriority } from './alert-priority.service.js';
import { billCalendar } from './upcoming-bill-reminder.service.js';

/** Daily reconciliation for the scheduler. Never changes bill or payment status. */
export async function runOverdueBillAlerts(now = new Date(), timeZone = process.env.TZ || undefined) {
  const calendarDay = billCalendar(timeZone);
  const today = calendarDay(now);
  const category = 'OVERDUE_BILL' as const;
  const alerts = await Alert.find({
    category, billId: { $ne: null }, supersededAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }, { reminderKey: { $exists: true } }],
  }).select('billId userId priority title message expiresAt +reminderKey').lean();
  const bills = await Bill.find({
    $or: [
      { status: { $in: ['unpaid', 'overdue'] }, paidDate: null, dueDate: { $lt: now } },
      { _id: { $in: alerts.map(alert => alert.billId) } },
    ],
  }).select('userId title billNumber utilityType amount currency dueDate status paidDate').lean();

  const daysLate = (dueDate: Date) => (today - calendarDay(dueDate)) / 86400000;
  const overdue = bills.filter(bill => !bill.paidDate &&
    (bill.status === 'unpaid' || bill.status === 'overdue') && daysLate(bill.dueDate) > 0);
  const payments = overdue.length ? await Payment.find({
    billId: { $in: overdue.map(bill => bill._id) }, status: 'successful',
  }).select('billId userId currency amount').lean() : [];
  const paid = new Map<string, number>();
  for (const payment of payments) {
    const key = `${payment.userId}:${payment.billId}:${payment.currency}`;
    paid.set(key, (paid.get(key) ?? 0) + payment.amount);
  }

  const outstanding = new Map<string, number>();
  for (const bill of overdue) {
    const key = `${bill.userId}:${bill._id}`;
    const balance = Number((bill.amount - (paid.get(`${key}:${bill.currency}`) ?? 0)).toFixed(2));
    if (balance > 0) outstanding.set(key, balance);
  }

  const counts = { created: 0, updated: 0, expired: 0 };
  const active = new Map<string, typeof alerts[number]>();
  for (const alert of alerts) {
    const key = `${alert.userId}:${alert.billId}`;
    if (outstanding.has(key) && (!alert.expiresAt || alert.expiresAt > now) && !active.has(key)) {
      active.set(key, alert);
      continue;
    }
    // Release the reminder key so a reopened bill can generate a new alert.
    const result = await Alert.updateOne(
      { _id: alert._id, userId: alert.userId, category, supersededAt: null },
      { $set: { expiresAt: alert.expiresAt && alert.expiresAt < now ? alert.expiresAt : now, supersededAt: now },
        $unset: { reminderKey: 1 } }
    );
    counts.expired += result.modifiedCount;
  }

  for (const bill of overdue) {
    const key = `${bill.userId}:${bill._id}`;
    const balance = outstanding.get(key);
    if (balance === undefined) continue;
    const late = daysLate(bill.dueDate);
    const priority = calculateAutomaticPriority({ category, daysOverdue: late });
    const name = bill.title || bill.billNumber || `${bill.utilityType} bill`;
    const due = new Date(calendarDay(bill.dueDate)).toISOString().slice(0, 10);
    const title = `Overdue bill: ${name}`;
    const message = `${name} was due on ${due} and is ${late} ${late === 1 ? 'day' : 'days'} overdue. Outstanding: ${bill.currency} ${balance.toFixed(2)}.`;
    const reminderKey = `overdue:${bill._id}`;
    const existing = active.get(key);
    if (existing) {
      if (existing.priority === priority && existing.title === title && existing.message === message &&
          existing.reminderKey === reminderKey) continue;
      const update: Record<string, unknown> = { $set: { priority, title, message, reminderKey } };
      if (existing.priority !== priority) {
        update.$push = {
          priorityHistory: {
            fromPriority: existing.priority,
            toPriority: priority,
            reason: `Bill is ${late} ${late === 1 ? 'day' : 'days'} overdue.`,
            source: 'ESCALATION',
            changedAt: now,
            escalationKey: `overdue:${bill._id}:${priority}`,
          },
        };
      }
      const result = await Alert.updateOne(
        { _id: existing._id, userId: bill.userId, category, supersededAt: null },
        update
      );
      counts.updated += result.modifiedCount;
      continue;
    }
    try {
      await createAlert({
        userId: bill.userId, billId: bill._id, category, priority, title, message, reminderKey,
        priorityReason: `Overdue bill (${late} ${late === 1 ? 'day' : 'days'} past due).`,
      });
      counts.created++;
    } catch (error) {
      if (!isDuplicateAlert(error)) throw error;
    }
  }
  return counts;
}
