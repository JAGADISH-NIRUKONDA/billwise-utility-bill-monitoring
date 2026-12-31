import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';

export const CARBON_GOAL_UTILITIES = ['all', 'electricity', 'water', 'gas'] as const;
export type CarbonGoalUtility = (typeof CARBON_GOAL_UTILITIES)[number];

export const CARBON_GOAL_PERIODS = ['monthly', 'yearly'] as const;
export type CarbonGoalPeriod = (typeof CARBON_GOAL_PERIODS)[number];

const carbonGoalSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    utility: { type: String, enum: CARBON_GOAL_UTILITIES, default: 'all', required: true },
    period: { type: String, enum: CARBON_GOAL_PERIODS, default: 'monthly', required: true },
    targetKgCo2e: {
      type: Number,
      required: true,
      validate: {
        validator: (value: number) => Number.isFinite(value) && value > 0,
        message: 'Target emissions must be a positive finite number',
      },
    },
    baselineKgCo2e: {
      type: Number,
      validate: {
        validator: (value: number | undefined) =>
          value === undefined || (Number.isFinite(value) && value >= 0),
        message: 'Baseline emissions must be a non-negative finite number',
      },
    },
    region: { type: String, trim: true, uppercase: true, maxlength: 60 },
    isActive: { type: Boolean, default: true, required: true },
  },
  { timestamps: true, versionKey: false },
);

carbonGoalSchema.index({ userId: 1, isActive: 1, period: 1 });

export type ICarbonGoal = InferSchemaType<typeof carbonGoalSchema>;
export const CarbonGoal: Model<ICarbonGoal> =
  (models.CarbonGoal as Model<ICarbonGoal> | undefined) ??
  model<ICarbonGoal>('CarbonGoal', carbonGoalSchema);
