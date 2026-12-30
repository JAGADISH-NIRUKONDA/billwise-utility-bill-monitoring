import { Schema, model, models, type Document, type Model, type Types } from 'mongoose';
import { BILLING_CYCLES, UTILITY_TYPES, type BillingCycle, type UtilityType } from './utilityAccount.model.js';

export const BILL_STATUSES = ['unpaid', 'pending', 'paid', 'overdue', 'cancelled'] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];

export interface IBillDocumentAttachment {
  url: string;
  filename: string;
  mimeType?: string;
  sizeBytes?: number;
  uploadedAt?: Date;
}

export interface IBill {
  userId: Types.ObjectId;
  utilityAccountId: Types.ObjectId;
  utilityType: UtilityType;
  billNumber?: string;
  title?: string;
  category: string;
  amount: number;
  currency: string;
  billingPeriodStart?: Date;
  billingPeriodEnd?: Date;
  issueDate: Date;
  dueDate: Date;
  paidDate?: Date;
  status: BillStatus;
  usageAmount?: number;
  usageUnit?: string;
  isRecurring: boolean;
  recurrenceFrequency?: BillingCycle;
  document?: IBillDocumentAttachment;
  notes?: string;
  metadata?: Record<string, unknown>;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface BillDocument extends IBill, Document {}

const billDocumentAttachmentSchema = new Schema<IBillDocumentAttachment>(
  {
    url: { type: String, required: true, trim: true },
    filename: { type: String, required: true, trim: true },
    mimeType: { type: String, trim: true },
    sizeBytes: { type: Number, min: 0 },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const billSchema = new Schema<BillDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'userId is required'],
      index: true,
    },
    utilityAccountId: {
      type: Schema.Types.ObjectId,
      ref: 'UtilityAccount',
      required: [true, 'utilityAccountId is required'],
      index: true,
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
    billNumber: {
      type: String,
      trim: true,
      maxlength: [80, 'billNumber cannot exceed 80 characters'],
    },
    title: {
      type: String,
      trim: true,
      maxlength: [140, 'title cannot exceed 140 characters'],
    },
    category: {
      type: String,
      default: 'utility',
      trim: true,
      maxlength: [60, 'category cannot exceed 60 characters'],
      index: true,
    },
    amount: {
      type: Number,
      required: [true, 'amount is required'],
      min: [0, 'amount cannot be negative'],
    },
    currency: {
      type: String,
      default: 'USD',
      uppercase: true,
      trim: true,
      minlength: [3, 'Currency must be a 3-letter ISO code'],
      maxlength: [3, 'Currency must be a 3-letter ISO code'],
    },
    billingPeriodStart: { type: Date },
    billingPeriodEnd: { type: Date },
    issueDate: {
      type: Date,
      default: Date.now,
    },
    dueDate: {
      type: Date,
      required: [true, 'dueDate is required'],
      index: true,
    },
    paidDate: { type: Date },
    status: {
      type: String,
      enum: {
        values: BILL_STATUSES,
        message: 'status must be one of: unpaid, pending, paid, overdue, cancelled',
      },
      default: 'unpaid',
      index: true,
    },
    usageAmount: {
      type: Number,
      min: [0, 'usageAmount cannot be negative'],
    },
    usageUnit: {
      type: String,
      trim: true,
      maxlength: [24, 'usageUnit cannot exceed 24 characters'],
    },
    isRecurring: {
      type: Boolean,
      default: false,
    },
    recurrenceFrequency: {
      type: String,
      enum: BILLING_CYCLES,
    },
    document: {
      type: billDocumentAttachmentSchema,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [600, 'Notes cannot exceed 600 characters'],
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

billSchema.index({ userId: 1, dueDate: 1 });
billSchema.index({ userId: 1, status: 1, dueDate: 1 });
billSchema.index({ userId: 1, utilityAccountId: 1, dueDate: -1 });

export const Bill: Model<BillDocument> =
  (models.Bill as Model<BillDocument> | undefined) ?? model<BillDocument>('Bill', billSchema);
