import { Router } from 'express';
import * as member from '../controllers/gbsMember.controller.js';
import * as td from '../controllers/gbsTd.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';

// 29 Dec 2026: Green Building dashboards. Access per login is checked in the controllers (utils/gbsAccess.js).
const router = Router();
router.use(requireAuth, requireInternal());
// Ids are compared as the lowercase text of an ObjectId.
router.param('id', (req, _res, next, value) => { req.params.id = String(value).toLowerCase(); next(); });

// Technical Director
router.get('/td', td.tdDashboard);
router.get('/people', td.people);
router.put('/projects/:id/allocation', td.putAllocation);
router.put('/projects/:id/target', td.putTarget);
router.put('/projects/:id/details', td.putDetails);
router.post('/projects/:id/complete-stage', td.postComplete);
router.post('/projects/:id/back', td.postBack);
router.post('/projects/:id/hold', td.postHold);

// Technical Director, and a member for an own project
router.get('/projects/:id', td.details);
router.put('/projects/:id/tasks/:stage/:key/done', td.putDone);
router.post('/projects/:id/updates', td.postProjectUpdate);
router.post('/projects/:id/reports', td.postReport);

// PM / Sr. Manager / site coordinator
router.get('/me', member.me);
router.get('/me/work', member.workList);
router.route('/me/work/:date').get(member.workDay).put(member.saveWorkDay);

export default router;
