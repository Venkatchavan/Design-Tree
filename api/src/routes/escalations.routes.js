import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import {
  createEscalation, escalationAction, escalationAuthorities, escalationMeta, escalationProjects,
  getEscalation, listEscalations,
} from '../controllers/escalations.controller.js';
import { ESCALATION_ROLES } from '../models/Escalation.js';

// 04 Dec 2026: Escalation Management Module. SPOCs and the authorised
// management roles only; Engineers / Drafters (and every other role) get 403.
// requireRole is not used: it lets every super role through, and the Working
// Director is not part of the escalation workflow.
const router = Router();
router.use(requireAuth);
router.use((req, res, next) => (ESCALATION_ROLES.includes(req.user?.role) ? next() : res.status(403).json({ message: 'No access to the escalation module.' })));

router.get('/meta', escalationMeta);
router.get('/projects', escalationProjects);
router.get('/authorities', escalationAuthorities);
router.get('/', listEscalations);
router.post('/', createEscalation);
router.get('/:id', getEscalation);
router.post('/:id/:action', escalationAction);

export default router;
