import crypto from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { Alert } from '../models/alert.model.js';
import { Consumption, units } from '../models/consumption.js';
import {
  METER_READING_TYPES, MeterReading,
  type IMeterReading, type MeterReadingType,
} from '../models/meterReading.model.js';
import {
  METER_STATUSES, METER_UTILITIES, SmartMeter,
  type ISmartMeter, type MeterStatus, type MeterUtility,
} from '../models/smartMeter.model.js';
import { createAlert, isDuplicateAlert } from './alert.service.js';
import { calculateAutomaticPriority } from './alert-priority.service.js';
import { createNotification } from './notification.service.js';
import { createReminder } from './reminder.service.js';

const dayMs = 86400000;
const round3 = (v: number) => Math.round((v + Number.EPSILON) * 1000) / 1000;
const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export type MeterHealthStatus = 'healthy' | 'attention' | 'critical';

export interface MeterHealthReport {
  status: MeterHealthStatus;
  reasons: string[];
  missingReadings: boolean;
  maintenanceOverdue: boolean;
  recentAnomalyCount: number;
  daysSinceLastReading: number | null;
}

export function generateInternalMeterId(utility: MeterUtility): string {
  const prefix = utility === 'electricity' ? 'ELEC' : utility === 'water' ? 'WATR' : 'GAS';
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `SM-${prefix}-${suffix}`;
}

function parseOwnerId(userId: string): Types.ObjectId {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new AppError('Authentication required.', 401);
  }
  return new Types.ObjectId(userId);
}

function parseMeterObjectId(id: string, label = 'meter ID'): Types.ObjectId {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(`Invalid ${label}.`, 400);
  }
  return new Types.ObjectId(id);
}

function parseIsoDay(raw: unknown, fieldName = 'readingDate'): Date {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) ||
      !Number.isFinite(Date.parse(raw)) ||
      new Date(`${raw}T00:00:00.000Z`).toISOString().slice(0, 10) !== raw) {
    throw new AppError(`${fieldName} must be in YYYY-MM-DD format.`, 400);
  }
  return new Date(`${raw}T00:00:00.000Z`);
}

function normalizeUnitForUtility(utility: MeterUtility, rawUnit?: unknown): string {
  const allowed = units[utility] as readonly string[];
  if (rawUnit === undefined || rawUnit === null || rawUnit === '') {
    return allowed[0];
  }
  if (typeof rawUnit !== 'string') {
    throw new AppError('Invalid measurement unit.', 400);
  }
  const normalized = rawUnit.trim() === 'm3' ? 'm³' : rawUnit.trim();
  if (!allowed.includes(normalized)) {
    throw new AppError(`Unit for ${utility} must be one of: ${allowed.join(', ')}.`, 400);
  }
  return normalized;
}

export function evaluateMeterHealth(
  meter: Pick<ISmartMeter, 'status' | 'isArchived' | 'lastReadingDate' | 'scheduledMaintenanceAt' | 'maintenanceLogs'>,
  readings: Array<Pick<IMeterReading, 'isAbnormal' | 'readingDate'>>,
  now = new Date(),
): MeterHealthReport {
  const reasons: string[] = [];
  let status: MeterHealthStatus = 'healthy';
  let missingReadings = false;
  let maintenanceOverdue = false;

  const daysSinceLastReading = meter.lastReadingDate
    ? Math.max(0, Math.floor((now.getTime() - new Date(meter.lastReadingDate).getTime()) / dayMs))
    : null;

  const openOverdueLogs = (meter.maintenanceLogs ?? []).some(
    log => log.status === 'scheduled' && new Date(log.scheduledAt).getTime() < now.getTime(),
  );
  if (openOverdueLogs || (meter.scheduledMaintenanceAt && new Date(meter.scheduledMaintenanceAt).getTime() < now.getTime())) {
    maintenanceOverdue = true;
    reasons.push('Scheduled maintenance is overdue.');
    status = 'attention';
  }

  if (meter.status === 'faulty') {
    status = 'critical';
    reasons.push('Meter is currently marked faulty.');
  } else if (meter.status === 'maintenance') {
    if (status === 'healthy') status = 'attention';
    reasons.push('Meter is under maintenance.');
  } else if (meter.status === 'inactive' || meter.isArchived) {
    reasons.push('Meter is inactive or archived.');
  }

  if (meter.status === 'active' && !meter.isArchived) {
    if (daysSinceLastReading !== null && daysSinceLastReading > 30) {
      missingReadings = true;
      if (status === 'healthy') status = 'attention';
      reasons.push(`No manual reading logged in ${daysSinceLastReading} days.`);
    } else if (daysSinceLastReading === null) {
      reasons.push('No readings recorded yet (manual submission required).');
    }
  }

  const recentAbnormal = readings.filter(r => r.isAbnormal).length;
  if (recentAbnormal > 0) {
    if (status === 'healthy') status = 'attention';
    reasons.push(`${recentAbnormal} abnormal reading(s) detected.`);
  }

  if (reasons.length === 0) {
    reasons.push('Readings up to date and within normal range.');
  }

  return {
    status,
    reasons,
    missingReadings,
    maintenanceOverdue,
    recentAnomalyCount: recentAbnormal,
    daysSinceLastReading,
  };
}

