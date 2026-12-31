import { Router, type Request, type Response, type RequestHandler } from 'express';
import { Types } from 'mongoose';
import { AppError } from '../middleware/errorHandler.js';
import { User } from '../models/user.model.js';
import { Bill } from '../models/bill.model.js';
import { SmartMeter } from '../models/smartMeter.model.js';
import { UtilityAccount } from '../models/utilityAccount.model.js';
import { TariffPlan, TariffComparison, TariffPreference, effectivePlans } from '../models/tariff.model.js';
import { verifyPassword } from '../utils/password.js';
import { signAccessToken } from '../utils/jwt.js';
import { requireActiveUser } from '../middleware/activeUser.js';
import { resolveTariffRate } from '../services/analytics-integration.service.js';
import { check, decimal, month, object, parsePlan, quantity, scope } from '../services/tariff-calculation.js';
import { compareForUser, saveReport } from '../services/tariff-optimization.service.js';
import { id } from '../services/tariff-usage.js';

const router = Router();
type Action = (owner: Types.ObjectId, req: Request, res: Response) => Promise<unknown>;
const handle = (action: Action, status = 200): RequestHandler => async (req, res, next) => {
  try {
    const data = await action(res.locals.owner, req, res);
    res.status(status).json({ data });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 11000) {
      return next(new AppError('A revision already exists. Reload and try again.', 409));
    }
    next(error instanceof AppError ? error : new AppError('Could not complete the tariff operation.', 500));
  }
};

function pagination(req: Request) {
  const { page = '1', limit = '20' } = req.query;
  check(typeof page === 'string' && /^[1-9]\d{0,5}$/.test(page) &&
    typeof limit === 'string' && /^[1-9]\d{0,2}$/.test(limit) && Number(limit) <= 100, 'Invalid pagination.');
  return { page: Number(page), limit: Number(limit), skip: (Number(page) - 1) * Number(limit) };
}

// The dashboard's local email state is not an authenticated session.
router.post('/session', handle(async (_owner, req) => {
  const { email, password } = object(req.body);
  check(typeof email === 'string' && email.trim() && email.length <= 254 &&
    typeof password === 'string' && password.length > 0 && password.length <= 256, 'Enter your email and password.');
  const user = await User.findOne({ email: email.trim().toLowerCase(), status: 'active' }).select('+passwordHash');
  if (!user || !await verifyPassword(password, user.passwordHash)) throw new AppError('Invalid credentials.', 401);
  return { accessToken: signAccessToken({ userId: String(user._id), role: user.role }) };
}));

router.use(requireActiveUser);

router.get('/plans', handle(async (userId, req) => {
  const key = scope(req.query);
  const period = month(req.query.month);
  const { page, limit, skip } = pagination(req);
  const { search = '' } = req.query;
  check(typeof search === 'string' && search.length <= 100, 'Invalid search.');
  const revisions = await TariffPlan.find({ userId, ...key, effectiveFrom: { $lte: period } })
    .sort({ name: 1, planId: 1 }).lean();
  const plans = effectivePlans(revisions, period).filter(p => p.name.toLowerCase().includes(search.toLowerCase()));
  return { items: plans.slice(skip, skip + limit), page, total: plans.length };
}));

router.post('/plans', handle(async (userId, req) =>
  TariffPlan.create({ ...parsePlan(req.body), userId, planId: new Types.ObjectId(), revision: 1 }), 201));

router.get('/plans/:id', handle(async (userId, req) => {
  const plan = await TariffPlan.findOne({ userId, planId: id(req.params.id) }).sort({ revision: -1 }).lean();
  if (!plan) throw new AppError('Plan unavailable.', 404);
  return plan;
}));

router.get('/plans/:id/revisions', handle(async (userId, req) => {
  const { skip, limit, page } = pagination(req);
  const filter = { userId, planId: id(req.params.id) };
  const items = await TariffPlan.find(filter).sort({ revision: -1 }).skip(skip).limit(limit).lean();
  return { items, page, total: await TariffPlan.countDocuments(filter) };
}));

