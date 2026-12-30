import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Consumption, units } from '../models/consumption.js';

const router = Router();
type AuthRequest = Request & { user?: { id?: string } };

router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const user = req.user?.id;
    if (!mongoose.isObjectIdOrHexString(user)) {
      throw new AppError('Authentication required.', 401);
    }

    const { utility, quantity, notes, date = new Date().toISOString().slice(0, 10) } = req.body ?? {};
    if (typeof utility !== 'string' || !Object.hasOwn(units, utility)) {
      throw new AppError('Choose electricity, water or gas.', 400);
    }
    if (typeof quantity !== 'number' && typeof quantity !== 'string') {
      throw new AppError('A numeric quantity is required.', 400);
    }
    if (notes !== undefined && typeof notes !== 'string') {
      throw new AppError('Notes must be text.', 400);
    }
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
      throw new AppError('Provide a valid date in YYYY-MM-DD format.', 400);
    }

    const record = await Consumption.create({
      user, utility, quantity, notes,
      unit: units[utility as keyof typeof units][0],
      periodStart: date,
      periodEnd: date,
    });
    res.status(201).json({ message: 'Consumption recorded successfully.', data: record });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return next(new AppError('Provide a finite, non-negative consumption quantity.', 400));
    }
    if (error instanceof Error && 'code' in error && error.code === 11000) {
      return next(new AppError('Consumption already recorded for this utility and date.', 409));
    }
    next(error);
  }
});

export default router;
