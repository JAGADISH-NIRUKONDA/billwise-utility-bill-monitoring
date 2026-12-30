import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Consumption, units } from '../models/consumption.js';

const router = Router();
type AuthRequest = Request & { user?: { id?: string } };

function authenticatedUser(req: AuthRequest) {
  const user = req.user?.id;
  if (!user || !mongoose.isObjectIdOrHexString(user)) {
    throw new AppError('Authentication required.', 401);
  }
  return user;
}

function parseDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new AppError('Provide a valid date in YYYY-MM-DD format.', 400);
  }
  return new Date(value);
}

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);
    const allowed = ['search', 'utility', 'startDate', 'endDate', 'sort', 'page', 'limit'];
    for (const [key, value] of Object.entries(req.query)) {
      if (!allowed.includes(key) || typeof value !== 'string') {
        throw new AppError('Unknown or repeated query parameter.', 400);
      }
    }
    const { search, utility, startDate, endDate, sort = 'newest', page = '1', limit = '10' } =
      req.query as Record<string, string>;
    if (utility !== undefined && !Object.hasOwn(units, utility)) {
      throw new AppError('Choose electricity, water or gas.', 400);
    }
    if (sort !== 'newest' && sort !== 'oldest') {
      throw new AppError('Sort must be newest or oldest.', 400);
    }
    const skip = (Number(page) - 1) * Number(limit);
    if (!/^[1-9]\d*$/.test(page) || !/^[1-9]\d*$/.test(limit) || Number(limit) > 100 ||
        !Number.isSafeInteger(Number(page)) || !Number.isSafeInteger(skip)) {
      throw new AppError('Use a positive page and a limit from 1 to 100.', 400);
    }
    const start = startDate === undefined ? undefined : parseDate(startDate);
    const end = endDate === undefined ? undefined : parseDate(endDate);
    if (start && end && start > end) {
      throw new AppError('Start date must not exceed end date.', 400);
    }
    end?.setUTCHours(23, 59, 59, 999);
    const term = search?.trim();
    if (term && (term.length > 500 || term.includes('\0'))) {
      throw new AppError('Invalid notes search.', 400);
    }
    // Include any consumption period overlapping the requested UTC days.
    const filter = {
      user,
      ...(utility && { utility }),
      ...(start && { periodEnd: { $gte: start } }),
      ...(end && { periodStart: { $lte: end } }),
      ...(term && { notes: new RegExp(term.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'), 'i') }),
    };
    const direction = sort === 'newest' ? -1 : 1;
    const [data, totalRecords] = await Promise.all([
      Consumption.find(filter).sort({ periodStart: direction, _id: direction })
        .skip(skip).limit(Number(limit)).lean(),
      Consumption.countDocuments(filter),
    ]);
    res.json({ data, pagination: {
      page: Number(page), limit: Number(limit), totalRecords, totalPages: Math.ceil(totalRecords / Number(limit)),
    } });
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const user = authenticatedUser(req);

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
    const day = parseDate(date);

    const record = await Consumption.create({
      user, utility, quantity, notes,
      unit: units[utility as keyof typeof units][0],
      periodStart: day,
      periodEnd: day,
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
