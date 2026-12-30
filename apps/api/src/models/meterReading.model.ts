import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';
import { METER_UTILITIES } from './smartMeter.model.js';

export const METER_READING_TYPES = ['regular', 'initial', 'reset', 'replacement'] as const;
export type MeterReadingType = (typeof METER_READING_TYPES)[number];

const meterReadingSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    meterId: { type: Schema.Types.ObjectId, ref: 'SmartMeter', required: true, index: true },
    utility: { type: String, enum: METER_UTILITIES, required: true },
    unit: { type: String, required: true, trim: true },
    readingDate: { type: Date, required: true },
    readingValue: {
      type: Number,
      required: true,
      min: [0, 'Meter reading cannot be negative'],
      validate: {
        validator: (value: number) => Number.isFinite(value) && value >= 0,
        message: 'Meter reading must be a non-negative finite number',
      },
    },
    previousReadingValue: { type: Number, default: null },
    consumptionDelta: {
      type: Number,
      required: true,
      min: [0, 'Consumption delta cannot be negative'],
    },
    readingType: { type: String, enum: METER_READING_TYPES, default: 'regular', required: true },
    isAbnormal: { type: Boolean, default: false, required: true },
    anomalyReason: { type: String, trim: true, maxlength: 300, default: null },
    consumptionId: { type: Schema.Types.ObjectId, ref: 'Consumption', default: null },
    notes: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true, versionKey: false },
);

meterReadingSchema.index({ meterId: 1, readingDate: -1, createdAt: -1 });
meterReadingSchema.index({ userId: 1, readingDate: -1 });
meterReadingSchema.index(
  { meterId: 1, readingDate: 1, readingType: 1 },
  {
    unique: true,
    partialFilterExpression: { readingType: 'regular' },
    name: 'unique_daily_regular_meter_reading',
  },
);

export type IMeterReading = InferSchemaType<typeof meterReadingSchema>;
export const MeterReading: Model<IMeterReading> =
  (models.MeterReading as Model<IMeterReading> | undefined) ??
  model<IMeterReading>('MeterReading', meterReadingSchema);
