import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db.js';
import { Alert } from '../models/alert.model.js';
import { Consumption } from '../models/consumption.js';
import { MeterReading } from '../models/meterReading.model.js';
import { Notification } from '../models/notification.model.js';
import { Reminder } from '../models/reminder.model.js';
import { SmartMeter } from '../models/smartMeter.model.js';

// Run from apps/api with npx tsx src/migrations/123-smart-meter-management.ts
async function migrate() {
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  try {
    await connectDatabase();
    await Promise.all([
      SmartMeter.createCollection(),
      MeterReading.createCollection(),
      Consumption.createCollection(),
      Alert.createCollection(),
      Notification.createCollection(),
      Reminder.createCollection(),
    ]);
    await Promise.all([
      SmartMeter.createIndexes(),
      MeterReading.createIndexes(),
      Consumption.createIndexes(),
      Alert.createIndexes(),
      Notification.createIndexes(),
      Reminder.createIndexes(),
    ]);
  } finally {
    await mongoose.disconnect();
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
