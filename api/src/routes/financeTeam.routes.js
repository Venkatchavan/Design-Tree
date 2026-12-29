import { Router } from 'express';
import * as bills from '../controllers/financeBills.controller.js';
import * as po from '../controllers/financePo.controller.js';
import * as team from '../controllers/financeTeam.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireInternal } from '../middlewares/requireRole.js';

// 24 Dec 2026: Purchase Order Management and Travel, Bills & Reimbursements.
// Access per login is checked in the controllers (utils/financeAccess.js). Records are never deleted.
const router = Router();
router.use(requireAuth, requireInternal());

router.get('/meta', team.meta);
router.get('/travel-bookings', team.travelBookings);
router.get('/log', team.log);
router.get('/download-check', team.downloadCheck);
router.get('/settings', team.getSettings);
router.put('/settings', team.saveSettings);
router.get('/settings/users', team.searchLogins);

// 29 Dec 2026: Excel imports, before the /:id routes.
router.post('/po/import', po.importPos);
router.post('/trips/import', bills.importTrips);
router.post('/claims/import', bills.importClaims);
router.post('/client-claims/import', bills.importClientClaims);

router.route('/po').get(po.list).post(po.create);
router.route('/po/:id').get(po.get).put(po.update);
router.post('/po/:id/decision', po.decide);
router.post('/po/:id/complete', po.complete);

router.route('/trips').get(bills.listTrips).post(bills.createTrip);
router.route('/trips/:id').get(bills.getTrip).put(bills.updateTrip);
router.post('/trips/:id/verify', bills.verifyTrip);
router.post('/trips/:id/decision', bills.decideTrip);

router.route('/claims').get(bills.listClaims).post(bills.createClaim);
router.route('/claims/:id').get(bills.getClaim).put(bills.updateClaim);
router.post('/claims/:id/decision', bills.decideClaim);

router.route('/client-claims').get(bills.listClientClaims).post(bills.createClientClaim);
router.route('/client-claims/:id').get(bills.getClientClaim).put(bills.updateClientClaim);
router.post('/client-claims/:id/decision', bills.decideClientClaim);

for (const kind of team.FILE_KINDS) {
  router.post(`/${kind}/:id/files`, team.uploadFiles(kind));
  router.route(`/${kind}/:id/files/:fileId`).get(team.downloadFile(kind)).delete(team.removeDocument(kind));
}

export default router;
