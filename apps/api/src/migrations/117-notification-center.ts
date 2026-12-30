import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db.js';
import { Notification } from '../models/notification.model.js';

// Run from apps/api with npx tsx src/migrations/117-notification-center.ts
async function migrate() {
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  try {
    await connectDatabase();
    await Notification.createCollection();
    await Notification.createIndexes();
  } finally {
    await mongoose.disconnect();
  }
}

migrate().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
