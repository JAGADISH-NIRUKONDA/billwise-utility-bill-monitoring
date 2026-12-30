import { Router } from 'express';

const router = Router();

router.post('/register', (_req, res) => {
  res.status(501).json({
    success: false,
    message: 'User registration is not implemented yet.',
    statusCode: 501,
  });
});

export default router;
