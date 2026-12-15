import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';
import * as qs from '../controllers/qsHead.controller.js';

// 15 Dec 2026: QS Head dashboard (structural quantity surveying / BOQ only).
// Access per login is checked in the controller: QS Head sees everything,
// the QS Team Lead their own team, the QS Engineer their own projects;
// Directors / DMH / TD / ATD / AD read only.
const router = Router();
router.use(requireAuth, requireInternal());

router.get('/meta', qs.meta);
router.get('/dashboard', qs.dashboard);
router.get('/pending', qs.pending);
router.get('/performance', qs.performance);
router.get('/audit', qs.audit);

router.get('/allocations/:id', qs.detail);
router.post('/allocations/:id/assign', qs.assign);
router.post('/allocations/:id/hold', qs.hold);
router.post('/allocations/:id/resume', qs.resume);
router.post('/allocations/:id/complete', qs.complete);
router.put('/allocations/:id/activities/:key', qs.updateActivity);
router.post('/allocations/:id/boq', qs.createBoq);
router.get('/allocations/:id/compare', qs.compare);
router.get('/allocations/:id/revisions', qs.revisions);
router.post('/allocations/:id/documents', qs.addDocument);
router.get('/allocations/:id/files/:fileId', qs.downloadFile);
router.post('/allocations/:id/coordination', qs.addCoordination);
router.put('/allocations/:id/coordination/:cid', qs.updateCoordination);
router.post('/allocations/:id/follow-ups', qs.addFollowUp);
router.put('/allocations/:id/follow-ups/:fid', qs.updateFollowUp);
router.post('/allocations/:id/escalate', qs.escalate);
router.post('/allocations/:id/escalations/:eid/resolve', qs.resolveEscalation);

router.put('/boq/:boqId', qs.updateBoq);
router.post('/boq/:boqId/files', qs.addBoqFiles);
router.delete('/boq/:boqId/files/:fileId', qs.removeBoqFile);
router.post('/boq/:boqId/submit', qs.submitBoq);
router.post('/boq/:boqId/tl-review', qs.tlReview);
router.post('/boq/:boqId/head-review', qs.headReview);
router.get('/boq/:boqId/download', qs.downloadBoq);

export default router;
