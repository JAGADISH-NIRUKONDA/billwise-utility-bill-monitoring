import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db.js';
import { Consumption } from '../models/consumption.js';

// Run from apps/api with npx tsx src/migrations/081-consumption.ts
async function migrate() {
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  try {
    await connectDatabase();
    await Consumption.createCollection();
    await Consumption.createIndexes();
  } finally {
    await mongoose.disconnect();
  }
}

migrate().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
