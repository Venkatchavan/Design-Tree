import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';
import * as dash from '../controllers/financeDash.controller.js';
import * as records from '../controllers/financeDashRecords.controller.js';
import * as imports from '../controllers/financeDashImport.controller.js';
import { adminOnly, canWrite, dashAccess } from '../services/financeDash.js';

// 24 Dec 2026: Finance & Management Dashboard. Every route needs dashboard access; management and
// department logins are read-only; parameters and roles belong to the Admin.
const router = Router();
router.use(requireAuth, requireInternal(), dashAccess);

router.get('/data', dash.data);
router.get('/audit', dash.auditTrail);
router.get('/expenses/:id/files', records.listFiles);
router.get('/expenses/:id/files/:fileId', records.downloadFile);

router.post('/sync', canWrite, dash.sync);
router.post('/snapshots', canWrite, dash.createSnapshot);
router.put('/masters', canWrite, dash.putMasters);
router.put('/params', adminOnly, dash.putParams);
router.post('/params/reset', adminOnly, dash.resetParams);
router.put('/roles', adminOnly, dash.putRoles);

router.post('/adjust', canWrite, records.createAdjustment);
router.post('/adjust/:id/revert', canWrite, records.revertAdjustment);
router.put('/expenses/grid', canWrite, records.saveGrid);
router.post('/expenses', canWrite, records.createExpense);
router.put('/expenses/:id', canWrite, records.updateExpense);
router.delete('/expenses/:id', canWrite, records.deleteExpense);
router.post('/expenses/:id/files', canWrite, records.addFile);
router.delete('/expenses/:id/files/:fileId', canWrite, records.deleteFile);

router.post('/import/preview', canWrite, imports.preview);
router.post('/import/confirm', canWrite, imports.confirm);

export default router;
