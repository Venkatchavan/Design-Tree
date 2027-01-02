// Canonical Datum role + view registry.
// Source: functional doc §3.1 (26 roles), Appendix A (navigation by role),
// §3.3 (access rules), §3.4 (FD/WD full access). Served to the client via
// GET /api/meta/bootstrap so there is exactly one copy of this config.

export const SUPER_ROLES = ['founding_director', 'working_director', 'executive_director'];

// Directive roles (founding director → assoc technical director): exempt from
// own man-hour entry + sign-out gate, view-only for others' hours.
export const DIRECTOR_ROLES = ['founding_director','working_director','executive_director','associate_director','technical_director','assoc_technical_director'];

export const DIRECTIVE_ROLES = [
  'founding_director',
  'working_director',
  'admin_billing',
  'hr',
  'executive_director',
  'associate_director',
  'technical_director',
  'assoc_technical_director',
];

// Roles exempt from the man-hour sign-out gate (directive + external + superuser).
// Superuser only provisions employees/logins (HR view) and has no own entry.
// The receptionist books travel only and logs no project man-hours.
// 29 Dec 2026: the finance team members (Purchase Orders; Travel, Bills & Reimbursements) were Admin logins, which are exempt, and stay so.
export const MAN_HOUR_EXEMPT_ROLES = [...DIRECTIVE_ROLES, 'receptionist', 'finance_member', 'client', 'architect', 'superuser'];

export const ROLES = [
  { key: 'founding_director', label: 'Founding Director', designation: 'Founding Director', home: 'dashboard' },
  { key: 'working_director', label: 'Working Director', designation: 'Working Director', home: 'dashboard' },
  { key: 'admin_billing', label: 'Admin / Billing', designation: 'Administrator, Admin / Billing', home: 'dashboard' },
  { key: 'hr', label: 'HR', designation: 'HR lead', home: 'hr' },
  { key: 'executive_director', label: 'Executive Director', designation: 'Executive Director', home: 'dashboard' },
  { key: 'superuser', label: 'Superuser', designation: 'Superuser', home: 'hr' },
  { key: 'associate_director', label: 'Associate Director', designation: 'Associate Director', home: 'dashboard' },
  { key: 'technical_director', label: 'Technical Director', designation: 'Technical Director', home: 'dashboard' },
  { key: 'assoc_technical_director', label: 'Associate Technical Director', designation: 'Associate Technical Director', home: 'my-team' },
  { key: 'team_lead', label: 'Team Lead (TL)', designation: 'Team Lead, Structural', home: 'my-team' },
  { key: 'coordinator', label: 'Coordinator (SPOC)', designation: 'Coordinator (SPOC)', home: 'my-coordination' },
  { key: 'engineer_drafter', label: 'Engineer / Drafter', designation: 'Junior designer, Structural', home: 'my-work' },
  { key: 'qs', label: 'QS', designation: 'QS Lead', home: 'work-tracking' },
  { key: 'qaqc', label: 'QA/QC', designation: 'QA/QC Lead', home: 'work-tracking' },
  { key: 'bim', label: 'BIM', designation: 'BIM Lead', home: 'bim-engineer' },
  { key: 'gbs', label: 'GBS', designation: 'GBS Lead', home: 'work-tracking' },
  { key: 'marketing', label: 'Marketing', designation: 'Marketing Lead', home: 'marketing' },
  { key: 'design_mgmt_head', label: 'Design Management Head', designation: 'Design Management Head', home: 'my-team' },
  { key: 'finance', label: 'Finance', designation: 'Finance Head', home: 'finance' },
  // 24 Dec 2026: runs Purchase Order Management or Travel, Bills & Reimbursements (per login, utils/financeAccess.js).
  { key: 'finance_member', label: 'Finance Team', designation: 'Finance Executive', home: 'admin-work-update' },
  { key: 'qaqc_head', label: 'QA/QC Specifications Head', designation: 'QA/QC Specifications Head', home: 'qaqc-tl' },
  { key: 'bim_head', label: 'BIM Head', designation: 'BIM Head', home: 'bim-head' },
  { key: 'gbs_head', label: 'GBS Head', designation: 'GBS Head', home: 'gbs-head' },
  { key: 'peer_review_head', label: 'Peer Review Head', designation: 'Peer Review Head', home: 'peer-dashboard' },
  { key: 'qs_head', label: 'QS Head', designation: 'QS Head', home: 'work-tracking' },
  { key: 'peer_reviewer', label: 'Peer Review', designation: 'Peer Reviewer, Mechanical', home: 'my-work' },
  { key: 'receptionist', label: 'Receptionist', designation: 'Receptionist', home: 'travel-booking' },
  { key: 'client', label: 'Client', designation: 'Client', home: 'project-portal' },
  { key: 'architect', label: 'Architect', designation: 'Architect of record', home: 'project-portal' },
];

export const ROLE_KEYS = ROLES.map((r) => r.key);

