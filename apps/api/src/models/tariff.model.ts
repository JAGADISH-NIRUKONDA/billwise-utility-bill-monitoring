import { Schema, model, Types } from 'mongoose';
import { METER_UTILITIES } from './smartMeter.model.js';
import { parsePlan, type Plan } from '../services/tariff-calculation.js';

const owner = { type: Schema.Types.ObjectId, ref: 'User', required: true } as const;
const dimensions = {
  userId: owner,
  utility: { type: String, enum: METER_UTILITIES, required: true },
  unit: { type: String, required: true },
  currency: { type: String, match: /^[A-Z]{3}$/, required: true },
};
const decimal = { type: String, match: /^\d{1,15}(?:\.\d{1,6})?$/, required: true };
const period = { type: String, match: /^[1-9]\d{3}-(0[1-9]|1[0-2])$/ };
const planId = { type: Schema.Types.ObjectId, required: true } as const;
export interface Revision extends Plan {
  userId: Types.ObjectId;
  planId: Types.ObjectId;
  revision: number;
}

const tariff = new Schema<Revision>({
  ...dimensions, planId, revision: { type: Number, min: 1, required: true },
  name: { type: String, trim: true, maxlength: 100, required: true },
  effectiveFrom: { ...period, required: true }, expiresBefore: period,
  fixed: decimal, taxPercent: decimal,
  slabs: [new Schema({ upTo: { type: String, default: null }, rate: decimal }, { _id: false })],
  timeOfUse: new Schema({
    startHour: { type: Number, required: true }, endHour: { type: Number, required: true },
    peakRate: decimal, offPeakRate: decimal,
  }, { _id: false }),
}, { timestamps: true, versionKey: false });
tariff.pre('validate', function () { parsePlan(this.toObject()); });
tariff.index({ userId: 1, planId: 1, revision: -1 }, { unique: true });
tariff.index({ userId: 1, planId: 1, effectiveFrom: -1 }, { unique: true });
tariff.index({ userId: 1, utility: 1, unit: 1, currency: 1, effectiveFrom: -1 });

const preference = new Schema({
  ...dimensions, planId, alertLimit: { ...decimal, required: false, default: null },
}, { timestamps: true, versionKey: false });
preference.index({ userId: 1, utility: 1, unit: 1, currency: 1 }, { unique: true });

const history = new Schema({
  ...dimensions, month: { ...period, required: true },
  report: { type: Schema.Types.Mixed, required: true, immutable: true },
}, { timestamps: true, versionKey: false });
history.index({ userId: 1, utility: 1, unit: 1, currency: 1, createdAt: -1 });
history.index({ userId: 1, createdAt: -1, _id: -1 });

export const TariffPlan = model<Revision>('TariffPlan', tariff);
export const TariffPreference = model('TariffPreference', preference);
export const TariffComparison = model('TariffComparison', history);

export function effectivePlans(revisions: Revision[], month: string) {
  const latest = new Map<string, Revision>();
  for (const plan of revisions) {
    const key = String(plan.planId);
    if (plan.effectiveFrom <= month && plan.revision > (latest.get(key)?.revision ?? 0)) latest.set(key, plan);
  }
  return [...latest.values()].filter(p => !p.expiresBefore || month < p.expiresBefore);
}