export async function registerMeter(userId: string, raw: Record<string, unknown>) {
  const ownerId = parseOwnerId(userId);
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > 120) {
    throw new AppError('Meter name is required (max 120 chars).', 400);
  }

  const utilityRaw = typeof raw.utility === 'string' ? raw.utility.trim().toLowerCase() : '';
  if (!(METER_UTILITIES as readonly string[]).includes(utilityRaw)) {
    throw new AppError(`Utility must be one of: ${METER_UTILITIES.join(', ')}.`, 400);
  }
  const utility = utilityRaw as MeterUtility;
  const unit = normalizeUnitForUtility(utility, raw.unit);

  const statusRaw = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : 'active';
  if (!(METER_STATUSES as readonly string[]).includes(statusRaw)) {
    throw new AppError(`Status must be one of: ${METER_STATUSES.join(', ')}.`, 400);
  }
  const status = statusRaw as MeterStatus;

  const initialReading = raw.initialReading !== undefined ? Number(raw.initialReading) : 0;
  if (!Number.isFinite(initialReading) || initialReading < 0) {
    throw new AppError('initialReading must be a non-negative finite number.', 400);
  }

  const serialNumber = typeof raw.serialNumber === 'string' && raw.serialNumber.trim()
    ? raw.serialNumber.trim()
    : undefined;
  const location = typeof raw.location === 'string' && raw.location.trim()
    ? raw.location.trim()
    : undefined;
  const manufacturer = typeof raw.manufacturer === 'string' && raw.manufacturer.trim()
    ? raw.manufacturer.trim()
    : undefined;
  const notes = typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : undefined;

  const internalMeterId = generateInternalMeterId(utility);
  const meter = await SmartMeter.create({
    userId: ownerId,
    internalMeterId,
    ...(serialNumber ? { serialNumber } : {}),
    name,
    utility,
    unit: unit as ISmartMeter['unit'],
    ...(location ? { location } : {}),
    ...(manufacturer ? { manufacturer } : {}),
    status,
    initialReading: round3(initialReading),
    lastReadingValue: round3(initialReading),
    replacementCount: 0,
    isArchived: false,
    ...(notes ? { notes } : {}),
  });

  return meter;
}

