import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Consumption, units } from '../models/consumption.js';
import { coverage, round, weeklySeries, type AnalyticsGroup } from './consumption.weekly.js';
import { monthlyRange, monthlySeries } from './consumption.monthly.js';
import { yearlyRange, yearlySeries } from './consumption.yearly.js';

const router = Router();
type AuthRequest = Request & { user?: { id?: string } };

function authenticatedUser(req: AuthRequest) {
  const user = req.user?.id;
  if (!user || !mongoose.isObjectIdOrHexString(user)) {
    throw new AppError('Authentication required.', 401);
  }
  return user;
}

function parseDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new AppError('Provide a valid date in YYYY-MM-DD format.', 400);
  }
  return new Date(value);
}

function monthWindows(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const currentStart = new Date(Date.UTC(year, month, 1));
  const tomorrow = new Date(Date.UTC(year, month, day + 1));
  const previousStart = new Date(Date.UTC(year, month - 1, 1));
  const previousUntil = new Date(Math.min(Date.UTC(year, month - 1, day + 1), currentStart.getTime()));
  return {
    currentStart,
    periods: [
      { periodStart: { $gte: currentStart }, periodEnd: { $lt: tomorrow } },
      { periodStart: { $gte: previousStart }, periodEnd: { $lt: previousUntil } },
    ],
  };
}

function waterLitres(quantity: number, unit: string) {
  return quantity * (unit === 'L' ? 1 : 1000);
}

async function analyticsGroups(
  user: string, utility: string | undefined,
  periods: { periodStart: { $gte: Date; $lt: Date } } | { $or: ReturnType<typeof monthWindows>['periods'] },
  start: Date, maxSpan: number,
) {
  const day = 86400000;
  const records = await Consumption.find({
    user, ...(utility && { utility }), ...periods,
  }).select('periodStart periodEnd utility unit quantity').lean();

  const groups = new Map<string, AnalyticsGroup>();
  for (const record of records) {
    const utcDay = Math.floor(record.periodStart.getTime() / day);
    const span = Math.floor(record.periodEnd.getTime() / day) - utcDay + 1;
    if (span < 1 || span > maxSpan) continue;
    const index = utcDay - start.getTime() / day;
    const water = record.utility === 'water';
    const quantity = Number(record.quantity.toString());
    const value = water ? waterLitres(quantity, record.unit) : quantity;
    if (!Number.isFinite(value) || value < 0) continue;
    const unit = water ? 'L' : record.unit;
    const key = record.utility + ':' + unit;
    const group: AnalyticsGroup = groups.get(key) ?? {
      utility: record.utility, unit, totals: new Map(), bills: new Map(),
    };
    if (span === 1) {
      group.totals.set(index, (group.totals.get(index) ?? 0) + value);
    } else {
      const bills = group.bills.get(index) ?? [];
      bills.push({ span, value });
      group.bills.set(index, bills);
    }
    groups.set(key, group);
  }

  return groups;
}

function comparison(current: number | null, baseline: number | null) {
  if (current === null || baseline === null) {
    return { absoluteDifference: null, percentageChange: null, trend: null };
  }
  const difference = round(current - baseline);
  return {
    absoluteDifference: Math.abs(difference),
    percentageChange: baseline === 0 ? null : Number((difference / baseline * 100).toFixed(2)),
    trend: difference > 0 ? 'increased' : difference < 0 ? 'decreased' : 'unchanged',
  };
}

