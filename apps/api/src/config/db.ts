import mongoose from 'mongoose';

/**
 * Connects to MongoDB using `process.env.MONGODB_URI`.
 * Reuses an existing active connection to avoid duplicate connections.
 */
export async function connectDatabase(mongoUri = process.env.MONGODB_URI?.trim()): Promise<void> {
  if (mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) {
    return;
  }

  if (!mongoUri) {
    throw new Error('MONGODB_URI environment variable is not set.');
  }

  try {
    await mongoose.connect(mongoUri);
    console.log('Connected to MongoDB');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown connection error';
    throw new Error(`Failed to connect to MongoDB: ${message}`);
  }
}
