import { Router } from 'express';
import {
  getPaymentDetails,
  getPaymentHistory,
  recordPayment,
  updatePaymentStatus,
} from '../controllers/payment.controller.js';

const router = Router();

router.get('/', getPaymentHistory);
router.post('/', recordPayment);
router.get('/:id', getPaymentDetails);
router.patch('/:id/status', updatePaymentStatus);

export default router;
