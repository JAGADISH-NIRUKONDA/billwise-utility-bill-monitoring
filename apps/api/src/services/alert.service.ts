import { Alert, type IAlert } from '../models/alert.model.js';

type NewAlert = Pick<IAlert, 'userId' | 'title' | 'message' | 'category' | 'priority'> &
  Partial<Pick<IAlert, 'billId' | 'consumptionId' | 'expiresAt' | 'reminderKey'>>;

export function isDuplicateAlert(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 11000;
}

export async function createAlert(input: NewAlert) {
  const { userId, title, message, category, priority, billId, consumptionId } = input;
  const identity = { userId, title: title.trim(), message: message.trim(), category, priority,
    billId: billId ?? null, consumptionId: consumptionId ?? null };
  const now = new Date();
  // Keep expired history. The unique index arbitrates simultaneous inserts.
  await Alert.updateOne(
    { ...identity, supersededAt: null, expiresAt: { $lte: now } },
    { $set: { supersededAt: now } }, { timestamps: false }
  );
  return Alert.create(input);
}
