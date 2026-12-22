import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';

// 22 Dec 2026: QS works (QS Head Dashboard v1.0 and My QS Works). Access per login is checked in the controller.
const router = Router();
router.use(requireAuth, requireInternal());

export default router;
