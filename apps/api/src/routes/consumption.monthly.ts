import { AppError } from '../middleware/errorHandler.js';
import { coverage, round, type AnalyticsGroup } from './consumption.weekly.js';

export function monthlyRange(year: unknown) {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  if (year !== undefined && (typeof year !== 'string' || !/^[1-9]\d{3}$/.test(year) ||
      Number(year) > today.getUTCFullYear())) {
    throw new AppError('Choose a four-digit year up to the current year.', 400);
  }
  const start = year === undefined
    ? new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1))
    : new Date(Date.UTC(Number(year), 0, 1));
  const end = year !== undefined && Number(year) < today.getUTCFullYear()
    ? new Date(Date.UTC(Number(year), 11, 31)) : today;
  const baseline = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
  return { start, end, baseline };
}

export function monthlySeries(group: AnalyticsGroup, start: Date, days: number, firstMonth = 0) {
  for (const bills of group.bills.values()) bills.sort((a, b) => b.span - a.span);
  const monthAt = (i: number) => new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
  function readMonth(i: number) {
    const first = monthAt(i);
    const offset = (first.getTime() - start.getTime()) / 86400000;
    const length = (monthAt(i + 1).getTime() - first.getTime()) / 86400000;
    const selected = Array.from({ length: Math.min(length, days - offset) }, (_, day) => day);
    const { total, covered } = coverage(group, offset, selected);
    return { month: first.toISOString().slice(0, 7), offset, total, covered, complete: covered.length === length };
  }

  type Peak = { month: string; total: number };
  let highestMonth: Peak | null = null;
  let lowestMonth: Peak | null = null;
  const points = [];
  let previous = readMonth(firstMonth - 1);
  for (let i = firstMonth; i < firstMonth + 12; i++) {
    const current = readMonth(i);
    if (current.offset >= days) break;
    const { month, total, covered, complete } = current;
    if (complete && total !== null) {
      if (!highestMonth || total > highestMonth.total) highestMonth = { month, total };
      if (!lowestMonth || total < lowestMonth.total) lowestMonth = { month, total };
    }

    let comparableTotal = total;
    let previousComparableTotal = previous.total;
    if (!complete || !previous.complete) {
      const shared = covered.filter(day => previous.covered.includes(day));
      const a = coverage(group, current.offset, shared);
      const b = coverage(group, previous.offset, shared);
      // A multi-day bill cannot be divided into individual day estimates.
      const matched = a.covered.length === shared.length && b.covered.length === shared.length;
      comparableTotal = matched ? a.total : null;
      previousComparableTotal = matched ? b.total : null;
    }
    const change = comparableTotal === null || previousComparableTotal === null
      ? null : comparableTotal - previousComparableTotal;
    points.push({
      month, total, complete, coveredDays: covered.length,
      averageDaily: total === null ? null : round(total / covered.length),
      comparableTotal, previousComparableTotal,
      percentageChange: change === null || !previousComparableTotal ? null
        : Number((change / previousComparableTotal * 100).toFixed(2)),
      trend: change === null ? null : change > 0 ? 'increase' : change < 0 ? 'decrease' : 'stable',
    });
    previous = current;
  }
  if (!points.some(point => point.total !== null)) return null;
  return { utility: group.utility, unit: group.unit, points, highestMonth, lowestMonth };
}
