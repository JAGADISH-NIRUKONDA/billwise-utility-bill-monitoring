import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export const BUDGET_PERIODS = ['monthly', 'yearly'] as const;
export type BudgetPeriod = (typeof BUDGET_PERIODS)[number];

export interface IUtilityAllocation {
  utilityType: string;
  allocatedAmount: number;
  percentage?: number;
}

export interface IBudget extends Document {
  user: Types.ObjectId;
  name: string;
  description: string;
  amount: number;
  currency: string;
  period: BudgetPeriod;
  startDate: Date;
  endDate: Date;
  allocations: IUtilityAllocation[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const utilityAllocationSchema = new Schema<IUtilityAllocation>(
  {
    utilityType: {
      type: String,
      required: [true, 'Utility type is required'],
      trim: true,
      lowercase: true,
      maxlength: [50, 'Utility type cannot exceed 50 characters'],
    },
    allocatedAmount: {
      type: Number,
      required: [true, 'Allocated amount is required'],
      min: [0, 'Allocated amount cannot be negative'],
      validate: {
        validator: (value: number) => Number.isFinite(value),
        message: 'Allocated amount must be a finite number',
      },
    },
    percentage: {
      type: Number,
      min: [0, 'Allocation percentage cannot be negative'],
      max: [100, 'Allocation percentage cannot exceed 100'],
      validate: {
        validator: (value: number | undefined) => value === undefined || Number.isFinite(value),
        message: 'Allocation percentage must be a finite number',
      },
    },
  },
  { _id: false },
);

const budgetSchema = new Schema<IBudget>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Budget name is required'],
      trim: true,
      maxlength: [120, 'Budget name cannot exceed 120 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'Budget description cannot exceed 500 characters'],
      default: '',
    },
    amount: {
      type: Number,
      required: [true, 'Budget amount is required'],
      min: [0.01, 'Budget amount must be greater than 0'],
      validate: {
        validator: (value: number) => Number.isFinite(value),
        message: 'Budget amount must be a finite number',
      },
    },
    currency: {
      type: String,
      required: [true, 'Currency is required'],
      uppercase: true,
      trim: true,
      default: 'USD',
      match: [/^[A-Z]{3}$/, 'Currency must be a valid 3-letter ISO 4217 code'],
    },
    period: {
      type: String,
      enum: {
        values: BUDGET_PERIODS,
        message: 'Budget period must be monthly or yearly',
      },
      required: [true, 'Budget period is required'],
    },
    startDate: {
      type: Date,
      required: [true, 'Start date is required'],
    },
    endDate: {
      type: Date,
      required: [true, 'End date is required'],
      validate: {
        validator: function (this: unknown, value: Date): boolean {
          if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
            return false;
          }
          const startDate =
            this && typeof this === 'object' && 'startDate' in this
              ? (this as { startDate?: unknown }).startDate
              : undefined;
          if (!(startDate instanceof Date) || Number.isNaN(startDate.getTime())) {
            return true;
          }
          return value.getTime() > startDate.getTime();
        },
        message: 'End date must be after start date',
      },
    },
    allocations: {
      type: [utilityAllocationSchema],
      default: [],
      validate: [
        {
          validator: (allocations: IUtilityAllocation[]): boolean => {
            const seen = new Set<string>();
            for (const item of allocations) {
              const key = item.utilityType.trim().toLowerCase();
              if (seen.has(key)) {
                return false;
              }
              seen.add(key);
            }
            return true;
          },
          message: 'Duplicate utility types are not allowed in allocations',
        },
        {
          validator: function (this: unknown, allocations: IUtilityAllocation[]): boolean {
            const amount =
              this && typeof this === 'object' && 'amount' in this
                ? (this as { amount?: unknown }).amount
                : undefined;
            if (typeof amount !== 'number' || !Number.isFinite(amount)) {
              return true;
            }
            const totalAllocated = allocations.reduce((sum, item) => sum + item.allocatedAmount, 0);
            return totalAllocated <= amount;
          },
          message: 'Total utility allocations cannot exceed the budget amount',
        },
      ],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

budgetSchema.index({ user: 1, isActive: 1 });
budgetSchema.index({ user: 1, period: 1, startDate: -1 });
budgetSchema.index({ user: 1, startDate: 1, endDate: 1 });

export const Budget: Model<IBudget> =
  (mongoose.models.Budget as Model<IBudget> | undefined) ??
  mongoose.model<IBudget>('Budget', budgetSchema);
