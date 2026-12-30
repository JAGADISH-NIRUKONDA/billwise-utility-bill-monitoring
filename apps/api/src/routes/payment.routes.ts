import { Router } from 'express';
import {
  getPaymentDetails,
  getPaymentHistory,
  recordPayment,
} from '../controllers/payment.controller.js';

const router = Router();

router.get('/', getPaymentHistory);
router.post('/', recordPayment);
router.get('/:id', getPaymentDetails);

export default router;