export function isSuperRole(role) {
  return SUPER_ROLES.includes(role);
}

// Every view: route path, display title, subtitle, build phase.
// `guard` further restricts beyond nav membership where needed.
export const VIEWS = {
  'peer-dashboard': {path:'/peer-review/dashboard',label:'Peer Review dashboard',phase:4},
  'dt-peer-review': { path: '/peer-review/dt', label: 'DT Peer Review', sub: 'Structural peer review status, stages, approvals and comments', phase: 4 },
  'announcements': { path: '/announcements', label: 'Announcements', sub: 'Company notices for all branches', phase: 4 },
  'announcement-detail': { path: '/announcements/:id', label: 'Announcement', sub: 'Company notice', via: 'announcements', phase: 4 },
  'dashboard': { path: '/dashboard', label: 'Dashboard', sub: 'Company project dashboard', phase: 1 },
  'stage-timeline': { path: '/projects/:id/stage-timeline', label: 'Stage Timeline', sub: 'Stage planning and sequential approvals', phase: 3, via: 'dashboard' },
  'project-detail': { path: '/projects/:id', label: 'Project Detail', sub: 'Design-stage timeline against plan', phase: 1, via: 'dashboard' },
  'new-project': { path: '/projects/new', label: 'New Project', sub: 'These fields become the basis for every filter downstream', phase: 1, via: 'dashboard' },
  'billing': { path: '/billing', label: 'Billing', sub: 'Company-wide claims and collections across all branches', phase: 3 },
  'certificates': { path: '/certificates', label: 'Completion Certificates', sub: 'Issued certificates, templates and client requests', phase: 3 },
  'teams': { path: '/teams', label: 'Teams', sub: 'Team rosters and weekly time approval', phase: 1 },
  'team-detail': { path: '/teams/:id', label: 'Team', sub: 'Team roster and weekly activity', phase: 1, via: 'teams' },
  'hr': { path: '/hr', label: 'HR', sub: 'Employee records and workforce administration', phase: 1 },
  'work-progress': { path: '/work-progress', label: 'Work Progress', sub: 'Organisation-wide daily activity', phase: 2 },
  'transmittal-log': { path: '/transmittals', label: 'Transmittal Log', sub: 'Company transmittal register', phase: 3 },
  'transmittal': { path: '/admin/transmittals', label: 'Transmittal', sub: 'Admin · transmittal log', phase: 3, adminOnly: true },
  'design-mgmt': { path: '/design-management', label: 'Design Management', sub: 'Coordination, deliverables and RFI tracking', phase: 4 },
  'marketing': { path: '/marketing', label: 'Marketing', sub: 'Portfolio, collateral requests and contacts', phase: 4 },
  'finance': { path: '/finance', label: 'Finance Dashboard', sub: 'Revenue, billing, cost and travel snapshot', phase: 3 },
  'finance-hub': { path: '/finance/hub', label: 'Finance', sub: 'Finance operations and revenue reports in one place', phase: 3 },
  // 24 Dec 2026: the OCC is split into two dashboards; the two kept revenue reports have their own menu items.
  'finance-po': { path: '/finance/purchase-orders', label: 'Purchase Order Management', sub: 'Raise, track and close purchase orders', phase: 3 },
  'finance-bills': { path: '/finance/travel-bills', label: 'Travel, Bills & Reimbursements', sub: 'Employee travel, bill verification and reimbursement claims', phase: 3 },
  'finance-project-report': { path: '/finance/project-wise-report', label: 'Project-wise Report', sub: 'Contract, billed and collected per project, with the stage-wise billed breakup', phase: 3 },
  'finance-project-cost': { path: '/finance/project-cost', label: 'Project Cost & Performance', sub: 'Man-hours, cost, timeline and delays per project', phase: 3 },
  'billing-status': { path: '/finance/billing-status', label: 'Billing Status', sub: 'Live billing readiness by stage', phase: 3 },
  'qaqc-specs': { path: '/qaqc', label: 'QA/QC Specifications', sub: 'QA/QC overview and approvals', phase: 4 },
  'bim-head': { path: '/bim', label: 'BIM', sub: 'BIM overview and approvals', phase: 4 },
  'gbs-head': { path: '/gbs', label: 'GBS', sub: 'Green-building overview and approvals', phase: 4 },
  'peer-review-head': { path: '/peer-review', label: 'Peer Review', sub: 'Peer review overview and approvals', phase: 4 },
  'qs-head': { path: '/qs', label: 'QS', sub: 'BOQ work, area settlements and leave approvals for the QS department', phase: 4 },
  'travel-booking-new': { path: '/travel-booking/new', label: 'New travel booking', via: 'travel-booking', phase: 4 },
  'travel-booking-edit': { path: '/travel-booking/:id/edit', label: 'Edit travel booking', via: 'travel-booking', phase: 4 },
  'travel-booking-reschedule': { path: '/travel-booking/:id/reschedule', label: 'Reschedule travel booking', via: 'travel-booking', phase: 4 },
  'travel-booking-cancel': { path: '/travel-booking/:id/cancel', label: 'Cancel travel booking', via: 'travel-booking', phase: 4 },
  'travel-booking': { path: '/travel-booking', label: 'Travel Booking', sub: 'Travel and hotel bookings across departments', phase: 4 },
  'structural': { path: '/departments/structural', label: 'Structural', sub: 'Company-wide Structural dashboard', phase: 4, boardOnly: true },
  'mechanical': { path: '/departments/mechanical', label: 'Mechanical', sub: 'Company-wide Mechanical dashboard', phase: 4, boardOnly: true },
  'electrical': { path: '/departments/electrical', label: 'Electrical', sub: 'Company-wide Electrical dashboard', phase: 4, boardOnly: true },
  'phe': { path: '/departments/phe', label: 'PHE', sub: 'Company-wide PHE dashboard', phase: 4, boardOnly: true },
  'fire': { path: '/departments/fire', label: 'Fire', sub: 'Company-wide Fire dashboard', phase: 4, boardOnly: true },
  'project-portal': { path: '/portal', label: 'Project Portal', sub: 'External client / architect portal', phase: 4, externalOnly: true },
  'update-work-progress': { path: '/work/update', label: 'Update Work Progress', sub: 'Hours worked, work done and the daily entry', phase: 2 },
  'admin-work-update': { path: '/work/admin-update', label: 'Update Work Progress', sub: 'Log hours and describe the work done', phase: 2 },  'leave-travel': { path: '/leave-travel', label: 'Leave & Travel', sub: 'Leave, travel and allowance requests', phase: 4 },
  'employee-support': { path: '/support', label: 'Employee support', sub: 'Salary slips, complaints, suggestions, queries', phase: 4, noFinance: true },
  'management': { path: '/management', label: 'Management & Leadership Dashboard', sub: 'Consolidated delivery, commercial and people overview', phase: 4, managementOnly: true },
  'branches': { path: '/branches', label: 'Branches', sub: 'Branch master — add, rename and activate office branches', phase: 4 },
  'my-team': { path: '/my-team', label: 'My team', sub: 'My projects and team', phase: 2 },
  'my-coordination': { path: '/my-coordination', label: 'My coordination', sub: 'Coordinator (SPOC) workspace', phase: 2 },
  'my-work': { path: '/my-work', label: 'My work', sub: 'Engineer / Drafter workspace', phase: 2 },
  'my-meetings': { path: '/meetings/mine', label: 'Meetings', sub: 'Meeting log of projects under you', phase: 2 },
  'meetings': { path: '/meetings', label: 'Meetings', sub: 'Meeting log of projects under you', phase: 2 },
  'qs-log': { path: '/qs-log', label: 'QS', sub: 'BOQ, area settlement and pending review per project', phase: 4 },
  'work-tracking': { path: '/work-tracking', label: 'Work tracking', sub: 'Service work tracking', phase: 2 },
  // 15 Dec 2026: service-lead dashboards. Per login (see utils/serviceLeads.js); the API checks the flag.
  'qaqc-tl': { path: '/qaqc/team-lead', label: 'QA/QC TL dashboard', sub: 'Site visits, observations, follow-ups and team performance', phase: 4 },
  'qs-head-dashboard': { path: '/qs/head', label: 'QS Head Dashboard', sub: 'BOQ requests, work allotment, checking and return to Structural Design', phase: 4 },
  // 22 Dec 2026: QS engineers' own works; Project Area & SFT module. Per login, the APIs check access.
  'qs-revisions': { path: '/qs/revisions', label: 'Revisions', sub: 'Enter revision details and keep the revision log', phase: 4 },
  'my-qs-works': { path: '/qs/my-works', label: 'My QS Works', sub: 'The QS works allotted to me', phase: 4 },
  'area-sft': { path: '/project-area', label: 'Project Area Variance', sub: 'Concept, Tender, GFC and construction area in SFT, project-wise and service-wise', phase: 4 },
  'bim-tl': { path: '/bim/team-lead', label: 'BIM TL dashboard', sub: 'BIM allocation, tasks, review, issues and files', phase: 4 },
  'bim-engineer': { path: '/bim/my-dashboard', label: 'BIM dashboard', sub: 'My BIM projects, tasks, issues and documents', phase: 4 },
  'qs-allocation': { path: '/qs-allocation', label: 'QS Allocation', sub: 'Structural allocates projects to the QS Head with the stage and the work to be done', phase: 4 },
  'peer-review-comments': { path: '/peer-review/comments', label: 'Peer review', sub: 'Peer Review Comments & Follow-up', phase: 4 },
  'tl-mapping': { path: '/design-management/tl-mapping', label: 'Service-wise TL mapping', sub: 'Team Leads per project and service · automatic Project Directory', phase: 4 },
  'escalations': { path: '/escalations', label: 'Escalation', sub: 'Raise, track and resolve SPOC escalations', phase: 4 },
  'settings': { path: '/settings', label: 'Settings', sub: 'Placeholder — no screen behind it yet', phase: 4 },
  // 29 Dec 2026 (client PDF p6): TD / ATD / TL / PTL / Sr. TL of the services other than Structure also act as SPOC.
  // 'spoc-view' opens the same app under /spoc by a full page load; 'spoc-exit' comes back. Neither is a page of the app.
  'spoc-view': { path: '/spoc', label: 'SPOC', sub: 'Work as SPOC on the projects you coordinate', phase: 4 },
  'spoc-exit': { path: '/', label: 'Back to my dashboard', sub: 'Leave the SPOC view', phase: 4 },
  // 29 Dec 2026: Green Building dashboards. Per login (utils/gbsAccess.js): the Technical Director of GBS, and the
  // PM / Sr. Manager / site coordinators. Each API checks the same flags. The labels say GBS only where the menu already has the word.
  'gbs-dashboard': { path: '/green-building', label: 'GBS Dashboard', sub: 'Green Building projects by stage and status', phase: 4 },
  'gbs-allocation': { path: '/green-building/allocation', label: 'Task Allocation', sub: 'Choose the Project Lead and allocate the tasks of each stage', phase: 4 },
  'gbs-attention': { path: '/green-building/attention', label: 'Needs Attention', sub: 'Overdue, due soon and ready to complete', phase: 4 },
  'gbs-workload': { path: '/green-building/workload', label: 'Team Workload', sub: 'Open tasks of each person in the current stages', phase: 4 },
  'gbs-projects': { path: '/green-building/projects', label: 'GBS Projects', sub: 'Every Green Building project', phase: 4 },
  'gbs-my': { path: '/green-building/my', label: 'GBS Dashboard', sub: 'My Green Building tasks', phase: 4 },
  'gbs-my-work': { path: '/green-building/my/daily-work', label: 'Daily Work', sub: 'Record daily work and task progress', phase: 4 },
  'gbs-my-pending': { path: '/green-building/my/pending', label: 'Pending from My Team', sub: 'Open tasks of the people in the projects I lead', phase: 4 },
  'gbs-my-upcoming': { path: '/green-building/my/upcoming', label: 'Upcoming Tasks', sub: 'Tasks allocated for later stages', phase: 4 },
  'gbs-my-projects': { path: '/green-building/my/projects', label: 'My Projects', sub: 'My role, stage, open tasks and target date', phase: 4 },
  'gbs-my-completed': { path: '/green-building/my/completed', label: 'Completed', sub: 'Tasks I have finished', phase: 4 },
};

