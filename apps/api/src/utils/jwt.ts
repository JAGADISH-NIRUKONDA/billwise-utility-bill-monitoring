import jwt from 'jsonwebtoken';
import { validateEnv } from '../config/env.js';
import { USER_ROLES, type UserRole } from '../models/user.model.js';

export interface AccessTokenPayload {
  userId: string;
  role: UserRole;
}

const ACCESS_TOKEN_EXPIRES_IN = '1d';

function getJwtSecret(): string {
  return validateEnv().jwtSecret;
}

function isValidRole(role: unknown): role is UserRole {
  return typeof role === 'string' && (USER_ROLES as readonly string[]).includes(role);
}

/**
 * Signs a JWT access token for an authenticated user.
 */
export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(
    { userId: payload.userId, role: payload.role },
    getJwtSecret(),
    { expiresIn: ACCESS_TOKEN_EXPIRES_IN }
  );
}

/**
 * Verifies a JWT access token and validates its decoded payload.
 */
export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, getJwtSecret());

  if (typeof decoded !== 'object' || decoded === null) {
    throw new Error('Invalid token payload');
  }

  const { userId, role } = decoded as Record<string, unknown>;
  if (typeof userId !== 'string' || !userId.trim() || !isValidRole(role)) {
    throw new Error('Invalid token claims');
  }

  return { userId, role };
}
