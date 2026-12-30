import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db.js';
import { Alert } from '../models/alert.model.js';

// Run from apps/api with npx tsx src/migrations/097-alert.ts
async function migrate() {
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  try {
    await connectDatabase();
    await Alert.createCollection();
    await Alert.createIndexes();
  } finally {
    await mongoose.disconnect();
  }
}

migrate().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