const GBS_TD_VIEWS = ['gbs-dashboard', 'gbs-allocation', 'gbs-attention', 'gbs-workload', 'gbs-projects'];
const GBS_MEMBER_VIEWS = ['gbs-my', 'gbs-my-work', 'gbs-my-pending', 'gbs-my-upcoming', 'gbs-my-projects', 'gbs-my-completed'];
const GBS_MODULE_VIEWS = [...GBS_TD_VIEWS, ...GBS_MEMBER_VIEWS];

const BOARD_ROLES = [
  'founding_director',
  'working_director',
  'executive_director',
  'associate_director',
  'technical_director',
];

// Management & Leadership Dashboard is restricted to the top three
// director roles only (FD / WD / ED).
const MANAGEMENT_ROLES = [
  'founding_director',
  'working_director',
  'executive_director',
];

// Navigation per role, in Appendix A order. Entries may relabel a view.
// Directive roles (FD → assoc TD) are view-only for hours: no
// update-work-progress entry, but work-progress stays. `management`
// stays only for FD / WD / ED (see MANAGEMENT_ROLES).
// Finance Dashboard lives inside the OCC for directors, so `finance`
// is intentionally absent here (finance role keeps its own nav below).
// Finance hub (single "Finance" sidebar entry opening one page with OCC +
// Revenue as inner tabs). Only FD / WD / ED (via FULL_LEADERSHIP_NAV) and the
// finance role get this entry; all data stays server-driven, no dummy data.
const FINANCE_HUB_NAV = { view: 'finance-hub', label: 'Finance' };

