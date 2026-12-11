import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { denyRoles, requireInternal, requireRole } from '../middlewares/requireRole.js';
import {
  listServiceDashboards,
  saveServiceDashboard,
} from '../controllers/serviceDashboard.controller.js';

const router = Router();
router.use(requireAuth);
// Client PDF 28 October: explicit leadership log-only restriction before super-role bypass.
router.use((req,res,next)=>['GET','HEAD'].includes(req.method)?next():denyRoles('founding_director','working_director','executive_director')(req,res,next));

// BIM / GBS leads and technical directors maintain their team and status figures.
const DASHBOARD_WRITERS = [
  'bim',
  'bim_head',
  'gbs',
  'gbs_head',
  'team_lead',
  'qs',
  'qs_head',
  'qaqc',
  'qaqc_head',
  'technical_director',
  'executive_director',
  'admin_billing',
];

router.get('/', requireInternal(), listServiceDashboards);
router.put('/', requireRole(...DASHBOARD_WRITERS), saveServiceDashboard);

export default router;
