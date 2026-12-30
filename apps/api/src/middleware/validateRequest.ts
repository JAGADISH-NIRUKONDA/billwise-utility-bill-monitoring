import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from './errorHandler.js';

export type FieldType = 'string' | 'number' | 'boolean';

export interface FieldRule {
  type: FieldType;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  pattern?: RegExp;
  format?: 'email';
}

export type ValidationSchema = Record<string, FieldRule>;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates `req.body` against a declarative field schema.
 * Forwards a 400 `AppError` to the centralized error handler on failure.
 */
export function validateBody(schema: ValidationSchema): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!isPlainObject(req.body)) {
      next(new AppError('Validation failed: Request body must be a JSON object', 400));
      return;
    }

    const errors: string[] = [];

    for (const [field, rule] of Object.entries(schema)) {
      const value = req.body[field];
      const isMissing =
        value === undefined ||
        value === null ||
        (typeof value === 'string' && value.trim() === '');

      if (isMissing) {
        if (rule.required) {
          errors.push(`${field} is required`);
        }
        continue;
      }

      if (rule.type === 'string') {
        if (typeof value !== 'string') {
          errors.push(`${field} must be a string`);
          continue;
        }
        const trimmed = value.trim();
        if (rule.minLength !== undefined && trimmed.length < rule.minLength) {
          errors.push(`${field} must be at least ${rule.minLength} characters`);
        }
        if (rule.maxLength !== undefined && trimmed.length > rule.maxLength) {
          errors.push(`${field} must be at most ${rule.maxLength} characters`);
        }
        if (rule.format === 'email' && !EMAIL_REGEX.test(trimmed)) {
          errors.push(`${field} must be a valid email address`);
        }
        if (rule.pattern) {
          rule.pattern.lastIndex = 0;
          const matches = rule.pattern.test(trimmed);
          rule.pattern.lastIndex = 0;
          if (!matches) {
            errors.push(`${field} has an invalid format`);
          }
        }
      } else if (rule.type === 'number') {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          errors.push(`${field} must be a valid number`);
          continue;
        }
        if (rule.min !== undefined && value < rule.min) {
          errors.push(`${field} must be at least ${rule.min}`);
        }
        if (rule.max !== undefined && value > rule.max) {
          errors.push(`${field} must be at most ${rule.max}`);
        }
      } else if (rule.type === 'boolean') {
        if (typeof value !== 'boolean') {
          errors.push(`${field} must be a boolean`);
        }
      }
    }

    if (errors.length > 0) {
      next(new AppError(`Validation failed: ${errors.join('; ')}`, 400));
      return;
    }

    next();
  };
}
