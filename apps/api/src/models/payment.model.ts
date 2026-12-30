import { Schema, model, models, type Document, type Model, type Types } from 'mongoose';

export const PAYMENT_STATUSES = ['pending', 'successful', 'failed', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = [
  'card',
  'bank_transfer',
  'upi',
  'cash',
  'wallet',
  'other',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface IPayment {
  userId: Types.ObjectId;
  billId: Types.ObjectId;
  transactionId: string;
  amount: number;
  currency: string;
  paymentMethod: PaymentMethod;
  status: PaymentStatus;
  paymentDate: Date;
  notes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PaymentDocument extends IPayment, Document {}

const paymentSchema = new Schema<PaymentDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'userId is required'],
      index: true,
    },
    billId: {
      type: Schema.Types.ObjectId,
      ref: 'Bill',
      required: [true, 'billId is required'],
      index: true,
    },
    transactionId: {
      type: String,
      required: [true, 'transactionId is required'],
      trim: true,
      maxlength: [120, 'transactionId cannot exceed 120 characters'],
      unique: true,
    },
    amount: {
      type: Number,
      required: [true, 'amount is required'],
      min: [0.01, 'amount must be greater than 0'],
      validate: {
        validator: (value: number) => Number.isFinite(value),
        message: 'amount must be a finite number',
      },
    },
    currency: {
      type: String,
      required: [true, 'currency is required'],
      default: 'USD',
      uppercase: true,
      trim: true,
      match: [/^[A-Z]{3}$/, 'currency must be a valid 3-letter ISO 4217 code'],
    },
    paymentMethod: {
      type: String,
      enum: {
        values: PAYMENT_METHODS,
        message: `paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}`,
      },
      required: [true, 'paymentMethod is required'],
      lowercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: {
        values: PAYMENT_STATUSES,
        message: `status must be one of: ${PAYMENT_STATUSES.join(', ')}`,
      },
      default: 'pending',
      lowercase: true,
      trim: true,
      index: true,
    },
    paymentDate: {
      type: Date,
      default: Date.now,
      index: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [500, 'notes cannot exceed 500 characters'],
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

paymentSchema.index({ userId: 1, paymentDate: -1 });
paymentSchema.index({ userId: 1, status: 1, paymentDate: -1 });
paymentSchema.index({ billId: 1, status: 1 });

export const Payment: Model<PaymentDocument> =
  (models.Payment as Model<PaymentDocument> | undefined) ??
  model<PaymentDocument>('Payment', paymentSchema);
