import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db.js';
import { Alert } from '../models/alert.model.js';
import { Budget } from '../models/budget.model.js';
import { Notification } from '../models/notification.model.js';

// Run from apps/api with npx tsx src/migrations/121-utility-budget-optimization.ts
async function migrate() {
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  try {
    await connectDatabase();
    await Promise.all([
      Budget.createCollection(),
      Alert.createCollection(),
      Notification.createCollection(),
    ]);
    await Promise.all([
      Budget.createIndexes(),
      Alert.createIndexes(),
      Notification.createIndexes(),
    ]);
  } finally {
    await mongoose.disconnect();
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