router.get('/analytics/compare', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);
    const { utility, startDate, endDate, baselineStartDate, baselineEndDate } = req.query;
    if (utility !== undefined && (typeof utility !== 'string' || !Object.hasOwn(units, utility))) {
      throw new AppError('Choose electricity, water or gas.', 400);
    }
    const day = 86400000;
    const range = (from: unknown, to: unknown) => {
      const start = parseDate(from);
      const end = parseDate(to);
      if (start > end) throw new AppError('Start date must not exceed end date.', 400);
      if (end.getTime() - start.getTime() >= 3660 * day) {
        throw new AppError('Request at most 3660 days per period.', 400);
      }
      return { periodStart: { $gte: start }, periodEnd: { $lt: new Date(end.getTime() + day) } };
    };
    const dates = [startDate, endDate, baselineStartDate, baselineEndDate];
    if (dates.some(d => d !== undefined) && dates.includes(undefined)) {
      throw new AppError('Provide both start and end dates for both periods.', 400);
    }
    const periods = startDate === undefined ? monthWindows().periods
      : [range(startDate, endDate), range(baselineStartDate, baselineEndDate)];
    const origin = periods[0].periodStart.$gte;
    const groups = await analyticsGroups(user, utility, { $or: periods }, origin, 3660);
    const windows = periods.map(({ periodStart, periodEnd }, i) => {
      const start = periodStart.$gte.getTime();
      const until = periodEnd.$lt.getTime();
      return {
        period: i === 0 ? 'current' : 'baseline',
        startDate: periodStart.$gte.toISOString().slice(0, 10),
        endDate: new Date(until - day).toISOString().slice(0, 10),
        offset: (start - origin.getTime()) / day,
        days: (until - start) / day,
      };
    });
    const series = [];
    for (const group of groups.values()) {
      for (const bills of group.bills.values()) bills.sort((a, b) => b.span - a.span);
      const points = windows.map(({ period, offset, days }) => {
        const { total, covered } = coverage(group, offset, Array.from({ length: days }, (_, i) => i));
        return { period, total, coveredDays: covered.length,
          averageDaily: total === null ? null : round(total / covered.length) };
      });
      const [current, baseline] = points;
      if (current.total === null && baseline.total === null) continue;
      series.push({
        utility: group.utility, unit: group.unit, points,
        ...comparison(current.total, baseline.total),
        dailyComparison: comparison(current.averageDaily, baseline.averageDaily),
      });
    }
    res.json({ data: { periods: windows.map(({ offset, ...period }) => period), series } });
  } catch (error) {
    next(error);
  }
});

function windowTotal(totals: Map<number, number>, end: number, size: 7 | 30) {
  let sum = 0;
  for (let i = end - size + 1; i <= end; i++) {
    const value = totals.get(i);
    if (value === undefined) return null;
    sum += value;
  }
  return sum;
}

function windowAverage(totals: Map<number, number>, end: number, size: 7 | 30) {
  const sum = windowTotal(totals, end, size);
  return sum === null ? null : round(sum / size);
}

export function forecastSeries({ utility, unit, totals }: AnalyticsGroup, today: Date) {
  const day = 86400000;
  const weekdays = Array.from({ length: 7 }, () => ({ sum: 0, count: 0 }));
  let sum = 0;
  let recordedDays = 0;
  for (let offset = -28; offset < 0; offset++) {
    const value = totals.get(offset);
    if (value === undefined) continue;
    const weekday = weekdays[new Date(today.getTime() + offset * day).getUTCDay()];
    weekday.sum += value;
    weekday.count++;
    sum += value;
    recordedDays++;
  }
  if (recordedDays < 7) {
    return { utility, unit, recordedDays, sevenDay: null, thirtyDay: null };
  }

  const points = Array.from({ length: 30 }, (_, i) => {
    const date = new Date(today.getTime() + (i + 1) * day);
    const weekday = weekdays[date.getUTCDay()];
    const predictedUsage = weekday.count >= 2 ? weekday.sum / weekday.count : sum / recordedDays;
    return { date: date.toISOString().slice(0, 10), predictedUsage: round(predictedUsage) };
  });
  function horizon(size: 7 | 30) {
    const daily = points.slice(0, size);
    const total = round(daily.reduce((acc, point) => acc + point.predictedUsage, 0));
    const baseline = windowTotal(totals, -1, size);
    const previousTotal = baseline === null ? null : round(baseline);
    return { points: daily, total, previousTotal, ...comparison(total, previousTotal) };
  }
  return { utility, unit, recordedDays, sevenDay: horizon(7), thirtyDay: horizon(30) };
}

