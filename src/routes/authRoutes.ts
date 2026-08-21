import { Router } from 'express';
import { login } from '../controllers/authController';
import rateLimit from 'express-rate-limit';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many login attempts, please try again later' }
});

router.post('/login', loginLimiter, login);

export default router;
