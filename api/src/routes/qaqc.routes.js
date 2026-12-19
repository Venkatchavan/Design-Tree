import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';
import {
  addDiscrepancyPhotos, addEvidence, addVisitFiles, cardList, createAllocation, createObservation, createVisit, dashboard, downloadFile,
  headReviewVisit, listAllocations, listApprovals, listFollowUps, listForwarded, listObservations, listVisits, meta,
  myFollowUps, myObservations, myProjects, myVisits, observationAction, observationProgress, performance,
  removeVisitFile, report, requireHead, requireLead, requireLogger, reviewVisit, submitVisit, unallocated,
  updateAllocation, updateFollowUp, updateVisit, uploadEvidenceFiles, uploadVisitFiles, visitDetail,
} from '../controllers/qaqc.controller.js';

// 15 Dec 2026: QA/QC module. Access per login is decided in the controller:
//  - engineers (QA/QC department / qaqc role) and the Team Lead log work under /my/*;
//  - the Team Lead (department QA/QC, "lead" designation) uses the dashboard, allocation,
//    monitoring, approval, observation / NCR, follow-up, performance and report endpoints;
//  - the QA/QC Specifications Head gives the final approval of forwarded reports.
const router = Router();
router.use(requireAuth, requireInternal());

router.get('/meta', meta);
router.get('/files/*splat', downloadFile);

// Engineer (Log work).
router.get('/my/projects', requireLogger, myProjects);
router.get('/my/visits', requireLogger, myVisits);
router.post('/my/visits', requireLogger, createVisit);
router.patch('/my/visits/:id', requireLogger, updateVisit);
router.post('/my/visits/:id/files', requireLogger, uploadVisitFiles, addVisitFiles);
router.post('/my/visits/:id/discrepancy-photos', requireLogger, uploadEvidenceFiles, addDiscrepancyPhotos);
router.delete('/my/visits/:id/files', requireLogger, removeVisitFile);
router.post('/my/visits/:id/submit', requireLogger, submitVisit);
router.get('/my/follow-ups', requireLogger, myFollowUps);
router.get('/my/observations', requireLogger, myObservations);
router.post('/visits/:id/follow-up', requireLogger, updateFollowUp);
router.post('/observations', requireLogger, createObservation);
router.post('/observations/:id/progress', requireLogger, observationProgress);
router.post('/observations/:id/evidence', requireLogger, uploadEvidenceFiles, addEvidence);

// QA/QC Specifications Head: final approval of forwarded reports.
router.get('/forwarded', requireHead, listForwarded);
router.post('/visits/:id/head-review', requireHead, headReviewVisit);

// Team Lead.
router.get('/dashboard', requireLead, dashboard);
router.get('/dashboard/:card', requireLead, cardList);
router.get('/allocations', requireLead, listAllocations);
router.get('/allocations/unallocated', requireLead, unallocated);
router.post('/allocations', requireLead, createAllocation);
router.put('/allocations/:id', requireLead, updateAllocation);
router.get('/visits', requireLead, listVisits);
router.get('/visits/:id', visitDetail);
router.get('/approvals', requireLead, listApprovals);
router.post('/visits/:id/review', requireLead, reviewVisit);
router.get('/observations', requireLead, listObservations);
router.post('/observations/:id/action', requireLead, observationAction);
router.get('/follow-ups', requireLead, listFollowUps);
router.get('/performance', requireLead, performance);
router.get('/reports/:type', requireLead, report);

export default router;
