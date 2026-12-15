import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';
import * as c from '../controllers/bimTl.controller.js';

// BIM Team Lead dashboard (15 Dec 2026). The TL (and superusers) read and write; the Design Management
// Head and Technical Directors read only. The check runs before any upload is stored.
const router = Router();
router.use(requireAuth, requireInternal());

router.get('/meta', c.meta);
router.get('/dashboard', c.dashboard);
router.get('/cards/:key', c.cardDetail);

router.get('/projects/pool', c.pool);
router.get('/allocations', c.listAllocations);
router.post('/allocations', c.allocate);
router.get('/allocations/:id', c.getAllocation);
router.put('/allocations/:id', c.updateAllocation);
router.post('/allocations/:id/status', c.setAllocationStatus);
router.post('/allocations/:id/cancel', c.cancelAllocation);
router.get('/workload', c.workload);

router.get('/tasks', c.listTasks);
router.post('/tasks', c.createTask);
router.get('/tasks/:id', c.getTask);
router.put('/tasks/:id', c.updateTask);
router.post('/tasks/:id/reassign', c.reassignTask);
router.post('/tasks/:id/status', c.setTaskStatus);
router.post('/tasks/:id/follow-up', c.taskFollowUp);
router.post('/tasks/:id/attachments', c.guard(true), c.attachmentsUpload, c.addAttachments);

router.get('/reviews', c.reviewQueue);
router.post('/tasks/:id/review/start', c.startReview);
router.post('/tasks/:id/review/approve', c.approveReview);
router.post('/tasks/:id/review/return', c.returnReview);
router.post('/tasks/:id/review/forward', c.forwardReview);
router.post('/tasks/:id/review/stage-result', c.stageResult);
router.post('/tasks/:id/review/final', c.finalizeTask);

router.get('/issues', c.listIssues);
router.post('/issues', c.createIssue);
router.get('/issues/:id', c.getIssue);
router.post('/issues/:id/assign', c.assignIssue);
router.post('/issues/:id/status', c.setIssueStatus);
router.post('/issues/:id/comment', c.commentIssue);
router.post('/issues/:id/files', c.guard(true), c.attachmentsUpload, c.addIssueFiles);

router.get('/files', c.listFiles);
router.post('/files', c.guard(true), c.documentUpload, c.uploadFile);
router.get('/files/:id/versions', c.fileVersions);
router.post('/files/:id/approve', c.approveFile);
router.get('/files/:id/download', c.downloadFile);
router.get('/download/*splat', c.downloadStored);

router.get('/follow-ups', c.followUps);
router.get('/performance', c.performance);
router.post('/escalate', c.escalate);
router.get('/escalations', c.listEscalations);
router.get('/audit', c.audit);
router.get('/reports/:type', c.report);

export default router;