router.get('/analytics/forecast', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);
    const { utility } = req.query;
    if (utility !== undefined && (typeof utility !== 'string' || !Object.hasOwn(units, utility))) {
      throw new AppError('Choose electricity, water or gas.', 400);
    }
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    // The two oldest days are used only for the 30-day comparison.
    const groups = await analyticsGroups(user, utility, {
      periodStart: { $gte: new Date(today.getTime() - 30 * 86400000), $lt: today },
    }, today, 1);
    const series = Array.from(groups.values(), group => forecastSeries(group, today));
    res.json({ data: { series } });
  } catch (error) {
    next(error);
  }
});

function movingTrend(totals: Map<number, number>, index: number, size: 7 | 30) {
  const movingAverage = windowAverage(totals, index, size);
  const previous = movingAverage === null ? null : windowAverage(totals, index - size, size);
  const { percentageChange, trend } = comparison(movingAverage, previous);
  return {
    movingAverage, percentageChange,
    trend: trend === null ? null : trend === 'increased' ? 'increasing' : trend === 'decreased' ? 'decreasing' : 'stable',
  };
}

function anomalyThresholds() {
  const low = Number(process.env.CONSUMPTION_ANOMALY_LOW ?? 20);
  const medium = Number(process.env.CONSUMPTION_ANOMALY_MEDIUM ?? 40);
  const high = Number(process.env.CONSUMPTION_ANOMALY_HIGH ?? 70);
  if (!(0 < low && low < medium && medium < high && Number.isFinite(high))) {
    throw new AppError('Consumption anomaly thresholds must be positive and ascending.', 500);
  }
  return { low, medium, high };
}

function anomalyPoints(totals: Map<number, number>, dates: string[], thresholds: ReturnType<typeof anomalyThresholds>,
  filter: string | undefined) {
  const points = [];
  for (const [index, date] of dates.entries()) {
    const actualUsage = totals.get(index);
    if (actualUsage === undefined) continue;
    const expectedUsage = windowAverage(totals, index - 1, 7);
    if (expectedUsage === null || expectedUsage === 0) continue;
    const percentageDeviation = round(Math.abs(actualUsage - expectedUsage) / expectedUsage * 100);
    if (!Number.isFinite(percentageDeviation) || percentageDeviation < thresholds.low) continue;
    const severity = percentageDeviation >= thresholds.high ? 'high'
      : percentageDeviation >= thresholds.medium ? 'medium' : 'low';
    if (filter && severity !== filter) continue;
    points.push({ date, actualUsage, expectedUsage, percentageDeviation, severity,
      reason: actualUsage > expectedUsage ? 'spike' : 'drop' });
  }
  return points;
}