export async function listMeters(
  userId: string,
  query: {
    search?: string;
    utility?: string;
    status?: string;
    includeArchived?: string;
    sortBy?: string;
    sortOrder?: string;
    page?: string;
    limit?: string;
  } = {},
) {
  const ownerId = parseOwnerId(userId);
  const includeArchived = query.includeArchived === 'true';

  const filter: Record<string, unknown> = { userId: ownerId };
  if (!includeArchived) {
    filter.isArchived = false;
  }

  if (query.utility && query.utility !== 'all') {
    const u = query.utility.trim().toLowerCase();
    if (!(METER_UTILITIES as readonly string[]).includes(u)) {
      throw new AppError(`Utility filter must be one of: all, ${METER_UTILITIES.join(', ')}.`, 400);
    }
    filter.utility = u;
  }

  if (query.status && query.status !== 'all') {
    const s = query.status.trim().toLowerCase();
    if (!(METER_STATUSES as readonly string[]).includes(s)) {
      throw new AppError(`Status filter must be one of: all, ${METER_STATUSES.join(', ')}.`, 400);
    }
    filter.status = s;
  }

  if (query.search?.trim()) {
    const safe = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = { $regex: safe, $options: 'i' };
    filter.$or = [{ name: rx }, { internalMeterId: rx }, { serialNumber: rx }, { location: rx }];
  }

  const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit ?? '12', 10) || 12));
  const sortField = ['createdAt', 'name', 'lastReadingDate', 'status'].includes(query.sortBy ?? '')
    ? (query.sortBy as string)
    : 'createdAt';
  const sortOrder = query.sortOrder === 'asc' ? 1 : -1;

  const [meters, totalRecords, allOwnerMeters] = await Promise.all([
    SmartMeter.find(filter)
      .sort({ [sortField]: sortOrder, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    SmartMeter.countDocuments(filter),
    SmartMeter.find({ userId: ownerId, isArchived: false }).select('status utility').lean(),
  ]);

  const meterIds = meters.map(m => m._id);
  const readings = meterIds.length
    ? await MeterReading.find({ userId: ownerId, meterId: { $in: meterIds } })
        .sort({ readingDate: -1 })
        .lean()
    : [];

  const readingsByMeter = new Map<string, typeof readings>();
  for (const r of readings) {
    const key = r.meterId.toString();
    const list = readingsByMeter.get(key) ?? [];
    list.push(r);
    readingsByMeter.set(key, list);
  }

  const enriched = meters.map(meter => {
    const meterReadings = readingsByMeter.get(meter._id.toString()) ?? [];
    return {
      ...meter,
      health: evaluateMeterHealth(meter, meterReadings),
      readingCount: meterReadings.length,
    };
  });

  const summary = {
    total: allOwnerMeters.length,
    active: allOwnerMeters.filter(m => m.status === 'active').length,
    inactive: allOwnerMeters.filter(m => m.status === 'inactive').length,
    faulty: allOwnerMeters.filter(m => m.status === 'faulty').length,
    maintenance: allOwnerMeters.filter(m => m.status === 'maintenance').length,
  };

  return {
    data: enriched,
    summary,
    pagination: {
      totalRecords,
      currentPage: page,
      totalPages: totalRecords === 0 ? 0 : Math.ceil(totalRecords / limit),
      limit,
    },
  };
}

export async function getMeterDetails(userId: string, meterId: string) {
  const ownerId = parseOwnerId(userId);
  const id = parseMeterObjectId(meterId);

  const meter = await SmartMeter.findOne({ _id: id, userId: ownerId }).lean();
  if (!meter) {
    throw new AppError('Smart meter not found.', 404);
  }

  const readings = await MeterReading.find({ userId: ownerId, meterId: id })
    .sort({ readingDate: -1, createdAt: -1 })
    .lean();

  return {
    meter,
    health: evaluateMeterHealth(meter, readings),
    readings,
    maintenanceLogs: [...(meter.maintenanceLogs ?? [])].sort(
      (a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime(),
    ),
  };
}

export async function updateMeter(userId: string, meterId: string, raw: Record<string, unknown>) {
  const ownerId = parseOwnerId(userId);
  const id = parseMeterObjectId(meterId);

  const meter = await SmartMeter.findOne({ _id: id, userId: ownerId });
  if (!meter) {
    throw new AppError('Smart meter not found.', 404);
  }

  if (raw.name !== undefined) {
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name || name.length > 120) {
      throw new AppError('Meter name must be 1-120 characters.', 400);
    }
    meter.name = name;
  }
  if (raw.location !== undefined) {
    meter.location = typeof raw.location === 'string' ? raw.location.trim() : '';
  }
  if (raw.manufacturer !== undefined) {
    meter.manufacturer = typeof raw.manufacturer === 'string' ? raw.manufacturer.trim() : '';
  }
  if (raw.serialNumber !== undefined) {
    meter.serialNumber = typeof raw.serialNumber === 'string' ? raw.serialNumber.trim() : '';
  }
  if (raw.notes !== undefined) {
    meter.notes = typeof raw.notes === 'string' ? raw.notes.trim() : '';
  }
  if (raw.status !== undefined) {
    const status = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : '';
    if (!(METER_STATUSES as readonly string[]).includes(status)) {
      throw new AppError(`Status must be one of: ${METER_STATUSES.join(', ')}.`, 400);
    }
    meter.status = status as MeterStatus;
  }

  return meter.save();
}

export async function archiveMeter(userId: string, meterId: string) {
  const ownerId = parseOwnerId(userId);
  const id = parseMeterObjectId(meterId);

  const meter = await SmartMeter.findOne({ _id: id, userId: ownerId });
  if (!meter) {
    throw new AppError('Smart meter not found.', 404);
  }

  meter.isArchived = true;
  meter.archivedAt = new Date();
  meter.status = 'inactive';
  return meter.save();
}

export async function submitMeterReading(
  userId: string,
  meterId: string,
  raw: {
    readingDate?: unknown;
    readingValue?: unknown;
    readingType?: unknown;
    finalOldReading?: unknown;
    notes?: unknown;
  },
) {
  const ownerId = parseOwnerId(userId);
  const id = parseMeterObjectId(meterId);

  const meter = await SmartMeter.findOne({ _id: id, userId: ownerId });
  if (!meter) {
    throw new AppError('Smart meter not found.', 404);
  }
  if (meter.isArchived) {
    throw new AppError('Cannot record readings on an archived smart meter.', 400);
  }

  const readingDate = parseIsoDay(raw.readingDate, 'readingDate');
  const readingValue = Number(raw.readingValue);
  if (!Number.isFinite(readingValue) || readingValue < 0) {
    throw new AppError('readingValue must be a non-negative finite number.', 400);
  }

  const rawType = typeof raw.readingType === 'string' ? raw.readingType.trim().toLowerCase() : 'regular';
  if (!(METER_READING_TYPES as readonly string[]).includes(rawType) || rawType === 'initial') {
    throw new AppError('readingType must be one of: regular, reset, replacement.', 400);
  }
  const readingType = rawType as MeterReadingType;
  const notes = typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : undefined;

  const existingReadings = await MeterReading.find({ userId: ownerId, meterId: id })
    .sort({ readingDate: -1, createdAt: -1 })
    .lean();

  // Duplicate reading prevention for regular readings on the same day
  if (
    readingType === 'regular' &&
    existingReadings.some(
      r => r.readingType === 'regular' && new Date(r.readingDate).getTime() === readingDate.getTime(),
    )
  ) {
    throw new AppError('A regular reading for this meter and date already exists.', 409);
  }

  // Exact duplicate check for reset/replacement with same date & value
  if (
    readingType !== 'regular' &&
    existingReadings.some(
      r =>
        r.readingType === readingType &&
        new Date(r.readingDate).getTime() === readingDate.getTime() &&
        r.readingValue === round3(readingValue),
    )
  ) {
    throw new AppError('Identical meter reading already submitted for this date.', 409);
  }

  // Find chronologically preceding reading
  const prior = existingReadings.find(
    r => new Date(r.readingDate).getTime() <= readingDate.getTime(),
  );
  const laterRegular = existingReadings
    .filter(r => r.readingType === 'regular' && new Date(r.readingDate).getTime() > readingDate.getTime())
    .sort((a, b) => new Date(a.readingDate).getTime() - new Date(b.readingDate).getTime())[0];

  if (readingType === 'regular' && laterRegular && readingValue > laterRegular.readingValue) {
    throw new AppError(
      `Inconsistent reading: ${readingValue} exceeds later recorded reading (${laterRegular.readingValue}).`,
      400,
    );
  }

  const prevValue = prior ? prior.readingValue : meter.initialReading;
  let consumptionDelta: number;

  if (readingType === 'regular') {
    if (readingValue < prevValue) {
      throw new AppError(
        `Reading value (${readingValue}) cannot be lower than prior reading (${prevValue}) without counter reset or replacement.`,
        400,
      );
    }
    consumptionDelta = round3(readingValue - prevValue);
  } else {
    // Counter reset / replacement starts a new baseline at zero (plus optional final leg of replaced meter)
    let closingLeg = 0;
    if (raw.finalOldReading !== undefined && raw.finalOldReading !== null && raw.finalOldReading !== '') {
      const finalOld = Number(raw.finalOldReading);
      if (!Number.isFinite(finalOld) || finalOld < prevValue) {
        throw new AppError(
          `finalOldReading must be a finite number >= prior reading (${prevValue}).`,
          400,
        );
      }
      closingLeg = round3(finalOld - prevValue);
    }
    consumptionDelta = round3(closingLeg + readingValue);
    if (readingType === 'replacement') {
      meter.replacementCount += 1;
    }
  }

  // Abnormal consumption check against meter's recent positive deltas
  const priorDeltas = existingReadings
    .filter(r => r.consumptionDelta > 0)
    .slice(0, 10)
    .map(r => r.consumptionDelta);
  let isAbnormal = false;
  let anomalyReason: string | null = null;
  let percentageDeviation = 0;

  if (priorDeltas.length >= 2 && consumptionDelta > 0) {
    const avg = priorDeltas.reduce((s, d) => s + d, 0) / priorDeltas.length;
    if (avg > 0 && consumptionDelta >= avg * 1.5) {
      isAbnormal = true;
      percentageDeviation = round2(((consumptionDelta - avg) / avg) * 100);
      anomalyReason = `Consumption ${consumptionDelta} ${meter.unit} is ${percentageDeviation}% above meter average (${round2(avg)} ${meter.unit}).`;
    }
  }

  // Connect with Consumption records while preventing duplicate consumption entries
  let consumptionId: Types.ObjectId | null = null;
  let consumptionSynced = false;
  let consumptionDuplicateSkipped = false;

  if (consumptionDelta > 0) {
    try {
      const createdCons = await Consumption.create({
        user: ownerId,
        utility: meter.utility,
        quantity: consumptionDelta,
        unit: meter.unit,
        periodStart: readingDate,
        periodEnd: readingDate,
        notes: notes ?? `Smart meter ${meter.internalMeterId} (${readingType})`,
      });
      consumptionId = createdCons._id;
      consumptionSynced = true;
    } catch (err) {
      if (err instanceof Error && 'code' in err && err.code === 11000) {
        consumptionDuplicateSkipped = true;
      } else {
        throw err;
      }
    }
  }

  const savedReading = await MeterReading.create({
    userId: ownerId,
    meterId: id,
    utility: meter.utility,
    unit: meter.unit,
    readingDate,
    readingValue: round3(readingValue),
    previousReadingValue: prevValue,
    consumptionDelta,
    readingType,
    isAbnormal,
    anomalyReason,
    consumptionId,
    notes,
  });

  // Update meter state when this reading is on or after lastReadingDate
  if (!meter.lastReadingDate || readingDate.getTime() >= new Date(meter.lastReadingDate).getTime()) {
    meter.lastReadingValue = round3(readingValue);
    meter.lastReadingDate = readingDate;
  }
  await meter.save();

  // Integrate abnormal reading with Smart Alerts & Notification Center
  let alertCreated = false;
  if (isAbnormal && anomalyReason) {
    const dateIso = readingDate.toISOString().slice(0, 10);
    const priority = calculateAutomaticPriority({
      category: 'USAGE_ANOMALY',
      percentageDeviation,
    });
    const title = `Abnormal meter reading on ${meter.name} (${meter.internalMeterId})`;

    try {
      await createAlert({
        userId: ownerId,
        category: 'USAGE_ANOMALY',
        priority,
        title,
        message: anomalyReason,
        consumptionId: consumptionId ?? undefined,
        priorityReason: `Smart meter anomaly deviation of ${percentageDeviation}%.`,
      });
      alertCreated = true;
    } catch (err) {
      if (!isDuplicateAlert(err)) throw err;
    }

    await createNotification(
      {
        userId,
        category: 'CONSUMPTION_ANOMALY',
        priority,
        title,
        message: anomalyReason,
        dedupeKey: `meter-anomaly:${id.toString()}:${dateIso}`,
        sourceType: 'consumption',
        sourceId: savedReading._id.toString(),
      },
      { ignoreDuplicate: true },
    );
  }

  return {
    reading: savedReading,
    meter,
    consumptionSynced,
    consumptionDuplicateSkipped,
    alertCreated,
  };
}

export async function scheduleMeterMaintenance(
  userId: string,
  meterId: string,
  raw: {
    title?: unknown;
    scheduledAt?: unknown;
    technician?: unknown;
    notes?: unknown;
  },
) {
  const ownerId = parseOwnerId(userId);
  const id = parseMeterObjectId(meterId);

  const meter = await SmartMeter.findOne({ _id: id, userId: ownerId });
  if (!meter) {
    throw new AppError('Smart meter not found.', 404);
  }

  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title || title.length > 160) {
    throw new AppError('Maintenance title is required (max 160 chars).', 400);
  }
  if (typeof raw.scheduledAt !== 'string' || !Number.isFinite(Date.parse(raw.scheduledAt))) {
    throw new AppError('scheduledAt must be a valid ISO timestamp or date.', 400);
  }
  const scheduledDate = new Date(raw.scheduledAt);
  const technician = typeof raw.technician === 'string' && raw.technician.trim()
    ? raw.technician.trim()
    : undefined;
  const notes = typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : undefined;

  // Create Reminder & Notification for maintenance
  const reminder = await createReminder(userId, {
    title: `Meter maintenance: ${meter.name} (${meter.internalMeterId})`,
    message: `${title}${technician ? ` • Technician: ${technician}` : ''}`,
    type: 'CUSTOM',
    frequency: 'ONCE',
    scheduledAt: scheduledDate.toISOString(),
    priority: 'MEDIUM',
  });

  await createNotification(
    {
      userId,
      category: 'SYSTEM',
      priority: 'MEDIUM',
      title: `Maintenance scheduled for ${meter.name}`,
      message: `${title} scheduled on ${scheduledDate.toISOString().slice(0, 10)}.`,
      dedupeKey: `meter-maint:${id.toString()}:${scheduledDate.toISOString().slice(0, 10)}:${title}`,
      sourceType: 'manual',
      sourceId: id.toString(),
    },
    { ignoreDuplicate: true },
  );

  meter.maintenanceLogs.push({
    title,
    scheduledAt: scheduledDate,
    status: 'scheduled',
    technician,
    notes,
    reminderId: reminder._id,
    createdAt: new Date(),
  });
  meter.scheduledMaintenanceAt = scheduledDate;
  await meter.save();

  return { meter, reminder };
}

