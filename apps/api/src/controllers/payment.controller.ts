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
import { UTILITY_TYPES, type UtilityType } from '../models/utilityAccount.model.js';
import { buildSimplePdf, type PdfLine } from '../utils/pdf.js';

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

export async function getPaymentHistory(req: Request, res: Response): Promise<void> {
  try {
    const errors: string[] = [];
    const filter: Record<string, unknown> = {};

    const rawUserId = req.query.userId ?? req.query.user;
    let userId: mongoose.Types.ObjectId | undefined;
    if (rawUserId !== undefined) {
      if (typeof rawUserId !== 'string' || !mongoose.isValidObjectId(rawUserId)) {
        errors.push('userId query parameter must be a valid ObjectId.');
      } else {
        userId = new mongoose.Types.ObjectId(rawUserId);
        filter.userId = userId;
      }
    }

    let page = 1;
    if (req.query.page !== undefined) {
      const parsedPage = Number(req.query.page);
      if (!Number.isInteger(parsedPage) || parsedPage < 1) {
        errors.push('page must be a positive integer.');
      } else {
        page = parsedPage;
      }
    }

    let limit = 10;
    if (req.query.limit !== undefined) {
      const parsedLimit = Number(req.query.limit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
        errors.push('limit must be an integer between 1 and 100.');
      } else {
        limit = parsedLimit;
      }
    }

    if (req.query.status !== undefined) {
      if (typeof req.query.status !== 'string') {
        errors.push(`status must be one of: ${PAYMENT_STATUSES.join(', ')}.`);
      } else {
        const status = req.query.status.trim().toLowerCase();
        if (!PAYMENT_STATUSES.includes(status as PaymentStatus)) {
          errors.push(`status must be one of: ${PAYMENT_STATUSES.join(', ')}.`);
        } else {
          filter.status = status;
        }
      }
    }

    if (req.query.paymentMethod !== undefined) {
      if (typeof req.query.paymentMethod !== 'string') {
        errors.push(`paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}.`);
      } else {
        const method = req.query.paymentMethod.trim().toLowerCase();
        if (!PAYMENT_METHODS.includes(method as PaymentMethod)) {
          errors.push(`paymentMethod must be one of: ${PAYMENT_METHODS.join(', ')}.`);
        } else {
          filter.paymentMethod = method;
        }
      }
    }

    let startDate: Date | null = null;
    if (req.query.startDate !== undefined) {
      startDate = parseDate(req.query.startDate);
      if (!startDate) {
        errors.push('startDate must be a valid date.');
      }
    }

    let endDate: Date | null = null;
    if (req.query.endDate !== undefined) {
      endDate = parseDate(req.query.endDate);
      if (!endDate) {
        errors.push('endDate must be a valid date.');
      }
    }

    if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
      errors.push('endDate must be on or after startDate.');
    }

    if (startDate || endDate) {
      const dateFilter: Record<string, Date> = {};
      if (startDate) {
        dateFilter.$gte = startDate;
      }
      if (endDate) {
        dateFilter.$lte = endDate;
      }
      filter.paymentDate = dateFilter;
    }

    let utilityType: UtilityType | undefined;
    if (req.query.utilityType !== undefined) {
      if (typeof req.query.utilityType !== 'string') {
        errors.push(`utilityType must be one of: ${UTILITY_TYPES.join(', ')}.`);
      } else {
        const normalized = req.query.utilityType.trim().toLowerCase();
        if (!UTILITY_TYPES.includes(normalized as UtilityType)) {
          errors.push(`utilityType must be one of: ${UTILITY_TYPES.join(', ')}.`);
        } else {
          utilityType = normalized as UtilityType;
        }
      }
    }

    let sortOrder: 1 | -1 = -1;
    if (req.query.sortOrder !== undefined) {
      if (req.query.sortOrder === 'asc') {
        sortOrder = 1;
      } else if (req.query.sortOrder === 'desc') {
        sortOrder = -1;
      } else {
        errors.push('sortOrder must be either "asc" or "desc".');
      }
    }

    if (errors.length > 0) {
      res.status(400).json({
        success: false,
        message: 'Invalid query parameters',
        errors,
      });
      return;
    }

    if (utilityType) {
      const billFilter: Record<string, unknown> = { utilityType };
      if (userId) {
        billFilter.userId = userId;
      }
      const matchingBillIds = await Bill.find(billFilter).distinct('_id');
      if (matchingBillIds.length === 0) {
        res.status(200).json({
          success: true,
          message: 'Payment history retrieved successfully',
          data: [],
          pagination: {
            totalRecords: 0,
            currentPage: page,
            totalPages: 0,
            limit,
          },
        });
        return;
      }
      filter.billId = { $in: matchingBillIds };
    }

    const skip = (page - 1) * limit;
    const [payments, totalRecords] = await Promise.all([
      Payment.find(filter)
        .populate('billId', 'billNumber title utilityType amount currency dueDate status')
        .sort({ paymentDate: sortOrder })
        .skip(skip)
        .limit(limit)
        .lean(),
      Payment.countDocuments(filter),
    ]);

    const totalPages = totalRecords === 0 ? 0 : Math.ceil(totalRecords / limit);

    res.status(200).json({
      success: true,
      message: 'Payment history retrieved successfully',
      data: payments,
      pagination: {
        totalRecords,
        currentPage: page,
        totalPages,
        limit,
      },
    });
  } catch (error) {
    console.error('Error fetching payment history:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}

export async function getPaymentDetails(req: Request, res: Response): Promise<void> {
  try {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(400).json({
        success: false,
        message: 'Invalid payment ID.',
      });
      return;
    }

    const rawUserId = req.query.userId ?? req.query.user;
    let userId: mongoose.Types.ObjectId | undefined;
    if (rawUserId !== undefined) {
      if (typeof rawUserId !== 'string' || !mongoose.isValidObjectId(rawUserId)) {
        res.status(400).json({
          success: false,
          message: 'userId query parameter must be a valid ObjectId.',
        });
        return;
      }
      userId = new mongoose.Types.ObjectId(rawUserId);
    }

    const payment = await Payment.findById(id)
      .populate('billId', 'billNumber title utilityType amount currency dueDate status paidDate')
      .lean();

    if (!payment) {
      res.status(404).json({
        success: false,
        message: 'Payment not found.',
      });
      return;
    }

    if (userId && !payment.userId.equals(userId)) {
      res.status(403).json({
        success: false,
        message: 'You are not authorized to access this payment.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Payment details retrieved successfully',
      data: payment,
    });
  } catch (error) {
    if (error instanceof mongoose.Error.CastError) {
      res.status(400).json({
        success: false,
        message: `Invalid value for field "${error.path}".`,
      });
      return;
    }

    console.error('Error fetching payment details:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}

const ALLOWED_STATUS_TRANSITIONS: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = {
  pending: ['successful', 'failed'],
  successful: ['refunded'],
  failed: [],
  refunded: [],
};

export async function updatePaymentStatus(req: Request, res: Response): Promise<void> {
  try {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(400).json({
        success: false,
        message: 'Invalid payment ID.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      status?: unknown;
      userId?: unknown;
      user?: unknown;
      notes?: unknown;
    };

    const nextStatus = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';
    if (!PAYMENT_STATUSES.includes(nextStatus as PaymentStatus)) {
      res.status(400).json({
        success: false,
        message: `status must be one of: ${PAYMENT_STATUSES.join(', ')}.`,
      });
      return;
    }

    const rawUserId = body.userId ?? body.user ?? req.query.userId ?? req.query.user;
    let userId: mongoose.Types.ObjectId | undefined;
    if (rawUserId !== undefined) {
      if (typeof rawUserId !== 'string' || !mongoose.isValidObjectId(rawUserId)) {
        res.status(400).json({
          success: false,
          message: 'A valid userId ObjectId is required.',
        });
        return;
      }
      userId = new mongoose.Types.ObjectId(rawUserId);
    }

    const payment = await Payment.findById(id);
    if (!payment) {
      res.status(404).json({
        success: false,
        message: 'Payment not found.',
      });
      return;
    }

    if (userId && !payment.userId.equals(userId)) {
      res.status(403).json({
        success: false,
        message: 'You are not authorized to update this payment.',
      });
      return;
    }

    const currentStatus = payment.status;
    if (currentStatus === nextStatus) {
      res.status(400).json({
        success: false,
        message: `Payment is already in "${currentStatus}" status.`,
      });
      return;
    }

    const allowedNext = ALLOWED_STATUS_TRANSITIONS[currentStatus];
    if (!allowedNext.includes(nextStatus as PaymentStatus)) {
      res.status(400).json({
        success: false,
        message: `Invalid status transition from "${currentStatus}" to "${nextStatus}".`,
      });
      return;
    }

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        payment.status = nextStatus as PaymentStatus;
        if (typeof body.notes === 'string') {
          payment.notes = body.notes.trim().slice(0, 500);
        }
        await payment.save({ session });

        if (nextStatus === 'successful') {
          await Bill.findByIdAndUpdate(
            payment.billId,
            { $set: { status: 'paid', paidDate: payment.paymentDate } },
            { session },
          );
        } else if (currentStatus === 'successful' && nextStatus === 'refunded') {
          await Bill.findByIdAndUpdate(
            payment.billId,
            { $set: { status: 'unpaid' }, $unset: { paidDate: '' } },
            { session },
          );
        }
      });

      res.status(200).json({
        success: true,
        message: 'Payment status updated successfully',
        data: payment,
      });
    } finally {
      await session.endSession();
    }
  } catch (error) {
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

    console.error('Error updating payment status:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}

const PAYMENT_METHOD_LABELS: Readonly<Record<PaymentMethod, string>> = {
  card: 'Card',
  bank_transfer: 'Bank Transfer',
  upi: 'UPI',
  cash: 'Cash',
  wallet: 'Wallet',
  other: 'Other',
};

export function getSupportedPaymentMethods(_req: Request, res: Response): void {
  const methods = PAYMENT_METHODS.map((value) => ({
    value,
    label: PAYMENT_METHOD_LABELS[value],
  }));

  res.status(200).json({
    success: true,
    message: 'Supported payment methods retrieved successfully',
    data: methods,
  });
}

function buildReceiptNumber(paymentId: string, paymentDate: Date): string {
  const yyyy = paymentDate.getUTCFullYear();
  const mm = String(paymentDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(paymentDate.getUTCDate()).padStart(2, '0');
  const suffix = paymentId.slice(-8).toUpperCase();
  return `BW-RCPT-${yyyy}${mm}${dd}-${suffix}`;
}

export async function generatePaymentReceipt(req: Request, res: Response): Promise<void> {
  try {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(400).json({
        success: false,
        message: 'Invalid payment ID.',
      });
      return;
    }

    const rawUserId = req.query.userId ?? req.query.user;
    let userId: mongoose.Types.ObjectId | undefined;
    if (rawUserId !== undefined) {
      if (typeof rawUserId !== 'string' || !mongoose.isValidObjectId(rawUserId)) {
        res.status(400).json({
          success: false,
          message: 'userId query parameter must be a valid ObjectId.',
        });
        return;
      }
      userId = new mongoose.Types.ObjectId(rawUserId);
    }

    const payment = await Payment.findById(id)
      .populate('billId', 'billNumber title utilityType amount currency dueDate status')
      .populate('userId', 'name fullName email')
      .lean();

    if (!payment) {
      res.status(404).json({
        success: false,
        message: 'Payment not found.',
      });
      return;
    }

    const populatedUser = payment.userId as unknown as {
      _id?: mongoose.Types.ObjectId;
      name?: string;
      fullName?: string;
      email?: string;
    };
    const ownerId =
      populatedUser && populatedUser._id ? populatedUser._id : (payment.userId as mongoose.Types.ObjectId);

    if (userId && !ownerId.equals(userId)) {
      res.status(403).json({
        success: false,
        message: 'You are not authorized to download this receipt.',
      });
      return;
    }

    if (payment.status !== 'successful') {
      res.status(400).json({
        success: false,
        message: 'Receipts can only be generated for successful payments.',
      });
      return;
    }

    const receiptNumber = buildReceiptNumber(String(payment._id), new Date(payment.paymentDate));
    const bill = payment.billId as unknown as {
      billNumber?: string;
      title?: string;
      utilityType?: string;
      dueDate?: Date;
      status?: string;
    } | null;

    const customerName = populatedUser?.name ?? populatedUser?.fullName ?? 'N/A';
    const customerEmail = populatedUser?.email ?? 'N/A';

    const lines: PdfLine[] = [
      { text: 'BillWise - Payment Receipt', size: 18, bold: true, spacingAfter: 16 },
      { text: `Receipt Number: ${receiptNumber}`, size: 11, bold: true },
      { text: `Transaction ID: ${payment.transactionId}`, size: 11 },
      { text: `Payment Date: ${new Date(payment.paymentDate).toISOString().split('T')[0]}`, size: 11 },
      { text: `Status: ${payment.status.toUpperCase()}`, size: 11, spacingAfter: 14 },
      { text: 'Payment Details', size: 13, bold: true, spacingAfter: 8 },
      { text: `Amount Paid: ${payment.currency} ${payment.amount.toFixed(2)}`, size: 11 },
      { text: `Payment Method: ${PAYMENT_METHOD_LABELS[payment.paymentMethod]}`, size: 11, spacingAfter: 14 },
      { text: 'Customer Details', size: 13, bold: true, spacingAfter: 8 },
      { text: `Name: ${customerName}`, size: 11 },
      { text: `Email: ${customerEmail}`, size: 11, spacingAfter: 14 },
    ];

    if (bill && typeof bill === 'object') {
      lines.push({ text: 'Utility Bill Details', size: 13, bold: true, spacingAfter: 8 });
      if (bill.title) {
        lines.push({ text: `Bill Title: ${bill.title}`, size: 11 });
      }
      if (bill.billNumber) {
        lines.push({ text: `Bill Number: ${bill.billNumber}`, size: 11 });
      }
      if (bill.utilityType) {
        lines.push({ text: `Utility Type: ${bill.utilityType.toUpperCase()}`, size: 11 });
      }
      if (bill.dueDate) {
        lines.push({ text: `Due Date: ${new Date(bill.dueDate).toISOString().split('T')[0]}`, size: 11 });
      }
    }

    const pdfBuffer = buildSimplePdf(lines);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="receipt-${receiptNumber}.pdf"`);
    res.setHeader('X-Receipt-Number', receiptNumber);
    res.status(200).send(pdfBuffer);
  } catch (error) {
    if (error instanceof mongoose.Error.CastError) {
      res.status(400).json({
        success: false,
        message: `Invalid value for field "${error.path}".`,
      });
      return;
    }

    console.error('Error generating payment receipt:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
}
