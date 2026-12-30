import { Router } from 'express';
import { getMonthlyExpenseSummary } from '../controllers/expenseSummary.controller.js';

const router = Router();

router.get('/monthly-summary', getMonthlyExpenseSummary);

export default router;
