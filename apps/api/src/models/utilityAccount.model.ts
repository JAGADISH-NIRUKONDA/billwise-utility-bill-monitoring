import { Schema, model, models, type Document, type Model, type Types } from 'mongoose';

export const UTILITY_TYPES = ['electricity', 'water', 'gas', 'internet'] as const;
export type UtilityType = (typeof UTILITY_TYPES)[number];

export const BILLING_CYCLES = ['monthly', 'bi-monthly', 'quarterly', 'annual'] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

export const UTILITY_ACCOUNT_STATUSES = ['active', 'inactive', 'pending'] as const;
export type UtilityAccountStatus = (typeof UTILITY_ACCOUNT_STATUSES)[number];

export interface IUtilityAccount {
  userId: Types.ObjectId;
  name: string;
  utilityType: UtilityType;
  provider: string;
  accountNumber: string;
  meterNumber?: string;
  serviceAddress?: string;
  billingCycle: BillingCycle;
  dueDay?: number;
  currency: string;
  status: UtilityAccountStatus;
  notes?: string;
  metadata?: Record<string, unknown>;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface UtilityAccountDocument extends IUtilityAccount, Document {}

const utilityAccountSchema = new Schema<UtilityAccountDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'userId is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Account name is required'],
      trim: true,
      maxlength: [100, 'Account name cannot exceed 100 characters'],
    },
    utilityType: {
      type: String,
      enum: {
        values: UTILITY_TYPES,
        message: 'utilityType must be one of: electricity, water, gas, internet',
      },
      required: [true, 'utilityType is required'],
      lowercase: true,
      trim: true,
      index: true,
    },
    provider: {
      type: String,
      required: [true, 'Provider name is required'],
      trim: true,
      maxlength: [120, 'Provider name cannot exceed 120 characters'],
    },
    accountNumber: {
      type: String,
      required: [true, 'Account number is required'],
      trim: true,
      maxlength: [64, 'Account number cannot exceed 64 characters'],
    },
    meterNumber: {
      type: String,
      trim: true,
      maxlength: [64, 'Meter number cannot exceed 64 characters'],
    },
    serviceAddress: {
      type: String,
      trim: true,
      maxlength: [250, 'Service address cannot exceed 250 characters'],
    },
    billingCycle: {
      type: String,
      enum: {
        values: BILLING_CYCLES,
        message: 'billingCycle must be one of: monthly, bi-monthly, quarterly, annual',
      },
      default: 'monthly',
    },
    dueDay: {
      type: Number,
      min: [1, 'dueDay must be between 1 and 31'],
      max: [31, 'dueDay must be between 1 and 31'],
      validate: {
        validator: Number.isInteger,
        message: 'dueDay must be an integer',
      },
    },
    currency: {
      type: String,
      default: 'USD',
      uppercase: true,
      trim: true,
      minlength: [3, 'Currency must be a 3-letter ISO code'],
      maxlength: [3, 'Currency must be a 3-letter ISO code'],
    },
    status: {
      type: String,
      enum: {
        values: UTILITY_ACCOUNT_STATUSES,
        message: 'status must be one of: active, inactive, pending',
      },
      default: 'active',
      index: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [500, 'Notes cannot exceed 500 characters'],
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

utilityAccountSchema.index({ userId: 1, utilityType: 1, accountNumber: 1 }, { unique: true });
utilityAccountSchema.index({ userId: 1, status: 1 });

export const UtilityAccount: Model<UtilityAccountDocument> =
  (models.UtilityAccount as Model<UtilityAccountDocument> | undefined) ??
  model<UtilityAccountDocument>('UtilityAccount', utilityAccountSchema);
