import { Router } from 'express';
import { getPaymentHistory, recordPayment } from '../controllers/payment.controller.js';

const router = Router();

router.get('/', getPaymentHistory);
router.post('/', recordPayment);

export default router;
