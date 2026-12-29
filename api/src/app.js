import { withRequestContext } from './utils/requestContext.js';
import designTeamRoutes from './routes/designTeam.routes.js';
import coordinationRoutes from './routes/coordination.routes.js';
import cookieParser from 'cookie-parser';
import announcementRoutes from './routes/announcements.routes.js';
import { startAnnouncementWorker } from './services/announcements.js';
import cors from 'cors';
import express from 'express';
import { isAllowedOrigin } from './config/config.js';
import attendanceRoutes from './routes/attendance.routes.js';
import authRoutes from './routes/auth.routes.js';
import billingRoutes from './routes/billing.routes.js';
import bookingsRoutes from './routes/bookings.routes.js';
import variationsRoutes from './routes/variations.routes.js';
import serviceDashboardsRoutes from './routes/serviceDashboards.routes.js';
import stageReviewsRoutes from './routes/stageReviews.routes.js';
import drawingAcksRoutes from './routes/drawingAcks.routes.js';
import workItemsRoutes from './routes/workItems.routes.js';
import branchesRoutes from './routes/branches.routes.js';
import certificatesRoutes from './routes/certificates.routes.js';
import designmgmtRoutes from './routes/designmgmt.routes.js';
import documentsRoutes from './routes/documents.routes.js';
import employeesRoutes from './routes/employees.routes.js';
import employeeMeetingsRoutes from './routes/employeeMeetings.routes.js';
import leaveRoutes from './routes/leave.routes.js';
import marketingRoutes from './routes/marketing.routes.js';
import meetingsRoutes from './routes/meetings.routes.js';
import notificationsRoutes from './routes/notifications.routes.js';
import escalationsRoutes from './routes/escalations.routes.js';
import qsAllocationRoutes from './routes/qsAllocation.routes.js';
import pushRoutes from './routes/push.routes.js';
import portalRoutes from './routes/portal.routes.js';
import reportsRoutes from './routes/reports.routes.js';
import dbrRoutes from './routes/dbr.routes.js';
import serviceHandoversRoutes from './routes/serviceHandovers.routes.js';
import supportRoutes from './routes/support.routes.js';
import registerRoutes from './routes/register.routes.js';
import salesforceRoutes from './routes/salesforce.routes.js';
import salesforcePushRoutes from './routes/salesforcePush.routes.js';
import metaRoutes from './routes/meta.routes.js';
import projectsRoutes from './routes/projects.routes.js';
import functionsRoutes from './routes/functions.routes.js';
import dtPeerReviewRoutes from './routes/dtPeerReview.routes.js';
import workbenchRoutes from './routes/workbench.routes.js';
import peerBoardRoutes from './routes/peerBoard.routes.js';
import transmittalsRoutes from './routes/transmittals.routes.js';
import spocRoutes from './routes/spoc.routes.js';
import teamsRoutes from './routes/teams.routes.js';
import workflowRoutes from './routes/workflow.routes.js';
import usersRoutes from './routes/users.routes.js';
import workEntriesRoutes from './routes/workEntries.routes.js';
import qaqcRoutes from './routes/qaqc.routes.js';
import qsHeadRoutes from './routes/qsHead.routes.js';
import qsWorksRoutes from './routes/qsWorks.routes.js';
import areaRoutes from './routes/area.routes.js';
import financeTeamRoutes from './routes/financeTeam.routes.js';
import financeDashRoutes from './routes/financeDash.routes.js';
import gbsRoutes from './routes/gbs.routes.js';
import bimTlRoutes from './routes/bimTl.routes.js';
import bimEngineerRoutes from './routes/bimEngineer.routes.js';

