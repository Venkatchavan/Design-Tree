import { requireSpocWriter, saveSpocDay, updateSpocEntry } from '../controllers/spocDay.controller.js';
import { entryDocumentsUpload, attachEntryDocuments, downloadEntryDocument, spocDocumentAccess } from '../controllers/entryDocuments.controller.js';
import { FOLLOW_UP_WRITERS, completeFollowUp, createFollowUp, followUpOptions, listFollowUpActivity, listFollowUps, reopenFollowUp, respondFollowUp, updateFollowUp } from '../controllers/spocFollowUp.controller.js';
import { createPeerReviewComment, listPeerReviewAssignees, listPeerReviewComments, respondPeerReviewComment, updatePeerReviewComment } from '../controllers/peerReviewComment.controller.js';
import { Router } from 'express';
import { requireSpocAssigner } from '../controllers/projects.controller.js';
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
  requireSpocAssigner,
  recordAllocation,
);
router.patch(
  '/allocations/:id',
  requireRole('design_mgmt_head', 'admin_billing', 'technical_director'),
  requireSpocAssigner,
  setAllocationStatus,
);
// SPOC dashboard: add services to an allocated project / revise a service with its date.
router.post(
  '/allocations/:id/services',
  requireRole('coordinator', 'design_mgmt_head', 'technical_director', 'admin_billing'),
  addAllocationServices,
);
router.patch(
  '/allocations/:id/services',
  requireRole('coordinator', 'design_mgmt_head', 'technical_director', 'admin_billing'),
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
// 04 Dec 2026: Due Date Tracking (SPOC Dashboard → Pending & Follow-ups). SPOCs
// write; the Design Management Head and directors read every SPOC's follow-ups.
router.get('/follow-ups', requireInternal(), listFollowUps);
router.get('/follow-ups/activity', requireInternal(), listFollowUpActivity);
router.get('/follow-ups/options', requireRole(...FOLLOW_UP_WRITERS), followUpOptions);
router.post('/follow-ups', requireRole(...FOLLOW_UP_WRITERS), createFollowUp);
router.patch('/follow-ups/:id', requireRole(...FOLLOW_UP_WRITERS), updateFollowUp);
router.post('/follow-ups/:id/complete', requireRole(...FOLLOW_UP_WRITERS), completeFollowUp);
router.post('/follow-ups/:id/reopen', requireRole(...FOLLOW_UP_WRITERS), reopenFollowUp);
// 09 Dec 2026: the person a follow-up is assigned to answers it (any internal login).
router.post('/follow-ups/:id/respond', requireInternal(), respondFollowUp);
// 09 Dec 2026: Peer Review Comments & Follow-up. The SPOC enters and manages the
// comments; assignees and project leads respond.
router.get('/peer-review-comments', requireInternal(), listPeerReviewComments);
router.get('/peer-review-comments/assignees', requireInternal(), listPeerReviewAssignees);
router.post('/peer-review-comments', requireRole('coordinator'), createPeerReviewComment);
router.patch('/peer-review-comments/:id', requireRole('coordinator'), updatePeerReviewComment);
router.post('/peer-review-comments/:id/respond', requireInternal(), respondPeerReviewComment);

export default router;
