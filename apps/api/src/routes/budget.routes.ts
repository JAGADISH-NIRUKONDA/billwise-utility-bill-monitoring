import { Router } from 'express';
import {
  createBudget,
  deleteBudget,
  listBudgets,
  updateBudget,
} from '../controllers/budget.controller.js';

const router = Router();

router.get('/', listBudgets);
router.post('/', createBudget);
router.put('/:id', updateBudget);
router.patch('/:id', updateBudget);
router.delete('/:id', deleteBudget);

export default router;
