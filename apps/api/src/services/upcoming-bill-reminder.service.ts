import { Bill } from '../models/bill.model.js';
import type { AlertPriority } from '../models/alert.model.js';
import { createAlert, isDuplicateAlert } from './alert.service.js';

const priorities = new Map<number, AlertPriority>([[7, 'LOW'], [3, 'MEDIUM'], [1, 'HIGH']]);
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
    const priority = priorities.get(remaining);
    if (!priority) continue;
    const date = new Date(due).toISOString().slice(0, 10);
    const name = bill.title || bill.billNumber || `${bill.utilityType} bill`;
    try {
      await createAlert({
        userId: bill.userId, billId: bill._id, category: 'UPCOMING_BILL', priority,
        title: `Upcoming bill: ${name}`,
        message: `${name} (${bill.currency} ${bill.amount}) is due on ${date} in ${remaining} ${remaining === 1 ? 'day' : 'days'}.`,
        reminderKey: `${bill._id}:${date}:${remaining}`,
      });
      created++;
    } catch (error) {
      if (!isDuplicateAlert(error)) throw error;
      duplicates++;
    }
  }
  return { created, duplicates };
}
