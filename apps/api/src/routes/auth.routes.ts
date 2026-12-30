import { Router, type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validateRequest.js';
import { User } from '../models/user.model.js';
import { hashPassword } from '../utils/password.js';

const router = Router();

const registerSchema = {
  name: { type: 'string', required: true, minLength: 1, maxLength: 100 },
  email: { type: 'string', required: true, format: 'email' },
  password: { type: 'string', required: true, minLength: 8 },
} as const;

router.post(
  '/register',
  validateBody(registerSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, email, password } = req.body as {
        name: string;
        email: string;
        password: string;
      };

      const normalizedEmail = email.trim().toLowerCase();
      const existingUser = await User.findOne({ email: normalizedEmail });
      if (existingUser) {
        throw new AppError('Email is already registered.', 409);
      }

      const passwordHash = await hashPassword(password);
      const user = await User.create({
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
      });

      res.status(201).json({
        success: true,
        data: {
          id: user._id,
          name: user.name,
          email: user.email,
          createdAt: user.createdAt,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
