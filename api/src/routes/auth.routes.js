import { Router } from 'express';
import { changePassword, login, logout, me } from '../controllers/auth.controller.js';
import { requireAuth } from '../middlewares/auth.js';

const router = Router();

router.post('/login', login);
router.post('/logout', logout);
router.post('/change-password', changePassword);
router.get('/me', requireAuth, me);

export default router;
