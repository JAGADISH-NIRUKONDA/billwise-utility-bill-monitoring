import { AppError } from '../middleware/errorHandler.js';
import { monthlyRange, monthlySeries } from './consumption.monthly.js';
import { coverage, round, type AnalyticsGroup } from './consumption.weekly.js';

export function yearlyRange(startYear: unknown, endYear: unknown) {
  const { end } = monthlyRange(endYear);
  const first = startYear === undefined ? end.getUTCFullYear() - 4 : monthlyRange(startYear).start.getUTCFullYear();
  if (first > end.getUTCFullYear()) throw new AppError('Start year must not exceed end year.', 400);
  return {
    start: new Date(Date.UTC(first, 0, 1)), end,
    baseline: new Date(Date.UTC(first - 1, 0, 1)),
  };
}

export function yearlySeries(group: AnalyticsGroup, start: Date, days: number) {
  const day = 86400000;
  const first = start.getUTCFullYear();
  const last = new Date(start.getTime() + (days - 1) * day).getUTCFullYear();
  for (const bills of group.bills.values()) bills.sort((a, b) => b.span - a.span);

  function readYear(year: number) {
    const january = Date.UTC(year, 0, 1);
    const offset = (january - start.getTime()) / day;
    const length = (Date.UTC(year + 1, 0, 1) - january) / day;
    const selected = Array.from({ length: Math.min(length, days - offset) }, (_, i) => i);
    const { total, covered } = coverage(group, offset, selected);
    // Calendar keys keep March and later readings aligned across leap years.
    const dates = new Map(covered.map(i => [new Date(january + i * day).toISOString().slice(5, 10), i]));
    const months = new Set([...dates.keys()].map(date => date.slice(0, 2))).size;
    const februaryDays = new Date(Date.UTC(year, 2, 0)).getUTCDate();
    const fullFebruary = [...dates.keys()].filter(key => key.startsWith('02-')).length === februaryDays;
    return { offset, dates, total, months, fullFebruary, complete: covered.length === length };
  }

  const points = [];
  let previous = readYear(first - 1);
  for (let year = first; year <= last; year++) {
    const current = readYear(year);
    const { total, complete, months } = current;
    const monthly = monthlySeries(group, start, days, (year - first) * 12);
    let comparableTotal = total;
    let previousComparableTotal = previous.total;
    if (!complete || !previous.complete) {
      // Treat two fully covered Februaries as equivalent, including a leap day.
      const includeLeapDay = current.fullFebruary && previous.fullFebruary;
      const comparable = (period: ReturnType<typeof readYear>, other: typeof period) => {
        const offsets = [...period.dates].filter(([key]) =>
          other.dates.has(key) || (key === '02-29' && includeLeapDay)).map(([, index]) => index);
        const result = coverage(group, period.offset, offsets);
        return result.covered.length === offsets.length ? result.total : null;
      };
      comparableTotal = comparable(current, previous);
      previousComparableTotal = comparable(previous, current);
      if (comparableTotal === null || previousComparableTotal === null) {
        comparableTotal = previousComparableTotal = null;
      }
    }
    const change = comparableTotal === null || previousComparableTotal === null
      ? null : comparableTotal - previousComparableTotal;
    points.push({
      year, total, complete, recordedMonths: months,
      averageMonthly: total === null ? null : round(total / months),
      highestMonth: monthly?.highestMonth ?? null, lowestMonth: monthly?.lowestMonth ?? null,
      comparableTotal, previousComparableTotal,
      percentageChange: change === null || !previousComparableTotal ? null
        : Number((change / previousComparableTotal * 100).toFixed(2)),
      trend: change === null ? null : change > 0 ? 'increase' : change < 0 ? 'decrease' : 'stable',
    });
    previous = current;
  }
  if (!points.some(point => point.total !== null)) return null;
  return { utility: group.utility, unit: group.unit, points };
}
