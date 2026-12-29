// 29 Dec 2026: Green Building module. The master lists below seed GbsMaster on the first read;
// after that the saved document wins, so stages, tasks, services and activities can be changed without a release.
// usualRole: admin | td | lead | pm | sm. kind: normal | milestone (done by the final rating) | auto (done by the system).
// Task keys are unique across all stages.
const t = (key, title, usualRole, kind = 'normal', auto = '') => ({ key, title, usualRole, kind, ...(auto ? { auto } : {}) });

export const GBS_STAGES = [
  { no: 1, name: 'Intake & role setup', systemStatus: 'ONBOARDING', tasks: [
    t('log', 'Log the project in DT-MIS', 'admin', 'auto', 'created'),
    t('lead', 'Choose the Project Lead', 'td', 'auto', 'lead'),
  ] },
  { no: 2, name: 'Feasibility', systemStatus: 'FEASIBILITY_IN_PROGRESS', tasks: [
    t('feas-lead', 'Lead coordination and discussions, and prepare the feasibility report', 'lead'),
    t('feas-site', 'Site, water, waste and materials feasibility', 'pm'),
    t('feas-energy', 'Energy, LCA, daylight and IEQ feasibility', 'sm'),
  ] },
  { no: 3, name: 'Design interventions', systemStatus: 'DESIGN_INTEGRATION', tasks: [
    t('design-lead', 'Lead coordination and discussions', 'lead'),
    t('design-water', 'Water savings, RWH sizing, landscape and material recommendations and calculations', 'pm'),
    t('design-energy', 'Energy baseline and envelope specs, preliminary LCA, daylight and IEQ recommendations', 'sm'),
  ] },
  { no: 4, name: 'Tender inputs & review', systemStatus: 'TENDER_REVIEW', tasks: [
    t('tender-reqs', 'Provide green building requirements, specifications and addendums to the design team for the tender documents', 'lead'),
  ] },
  { no: 5, name: 'Precertification', systemStatus: 'PRECERT_SUBMITTED', tasks: [
    t('pre-docs', 'Collate and finalize submission documentation', 'lead'),
    t('pre-sim', 'Simulation reports: energy, daylight, LCA and IEQ', 'sm'),
    t('pre-credits', 'Credit templates, site plans, narratives and signed owner declarations', 'pm'),
  ] },
  { no: 6, name: 'Review clarifications', systemStatus: 'PRECERT COMPLETED', tasks: [
    t('rev-energy', 'Energy, daylight and LCA audit queries', 'sm'),
    t('rev-site', 'Site, water and materials audit queries', 'pm'),
  ] },
  // Site reports are logged in this stage; the next report due date is the stage target date.
  { no: 7, name: 'Project monitoring', systemStatus: 'PROJECT_MONITORING', reports: true, tasks: [
    t('mon-audits', 'Periodic site audits, supported by the site coordinator and team', 'lead'),
    t('mon-reports', 'Recurring monthly or quarterly reports', 'lead'),
  ] },
  { no: 8, name: 'Final certification', systemStatus: 'FINAL_SUBMITTED', tasks: [
    t('final-docs', 'Collate and finalize submission documentation', 'lead'),
    t('final-energy', 'Energy model, IEQ, daylight and LCA updates', 'sm'),
    t('final-asbuilt', 'As-built drawings, purchase invoices, reports and documentation', 'pm'),
    t('final-rating', 'Milestone: final rating and plaque', 'td', 'milestone'),
  ] },
  // The system status of the last stage reads CLOSEOUT PENDING until the project is closed (utils/gbsRules.js).
  { no: 9, name: 'Project closure', systemStatus: 'COMPLETED', tasks: [
    t('close-fin', 'Financial closeout', 'td'),
    t('close-tech', 'Technical closeout', 'td'),
  ] },
];

export const GBS_SERVICES = ['Site', 'Water', 'Waste', 'Materials', 'Landscape', 'Energy', 'Daylight', 'LCA', 'IEQ', 'Overall coordination'];
export const GBS_ACTIVITIES = ['Documents', 'Calculations', 'Simulation', 'Drawing / BOQ review', 'Coordination / meeting', 'Site audit', 'Audit query reply', 'Revision'];