router.post('/plans/:id/revisions', handle(async (userId, req) => {
  const planId = id(req.params.id);
  const latest = await TariffPlan.findOne({ userId, planId }).sort({ revision: -1 });
  if (!latest) throw new AppError('Plan unavailable.', 404);
  const plan = parsePlan(req.body);
  check(plan.utility === latest.utility && plan.currency === latest.currency && plan.unit === latest.unit,
    'A revision must preserve utility, unit and currency.');
  check(plan.effectiveFrom > latest.effectiveFrom, 'Choose a later effective month.');
  return TariffPlan.create({ ...plan, userId, planId, revision: latest.revision + 1 });
}, 201));

router.get('/preferences', handle(async (userId, req) =>
  TariffPreference.findOne({ userId, ...scope(req.query) }).lean()));

router.put('/preferences', handle(async (userId, req) => {
  const input = object(req.body);
  const key = scope(input);
  const planId = id(input.planId);
  if (!await TariffPlan.exists({ userId, ...key, planId })) throw new AppError('Plan unavailable.', 404);
  const alertLimit = input.alertLimit == null ? null : quantity(decimal(input.alertLimit));
  return TariffPreference.findOneAndUpdate({ userId, ...key }, { $set: { planId, alertLimit } },
    { upsert: true, returnDocument: 'after', runValidators: true });
}));

router.get('/sources', handle(async (userId, req) => {
  const key = scope(req.query);
  const { limit, skip, page } = pagination(req);
  const { utility, unit, currency } = key;
  const [meters, bills, accounts] = await Promise.all([
    SmartMeter.find({ userId, utility, unit, isArchived: false }).select('name').sort({ _id: -1 }).skip(skip).limit(limit).lean(),
    Bill.find({ userId, utilityType: utility, usageUnit: unit, currency, usageAmount: { $ne: null },
      status: { $ne: 'cancelled' } }).select('title billNumber amount dueDate').sort({ dueDate: -1, _id: -1 })
      .skip(skip).limit(limit).lean(),
    UtilityAccount.find({ userId, utilityType: utility, currency, status: 'active' })
      .select('provider metadata utilityType currency').sort({ _id: -1 }).skip(skip).limit(limit).lean(),
  ]);
  const rates = accounts.flatMap(account => {
    const rate = resolveTariffRate(utility, unit, [account]);
    return rate ? [rate] : [];
  });
  return { meters, bills, rates, page };
}));

router.post('/compare', handle(async (userId, req) => compareForUser(userId, req.body)));
router.post('/estimate', handle(async (userId, req) => {
  const { rows, impact, month, quantity, currency, unit } = await compareForUser(userId, req.body);
  return { month, quantity, currency, unit, impact,
    estimates: rows.map(({ planId, name, charges, unavailable }) => ({ planId, name, charges, unavailable })) };
}));
router.post('/projections', handle(async (userId, req) => {
  const { rows, month, quantity, currency, unit } = await compareForUser(userId, req.body);
  return { month, quantity, currency, unit,
    projections: rows.map(({ planId, name, schedule, annual }) => ({ planId, name, schedule, annual })) };
}));
router.post('/savings', handle(async (userId, req) => {
  const { quantity, currency, unit, savings, cheapestId, annualSavings, annualCheapestId, recommendation } =
    await compareForUser(userId, req.body);
  return { quantity, currency, unit, savings, cheapestId, annualSavings, annualCheapestId, recommendation };
}));
router.post('/simulate', handle(async (userId, req) => {
  const input = object(req.body);
  check(input.source === 'manual' || input.source === 'intervals', 'Provide scenario quantities.');
  return compareForUser(userId, input);
}));
router.post('/comparisons', handle(async (userId, req) =>
  saveReport(userId, await compareForUser(userId, req.body)), 201));

router.get('/comparisons', handle(async (userId, req) => {
  const { page, skip, limit } = pagination(req);
  const filter = { userId, ...scope(req.query) };
  const items = await TariffComparison.find(filter).sort({ createdAt: -1, _id: -1 })
    .select('month createdAt report.source report.quantity report.savings').skip(skip).limit(limit).lean();
  return { items, page, total: await TariffComparison.countDocuments(filter) };
}));

router.get(['/comparisons/:id', '/comparisons/:id/export'], handle(async (userId, req, res) => {
  const entry = await TariffComparison.findOne({ userId, _id: id(req.params.id) }).lean();
  if (!entry) throw new AppError('Comparison unavailable.', 404);
  if (req.path.endsWith('/export')) res.attachment('billwise-tariffs-' + entry.month + '.json');
  return entry.report;
}));

export default router;
