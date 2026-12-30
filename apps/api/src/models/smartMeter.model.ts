import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';
import { units } from './consumption.js';

export const METER_UTILITIES = ['electricity', 'water', 'gas'] as const;
export type MeterUtility = (typeof METER_UTILITIES)[number];

export const METER_STATUSES = ['active', 'inactive', 'faulty', 'maintenance'] as const;
export type MeterStatus = (typeof METER_STATUSES)[number];

export const MAINTENANCE_LOG_STATUSES = ['scheduled', 'completed', 'cancelled'] as const;
export type MaintenanceLogStatus = (typeof MAINTENANCE_LOG_STATUSES)[number];

const ALL_METER_UNITS = Array.from(new Set(Object.values(units).flat()));

const maintenanceLogSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    scheduledAt: { type: Date, required: true },
    completedAt: { type: Date },
    status: { type: String, enum: MAINTENANCE_LOG_STATUSES, default: 'scheduled', required: true },
    technician: { type: String, trim: true, maxlength: 120 },
    notes: { type: String, trim: true, maxlength: 500 },
    reminderId: { type: Schema.Types.ObjectId, ref: 'Reminder' },
    createdAt: { type: Date, default: Date.now, required: true },
  },
  { _id: true },
);

const smartMeterSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    internalMeterId: { type: String, required: true, trim: true, uppercase: true, unique: true },
    serialNumber: { type: String, trim: true, maxlength: 100 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    utility: { type: String, enum: METER_UTILITIES, required: true },
    unit: {
      type: String,
      enum: ALL_METER_UNITS,
      required: true,
      validate: {
        validator(this: { utility: MeterUtility }, val: string) {
          return (units[this.utility] as readonly string[])?.includes(val) ?? false;
        },
        message: 'Unit does not match meter utility type.',
      },
    },
    location: { type: String, trim: true, maxlength: 160 },
    manufacturer: { type: String, trim: true, maxlength: 80 },
    status: { type: String, enum: METER_STATUSES, default: 'active', required: true },
    isArchived: { type: Boolean, default: false, required: true, index: true },
    archivedAt: { type: Date },
    initialReading: {
      type: Number,
      default: 0,
      min: [0, 'Initial reading cannot be negative'],
      validate: {
        validator: (value: number) => Number.isFinite(value) && value >= 0,
        message: 'Initial reading must be a non-negative finite number',
      },
    },
    lastReadingValue: { type: Number, default: 0, min: 0 },
    lastReadingDate: { type: Date, default: null },
    replacementCount: { type: Number, default: 0, min: 0, required: true },
    scheduledMaintenanceAt: { type: Date, default: null },
    lastMaintenanceAt: { type: Date, default: null },
    maintenanceLogs: { type: [maintenanceLogSchema], default: [] },
    notes: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true, versionKey: false },
);

smartMeterSchema.index({ userId: 1, isArchived: 1, utility: 1, status: 1 });
smartMeterSchema.index({ userId: 1, createdAt: -1 });

export type ISmartMeter = InferSchemaType<typeof smartMeterSchema>;
export const SmartMeter: Model<ISmartMeter> =
  (models.SmartMeter as Model<ISmartMeter> | undefined) ??
  model<ISmartMeter>('SmartMeter', smartMeterSchema);
