import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';
import * as qs from '../controllers/qsWorks.controller.js';
import * as my from '../controllers/qsWorksMy.controller.js';

// 22 Dec 2026: QS works (QS Head Dashboard v1.0 and My QS Works). Access per login is checked in the controller.
const router = Router();
router.use(requireAuth, requireInternal());

router.get('/meta', qs.meta);
router.get('/allocatable-projects', qs.allocatableProjects);
router.get('/overview', qs.overview);
router.get('/checks', qs.checks);
router.get('/pending', qs.pending);
router.get('/coordination', qs.coordination);
router.get('/performance', qs.performance);
router.get('/activity', qs.activity);

router.post('/requests', qs.createRequest);
router.get('/requests/:id', qs.detail);
router.delete('/requests/:id', qs.remove);
router.put('/requests/:id/settings', qs.settings);
router.post('/requests/:id/hold', qs.hold);
router.post('/requests/:id/resume', qs.resume);
router.post('/requests/:id/return', qs.returnToTl);
router.post('/requests/:id/acknowledge', qs.acknowledge);
router.post('/requests/:id/escalate', qs.escalate);
router.post('/requests/:id/follow-ups', qs.addFollowUp);
router.put('/requests/:id/follow-ups/:fid', qs.updateFollowUp);
router.post('/requests/:id/queries', qs.addQuery);
router.post('/requests/:id/queries/:qid/respond', qs.respondQuery);
router.post('/requests/:id/queries/:qid/close', qs.closeQuery);
router.post('/requests/:id/documents', qs.addDocument);
router.delete('/requests/:id/documents/:did', qs.deleteDocument);
router.post('/requests/:id/comments', qs.addComment);

router.put('/items/allot', qs.allot);
router.post('/items/:id/approve', qs.approve);
router.post('/items/:id/revise', qs.revise);
router.post('/items/:id/reopen', qs.reopen);
router.post('/items/:id/message', qs.itemMessage);

router.get('/my/works', my.works);
router.get('/my/works/:itemId', my.work);
router.post('/my/works/:itemId/start', my.start);
router.post('/my/works/:itemId/log', my.logWork);
router.post('/my/works/:itemId/submit', my.submit);
router.post('/my/works/:itemId/resubmit', my.resubmit);
router.post('/my/works/:itemId/delay', my.delay);
router.post('/my/works/:itemId/message', my.message);
router.get('/my/projects', my.projects);
router.get('/my/timesheet', my.timesheet);
router.put('/my/timesheet/:id', my.updateTimesheet);
router.get('/my/notifications', my.notifications);
router.get('/my/performance', my.performance);

export default router;
