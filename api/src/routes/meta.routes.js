import { Router } from 'express';
import { designTeamAccess } from '../utils/designTeam.js';
import { dtPrAccess } from '../controllers/dtPeerReview.controller.js';
import { qsAllocationAccess } from '../controllers/qsAllocation.controller.js';
import { serviceLeads } from '../utils/serviceLeads.js';
import { areaAccess } from '../utils/areaAccess.js';
import { financeAccess } from '../utils/financeAccess.js';
import { gbsContext } from '../utils/gbsAccess.js';
import {
  ATTENDANCE_LATE_CUTOFF,
  ATTENDANCE_STANDARD_HOURS,
  ATTENDANCE_TIMEZONE,
  EXTRA_HOURS_THRESHOLD,
  isAttendanceExemptRole,
} from '../config/attendance.js';
import {
  canAccess,
  ROLES,
  VIEWS,
  homeView,
  navFor,
  spocViewNav,
  roleLabel,
  TRAVEL_MANAGER_ROLES,
  TRAVEL_WRITER_ROLES,
} from '../config/roles.js';
import { isTraveller } from '../utils/travelScope.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireRole } from '../middlewares/requireRole.js';
import { canActAsSpoc } from '../utils/spocOptions.js';
import { isFoundingDirector } from '../config/leadership.js';
import { STAGE_FINAL_APPROVER_EMAILS } from '../config/stageApproval.js';
import { expandServiceCodes } from '../config/services.js';
import { User } from '../models/User.js';

const router = Router();