router.get('/analytics/:interval(daily|weekly|monthly|yearly|trends|anomalies)', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);
    const interval = String(req.params.interval).toLowerCase();
    const weekly = interval === 'weekly';
    const monthly = interval === 'monthly';
    const yearly = interval === 'yearly';
    const trends = interval === 'trends';
    const thresholds = interval === 'anomalies' ? anomalyThresholds() : null;
    const severity = thresholds ? req.query.severity : undefined;
    if (severity !== undefined && (typeof severity !== 'string' || !Object.hasOwn(thresholds!, severity))) {
      throw new AppError('Choose low, medium or high severity.', 400);
    }
    const { startDate, endDate, utility } = req.query;
    if (utility !== undefined && (typeof utility !== 'string' || !Object.hasOwn(units, utility))) {
      throw new AppError('Choose electricity, water or gas.', 400);
    }
    const day = 86400000;
    let start: Date, end: Date, baseline: Date;
    if (yearly) {
      if (startDate !== undefined || endDate !== undefined || req.query.year !== undefined) {
        throw new AppError('Use startYear and endYear to filter yearly analytics.', 400);
      }
      ({ start, end, baseline } = yearlyRange(req.query.startYear, req.query.endYear));
    } else if (monthly) {
      if (startDate !== undefined || endDate !== undefined) {
        throw new AppError('Use year to filter monthly analytics.', 400);
      }
      ({ start, end, baseline } = monthlyRange(req.query.year));
    } else {
      end = parseDate(endDate === undefined ? new Date().toISOString().slice(0, 10) : endDate);
      const lookback = weekly ? 49 + (end.getUTCDay() + 6) % 7 : trends || thresholds ? 29 : 6;
      start = startDate === undefined ? new Date(end.getTime() - lookback * day) : parseDate(startDate);
      // The first trend point needs two consecutive 30-day windows including itself.
      baseline = new Date(start.getTime() - (trends ? 59 : weekly || thresholds ? 7 : 1) * day);
    }
    const days = (end.getTime() - start.getTime()) / day + 1;
    if (days < 1) throw new AppError('Start date must not exceed end date.', 400);
    // Bound the number of explicit missing points allocated per chart.
    if (days > 3660) throw new AppError('Request at most 3660 days per chart.', 400);

    const groups = await analyticsGroups(user, utility, {
      periodStart: { $gte: baseline, $lt: new Date(end.getTime() + day) },
    }, start, yearly ? 366 : monthly ? 31 : weekly ? 7 : 1);
    const dates = Array.from({ length: days }, (_, i) =>
      new Date(start.getTime() + i * day).toISOString().slice(0, 10));
    const series = [];
    for (const group of groups.values()) {
      if (weekly || monthly || yearly) {
        const buildSeries = yearly ? yearlySeries : monthly ? monthlySeries : weeklySeries;
        const result = buildSeries(group, start, days);
        if (result) series.push(result);
        continue;
      }
      const { utility, unit, totals } = group;
      if (thresholds) {
        const points = anomalyPoints(totals, dates, thresholds, severity);
        if (points.length) series.push({ utility, unit, points });
        continue;
      }
      if (trends) {
        if (!dates.some((_, index) => totals.has(index))) continue;
        const points = dates.map((date, index) => ({
          date,
          sevenDay: movingTrend(totals, index, 7),
          thirtyDay: movingTrend(totals, index, 30),
        }));
        series.push({ utility, unit, points });
        continue;
      }
      // Index -1 is only a comparison baseline, never a chart point.
      if (totals.size === 1 && totals.has(-1)) continue;
      type Peak = { date: string; total: number };
      let highestDay: Peak | null = null;
      let lowestDay: Peak | null = null;
      const points = dates.map((date, index) => {
        const value = totals.get(index);
        if (value === undefined) return { date, total: null, percentageChange: null };
        const total = Number(value.toPrecision(15));
        if (!highestDay || total > highestDay.total) highestDay = { date, total };
        if (!lowestDay || total < lowestDay.total) lowestDay = { date, total };
        const previous = totals.get(index - 1);
        const percentageChange = previous ? Number(((total - previous) / previous * 100).toFixed(2)) : null;
        return { date, total, percentageChange };
      });
      series.push({ utility, unit, points, highestDay, lowestDay });
    }
    res.json({ data: { startDate: dates[0], endDate: dates[days - 1], series } });
  } catch (error) {
    next(error);
  }
});

router.get('/gas/summary', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);
    const { currentStart, periods } = monthWindows();
    const records = await Consumption.find({
      user, utility: 'gas', unit: { $in: [...units.gas] }, $or: periods,
    }).select('periodStart periodEnd quantity unit').sort({ periodStart: 1, periodEnd: -1 }).lean();

    const round = (value: number) => Number(value.toPrecision(15));
    const byUnit: Record<string, unknown> = {};
    for (const unit of units.gas) {
      let current: number | null = null;
      let previous: number | null = null;
      let coveredDays = 0;
      let coveredThrough = '';
      let highestDay: { date: string; quantity: number } | null = null;
      for (const record of records) {
        if (record.unit !== unit) continue;
        const start = record.periodStart.toISOString().slice(0, 10);
        const end = record.periodEnd.toISOString().slice(0, 10);
        const quantity = Number(record.quantity.toString());
        if (!Number.isFinite(quantity) || quantity < 0 || end < start) continue;
        const isCurrent = record.periodStart >= currentStart;
        if (isCurrent && start === end && (!highestDay || quantity > highestDay.quantity)) {
          highestDay = { date: start, quantity };
        }
        // Keep coverage independent per unit. A bill can contain a real daily peak.
        if (start <= coveredThrough) continue;
        coveredThrough = end;
        if (isCurrent) {
          current = round((current ?? 0) + quantity);
          coveredDays += 1 + (Date.parse(end) - Date.parse(start)) / 86400000;
        } else {
          previous = round((previous ?? 0) + quantity);
        }
      }
      if (current === null && previous === null) continue;
      const change = current === null || previous === null ? null : current - previous;
      byUnit[unit] = {
        currentMonth: current, previousPeriod: previous, coveredDays,
        averageDaily: current === null || !coveredDays ? null : round(current / coveredDays),
        highestDay,
        percentageChange: change === null || !previous ? null : Number((change / previous * 100).toFixed(2)),
        trend: change === null ? null : change > 0 ? 'increase' : change < 0 ? 'decrease' : 'unchanged',
      };
    }
    res.json({ data: { byUnit } });
  } catch (error) {
    next(error);
  }
});

