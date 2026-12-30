import dotenv from 'dotenv';

dotenv.config();

export interface EnvConfig {
  port: number;
  mongoUri: string;
  corsOrigin: string;
  jwtSecret: string;
}

const DEFAULT_PORT = 4000;
const DEFAULT_CORS_ORIGIN = 'http://localhost:5173';

/**
 * Validates required and optional backend environment variables.
 * Throws a descriptive error without exposing secret values.
 */
export function validateEnv(): EnvConfig {
  const errors: string[] = [];

  const rawMongoUri = process.env.MONGODB_URI?.trim();
  if (!rawMongoUri) {
    errors.push('MONGODB_URI is required.');
  } else if (!rawMongoUri.startsWith('mongodb://') && !rawMongoUri.startsWith('mongodb+srv://')) {
    errors.push('MONGODB_URI must start with "mongodb://" or "mongodb+srv://".');
  }

  let port = DEFAULT_PORT;
  const rawPort = process.env.PORT?.trim();
  if (rawPort) {
    const parsedPort = Number(rawPort);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      errors.push('PORT must be an integer between 1 and 65535.');
    } else {
      port = parsedPort;
    }
  }

  const corsOrigin = process.env.CORS_ORIGIN?.trim() || DEFAULT_CORS_ORIGIN;

  const rawJwtSecret = process.env.JWT_SECRET?.trim();
  if (!rawJwtSecret) {
    errors.push('JWT_SECRET is required.');
  } else if (rawJwtSecret.length < 16) {
    errors.push('JWT_SECRET must be at least 16 characters.');
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n- ${errors.join('\n- ')}`);
  }

  return {
    port,
    mongoUri: rawMongoUri!,
    corsOrigin,
    jwtSecret: rawJwtSecret!,
  };
}
