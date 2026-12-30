import { model, Schema, Types } from 'mongoose';

export const units = {
  electricity: ['kWh'],
  water: ['m³', 'L', 'kL'],
  gas: ['m³', 'kWh', 'kg'],
} as const;

const measurement = {
  type: Schema.Types.Decimal128,
  validate: {
    validator(value: Types.Decimal128 | null) {
      // Keep the full Decimal128 precision and reject NaN and infinities.
      return value == null || /^\d/.test(value.toString());
    },
    message: 'Measurement must be finite and non-negative',
  },
};

const consumptionSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  utility: { type: String, ref: 'Utility', enum: Object.keys(units), required: true },
  quantity: { ...measurement, required: true },
  unit: {
    type: String,
    required: true,
    validate: {
      validator(this: { utility: keyof typeof units }, value: string) {
        return units[this.utility]?.some(unit => unit === value) ?? false;
      },
      message: 'Unit does not match the utility',
    },
  },
  periodStart: { type: Date, required: true },
  periodEnd: {
    type: Date,
    required: true,
    validate: {
      validator(this: { periodStart: Date }, end: Date) {
        return end >= this.periodStart;
      },
      message: 'Period end must be on or after the start',
    },
  },
  meterStart: measurement,
  meterEnd: measurement,
  notes: { type: String, trim: true },
}, { timestamps: true });

consumptionSchema.index({ user: 1, utility: 1, periodStart: 1, periodEnd: 1 }, { unique: true });
consumptionSchema.index({ user: 1, periodStart: 1, periodEnd: 1 });
consumptionSchema.index({ utility: 1, periodStart: 1, periodEnd: 1 });
consumptionSchema.index({ periodStart: 1, periodEnd: 1 });

export const Consumption = model('Consumption', consumptionSchema);