export function createApp() {
  const app = express();
  startAnnouncementWorker();

  app.use(
    cors({
      origin: (origin, cb) => cb(null, isAllowedOrigin(origin)),
      credentials: true,
    }),
  );
  app.use(withRequestContext);
  // Design Workbench elements carry force tables larger than the 100 kB default.
  app.use('/api/workbench', express.json({ limit: '8mb' }));
  // Peer Review dashboard checklists/registers grow with every comment.
  app.use('/api/peer-board', express.json({ limit: '8mb' }));
  // Finance uploads (sales register, employee cost) carry up to 5000 rows.
  app.use('/api/finance-dash', express.json({ limit: '8mb' }));
  // 29 Dec 2026: Excel imports of up to 500 rows (purchase orders, travel bills, travel bookings).
  app.use(['/api/finance-team', '/api/travel-bookings'], express.json({ limit: '2mb' }));
  // Salesforce push batches (up to 900 records) are larger than the 100 kB default;
  // keep the raw bytes for the HMAC check.
  app.use('/api/integrations/salesforce/push', express.json({ limit: '10mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use(
    express.json({
      // The Salesforce push is authenticated by an HMAC over the exact bytes
      // received, so keep them for that one route.
      verify: (req, _res, buf) => {
        if (req.originalUrl.startsWith('/api/integrations/salesforce/push')) req.rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());
  // 07 Dec 2026: API answers are per signed-in user. Never let the browser, a
  // shared PC or a proxy on the plain-HTTP LAN address reuse one user's response
  // for another.
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store, private');
    res.set('Vary', 'Cookie');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.use('/api/auth', authRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/meta', metaRoutes);
  app.use('/api/branches', branchesRoutes);
  app.use('/api/projects', projectsRoutes);
  app.use('/api/integrations/salesforce/push', salesforcePushRoutes);
  app.use('/api/integrations/salesforce', salesforceRoutes);
  app.use('/api/coordination-items', coordinationRoutes);
  app.use('/api/employees', employeesRoutes);
  app.use('/api/employee-meetings', employeeMeetingsRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/teams', teamsRoutes);
  app.use('/api/work', workflowRoutes);
  app.use('/api/functions', functionsRoutes);
  app.use('/api/dt-peer-review', dtPeerReviewRoutes);
  app.use('/api/workbench', workbenchRoutes);
  app.use('/api/peer-board', peerBoardRoutes);
  app.use('/api/spoc', spocRoutes);
  app.use('/api/work-entries', workEntriesRoutes);
  app.use('/api/transmittals', transmittalsRoutes);
  app.use('/api/transmittal-register', registerRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/certificates', certificatesRoutes);
  app.use('/api/travel-bookings', bookingsRoutes);
  app.use('/api/variations', variationsRoutes);
  app.use('/api/service-dashboards', serviceDashboardsRoutes);
  app.use('/api/stage-reviews', stageReviewsRoutes);
  app.use('/api/drawing-acks', drawingAcksRoutes);
  app.use('/api/work-items', workItemsRoutes);
  app.use('/api/design', designmgmtRoutes);
  app.use('/api/design-team', designTeamRoutes);
  app.use('/api/marketing', marketingRoutes);
  app.use('/api/leave-travel', leaveRoutes);
  app.use('/api/support', supportRoutes);
  app.use('/api/meetings', meetingsRoutes);
  app.use('/api/portal', portalRoutes);
  app.use('/api/notifications', notificationsRoutes);
  app.use('/api/escalations', escalationsRoutes);
  app.use('/api/qs-allocations', qsAllocationRoutes);
  app.use('/api/qaqc', qaqcRoutes);
  app.use('/api/qs-head', qsHeadRoutes);
  app.use('/api/qs-works', qsWorksRoutes);
  app.use('/api/area', areaRoutes);
  app.use('/api/finance-team', financeTeamRoutes);
  app.use('/api/finance-dash', financeDashRoutes);
  app.use('/api/gbs', gbsRoutes);
  app.use('/api/bim-tl', bimTlRoutes);
  app.use('/api/bim-engineer', bimEngineerRoutes);
  app.use('/api/push', pushRoutes);
  app.use('/api/announcements', announcementRoutes);
  app.use('/api/reports', reportsRoutes);
  app.use('/api/dbr', dbrRoutes);
  app.use('/api/service-handovers', serviceHandoversRoutes);
  // Document files are served ONLY through auth-checked download routes
  // (certificates, templates, visits, bills, employees, marketing).
  // No public static file serving.
  app.use('/api/documents', documentsRoutes);

  app.use((req, res) => {
    res.status(404).json({ message: `Not found: ${req.method} ${req.path}` });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    console.error(err);
    const status = err.status ?? err.statusCode ?? 500;
    const message =
      status >= 500 ? 'Internal server error.' : err.message || 'Bad request.';
    res.status(status).json({ message });
  });

  return app;
}
