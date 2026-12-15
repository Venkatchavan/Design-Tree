import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireView } from '../middlewares/requireRole.js';
import {
  createRecord,
  drawingListReport,
  getRecord,
  listRecords,
  setRecordStatus,
  updateRecord,
} from '../controllers/register.controller.js';

const router = Router();

// Company transmittal register (§4.9). Reads are project-scoped inside
// the controller; Admin uses the Transmittal page instead.
router.use(requireAuth, requireView('transmittal-log'));
router.get('/', listRecords);
// Drawing List report (QTY vs R0): role check lives in the controller.
router.get('/reports/drawing-list', drawingListReport);
router.get('/:id', getRecord);
const registerAdminWriter=(req,res,next)=>req.user.role==='admin_billing'?next():res.status(403).json({message:'The transmittal register is read-only for this role.'});
const registerEntryWriter=(req,res,next)=>['admin_billing','team_lead','assoc_technical_director'].includes(req.user.role)?next():res.status(403).json({message:'Only Team Leads and Associate Technical Directors can log transmittals.'});
router.post('/', registerEntryWriter, createRecord);
router.put('/:id', registerAdminWriter, updateRecord);
// Creator or Admin only (checked in the controller).
router.patch('/:id/status', registerEntryWriter, setRecordStatus);

export default router;