router.get('/water/summary', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);
    const { currentStart, periods } = monthWindows();
    const records = await Consumption.find({
      user, utility: 'water', unit: { $in: [...units.water] }, $or: periods,
    }).select('periodStart periodEnd quantity unit').sort({ periodStart: 1, periodEnd: -1 }).lean();

    const round = (value: number) => Number(value.toPrecision(15));
    let current: number | null = null;
    let previous: number | null = null;
    let coveredDays = 0;
    let coveredThrough = '';
    let highestDay: { date: string; litres: number } | null = null;
    for (const record of records) {
      const start = record.periodStart.toISOString().slice(0, 10);
      const end = record.periodEnd.toISOString().slice(0, 10);
      const isCurrent = record.periodStart >= currentStart;
      // Both kL and m³ represent 1,000 litres.
      const litres = round(waterLitres(Number(record.quantity.toString()), record.unit));
      if (!Number.isFinite(litres) || litres < 0 || end < start) continue;
      if (isCurrent && start === end && (!highestDay || litres > highestDay.litres)) {
        highestDay = { date: start, litres };
      }
      // A daily reading inside a bill can establish a peak without adding to its total.
      if (start <= coveredThrough) continue;
      coveredThrough = end;
      if (isCurrent) {
        current = round((current ?? 0) + litres);
        coveredDays += 1 + (Date.parse(end) - Date.parse(start)) / 86400000;
      } else {
        previous = round((previous ?? 0) + litres);
      }
    }

    const change = current === null || previous === null ? null : current - previous;
    const average = current === null || !coveredDays ? null : round(current / coveredDays);
    const toKL = (litres: number | null) => litres === null ? null : round(litres / 1000);
    res.json({ data: {
      currentMonthLitres: current, currentMonthKL: toKL(current),
      previousPeriodLitres: previous, previousPeriodKL: toKL(previous),
      coveredDays, averageDailyLitres: average, averageDailyKL: toKL(average),
      highestDay,
      percentageChange: change === null || !previous ? null : Number((change / previous * 100).toFixed(2)),
      trend: change === null ? null : change > 0 ? 'increase' : change < 0 ? 'decrease' : 'unchanged',
    } });
  } catch (error) {
    next(error);
  }
});

