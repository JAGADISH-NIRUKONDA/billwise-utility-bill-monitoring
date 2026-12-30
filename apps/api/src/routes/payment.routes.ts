import { Router } from 'express';
import { recordPayment } from '../controllers/payment.controller.js';

const router = Router();

router.post('/', recordPayment);

export default router;
