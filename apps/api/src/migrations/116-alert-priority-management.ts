import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db.js';
import { Alert } from '../models/alert.model.js';

// Run from apps/api with npx tsx src/migrations/116-alert-priority-management.ts
async function migrate() {
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  try {
    await connectDatabase();
    await Alert.createCollection();
    await Alert.createIndexes();

    const existing = await Alert.find({
      $or: [{ priorityHistory: { $exists: false } }, { priorityHistory: { $size: 0 } }],
    }).select('_id priority createdAt').lean();

    if (existing.length > 0) {
      await Alert.bulkWrite(
        existing.map(doc => ({
          updateOne: {
            filter: { _id: doc._id, $or: [{ priorityHistory: { $exists: false } }, { priorityHistory: { $size: 0 } }] },
            update: {
              $set: {
                priorityHistory: [{
                  toPriority: doc.priority,
                  reason: 'Backfilled initial alert priority',
                  source: 'AUTO',
                  changedAt: doc.createdAt ?? new Date(),
                }],
              },
            },
          },
        }))
      );
    }
  } finally {
    await mongoose.disconnect();
  }
}

migrate().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
