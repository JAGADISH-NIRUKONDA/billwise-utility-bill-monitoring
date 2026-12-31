import { Types } from 'mongoose';
import { Consumption } from '../models/consumption.js';
import { Bill } from '../models/bill.model.js';
import { MeterReading } from '../models/meterReading.model.js';
import { SmartMeter } from '../models/smartMeter.model.js';
import { forecastSeries } from '../routes/consumption.routes.js';
import { check, decimal, hourlyUsage, quantity, shiftMonth, type TariffScope, type Usage } from './tariff-calculation.js';

const day = 86400000;
export function id(value: unknown) {
  check(typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value), 'Invalid record ID.');
  return new Types.ObjectId(value);
}
export type Source = 'consumption' | 'forecast' | 'bill' | 'meter' | 'manual' | 'intervals';
export type Profile = { source: Source; usage: Usage; detail: string };

export async function usageProfile(userId: Types.ObjectId, key: TariffScope, period: string,
  input: Record<string, unknown>): Promise<Profile> {
  const start = Date.parse(period + '-01');
  const until = Date.parse(shiftMonth(period, 1) + '-01');
  const source = input.source ?? 'consumption';
  const { utility, unit, currency } = key;
  const fields = { manual: 'quantity', intervals: 'intervals', meter: 'meterId', bill: 'billId' };
  for (const [kind, field] of Object.entries(fields)) {
    check(source === kind || !(field in input), 'Provide only the selected consumption source.');
  }
  if (source === 'manual') {
    return { source, usage: { quantity: quantity(decimal(input.quantity)) }, detail: 'User-supplied monthly scenario' };
  }
  if (source === 'intervals') {
    const usage = hourlyUsage(input.intervals, period);
    return { source, usage, detail: `Scenario with ${usage.peakByHour!.size} supplied UTC hours only` };
  }
  if (source === 'bill') {
    const bill = await Bill.findOne({ _id: id(input.billId), userId, currency, utilityType: utility,
      status: { $ne: 'cancelled' }, usageUnit: unit }).lean();
    check(bill && bill.usageAmount != null, 'No matching bill with a recorded usage amount.');
    return { source, usage: { quantity: quantity(decimal(bill.usageAmount)) },
      detail: `Bill usage scenario · billed ${currency} ${bill.amount}` };
  }
  if (source === 'meter') {
    const meterId = id(input.meterId);
    check(await SmartMeter.exists({ _id: meterId, userId, utility, unit, isArchived: false }), 'Meter unavailable.');
    const rows = await MeterReading.find({ userId, utility, unit, meterId,
      readingDate: { $gte: new Date(start), $lte: new Date(until) } })
      .select('readingDate consumptionDelta').sort({ readingDate: 1 }).lean();
    check(rows[0]?.readingDate.getTime() === start && rows.at(-1)?.readingDate.getTime() === until,
      'This meter needs readings on both month boundaries for a full estimate.');
    const hours = new Map<number, bigint>();
    let total = 0n;
    for (let i = 1; i < rows.length; i++) {
      const value = decimal(rows[i].consumptionDelta);
      const from = rows[i - 1].readingDate.getTime();
      const to = rows[i].readingDate.getTime();
      check(to > from, 'Ambiguous meter intervals.');
      if (from % 3600000 === 0 && to - from === 3600000) hours.set(from, value);
      total += value;
    }
    return { source, usage: { quantity: quantity(total), peakByHour: hours.size === rows.length - 1 ? hours : undefined },
      detail: 'Meter deltas between verified month boundaries' };
  }
  check(source === 'forecast' || source === 'consumption', 'Unknown consumption source.');
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const from = source === 'forecast' ? today.getTime() - 28 * day : start;
  const end = source === 'forecast' ? today.getTime() : until;
  const rows = await Consumption.find({ user: userId, utility, unit,
    periodStart: { $gte: new Date(from), $lt: new Date(end) }, periodEnd: { $lt: new Date(end) } })
    .select('periodStart periodEnd quantity').sort({ periodStart: 1, periodEnd: -1 }).lean();
  if (source === 'forecast') {
    const totals = new Map<number, number>();
    for (const row of rows) {
      const date = Math.floor(row.periodStart.getTime() / day);
      if (date !== Math.floor(row.periodEnd.getTime() / day)) continue;
      const index = date - end / day;
      const reading = Number(row.quantity.toString());
      if (Number.isFinite(reading) && reading >= 0) totals.set(index, (totals.get(index) ?? 0) + reading);
    }
    const prediction = forecastSeries({ utility, unit, totals, bills: new Map() }, today);
    check(prediction.thirtyDay, 'At least seven daily readings in the last 28 days are required.');
    return { source, usage: { quantity: quantity(decimal(prediction.thirtyDay.total.toFixed(6))) },
      detail: `30-day forecast based on ${prediction.recordedDays} daily readings` };
  }
  let next = start;
  let total = 0n;
  for (const row of rows) {
    const first = Math.floor(row.periodStart.getTime() / day) * day;
    const last = Math.floor(row.periodEnd.getTime() / day) * day;
    check(first === next && last >= first, 'Consumption has gaps or overlapping billing periods. Choose a complete month or simulate.');
    total += decimal(row.quantity.toString());
    next = last + day;
  }
  check(next === until, 'A full month of recorded usage is required. Choose another month or simulate.');
  return { source, usage: { quantity: quantity(total) }, detail: 'Complete monthly consumption records' };
}
