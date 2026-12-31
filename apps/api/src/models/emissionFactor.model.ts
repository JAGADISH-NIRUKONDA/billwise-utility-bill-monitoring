import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';

export const CARBON_UTILITIES = ['electricity', 'water', 'gas'] as const;
export type CarbonUtility = (typeof CARBON_UTILITIES)[number];

export const EMISSION_FACTOR_UNITS = ['kWh', 'MWh', 'L', 'kL', 'm³', 'kg'] as const;
export type EmissionFactorUnit = (typeof EMISSION_FACTOR_UNITS)[number];

const emissionFactorSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    utility: { type: String, enum: CARBON_UTILITIES, required: true },
    unit: { type: String, enum: EMISSION_FACTOR_UNITS, required: true },
    kgCo2ePerUnit: {
      type: Number,
      required: true,
      min: [0, 'Emission factor must be non-negative'],
      validate: {
        validator: (value: number) => Number.isFinite(value) && value > 0,
        message: 'Emission factor must be a positive finite number',
      },
    },
    source: { type: String, required: true, trim: true, maxlength: 160 },
    region: { type: String, required: true, trim: true, uppercase: true, maxlength: 60 },
    effectiveDate: { type: Date, required: true },
    isActive: { type: Boolean, default: true, required: true },
  },
  { timestamps: true, versionKey: false },
);

emissionFactorSchema.index({ utility: 1, region: 1, effectiveDate: -1 });
emissionFactorSchema.index({ userId: 1, utility: 1, isActive: 1, effectiveDate: -1 });

export type IEmissionFactor = InferSchemaType<typeof emissionFactorSchema>;
export const EmissionFactor: Model<IEmissionFactor> =
  (models.EmissionFactor as Model<IEmissionFactor> | undefined) ??
  model<IEmissionFactor>('EmissionFactor', emissionFactorSchema);