export async function completeMeterMaintenance(
  userId: string,
  meterId: string,
  logId: string,
  restoreActive = true,
) {
  const ownerId = parseOwnerId(userId);
  const id = parseMeterObjectId(meterId);
  const mLogId = parseMeterObjectId(logId, 'maintenance log ID');

  const meter = await SmartMeter.findOne({ _id: id, userId: ownerId });
  if (!meter) {
    throw new AppError('Smart meter not found.', 404);
  }

  const log = meter.maintenanceLogs.find(entry => entry._id?.equals(mLogId));
  if (!log) {
    throw new AppError('Maintenance record not found.', 404);
  }

  log.status = 'completed';
  log.completedAt = new Date();
  meter.lastMaintenanceAt = log.completedAt;
  if (restoreActive && meter.status === 'maintenance') {
    meter.status = 'active';
  }
  const hasFuture = meter.maintenanceLogs.find(entry => entry.status === 'scheduled');
  meter.scheduledMaintenanceAt = hasFuture ? hasFuture.scheduledAt : null;

  return meter.save();
}

export async function listMeterReadings(
  userId: string,
  query: {
    meterId?: string;
    utility?: string;
    startDate?: string;
    endDate?: string;
    page?: string;
    limit?: string;
  } = {},
) {
  const ownerId = parseOwnerId(userId);
  const filter: Record<string, unknown> = { userId: ownerId };

  if (query.meterId) {
    filter.meterId = parseMeterObjectId(query.meterId);
  }
  if (query.utility && query.utility !== 'all') {
    const u = query.utility.trim().toLowerCase();
    if (!(METER_UTILITIES as readonly string[]).includes(u)) {
      throw new AppError(`Utility filter must be one of: all, ${METER_UTILITIES.join(', ')}.`, 400);
    }
    filter.utility = u;
  }

  if (query.startDate || query.endDate) {
    const dateRange: Record<string, Date> = {};
    if (query.startDate) dateRange.$gte = parseIsoDay(query.startDate, 'startDate');
    if (query.endDate) dateRange.$lte = parseIsoDay(query.endDate, 'endDate');
    if (dateRange.$gte && dateRange.$lte && dateRange.$gte.getTime() > dateRange.$lte.getTime()) {
      throw new AppError('startDate must not exceed endDate.', 400);
    }
    filter.readingDate = dateRange;
  }

  const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1);
  const limit = Math.min(200, Math.max(1, Number.parseInt(query.limit ?? '25', 10) || 25));

  const [readings, totalRecords, meters] = await Promise.all([
    MeterReading.find(filter)
      .sort({ readingDate: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    MeterReading.countDocuments(filter),
    SmartMeter.find({ userId: ownerId }).select('name internalMeterId utility unit').lean(),
  ]);

  const meterMap = new Map(meters.map(m => [m._id.toString(), m]));
  const data = readings.map(r => {
    const m = meterMap.get(r.meterId.toString());
    return {
      ...r,
      meterName: m?.name ?? 'Unknown meter',
      internalMeterId: m?.internalMeterId ?? '',
    };
  });

  return {
    data,
    pagination: {
      totalRecords,
      currentPage: page,
      totalPages: totalRecords === 0 ? 0 : Math.ceil(totalRecords / limit),
      limit,
    },
  };
}

export async function getMeterSummaryAnalytics(
  userId: string,
  query: {
    utility?: string;
    meterId?: string;
    startDate?: string;
    endDate?: string;
  } = {},
) {
  const ownerId = parseOwnerId(userId);
  const metersFilter: Record<string, unknown> = { userId: ownerId, isArchived: false };
  if (query.utility && query.utility !== 'all') {
    const u = query.utility.trim().toLowerCase();
    if (!(METER_UTILITIES as readonly string[]).includes(u)) {
      throw new AppError(`Utility filter must be one of: all, ${METER_UTILITIES.join(', ')}.`, 400);
    }
    metersFilter.utility = u;
  }
  if (query.meterId) {
    metersFilter._id = parseMeterObjectId(query.meterId);
  }

  const readingsFilter: Record<string, unknown> = { userId: ownerId };
  if (metersFilter.utility) readingsFilter.utility = metersFilter.utility;
  if (metersFilter._id) readingsFilter.meterId = metersFilter._id;
  if (query.startDate || query.endDate) {
    const dateRange: Record<string, Date> = {};
    if (query.startDate) dateRange.$gte = parseIsoDay(query.startDate, 'startDate');
    if (query.endDate) dateRange.$lte = parseIsoDay(query.endDate, 'endDate');
    if (dateRange.$gte && dateRange.$lte && dateRange.$gte.getTime() > dateRange.$lte.getTime()) {
      throw new AppError('startDate must not exceed endDate.', 400);
    }
    readingsFilter.readingDate = dateRange;
  }

  const [meters, readings, abnormalAlerts] = await Promise.all([
    SmartMeter.find(metersFilter).sort({ createdAt: -1 }).lean(),
    MeterReading.find(readingsFilter).sort({ readingDate: 1, createdAt: 1 }).lean(),
    Alert.find({ userId: ownerId, category: 'USAGE_ANOMALY', supersededAt: null })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
  ]);

  const byMeter = meters.map((m) => {
    const rows = readings.filter(r => r.meterId.equals(m._id));
    const totalConsumption = round3(rows.reduce((s, r) => s + r.consumptionDelta, 0));
    const abnormalCount = rows.filter(r => r.isAbnormal).length;
    return {
      meterId: m._id.toString(),
      internalMeterId: m.internalMeterId,
      name: m.name,
      utility: m.utility,
      unit: m.unit,
      status: m.status,
      readingCount: rows.length,
      totalConsumption,
      averageDelta: rows.length > 0 ? round2(totalConsumption / rows.length) : 0,
      abnormalCount,
      health: evaluateMeterHealth(m, rows),
    };
  });

  return {
    counts: {
      total: meters.length,
      active: meters.filter(m => m.status === 'active').length,
      inactive: meters.filter(m => m.status === 'inactive').length,
      faulty: meters.filter(m => m.status === 'faulty').length,
      maintenance: meters.filter(m => m.status === 'maintenance').length,
    },
    meters: byMeter,
    abnormalAlerts: abnormalAlerts.map(a => ({
      id: a._id.toString(),
      title: a.title,
      message: a.message,
      priority: a.priority,
      createdAt: a.createdAt,
    })),
  };
}

function escapeCsvCellBackend(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.replace(/^[\s\u00A0]+/, '');
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildMeterReadingsCsv(
  readings: Array<{
    internalMeterId?: string;
    meterName?: string;
    utility: string;
    readingDate: Date | string;
    readingValue: number;
    consumptionDelta: number;
    unit: string;
    readingType: string;
    isAbnormal: boolean;
    notes?: string | null;
  }>,
): string {
  const header = ['InternalMeterID', 'MeterName', 'Utility', 'Date', 'ReadingValue', 'ConsumptionDelta', 'Unit', 'Type', 'Abnormal', 'Notes']
    .map(escapeCsvCellBackend)
    .join(',');
  const lines = readings.map((r) => [
    r.internalMeterId ?? '',
    r.meterName ?? '',
    r.utility,
    new Date(r.readingDate).toISOString().slice(0, 10),
    r.readingValue,
    r.consumptionDelta,
    r.unit,
    r.readingType,
    r.isAbnormal ? 'Yes' : 'No',
    r.notes ?? '',
  ].map(escapeCsvCellBackend).join(','));

  return [header, ...lines].join('\r\n');
}
