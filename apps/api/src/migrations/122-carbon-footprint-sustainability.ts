import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db.js';
import { Alert } from '../models/alert.model.js';
import { CarbonGoal } from '../models/carbonGoal.model.js';
import { EmissionFactor } from '../models/emissionFactor.model.js';
import { Notification } from '../models/notification.model.js';

// Run from apps/api with npx tsx src/migrations/122-carbon-footprint-sustainability.ts
async function migrate() {
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  try {
    await connectDatabase();
    await Promise.all([
      EmissionFactor.createCollection(),
      CarbonGoal.createCollection(),
      Alert.createCollection(),
      Notification.createCollection(),
    ]);
    await Promise.all([
      EmissionFactor.createIndexes(),
      CarbonGoal.createIndexes(),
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