router.get('/electricity/summary', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);
    const { currentStart, periods } = monthWindows();
    const records = await Consumption.find({
      user, utility: 'electricity', unit: 'kWh', $or: periods,
    }).select('periodStart periodEnd quantity').sort({ periodStart: 1, periodEnd: -1 }).lean();

    const daily = new Map<string, number>();
    let current: number | null = null;
    let previous: number | null = null;
    let coveredThrough = '';
    for (const record of records) {
      const start = record.periodStart.toISOString().slice(0, 10);
      const end = record.periodEnd.toISOString().slice(0, 10);
      const quantity = Number(record.quantity.toString());
      const isCurrent = record.periodStart >= currentStart;
      if (isCurrent && start === end) {
        daily.set(start, (daily.get(start) ?? 0) + quantity);
      }
      // Earliest period first, longest first on ties. Never prorate overlapping bills.
      if (start <= coveredThrough) continue;
      coveredThrough = end;
      if (isCurrent) current = (current ?? 0) + quantity;
      else previous = (previous ?? 0) + quantity;
    }

    const round = (value: number) => Number(value.toPrecision(15));
    let highestDay: { date: string; kWh: number } | null = null;
    let dailyTotal = 0;
    for (const [date, usage] of daily) {
      dailyTotal += usage;
      if (!highestDay || usage > highestDay.kWh) highestDay = { date, kWh: usage };
    }
    const change = current === null || previous === null ? null : round(current) - round(previous);
    res.json({ data: {
      unit: 'kWh',
      currentMonthKWh: current === null ? null : round(current),
      previousPeriodKWh: previous === null ? null : round(previous),
      recordedDays: daily.size,
      averageDailyKWh: daily.size ? round(dailyTotal / daily.size) : null,
      highestDay,
      percentageChange: change === null || !previous ? null : Number((change / previous * 100).toFixed(2)),
      trend: change === null ? null : change > 0 ? 'increase' : change < 0 ? 'decrease' : 'unchanged',
    } });
  } catch (error) {
    next(error);
  }
});

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);
    const allowed = ['search', 'utility', 'startDate', 'endDate', 'sort', 'page', 'limit'];
    for (const [key, value] of Object.entries(req.query)) {
      if (!allowed.includes(key) || typeof value !== 'string') {
        throw new AppError('Unknown or repeated query parameter.', 400);
      }
    }
    const { search, utility, startDate, endDate, sort = 'newest', page = '1', limit = '10' } =
      req.query as Record<string, string>;
    if (utility !== undefined && !Object.hasOwn(units, utility)) {
      throw new AppError('Choose electricity, water or gas.', 400);
    }
    if (sort !== 'newest' && sort !== 'oldest') {
      throw new AppError('Sort must be newest or oldest.', 400);
    }
    const skip = (Number(page) - 1) * Number(limit);
    if (!/^[1-9]\d*$/.test(page) || !/^[1-9]\d*$/.test(limit) || Number(limit) > 100 ||
        !Number.isSafeInteger(Number(page)) || !Number.isSafeInteger(skip)) {
      throw new AppError('Use a positive page and a limit from 1 to 100.', 400);
    }
    const start = startDate === undefined ? undefined : parseDate(startDate);
    const end = endDate === undefined ? undefined : parseDate(endDate);
    if (start && end && start > end) {
      throw new AppError('Start date must not exceed end date.', 400);
    }
    end?.setUTCHours(23, 59, 59, 999);
    const term = search?.trim();
    if (term && (term.length > 500 || term.includes('\0'))) {
      throw new AppError('Invalid notes search.', 400);
    }
    // Include any consumption period overlapping the requested UTC days.
    const filter = {
      user,
      ...(utility && { utility }),
      ...(start && { periodEnd: { $gte: start } }),
      ...(end && { periodStart: { $lte: end } }),
      ...(term && { notes: new RegExp(term.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'), 'i') }),
    };
    const direction = sort === 'newest' ? -1 : 1;
    const [data, totalRecords] = await Promise.all([
      Consumption.find(filter).sort({ periodStart: direction, _id: direction })
        .skip(skip).limit(Number(limit)).lean(),
      Consumption.countDocuments(filter),
    ]);
    res.json({ data, pagination: {
      page: Number(page), limit: Number(limit), totalRecords, totalPages: Math.ceil(totalRecords / Number(limit)),
    } });
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);

    const { utility, quantity, notes, date = new Date().toISOString().slice(0, 10) } = req.body ?? {};
    if (typeof utility !== 'string' || !Object.hasOwn(units, utility)) {
      throw new AppError('Choose electricity, water or gas.', 400);
    }
    if (typeof quantity !== 'number' && typeof quantity !== 'string') {
      throw new AppError('A numeric quantity is required.', 400);
    }
    if (notes !== undefined && typeof notes !== 'string') {
      throw new AppError('Notes must be text.', 400);
    }
    const day = parseDate(date);

    const record = await Consumption.create({
      user, utility, quantity, notes,
      unit: units[utility as keyof typeof units][0],
      periodStart: day,
      periodEnd: day,
    });
    res.status(201).json({ message: 'Consumption recorded successfully.', data: record });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return next(new AppError('Provide a finite, non-negative consumption quantity.', 400));
    }
    if (error instanceof Error && 'code' in error && error.code === 11000) {
      return next(new AppError('Consumption already recorded for this utility and date.', 409));
    }
    next(error);
  }
});

