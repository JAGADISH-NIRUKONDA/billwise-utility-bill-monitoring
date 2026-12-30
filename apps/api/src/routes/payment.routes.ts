import { Router } from 'express';
import {
  getPaymentDetails,
  getPaymentHistory,
  getSupportedPaymentMethods,
  recordPayment,
  updatePaymentStatus,
} from '../controllers/payment.controller.js';

const router = Router();

router.get('/', getPaymentHistory);
router.post('/', recordPayment);
router.get('/methods', getSupportedPaymentMethods);
router.get('/:id', getPaymentDetails);
router.patch('/:id/status', updatePaymentStatus);

export default router;
