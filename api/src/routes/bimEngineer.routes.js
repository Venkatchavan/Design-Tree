import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';
import * as c from '../controllers/bimEngineer.controller.js';

// BIM Engineer dashboard (15 Dec 2026). A BIM login sees only its own projects, tasks and issues;
// it cannot allocate projects or assign tasks. The check runs before any upload is stored.
const router = Router();
router.use(requireAuth, requireInternal());

router.get('/meta', c.meta);
router.get('/dashboard', c.dashboard);
router.get('/cards/:key', c.cardDetail);

router.get('/projects', c.listProjects);
router.get('/projects/:id', c.getProject);

router.get('/tasks', c.listTasks);
router.get('/tasks/:id', c.getTask);
router.post('/tasks/:id/updates', c.guard(), c.filesUpload, c.addUpdate);
router.post('/tasks/:id/submit', c.guard(), c.submitUpload, c.submitTask);
router.post('/tasks/:id/status', c.setTaskStatus);

router.get('/issues', c.listIssues);
router.post('/issues', c.createIssue);
router.get('/issues/:id', c.getIssue);
router.post('/issues/:id/status', c.setIssueStatus);
router.post('/issues/:id/files', c.guard(), c.filesUpload, c.addIssueFiles);

router.get('/files', c.listFiles);
router.get('/files/:id/versions', c.fileVersions);
router.get('/files/:id/download', c.downloadFile);
router.get('/download/*splat', c.downloadStored);

router.get('/follow-ups', c.followUps);
router.get('/performance', c.performance);
router.get('/daily-log', c.dailyLog);

export default router;
