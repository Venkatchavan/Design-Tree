import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';

// 22 Dec 2026: Project Area & SFT module. Access per login is checked in the controller.
const router = Router();
router.use(requireAuth, requireInternal());

export default router;
