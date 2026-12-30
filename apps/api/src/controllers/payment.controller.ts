import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Bill } from '../models/bill.model.js';
import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  Payment,
  type PaymentMethod,
  type PaymentStatus,
} from '../models/payment.model.js';

interface RecordPaymentBody {
  userId?: unknown;
  user?: unknown;
  billId?: unknown;
  transactionId?: unknown;
  amount?: unknown;
  currency?: unknown;
  paymentMethod?: unknown;
  status?: unknown;
  paymentDate?: unknown;
  notes?: unknown;
}

function parseDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

export async function recordPayment(req: Request, res: Response): Promise<void> {
  try {
    const body = (req.body ?? {}) as RecordPaymentBody;
    const errors: string[] = [];

    const rawUserId = body.userId ?? body.user;
    if (typeof rawUserId !== 'string' || !mongoose.isValidObjectId(rawUserId)) {
      errors.push('A valid userId ObjectId is required.');
    }

    if (typeof body.billId !== 'string' || !mongoose.isValidObjectId(body.billId)) {
      errors.push('A valid billId ObjectId is required.');
    }

    const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim() : '';
    if (!transactionId) {
      errors.push('transactionId is required.');
    } else if (transactionId.length > 120) {
      errors.push('transactionId cannot exceed 120 characters.');
    }

    const amount = typeof body.amount === 'number' ? body.amount : Number.NaN;
    if (!Number.isFinite(amount) || amount <= 0) {
      errors.push('amount must be a positive finite number.');
    }

    let currency: string | undefined;
    if (body.currency !== undefined) {
      if (typeof body.currency !== 'string') {
        errors.push('currency must be a 3-letter ISO 4217 code.');
      } else {
        currency = body.currency.trim().toUpperCase();
        if (!/^[A-Z]{3}$/.test(currency)) {
          errors.push('currency must be a valid 3-letter ISO 4217 code.');
        }
      }
    }

    const paymentMethod =
      typeof body.paymentMethod === 'string' ? body.paymentMethod.trim().toLowerCase() : '';
    if (!PAYMENT_METHODS.includes(paymentMethod as PaymentMethod)) {
      errors.push(`paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}.`);
    }

    let status: PaymentStatus = 'pending';
    if (body.status !== undefined) {
      const normalizedStatus =
        typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';
      if (!PAYMENT_STATUSES.includes(normalizedStatus as PaymentStatus)) {
        errors.push(`status must be one of: ${PAYMENT_STATUSES.join(', ')}.`);
      } else {
        status = normalizedStatus as PaymentStatus;
      }
    }

    let paymentDate = new Date();
    if (body.paymentDate !== undefined) {
      const parsedDate = parseDate(body.paymentDate);
      if (!parsedDate) {
        errors.push('paymentDate must be a valid date.');
      } else {
        paymentDate = parsedDate;
      }
    }

    let notes: string | undefined;
    if (body.notes !== undefined) {
      if (typeof body.notes !== 'string') {
        errors.push('notes must be a string.');
      } else {
        notes = body.notes.trim();
        if (notes.length > 500) {
          errors.push('notes cannot exceed 500 characters.');
        }
      }
    }

    if (errors.length > 0) {
      res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors,
      });
      return;
    }

    const userId = new mongoose.Types.ObjectId(rawUserId as string);
    const billId = new mongoose.Types.ObjectId(body.billId as string);

    const bill = await Bill.findById(billId);
    if (!bill) {
      res.status(404).json({
        success: false,
        message: 'Bill not found.',
      });
      return;
    }

    if (!bill.userId.equals(userId)) {
      res.status(403).json({
        success: false,
        message: 'You are not authorized to record a payment for this bill.',
      });
      return;
    }

    if (bill.status === 'cancelled') {
      res.status(400).json({
        success: false,
        message: 'Cannot record a payment for a cancelled bill.',
      });
      return;
    }

    if (status === 'successful' && bill.status === 'paid') {
      res.status(409).json({
        success: false,
        message: 'This bill has already been paid.',
      });
      return;
    }

    const existingTransaction = await Payment.findOne({ transactionId }).lean();
    if (existingTransaction) {
      res.status(409).json({
        success: false,
        message: 'A payment with this transactionId already exists.',
      });
      return;
    }

    const session = await mongoose.startSession();
    try {
      let createdPayment: unknown;

      await session.withTransaction(async () => {
        const [payment] = await Payment.create(
          [
            {
              userId,
              billId,
              transactionId,
              amount,
              currency: currency ?? bill.currency ?? 'USD',
              paymentMethod: paymentMethod as PaymentMethod,
              status,
              paymentDate,
              notes,
            },
          ],
          { session },
        );

        if (status === 'successful') {
          bill.status = 'paid';
          bill.paidDate = paymentDate;
          await bill.save({ session });
        }

        createdPayment = payment;
      });

      res.status(201).json({
        success: true,
        message: 'Payment recorded successfully',
        data: createdPayment,
      });
    } finally {
      await session.endSession();
    }
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000
    ) {
      res.status(409).json({
        success: false,
        message: 'A payment with this transactionId already exists.',
      });
      return;
    }

    if (error instanceof mongoose.Error.ValidationError) {
      const validationErrors = Object.values(error.errors).map((err) => err.message);
      res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: validationErrors,
      });
      return;
    }

    if (error instanceof mongoose.Error.CastError) {
      res.status(400).json({
        success: false,
        message: `Invalid value for field "${error.path}".`,
      });
      return;
    }

    console.error('Error recording payment:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}