// Compare Decimal128 values without rounding through JavaScript numbers.
function decimalKey(value: mongoose.Types.Decimal128) {
  const [mantissa, exponent = '0'] = value.toString().split('E');
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const significant = digits.replace(/0+$/, '');
  return significant + 'E' + (Number(exponent) - fraction.length + digits.length - significant.length);
}

router.patch('/:id', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);
    const { id } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) {
      throw new AppError('Invalid consumption record ID.', 400);
    }
    const allowed = ['quantity', 'date', 'periodStart', 'periodEnd', 'notes'];
    const fields = Object.keys(req.body ?? {});
    if (!fields.length || fields.some(field => !allowed.includes(field))) {
      throw new AppError('Provide only editable consumption fields.', 400);
    }
    const { quantity, date, periodStart, periodEnd, notes } = req.body;
    if (date !== undefined && (periodStart !== undefined || periodEnd !== undefined)) {
      throw new AppError('Use either date or period fields.', 400);
    }
    if (quantity !== undefined && typeof quantity !== 'number' && typeof quantity !== 'string') {
      throw new AppError('A numeric quantity is required.', 400);
    }
    if (notes !== undefined && typeof notes !== 'string') {
      throw new AppError('Notes must be text.', 400);
    }

    const record = await Consumption.findOne({ _id: id, user });
    if (!record) throw new AppError('Consumption record not found.', 404);
    const original = record.quantity;
    if (quantity !== undefined) record.set('quantity', quantity);
    if (notes !== undefined) record.notes = notes;
    if (date !== undefined) record.periodStart = record.periodEnd = parseDate(date);
    if (periodStart !== undefined) record.periodStart = parseDate(periodStart);
    if (periodEnd !== undefined) record.periodEnd = parseDate(periodEnd);
    if (record.periodStart > record.periodEnd) {
      throw new AppError('Period end must be on or after the start.', 400);
    }
    await record.validate();
    if (record.isModified('quantity') && decimalKey(original) === decimalKey(record.quantity)) {
      record.quantity = original;
      record.unmarkModified('quantity');
    }
    if (!record.isModified()) {
      res.json({ message: 'Consumption record unchanged.', data: record });
      return;
    }

    // Guard the write against concurrent changes to the validated period or owner.
    record.$where = { user: record.user, updatedAt: record.updatedAt };
    await record.save();
    res.json({ message: 'Consumption updated successfully.', data: record });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return next(new AppError('Provide a finite, non-negative consumption quantity.', 400));
    }
    if (error instanceof mongoose.Error.DocumentNotFoundError) {
      return next(new AppError('Record changed or removed. Reload and try again.', 409));
    }
    if (error instanceof Error && 'code' in error && error.code === 11000) {
      return next(new AppError('Consumption already recorded for this utility and period.', 409));
    }
    next(error);
  }
});

router.delete('/:id', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);
    const { id } = req.params;
    if (!mongoose.isObjectIdOrHexString(id)) {
      throw new AppError('Invalid consumption record ID.', 400);
    }
    if (req.body?.confirm !== true) {
      throw new AppError('Set confirm to true to delete this consumption record.', 400);
    }

    const deleted = await Consumption.findOneAndDelete({ _id: id, user });
    if (!deleted) throw new AppError('Consumption record not found.', 404);

    res.status(200).json({ message: 'Consumption record deleted.', data: { id: deleted._id } });
  } catch (error) {
    next(error);
  }
});

export default router;
