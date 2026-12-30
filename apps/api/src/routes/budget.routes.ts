import { Router } from 'express';
import {
  createBudget,
  deleteBudget,
  getBudgetUtilization,
  listBudgets,
  updateBudget,
} from '../controllers/budget.controller.js';

const router = Router();

router.get('/', listBudgets);
router.post('/', createBudget);
router.get('/:id/utilization', getBudgetUtilization);
router.put('/:id', updateBudget);
router.patch('/:id', updateBudget);
router.delete('/:id', deleteBudget);

export default router;
