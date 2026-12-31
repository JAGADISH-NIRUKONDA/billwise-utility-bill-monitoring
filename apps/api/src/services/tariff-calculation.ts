import { AppError } from '../middleware/errorHandler.js';
import { units } from '../models/consumption.js';

export type Utility = keyof typeof units;
export type Unit = (typeof units)[Utility][number];
export interface TariffScope { utility: Utility; unit: Unit; currency: string }
export interface Slab { upTo: string | null; rate: string }
export interface Band { startHour: number; endHour: number; peakRate: string; offPeakRate: string }
export interface Pricing {
  fixed: string;
  slabs: Slab[];
  timeOfUse?: Band | null;
  taxPercent: string;
}
export interface Plan extends TariffScope, Pricing {
  name: string; effectiveFrom: string; expiresBefore?: string | null;
}
export interface Usage { quantity: string; peakByHour?: Map<number, bigint> }
export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new AppError(message, 400);
}

export function object(input: unknown): Record<string, unknown> {
  check(input && typeof input === 'object' && !Array.isArray(input), 'Expected an object.');
  return input as Record<string, unknown>;
}

// Quantities, unit rates and percentages use millionths. Products retain all 12 places.
const scale = 1_000_000n;
export function decimal(input: unknown): bigint {
  check(typeof input === 'string' || typeof input === 'number', 'A decimal value is required.');
  const value = String(input);
  check(/^\d{1,15}(?:\.\d{1,6})?$/.test(value), 'Use a nonnegative decimal with at most six decimal places.');
  const [whole, part = ''] = value.split('.');
  return BigInt(whole) * scale + BigInt(part.padEnd(6, '0'));
}
function display(value: bigint, places: number) {
  const digits = (value < 0n ? -value : value).toString().padStart(places + 1, '0');
  return (value < 0n ? '-' : '') + (places ? digits.slice(0, -places) + '.' + digits.slice(-places) : digits);
}
export function quantity(value: bigint) {
  return display(value, 6).replace(/\.?0+$/, '');
}
const amount = (value: unknown) => quantity(decimal(value));
const divide = (a: bigint, b: bigint) => (a + b / 2n) / b;
const currencyDigits = new Map<string, number>();
export function money(value: bigint, currency: string, denominator = scale) {
  let places = currencyDigits.get(currency);
  if (places === undefined) {
    places = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
    currencyDigits.set(currency, places);
  }
  const rounded = divide((value < 0n ? -value : value) * 10n ** BigInt(places), denominator);
  return display(value < 0n ? -rounded : rounded, places);
}
export function month(value: unknown) {
  check(typeof value === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value), 'Use a YYYY-MM billing month.');
  check(value < '9999-01', 'Choose a month with room for a twelve-month projection.');
  return value;
}
export function shiftMonth(value: string, offset: number) {
  const date = new Date(value + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
export function scope(input: Record<string, unknown>): TariffScope {
  const { utility, unit, currency } = input;
  check(typeof utility === 'string' && Object.hasOwn(units, utility), 'Choose electricity, water or gas.');
  const type = utility as Utility;
  check(typeof unit === 'string' && units[type].some(u => u === unit), 'Incompatible measurement unit.');
  check(typeof currency === 'string' && Intl.supportedValuesOf('currency').includes(currency), 'Invalid currency.');
  return { utility: type, unit: unit as Unit, currency };
}

export function parsePlan(raw: unknown): Plan {
  const input = object(raw);
  const { name, slabs, timeOfUse } = input;
  check(typeof name === 'string' && name.trim() && name.length <= 100, 'Provide a plan name up to 100 characters.');
  const effectiveFrom = month(input.effectiveFrom);
  const expiresBefore = input.expiresBefore == null ? null : month(input.expiresBefore);
  check(!expiresBefore || expiresBefore > effectiveFrom, 'Expiry must follow the effective month.');
  const taxPercent = amount(input.taxPercent);
  check(decimal(taxPercent) <= 100n * scale, 'Tax must be between 0 and 100 percent.');
  const plan: Plan = { ...scope(input), name: name.trim(), effectiveFrom, expiresBefore,
    fixed: amount(input.fixed), taxPercent, slabs: [] };
  if (timeOfUse != null) {
    check(slabs === undefined || (Array.isArray(slabs) && !slabs.length), 'Choose either slabs or time-of-use pricing.');
    const { startHour, endHour, peakRate, offPeakRate } = object(timeOfUse);
    check(typeof startHour === 'number' && typeof endHour === 'number' && Number.isInteger(startHour) &&
      Number.isInteger(endHour) && startHour >= 0 && startHour < endHour && endHour <= 24,
      'Peak hours must be whole UTC hours with 0 ≤ start < end ≤ 24.');
    plan.timeOfUse = { startHour, endHour, peakRate: amount(peakRate), offPeakRate: amount(offPeakRate) };
  } else {
    check(Array.isArray(slabs) && slabs.length && slabs.length <= 32, 'Provide 1 to 32 pricing slabs.');
    let lower = 0n;
    plan.slabs = slabs.map((row, index) => {
      const { upTo, rate } = object(row);
      if (index === slabs.length - 1) {
        check(upTo === null, 'The last slab must be unbounded.');
        return { upTo: null, rate: amount(rate) };
      }
      const upper = decimal(upTo);
      check(upper > lower, 'Slab limits must increase.');
      lower = upper;
      return { upTo: quantity(upper), rate: amount(rate) };
    });
  }
  return plan;
}

export function hourlyUsage(input: unknown, period: string): Usage {
  check(Array.isArray(input) && input.length > 0 && input.length <= 744, 'Provide hourly intervals.');
  const hours = new Map<number, bigint>();
  let total = 0n;
  for (const item of input) {
    const { start, usage } = object(item);
    check(typeof start === 'string' && start.startsWith(period + '-') && /^\d{4}-\d\d-\d\dT\d\d:00:00Z$/.test(start)
      && Number.isFinite(Date.parse(start)) && new Date(start).toISOString() === start.replace('Z', '.000Z'),
      'Each interval must start on a UTC hour in the billing month.');
    check(!hours.has(Date.parse(start)), 'Duplicate interval.');
    const value = decimal(usage);
    hours.set(Date.parse(start), value);
    total += value;
  }
  return { quantity: quantity(total), peakByHour: hours };
}

export function estimate(plan: Plan, usage: Usage) {
  const consumed = decimal(usage.quantity);
  const { currency, timeOfUse } = plan;
  const breakdown: { label: string; usage: string; rate: string; charge: string }[] = [];
  let variable = 0n;
  function add(label: string, count: bigint, rate: string) {
    const product = count * decimal(rate);
    variable += product;
    breakdown.push({ label, usage: quantity(count), rate, charge: money(product, currency, scale * scale) });
  }
  if (timeOfUse) {
    if (!usage.peakByHour && consumed > 0n) return null;
    let peak = 0n;
    for (const [when, value] of usage.peakByHour ?? []) {
      const hour = new Date(when).getUTCHours();
      if (hour >= timeOfUse.startHour && hour < timeOfUse.endHour) peak += value;
    }
    add('Peak', peak, timeOfUse.peakRate);
    add('Off-peak', consumed - peak, timeOfUse.offPeakRate);
  } else {
    let lower = 0n;
    for (const slab of plan.slabs) {
      const upper = slab.upTo === null ? consumed : decimal(slab.upTo);
      const count = (upper > consumed ? consumed : upper) - lower;
      add(slab.upTo === null ? 'Above ' + quantity(lower) : 'Up to ' + slab.upTo, count, slab.rate);
      if (upper >= consumed) break;
      lower = upper;
    }
  }
  const fixed = money(decimal(plan.fixed), currency);
  const usageCharge = money(variable, currency, scale * scale);
  const subtotal = decimal(fixed) + decimal(usageCharge);
  const tax = money(subtotal * decimal(plan.taxPercent), currency, 100n * scale * scale);
  return { fixed, variable: usageCharge, tax, total: money(subtotal + decimal(tax), currency), breakdown };
}
