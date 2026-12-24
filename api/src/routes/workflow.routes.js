import { canReadProject } from '../utils/projectScope.js';
import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import {
  requireInternal,
  requireRole,
  requireUserAdmin,
} from '../middlewares/requireRole.js';
import {
  taskMemberAccess,
  taskAssignees,
  createDeliverable,
  deleteDeliverable,
  createRecruitment,
  createRevision,
  myRevisions,
  deliverables,
  drawings,
  listDeliverableLog,
  myTasks,
  recruitments,
  revisions,
  setRecruitmentStatus,
  setRevisionStatus,
  setTaskStatus,
  extendTaskDueDate,
  correctTask,
  tasks,
} from '../controllers/workflow.controller.js';

const router = Router();
router.use(requireAuth);
router.use(async (req,res,next) => {
  try {
    if (req.body?.project && !await canReadProject(req.user,req.body.project)) return res.status(403).json({message:'Project is not assigned to you.'});
    return next();
  }catch(err){return next(err);}
});

const TL_CHAIN = [
  'team_lead',
  'assoc_technical_director',
  'technical_director',
];

// Tasks
router.get('/tasks/mine', requireInternal(), myTasks);
router.get('/tasks/assignees', requireRole(...TL_CHAIN), taskAssignees);
router.get('/tasks', requireInternal(), tasks.list);
router.get('/tasks/:id', requireInternal(), tasks.get);
router.post('/tasks', requireRole(...TL_CHAIN), taskMemberAccess, tasks.create);
router.put('/tasks/:id', requireRole(...TL_CHAIN), taskMemberAccess, tasks.update);
router.patch('/tasks/:id/status', requireInternal(), setTaskStatus);
router.post('/tasks/:id/extend', requireRole(...TL_CHAIN), taskMemberAccess, extendTaskDueDate);
router.post('/tasks/:id/correct', requireRole(...TL_CHAIN), taskMemberAccess, correctTask);

// Deliverables (+log)
router.get('/deliverables', requireInternal(), deliverables.list);
router.get('/deliverables/:id', requireInternal(), deliverables.get);
router.post('/deliverables', requireRole(...TL_CHAIN), createDeliverable);
router.put(
  '/deliverables/:id',
  requireRole(...TL_CHAIN),
  deliverables.update,
);
router.delete('/deliverables/:id', requireRole(...TL_CHAIN), deleteDeliverable);
router.get('/deliverables-log', requireInternal(), listDeliverableLog);

// Revisions
router.get('/revisions/mine', requireInternal(), myRevisions);
router.get('/revisions', requireInternal(), revisions.list);
router.get('/revisions/:id', requireInternal(), revisions.get);
router.post(
  '/revisions',
  requireRole(...TL_CHAIN, 'qaqc', 'peer_reviewer', 'engineer_drafter', 'coordinator', 'qs_head'),
  createRevision,
);
router.put('/revisions/:id', requireRole(...TL_CHAIN), revisions.update);
// The assigned team member resubmits, the lead clears; the controller checks which.
router.patch(
  '/revisions/:id/status',
  requireInternal(),
  setRevisionStatus,
);

// Drawing register
router.get('/drawings', requireInternal(), drawings.list);
router.get('/drawings/:id', requireInternal(), drawings.get);
router.post(
  '/drawings',
  requireRole(...TL_CHAIN, 'engineer_drafter'),
  drawings.create,
);
router.put('/drawings/:id', requireRole(...TL_CHAIN), drawings.update);

// Recruitment
router.get('/recruitment', requireInternal(), recruitments.list);
router.get('/recruitment/:id', requireInternal(), recruitments.get);
router.post('/recruitment', requireInternal(), createRecruitment);
router.put('/recruitment/:id', requireInternal(), recruitments.update);
router.patch(
  '/recruitment/:id/status',
  requireUserAdmin(),
  setRecruitmentStatus,
);

export default router;
