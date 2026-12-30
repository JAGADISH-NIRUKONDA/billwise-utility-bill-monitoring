import { Router } from 'express';
import {
  compareMonthlyExpenses,
  getMonthlyExpenseSummary,
} from '../controllers/expenseSummary.controller.js';

const router = Router();

router.get('/monthly-summary', getMonthlyExpenseSummary);
router.get('/comparison', compareMonthlyExpenses);

export default router;
