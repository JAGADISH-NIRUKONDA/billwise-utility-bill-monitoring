import { Router } from 'express';
import { createBudget, listBudgets } from '../controllers/budget.controller.js';

const router = Router();

router.get('/', listBudgets);
router.post('/', createBudget);

export default router;
