import type { RequestHandler } from 'express';
import { Types } from 'mongoose';
import { AppError } from './errorHandler.js';
import { User } from '../models/user.model.js';
import { verifyAccessToken } from '../utils/jwt.js';

export const requireActiveUser: RequestHandler = async (req, res, next) => {
  let owner: Types.ObjectId;
  try {
    const token = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '')?.[1];
    if (!token) throw new Error();
    const claims = verifyAccessToken(token);
    owner = new Types.ObjectId(claims.userId);
  } catch {
    return next(new AppError('Sign in to access your account.', 401));
  }
  try {
    if (!await User.exists({ _id: owner, status: 'active' })) throw new AppError('Account unavailable.', 403);
    res.locals.owner = owner;
    Object.assign(req, { user: { id: owner.toString() } });
    next();
  } catch (error) {
    next(error instanceof AppError ? error : new AppError('Unable to verify account.', 500));
  }
};