const FULL_LEADERSHIP_NAV = [
  { view: 'dashboard', label: 'Dashboard' },
  { view: 'dashboard', label: 'Projects' },
  { view: 'billing' },
  { view: 'certificates' },
  { view: 'teams' },
  { view: 'hr' },
  { view: 'work-progress' },
  { view: 'transmittal-log' },
  { view: 'design-mgmt' },
  { view: 'marketing' },
  FINANCE_HUB_NAV,
  { view: 'billing-status' },
  { view: 'qaqc-specs' },
  { view: 'bim-head' },
  { view: 'gbs-head' },
  { view: 'peer-review-head' },
  { view: 'qs-head' },
  { view: 'leave-travel' },
  { view: 'employee-support' },
  { view: 'management' },
  { view: 'my-meetings' },
];

export const NAV_BY_ROLE = {
  // 05 Nov 2026: "My projects and team" removed from the FD / WD / ED dashboards.
  // Company teams stay under Teams.
  founding_director: [...FULL_LEADERSHIP_NAV],
  working_director: [...FULL_LEADERSHIP_NAV],
  executive_director: [...FULL_LEADERSHIP_NAV],
  // Associate/Technical Directors intentionally have no `hr` entry:
  // canAccess(role, 'hr') is false and the client never mounts /hr for them.
  associate_director: [
    { view: 'dashboard', label: 'Dashboard' },
    { view: 'dashboard', label: 'Projects' },
    { view: 'certificates', label: 'Completion Certificates' },
    { view: 'teams' },
    { view: 'transmittal-log' },
    { view: 'billing-status' },
    { view: 'meetings', label: 'Meetings' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
    { view: 'my-team' },
  ],
  // 02 Nov 2026: Teams returns for TD, scoped server-side to their departments.
  // 13 Nov 2026: TD and AD keep one Meetings entry (the former "All meetings").
  technical_director: [
    { view: 'dashboard', label: 'Dashboard' },
    { view: 'dashboard', label: 'Projects' },
    { view: 'certificates', label: 'Completion Certificates' },
    { view: 'teams' },
    { view: 'transmittal-log' },
    { view: 'meetings', label: 'Meetings' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
    { view: 'my-team' },
  ],
  assoc_technical_director: [
    { view: 'dashboard', label: 'Dashboard' },
    { view: 'dashboard', label: 'Projects' },
    { view: 'certificates', label: 'Completion Certificates' },
    { view: 'work-progress' },
    { view: 'transmittal-log' },
    { view: 'update-work-progress' },
    { view: 'my-meetings' },
    { view: 'meetings', label: 'All meetings' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
    { view: 'my-team' },
  ],
  admin_billing: [
    { view: 'dashboard', label: 'Dashboard' },
    { view: 'dashboard', label: 'Projects' },
    { view: 'billing' },
    { view: 'certificates' },
    { view: 'teams' },
    { view: 'branches' },
    { view: 'transmittal' },
    { view: 'admin-work-update' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
  { view: 'my-meetings' },
  ],
  // Superuser: employee + login provisioning only (HR employee management).
  // Superuser provisions employees/logins only — no Leave & Travel.
  superuser: [{ view: 'hr' }],
  hr: [
    { view: 'dashboard', label: 'Dashboard' },
    { view: 'dashboard', label: 'Projects' },
    { view: 'certificates' },
    { view: 'teams' },
    { view: 'hr' },
    { view: 'branches' },
    { view: 'transmittal-log' },
    { view: 'admin-work-update' },
    { view: 'leave-travel' },
    { view: 'meetings' },
    { view: 'employee-support' },
  ],
  team_lead: [
    { view: 'dashboard', label: 'Dashboard' },
    { view: 'dashboard', label: 'Projects' },
    { view: 'work-progress' },
    { view: 'transmittal-log' },
    { view: 'update-work-progress' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
    { view: 'my-team' },
  { view: 'my-meetings' },
  ],
  coordinator: [
    { view: 'dashboard', label: 'Dashboard' },
    { view: 'dashboard', label: 'Projects' },
    { view: 'transmittal-log' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
    { view: 'my-coordination' },
    { view: 'meetings', label: 'Meetings' },
  ],
  engineer_drafter: [
    { view: 'transmittal-log' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
    { view: 'my-work' },
  { view: 'my-meetings' },
  ],
  qs: [
    { view: 'update-work-progress' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
    { view: 'work-tracking' },
  { view: 'my-meetings' },
  ],
  // 2 Jan 2027: no Update Work Progress; QA/QC logs its work in Work tracking.
  qaqc: [
    { view: 'dashboard', label: 'Dashboard' },
    { view: 'dashboard', label: 'Projects' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
    { view: 'work-tracking' },
  { view: 'my-meetings' },
  ],
  bim: [
    { view: 'bim-engineer' },
    { view: 'update-work-progress' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
    { view: 'work-tracking' },
  { view: 'my-meetings' },
  ],
  gbs: [
    { view: 'update-work-progress' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
    { view: 'work-tracking' },
  { view: 'my-meetings' },
  ],
  // 07 Nov 2026: DT Peer Review is added per login (navFor dtPeerReview), only for
  // the review team allotted by Admin, not for every peer reviewer.
  // 27 Nov 2026: the review team's Dashboard is the engineer / drafter workspace
  // and Update Work Progress is on the left nav; the Peer Review dashboard now
  // sits inside DT Peer Review (Admin allotters keep it as their Dashboard).
  peer_reviewer: [
    {view:'my-work',label:'Dashboard'},
    {view:'update-work-progress'},
    {view:'leave-travel'}, {view:'employee-support'}, {view:'my-meetings'},
  ],
  marketing: [
    { view: 'marketing' },
    { view: 'update-work-progress' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
  { view: 'my-meetings' },
  ],
  design_mgmt_head: [
    { view: 'my-team' },
    { view: 'certificates' },
    { view: 'transmittal-log' },
    { view: 'billing-status' },
    { view: 'update-work-progress' },
    { view: 'leave-travel' },
    { view: 'meetings' },
    { view: 'employee-support' },
  ],
  // 24 Dec 2026: Finance Head. Travel Booking, Update Work Progress and the Finance hub are replaced by the items below.
  finance: [
    { view: 'finance' },
    { view: 'finance-po' },
    { view: 'finance-bills' },
    { view: 'finance-project-report' },
    { view: 'finance-project-cost' },
    { view: 'billing-status' },
    { view: 'leave-travel' },
  { view: 'my-meetings' },
  ],
  // The purchase order or bills dashboard is added per login (navFor finance).
  // 29 Dec 2026 (client deck p8, p10): the two finance team logins (Sachin, Shantha) moved here from Admin.
  // Only the finance page, Update Work Progress (the simple Admin form), Leave & Travel and Employee support
  // stay (Announcements is added for every internal role); no Dashboard, Projects, Billing, Certificates,
  // Teams, Branches, Transmittal, Project Area Variance or Meetings.
  finance_member: [
    { view: 'admin-work-update' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
  ],
  // 24 Dec 2026: QA/QC Specifications removed; My team (navFor qaqcLead) carries the Discrepancy log.
  qaqc_head: [
    { view: 'dashboard', label: 'Dashboard' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
  { view: 'my-meetings' },
  ],
  bim_head: [
    { view: 'bim-head', label: 'BIM Head' },
    { view: 'update-work-progress' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
  { view: 'my-meetings' },
  ],
  gbs_head: [
    { view: 'gbs-head', label: 'GBS Head' },
    { view: 'update-work-progress' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
  { view: 'my-meetings' },
  ],
  peer_review_head: [
    {view:'peer-dashboard',label:'Dashboard'},
    {view:'dt-peer-review'},
    {view:'leave-travel'}, {view:'employee-support'}, {view:'my-meetings'},
  ],
  qs_head: [
    { view: 'qs-head-dashboard' },
    { view: 'qs-revisions' },
    { view: 'update-work-progress' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
  { view: 'my-meetings' },
  ],
  // 07 Nov 2026: the receptionist books the tickets and hotels; every other dashboard
  // only views the travel log.
  receptionist: [
    { view: 'travel-booking' },
    { view: 'admin-work-update' },
    { view: 'leave-travel' },
    { view: 'employee-support' },
  ],
  client: [{ view: 'project-portal' }],
  architect: [{ view: 'project-portal' }],
};

// 04 Dec 2026: Escalation Management Module — one common "Escalation" entry for
// SPOCs (raise and track) and TL/PTL, ATD/TD, Associate Director, Executive and
// Founding Directors (acknowledge, act, forward, assign, resolve). Engineers /
// Drafters and every other role have no access.
export const ESCALATION_NAV_ROLES = ['coordinator', 'team_lead', 'assoc_technical_director', 'technical_director', 'associate_director', 'executive_director', 'founding_director'];
for (const role of ESCALATION_NAV_ROLES) NAV_BY_ROLE[role] = [...NAV_BY_ROLE[role], { view: 'escalations' }];

export function roleLabel(role) {
  return ROLES.find((r) => r.key === role)?.label ?? role;
}

export function homeView(role) {
  return ROLES.find((r) => r.key === role)?.home ?? 'dashboard';
}

// Travel Booking (02 Nov 2026): only HR, Founding Directors and Finance see
// the company travel log. Any other internal user sees the page only when
// they are the traveller on at least one saved booking, and then only their
// own bookings. 07 Nov 2026: only the Receptionist records (books, edits,
// reschedules, cancels) bookings; HR, Finance and Founding Directors view the log.
export const TRAVEL_MANAGER_ROLES = ['founding_director', 'hr', 'finance', 'receptionist'];
export const TRAVEL_WRITER_ROLES = ['receptionist'];

const DIRECTOR_LABELS = { 'qaqc-specs': 'QAQC', 'peer-review-head': 'DT-Peer Review' };

// Nav with resolved labels/paths for a role. `traveller` adds the personal
// Travel Booking entry for a non-manager who has saved bookings.
export function navFor(role, { spocView = false, traveller = false, dtPeerReview = false, dtPeerReviewer = false, peerDashboard = false, qsAllocation = false, designMgmtHead = false, qaqcLead = false, qsHead = false, qsMember = false, bimLead = false, areaSft = false, financeTeam = null, financeDash = null, gbsTd = false, gbsMember = false, gbsLead = false, foundingDirector = false } = {}) {
  // 24 Dec 2026: QS team leads work from the QS engineers' menu.
  let items = [...(NAV_BY_ROLE[role === 'team_lead' && qsMember && !qsHead ? 'qs' : role] ?? [])];
  // 30 Dec 2026 (client PDF p4, p5): the four founding directors have no Management dashboard and no Billing
  // (extra hours are in Work Progress, billing is in Billing Status).
  if (foundingDirector) items = items.filter((i) => !['management', 'billing'].includes(i.view));
  // p6, p8, p9: names for the founding and executive directors. The QS item is now the QS Head Dashboard.
  if (isSuperRole(role)) items = items.filter((i) => i.view !== 'qs-head').map((i) => (DIRECTOR_LABELS[i.view] ? { ...i, label: DIRECTOR_LABELS[i.view] } : i));
  // p2: the GBS login records its hours in Daily Work.
  if (role === 'gbs' && gbsMember) items = [...items.filter((i) => !['update-work-progress', 'work-tracking'].includes(i.view)), { view: 'escalations' }];
  // 15 Dec 2026: QA/QC TL, QS and BIM TL logins (per login, see utils/serviceLeads.js) get their
  // service dashboard first; the QA/QC TL and QS Head logins no longer list the Transmittal Log.
  if (qaqcLead || qsHead) items = items.filter((i) => i.view !== 'transmittal-log');
  if (qaqcLead && !items.some((i) => i.view === 'qaqc-tl')) items.unshift({ view: 'qaqc-tl', ...(role === 'qaqc_head' ? { label: 'My team' } : {}) });
  // 22 Dec 2026: the QS Head runs the QS Head Dashboard; QS engineers only have My QS Works.
  // Management (FD / WD / ED / DMH) reads the QS Head Dashboard.
  if (qsHead && !items.some((i) => i.view === 'qs-head-dashboard')) items.unshift({ view: 'qs-head-dashboard' });
  if (qsMember && !qsHead) items.unshift({ view: 'my-qs-works' });
  if (!qsHead && (isSuperRole(role) || designMgmtHead)) items.push({ view: 'qs-head-dashboard', ...(isSuperRole(role) ? { label: 'QS' } : {}) });
  if (qsHead && !items.some((i) => i.view === 'qs-revisions')) items.splice(1, 0, { view: 'qs-revisions' });
  if (areaSft) {
    // QA/QC has no work item to sit under, so it keeps its place after Projects.
    const at = items.findIndex((i) => (role === 'qaqc' ? i.label === 'Projects' : ['work-progress', 'transmittal', 'update-work-progress'].includes(i.view)));
    items.splice(at < 0 ? items.length : at + 1, 0, { view: 'area-sft' });
  }
  if (bimLead && !items.some((i) => i.view === 'bim-tl')) items.unshift({ view: 'bim-tl' });
  // 04 Dec 2026: Structural AD / TD / ATD / PTL / TL / Sr. TL and the QS department (per login).
  if (qsAllocation && !isSuperRole(role) && !items.some((i) => i.view === 'qs-allocation')) items.push({ view: 'qs-allocation', ...(qsHead ? { label: 'Allocated Projects' } : {}) });
  // 24 Dec 2026: the two finance team members and logins given the Finance dashboard.
  for (const [area, view] of [['bills', 'finance-bills'], ['po', 'finance-po']]) {
    if (financeTeam?.[area] && !isSuperRole(role) && !items.some((i) => i.view === view)) items.unshift({ view });
  }
  if (financeDash && !isSuperRole(role) && !items.some((i) => i.view === 'finance')) items.push({ view: 'finance' });
  // 21 Dec 2026: the Peer Review allotters have no separate Dashboard item; it repeated DT Peer Review.
  if (peerDashboard) items = items.filter((i) => !(i.view === 'my-work' && i.label === 'Dashboard'));
  // The DT Peer Review team logs its daily work from the left nav (27 Nov 2026).
  if (dtPeerReviewer && !items.some((i) => i.view === 'update-work-progress')) items.splice(Math.min(1, items.length), 0, { view: 'update-work-progress' });
  if (ROLE_KEYS.includes(role) && !['client', 'architect', 'superuser'].includes(role)) items.push({ view: 'announcements' });
  const travelVisible = (TRAVEL_MANAGER_ROLES.includes(role) && role !== 'finance') || (traveller && INTERNAL_ROLES.includes(role) && role !== 'superuser');
  if (travelVisible && !items.some(i => i.view === 'travel-booking')) items.push({ view: 'travel-booking' });
  // DT Peer Review log: Admin allotters, Srinivasa Rao and the allotted review team.
  if (dtPeerReview && !items.some(i => i.view === 'dt-peer-review')) items.push({ view: 'dt-peer-review' });
  // 29 Dec 2026: the SPOC item sits right after Projects, or first when the menu has no Projects item.
  if (spocView && !items.some((i) => i.view === 'spoc-view')) {
    const at = items.findIndex((i) => i.view === 'dashboard' && i.label === 'Projects');
    items.splice(at < 0 ? 0 : at + 1, 0, { view: 'spoc-view' });
  }
  // 29 Dec 2026: Green Building. The TD of GBS and the team members get their pages first; the existing items stay below.
  if (gbsTd) items.unshift(...GBS_TD_VIEWS.map((view) => ({ view })));
  else if (gbsMember) items.unshift(...GBS_MEMBER_VIEWS.filter((view) => gbsLead || view !== 'gbs-my-pending').map((view) => ({ view })));
  return items.map((item) => {
    const def = VIEWS[item.view];
    return {
      view: item.view,
      label: item.label ?? def.label,
      path: def.path,
    };
  });
}

// 29 Dec 2026: the menu of the SPOC view: 'Back to my dashboard' and the coordinator items. Leave & Travel,
// Employee support and Announcements stay in the person's own menu.
const SPOC_VIEW_LEFT_OUT = ['leave-travel', 'employee-support', 'announcements'];
// 30 Dec 2026 (client PDF p1): Technical Directors have Meetings and Escalation in their own menu only.
export function spocViewNav(actualRole) {
  const leftOut = [...SPOC_VIEW_LEFT_OUT, ...(actualRole === 'technical_director' ? ['meetings', 'escalations'] : [])];
  const items = navFor('coordinator').filter((item) => !leftOut.includes(item.view));
  return [{ view: 'spoc-exit', label: VIEWS['spoc-exit'].label, path: VIEWS['spoc-exit'].path }, ...items];
}

// Roles that may create/update user logins (FD/WD superusers always can).
export const USER_ADMIN_ROLES = ['hr', 'admin_billing', 'superuser'];

// All roles except external Client/Architect.
export const INTERNAL_ROLES = ROLE_KEYS.filter(
  (r) => r !== 'client' && r !== 'architect',
);

// Second-layer page guard (§2.7): nav membership + view flags + superuser.
export function canAccess(role, view, { designMgmtHead = false } = {}) {
  if (!VIEWS[view]) return false;
  if (view === 'tl-mapping' && designMgmtHead) return true;
  if (view === 'stage-timeline') return isSuperRole(role) || ['admin_billing','executive_director','finance','associate_director','technical_director','assoc_technical_director','design_mgmt_head','coordinator','team_lead','engineer_drafter','qs','qaqc','bim','gbs','peer_reviewer'].includes(role);
  if (view === 'escalations') return ESCALATION_NAV_ROLES.includes(role) || role === 'gbs';
  // Per-login (Structural / QS department); the API checks the employee record.
  if (view === 'qs-allocation') return INTERNAL_ROLES.includes(role) && role !== 'superuser';
  // 15 Dec 2026: per-login service dashboards; each API enforces its own flag.
  if (['qaqc-tl', 'qs-head-dashboard', 'my-qs-works', 'qs-revisions', 'area-sft', 'bim-tl', 'bim-engineer', 'finance-po', 'finance-bills'].includes(view)) return INTERNAL_ROLES.includes(role) && role !== 'superuser';
  // 29 Dec 2026: Green Building is per login; Admin and the directors have no access (the APIs check utils/gbsAccess.js).
  if (GBS_MODULE_VIEWS.includes(view)) return INTERNAL_ROLES.includes(role) && !isSuperRole(role) && !['superuser', 'admin_billing'].includes(role);
  if (view === 'travel-booking') return TRAVEL_MANAGER_ROLES.includes(role);
  if (view.startsWith('travel-booking-')) return TRAVEL_WRITER_ROLES.includes(role);
  // Retain the existing DMH workflow API while its menu moves under My Team.
  if (role === 'design_mgmt_head' && view === 'design-mgmt') return true;
  if (['peer_reviewer','peer_review_head'].includes(role) && ['work-tracking','project-detail','peer-dashboard'].includes(view)) return true;
  if (['announcements', 'announcement-detail'].includes(view)) return ROLE_KEYS.includes(role) && !['client', 'architect', 'superuser'].includes(role);
  if (VIEWS[view].financeOnly && role !== 'finance') return false;
  if (VIEWS[view].adminOnly && role !== 'admin_billing') return false;
  if (isSuperRole(role)) return true;
  // Admin can open the HR view (for user provisioning) even though it is
  // not in the Admin sidebar — §3.3 does not block Admin from HR.
  if (role === 'admin_billing' && ['hr','transmittal-log'].includes(view)) return true;
  const def = VIEWS[view];
  const flatNav = (NAV_BY_ROLE[role] ?? []).flatMap((i) =>
    i.children ? i.children : [i],
  );
  const inNav = flatNav.some((i) => i.view === view);
  const viaNav =
    def.via != null && flatNav.some((i) => i.view === def.via);
  if (!inNav && !viaNav) return false;
  if (def.adminOnly && role !== 'admin_billing') return false;
  if (def.externalOnly && role !== 'client' && role !== 'architect')
    return false;
  if (def.boardOnly && !BOARD_ROLES.includes(role)) return false;
  if (def.managementOnly && !MANAGEMENT_ROLES.includes(role)) return false;
  if (def.noFinance && role === 'finance') return false;
  return true;
}
