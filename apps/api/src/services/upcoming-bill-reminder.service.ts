import { Bill } from '../models/bill.model.js';
import { createAlert, isDuplicateAlert } from './alert.service.js';
import { calculateAutomaticPriority } from './alert-priority.service.js';

const milestones = new Set([7, 3, 1]);
const day = 86400000;

export function billCalendar(timeZone = process.env.TZ || undefined) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  });
  // Compare local calendar dates on a UTC scale so DST cannot shift a milestone.
  return function calendarDay(date: Date) {
    const parts = Object.fromEntries(formatter.formatToParts(date).map(p => [p.type, p.value]));
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  };
}

/** Run once per local calendar day. Safe to retry after a partial run. */
export async function runUpcomingBillReminders(now = new Date(), timeZone = process.env.TZ || undefined) {
  const calendarDay = billCalendar(timeZone);
  const today = calendarDay(now);
  // Include both timezone edges, then check exact local dates below.
  const bills = await Bill.find({
    status: 'unpaid', paidDate: null,
    dueDate: { $gte: new Date(today), $lt: new Date(today + 9 * day) },
  }).select('userId title utilityType billNumber amount currency dueDate').lean();

  let created = 0;
  let duplicates = 0;
  for (const bill of bills) {
    const due = calendarDay(bill.dueDate);
    const remaining = (due - today) / day;
    if (!milestones.has(remaining)) continue;
    const priority = calculateAutomaticPriority({ category: 'UPCOMING_BILL', daysUntilDue: remaining });
    const date = new Date(due).toISOString().slice(0, 10);
    const name = bill.title || bill.billNumber || `${bill.utilityType} bill`;
    try {
      await createAlert({
        userId: bill.userId, billId: bill._id, category: 'UPCOMING_BILL', priority,
        title: `Upcoming bill: ${name}`,
        message: `${name} (${bill.currency} ${bill.amount}) is due on ${date} in ${remaining} ${remaining === 1 ? 'day' : 'days'}.`,
        reminderKey: `${bill._id}:${date}:${remaining}`,
        priorityReason: `Upcoming bill due in ${remaining} ${remaining === 1 ? 'day' : 'days'}.`,
      });
      created++;
    } catch (error) {
      if (!isDuplicateAlert(error)) throw error;
      duplicates++;
    }
  }
  return { created, duplicates };
}