// Single source of truth for roles/nav/views — the client builds its
// sidebar and route guards from this instead of duplicating the registry.
router.get('/bootstrap', requireAuth, async (req, res, next) => {
  try {
  // 29 Dec 2026 (client PDF p6): the SPOC view of a TD / ATD / TL / PTL / Sr. TL of another service.
  // Role SPOC, the coordinator menu without Leave & Travel, Employee support and Announcements, and
  // none of the per-login extras (QA/QC, QS, BIM, area, finance, DT peer review, Design Management Head).
  if (req.user.actingSpoc) {
    return res.status(200).json({
      roles: ROLES,
      views: VIEWS,
      role: { key: 'coordinator', label: 'SPOC', actual: req.user.actualRole },
      home: 'dashboard',
      nav: spocViewNav(req.user.actualRole),
      capabilities: {
        designTeam: false,
        designMgmtHead: false,
        ownServices: [],
        stageTimeline: canAccess('coordinator', 'stage-timeline'),
        finance: { team: null, dash: null },
        gbs: { td: false, member: false, lead: false },
        projectDetail: canAccess('coordinator', 'project-detail'),
        dtPeerReview: { read: false, allot: false },
        travel: null,
        spocView: true,
      },
      policy: {
        attendance: {
          lateCutoff: ATTENDANCE_LATE_CUTOFF,
          standardHours: ATTENDANCE_STANDARD_HOURS,
          timezone: ATTENDANCE_TIMEZONE,
          extraHoursThreshold: EXTRA_HOURS_THRESHOLD,
          exempt: isAttendanceExemptRole(req.user.actualRole),
        },
      },
    });
  }
  const designAccess = await designTeamAccess(req.user);
  const dtPr = await dtPrAccess(req.user);
  const qsAccess = await qsAllocationAccess(req.user);
  const leads = await serviceLeads(req.user);
  const area = await areaAccess(req.user);
  const finance = await financeAccess(req.user);
  // 29 Dec 2026: Green Building dashboards (TD of GBS; PM / Sr. Manager / site coordinators; Project Leads).
  const gbs = await gbsContext(req.user);
  // 19 Dec 2026: team leads only see and edit their own service's project tabs.
  const loginUser = await User.findById(req.user.id).select('employee').populate('employee', 'department headOfDepartments').lean();
  const emp = loginUser?.employee;
  const ownServices = emp
    ? [...new Set(expandServiceCodes([emp.department, ...(emp.headOfDepartments ?? [])]).filter(Boolean).map((c) => (c === 'QA/QC' ? 'QAQC' : c)))]
    : [];
  const role = req.user.role;
  const travelManager = TRAVEL_MANAGER_ROLES.includes(role);
  const traveller = !travelManager && ['client', 'architect', 'superuser'].indexOf(role) < 0
    ? await isTraveller(req.user.id)
    : false;
  // Santosh (Technical Director - Design Management) is identified by login email.
  const designMgmtHead = role === 'design_mgmt_head'
    || STAGE_FINAL_APPROVER_EMAILS.includes(String(req.user.email ?? '').trim().toLowerCase());
  const foundingDirector = isFoundingDirector(req.user);
  const nav = navFor(role, {
    foundingDirector,
    traveller,
    dtPeerReview: dtPr.read && !['founding_director', 'working_director', 'executive_director'].includes(role),
    dtPeerReviewer: dtPr.reviewer,
    peerDashboard: role === 'peer_reviewer' && dtPr.allot,
    qsAllocation: qsAccess.allocate || qsAccess.qsMember || qsAccess.logOnly,
    designMgmtHead,
    qaqcLead: leads.qaqcLead,
    qsHead: leads.qsHead,
    qsMember: leads.qsMember,
    bimLead: leads.bimLead,
    areaSft: area.allowed,
    financeTeam: finance.team,
    financeDash: finance.dash,
    gbsTd: gbs.access.td,
    gbsMember: gbs.access.member,
    gbsLead: gbs.access.lead,
    // 29 Dec 2026: TD / ATD / TL / PTL / Sr. TL of the other services get a SPOC menu item.
    spocView: await canActAsSpoc(req.user),
  });
  // The role's home may be swapped out of this login's nav (Peer Review allotters).
  // 15 Dec 2026: QA/QC TL, QS Head and BIM TL logins land on their service dashboard.
  const home = gbs.access.td ? 'gbs-dashboard'
    // Members land on the Green Building dashboard only when they belong to the GBS department.
    : gbs.access.member && gbs.dept ? 'gbs-my'
    : role === 'peer_reviewer' && dtPr.allot ? 'dt-peer-review'
    : leads.qaqcLead ? 'qaqc-tl'
    : leads.qsHead ? 'qs-head-dashboard'
    // 22 Dec 2026: QS engineers land on My QS Works.
    : leads.qsMember ? 'my-qs-works'
    : leads.bimLead ? 'bim-tl'
    // 24 Dec 2026: a finance team member lands on the dashboard they run.
    : role === 'finance_member' && finance.team ? (finance.team.po ? 'finance-po' : 'finance-bills')
    : homeView(role);
  res.status(200).json({
    roles: ROLES,
    views: VIEWS,
    role: { key: role, label: roleLabel(role) },
    home,
    nav,
    capabilities: {
      designTeam: designAccess.designTeam,
      designMgmtHead,
      foundingDirector,
      ownServices,
      stageTimeline: canAccess(role, 'stage-timeline'),
      // KPI dropdown rows link to project pages only for logins that can open them.
      finance,
      gbs: gbs.access,
      projectDetail: canAccess(role, 'project-detail'),
      dtPeerReview: { read: dtPr.read, allot: dtPr.allot },
      spocView: nav.some((item) => item.view === 'spoc-view'),
      travel: travelManager
        ? (TRAVEL_WRITER_ROLES.includes(role) ? 'manage' : 'read')
        : (traveller ? 'own' : null),
    },
    policy: {
      attendance: {
        lateCutoff: ATTENDANCE_LATE_CUTOFF,
        standardHours: ATTENDANCE_STANDARD_HOURS,
        timezone: ATTENDANCE_TIMEZONE,
        extraHoursThreshold: EXTRA_HOURS_THRESHOLD,
        exempt: isAttendanceExemptRole(role),
      },
    },
  });
  } catch (error) { next(error); }
});

// OpenStreetMap Nominatim proxy for the New Project location search.
// Server-side keeps the required User-Agent header and shields the client
// from the upstream rate limits; admin-only like the New Project page.
router.get('/geocode', requireAuth, requireRole('admin_billing'), async (req, res, next) => {
  try {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 3) return res.status(200).json({ items: [] });
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(q)}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    let upstream;
    try {
      upstream = await fetch(url, {
        headers: { 'User-Agent': 'DesignTree/1.0', Accept: 'application/json' },
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!upstream.ok) {
      return res.status(502).json({ message: 'Location search is unavailable right now.' });
    }
    const rows = await upstream.json().catch(() => []);
    const items = (Array.isArray(rows) ? rows : []).map((r) => {
      const a = r.address ?? {};
      const road = [a.house_number, a.road].filter(Boolean).join(' ');
      const suburb = a.suburb ?? a.neighbourhood ?? a.hamlet ?? '';
      const city = a.city ?? a.town ?? a.village ?? a.county ?? '';
      return {
        label: [suburb, city].filter(Boolean).join(', ') || String(r.display_name ?? '').split(',').slice(0, 2).join(','),
        address1: road,
        address2: suburb,
        city,
        state: a.state ?? '',
        zip: a.postcode ?? '',
      };
    });
    return res.status(200).json({ items });
  } catch (err) {
    return next(err);
  }
});

export default router;
