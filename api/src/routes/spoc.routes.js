import { requireSpocWriter, saveSpocDay, updateSpocEntry } from '../controllers/spocDay.controller.js';
import { entryDocumentsUpload, attachEntryDocuments, downloadEntryDocument, spocDocumentAccess } from '../controllers/entryDocuments.controller.js';
import { createFollowUp, listFollowUps, updateFollowUp } from '../controllers/spocFollowUp.controller.js';
import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import {
  requireInternal,
  requireRole,
} from '../middlewares/requireRole.js';
import {
  addAllocationServices,
  reviseAllocationService,
  createSpocEntry,
  listAllocations,
  listAllAllocations,
  listSpocEntries,
  manHourStatus,
  myAllocations,
  proposeAllocation,
  recordAllocation,
  setAllocationStatus,
} from '../controllers/spoc.controller.js';

const router = Router();
router.use(requireAuth);

router.get('/allocations', requireInternal(), listAllocations);
router.get('/allocations/all', requireInternal(), listAllAllocations);
router.get('/allocations/mine', requireInternal(), myAllocations);
router.post(
  '/allocations/propose',
  requireRole('team_lead', 'assoc_technical_director', 'technical_director', 'coordinator', 'design_mgmt_head'),
  proposeAllocation,
);
router.post(
  '/allocations',
  requireRole('coordinator', 'design_mgmt_head', 'team_lead', 'technical_director'),
  recordAllocation,
);
router.patch(
  '/allocations/:id',
  requireRole('design_mgmt_head', 'admin_billing', 'technical_director'),
  setAllocationStatus,
);
// SPOC dashboard: add services to an allocated project / revise a service with its date.
router.post(
  '/allocations/:id/services',
  requireRole('coordinator', 'design_mgmt_head', 'technical_director'),
  addAllocationServices,
);
router.patch(
  '/allocations/:id/services',
  requireRole('coordinator', 'design_mgmt_head', 'technical_director'),
  reviseAllocationService,
);
router.post('/entries/:id/documents', requireSpocWriter, spocDocumentAccess, entryDocumentsUpload, attachEntryDocuments);
router.get('/entries/:id/documents/:index', spocDocumentAccess, downloadEntryDocument);
router.post('/entries/day', requireSpocWriter, saveSpocDay);
router.patch('/entries/:id', requireSpocWriter, updateSpocEntry);
router.get('/entries', requireInternal(), listSpocEntries);
router.post(
  '/entries',
  requireRole('coordinator', 'design_mgmt_head', 'technical_director'),
  requireSpocWriter,
  createSpocEntry,
);
router.get('/man-hours/status', manHourStatus);
// 03 Dec 2026: SPOC due dates + follow-up log (project Pending & follow-up tab).
const FOLLOW_UP_WRITERS = ['coordinator', 'design_mgmt_head', 'technical_director'];
router.get('/follow-ups', requireInternal(), listFollowUps);
router.post('/follow-ups', requireRole(...FOLLOW_UP_WRITERS), createFollowUp);
router.patch('/follow-ups/:id', requireRole(...FOLLOW_UP_WRITERS), updateFollowUp);

export default router;
