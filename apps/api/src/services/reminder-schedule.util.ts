import { AppError } from '../middleware/errorHandler.js';
import { UPCOMING_BILL_LEAD_DAYS, type ReminderFrequency } from '../models/reminder.model.js';

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function validateLeadDays(days: unknown): number[] {
  if (days === undefined) return [...UPCOMING_BILL_LEAD_DAYS];
  if (!Array.isArray(days) || days.length === 0) {
    throw new AppError('Choose at least one lead day from 1, 3, 5 or 7.', 400);
  }
  const unique = new Set<number>();
  for (const day of days) {
    if (typeof day !== 'number' || !(UPCOMING_BILL_LEAD_DAYS as readonly number[]).includes(day)) {
      throw new AppError('Lead days before bill due date must be 1, 3, 5 or 7.', 400);
    }
    unique.add(day);
  }
  return Array.from(unique).sort((a, b) => b - a);
}

function zonedParts(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const map = Object.fromEntries(formatter.formatToParts(date).map(p => [p.type, p.value]));
  const hour = Number(map.hour) === 24 ? 0 : Number(map.hour);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

function fromZonedWallClock(
  parts: { year: number; month: number; day: number; hour: number; minute: number; second: number },
  timeZone: string,
): Date {
  const approxUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const actual = zonedParts(new Date(approxUtc), timeZone);
  const actualWall = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
  return new Date(approxUtc + (approxUtc - actualWall));
}

function addDaysInZone(date: Date, days: number, timeZone: string): Date {
  const p = zonedParts(date, timeZone);
  const targetUtcDay = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return fromZonedWallClock({
    year: targetUtcDay.getUTCFullYear(),
    month: targetUtcDay.getUTCMonth() + 1,
    day: targetUtcDay.getUTCDate(),
    hour: p.hour,
    minute: p.minute,
    second: p.second,
  }, timeZone);
}

function addMonthsInZone(date: Date, months: number, timeZone: string): Date {
  const p = zonedParts(date, timeZone);
  const targetMonthIndex = p.month - 1 + months;
  const targetYear = p.year + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12; // 0-indexed
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(p.day, daysInTargetMonth);
  return fromZonedWallClock({
    year: targetYear,
    month: targetMonth + 1,
    day: clampedDay,
    hour: p.hour,
    minute: p.minute,
    second: p.second,
  }, timeZone);
}

export function calculateNextRunAt(input: {
  anchor: Date;
  frequency: ReminderFrequency;
  interval?: number;
  timeZone?: string;
  after?: Date;
}): Date | null {
  const { anchor, frequency, interval = 1, timeZone = 'UTC', after = new Date() } = input;
  if (!isValidTimeZone(timeZone)) {
    throw new AppError('Invalid IANA time zone.', 400);
  }
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) {
    throw new AppError('Recurrence interval must be an integer between 1 and 365.', 400);
  }
  if (frequency === 'ONCE') {
    return null;
  }

  let candidate = new Date(anchor.getTime());
  let guard = 0;
  while (candidate.getTime() <= after.getTime() && guard < 1000) {
    guard++;
    if (frequency === 'DAILY') {
      candidate = addDaysInZone(candidate, interval, timeZone);
    } else if (frequency === 'WEEKLY') {
      candidate = addDaysInZone(candidate, interval * 7, timeZone);
    } else {
      candidate = addMonthsInZone(candidate, interval, timeZone);
    }
  }
  return candidate;
}

export function buildExecutionKey(reminderId: string, runAt: Date): string {
  return `${reminderId}:${runAt.toISOString().slice(0, 16)}`;
}
