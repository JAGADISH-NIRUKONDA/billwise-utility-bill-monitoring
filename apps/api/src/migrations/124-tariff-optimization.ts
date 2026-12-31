import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db.js';
import { Alert } from '../models/alert.model.js';
import { Notification } from '../models/notification.model.js';
import { TariffPlan, TariffPreference, TariffComparison } from '../models/tariff.model.js';

async function migrate() {
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  try {
    await connectDatabase();
    const models = [TariffPlan, TariffPreference, TariffComparison, Alert, Notification];
    await Promise.all(models.map(model => model.createCollection()));
    await Promise.all(models.map(model => model.createIndexes()));
  } finally {
    await mongoose.disconnect();
  }
}

migrate().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
