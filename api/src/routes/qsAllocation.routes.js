import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';
import { addNote, byProject, cancel, create, list, meta, projects, setStatus, setTeam } from '../controllers/qsAllocation.controller.js';

// 04 Dec 2026: Structural → QS allocation. Access per login is checked in the
// controller (Structural AD / TD / ATD / PTL / TL / Sr. TL allocate; the QS
// Head and QS team act on it).
const router = Router();
router.use(requireAuth, requireInternal());

router.get('/meta', meta);
router.get('/projects', projects);
router.get('/project/:projectId', byProject);
router.get('/', list);
router.post('/', create);
router.post('/:id/status', setStatus);
router.put('/:id/team', setTeam);
router.post('/:id/cancel', cancel);
router.post('/:id/note', addNote);

export default router;
