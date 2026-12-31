import { Types } from 'mongoose';
import { Alert } from '../models/alert.model.js';
import { Budget } from '../models/budget.model.js';
import { TariffPlan, TariffPreference, TariffComparison, effectivePlans, type Revision } from '../models/tariff.model.js';
import { createAlert, isDuplicateAlert } from './alert.service.js';
import { createNotification } from './notification.service.js';
import { check, decimal, estimate, money, month, object, scope, shiftMonth, type Usage } from './tariff-calculation.js';
import { usageProfile } from './tariff-usage.js';

export function comparePlans(revisions: Revision[], period: string, usage: Usage, preferred?: string) {
  const calendar = Array.from({ length: 12 }, (_, i) => {
    const date = shiftMonth(period, i);
    return new Map(effectivePlans(revisions, date).map(plan => [String(plan.planId), plan]));
  });
  const rows = [...calendar[0]].map(([planId, plan]) => {
    const charges = estimate(plan, usage);
    const totals = new Map([[plan.revision, charges?.total ?? null]]);
    const schedule = calendar.map((plans, i) => {
      const revision = plans.get(planId);
      if (revision && !totals.has(revision.revision)) {
        totals.set(revision.revision, estimate(revision, usage)?.total ?? null);
      }
      return { month: shiftMonth(period, i), total: revision ? totals.get(revision.revision) ?? null : null };
    });
    const annual = schedule.every(p => p.total !== null)
      ? money(schedule.reduce((sum, p) => sum + decimal(p.total), 0n), plan.currency) : null;
    return { planId, name: plan.name, revision: plan.revision, effectiveFrom: plan.effectiveFrom,
      charges, annual, schedule, current: planId === preferred,
      unavailable: charges ? null : 'Hourly readings required' };
  }).sort((a, b) => {
    if (!a.charges || !b.charges) return Number(!a.charges) - Number(!b.charges);
    return Number(decimal(a.charges.total) - decimal(b.charges.total));
  });
  const current = rows.find(row => row.current);
  const best = rows.find(row => row.charges);
  const annualBest = rows.filter(row => row.annual !== null)
    .sort((a, b) => Number(decimal(a.annual) - decimal(b.annual)))[0];
  const annualSavings = current?.annual && annualBest?.annual
    ? money(decimal(current.annual) - decimal(annualBest.annual), revisions[0].currency) : null;
  const savings = current?.charges && best?.charges
    ? money(decimal(current.charges.total) - decimal(best.charges.total), revisions[0].currency) : null;
  const recommendation = !best ? 'No eligible plan. Check effective dates and hourly data.'
    : !current?.charges ? 'Choose a priced current plan to calculate savings.'
    : savings && decimal(savings) > 0n ? `Review ${best.name} for lower monthly charges. Check switching fees before changing plans.`
    : 'Your current plan matches the lowest monthly estimate.';
  return { rows, savings, cheapestId: best?.planId ?? null, annualSavings, annualCheapestId: annualBest?.planId ?? null,
    recommendation };
}

export async function compareForUser(userId: Types.ObjectId, raw: unknown) {
  const input = object(raw);
  const key = scope(input);
  const period = month(input.month);
  const start = new Date(period + '-01');
  const end = new Date(Date.parse(shiftMonth(period, 1) + '-01') - 86400000);
  const [profile, plans, preference, budgets] = await Promise.all([
    usageProfile(userId, key, period, input),
    TariffPlan.find({ userId, ...key, effectiveFrom: { $lte: shiftMonth(period, 11) } }).lean(),
    TariffPreference.findOne({ userId, ...key }).lean(),
    Budget.find({ user: userId, currency: key.currency, period: 'monthly', isActive: true,
      startDate: { $lte: start }, endDate: { $gte: end }, 'allocations.utilityType': key.utility })
      .select('name allocations').lean(),
  ]);
  const comparison = comparePlans(plans, period, profile.usage, preference?.planId.toString());
  const cost = comparison.rows.find(row => row.current)?.charges?.total;
  const limits = budgets.flatMap(b => b.allocations.filter(a => a.utilityType === key.utility)
    .map(a => ({ name: b.name, amount: money(decimal(a.allocatedAmount), key.currency) })));
  if (preference?.alertLimit != null) limits.push({ name: 'Personal limit', amount: preference.alertLimit });
  const impact = limits.map(item => ({ ...item, remaining: cost ? money(decimal(item.amount) - decimal(cost), key.currency) : null }));
  const pricingHistory = Array.from({ length: 12 }, (_, i) => {
    const date = shiftMonth(period, i - 11);
    const selected = effectivePlans(plans, date).find(p => p.planId.equals(preference?.planId));
    return { month: date, total: selected ? estimate(selected, profile.usage)?.total ?? null : null };
  });
  return { ...key, month: period, source: profile.source, detail: profile.detail,
    quantity: profile.usage.quantity, ...comparison, impact, pricingHistory };
}

export type Report = Awaited<ReturnType<typeof compareForUser>>;

export async function syncTariffAlert(userId: Types.ObjectId, report: Report) {
  const current = report.rows.find(row => row.current);
  if (!['consumption', 'meter', 'forecast'].includes(report.source) ||
      !current?.charges || !report.impact.some(item => item.remaining?.startsWith('-'))) return false;
  const reminderKey = ['tariff', userId, report.month, report.utility, report.unit, report.currency].join(':');
  const title = 'High ' + report.utility + ' cost · ' + report.month;
  const message = `${current.name} costs an estimated ${report.currency} ${current.charges.total} for ${report.quantity} ${report.unit}, above your configured limit.`;
  let alert;
  try {
    alert = await createAlert({ userId, title, message, priority: 'HIGH', category: 'HIGH_CONSUMPTION', reminderKey });
  } catch (error) {
    if (!isDuplicateAlert(error)) throw error;
    alert = await Alert.findOne({ userId, reminderKey }).select('_id');
  }
  if (!alert) return false;
  const notification = await createNotification({ userId: String(userId), title, message, category: 'GOAL_ALERT',
    priority: 'HIGH', dedupeKey: 'alert:' + alert._id, sourceType: 'alert', sourceId: String(alert._id) },
    { ignoreDuplicate: true });
  return notification.created;
}

export async function saveReport(userId: Types.ObjectId, report: Report) {
  check(report.cheapestId, 'No eligible tariff for this profile.');
  const notified = await syncTariffAlert(userId, report);
  const entry = await TariffComparison.create({ userId, ...scope(report), month: report.month, report });
  return { id: entry._id, notified, report };
}
