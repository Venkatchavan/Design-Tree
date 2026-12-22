import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';
import * as area from '../controllers/area.controller.js';

// 22 Dec 2026: Project Area & SFT module. Access per login is checked in the controller.
const router = Router();
router.use(requireAuth, requireInternal());

router.get('/state', area.state);
router.put('/config/:projectId', area.saveConfig);

router.post('/entries', area.createEntry);
router.put('/entries/:id', area.updateEntry);
router.delete('/entries/:id', area.deleteEntry);
router.post('/entries/:id/exception', area.authoriseException);

router.post('/submissions/submit', area.submit);
router.post('/submissions/approve', area.approve);
router.post('/submissions/return', area.returnSubmission);
router.post('/submissions/reopen', area.reopen);

router.post('/requests', area.createRequest);
router.post('/requests/:id/decide', area.decideRequest);

router.get('/previous-area', area.previousArea);
router.post('/variations', area.createVariation);
router.put('/variations/:id', area.updateVariation);

export default router;
