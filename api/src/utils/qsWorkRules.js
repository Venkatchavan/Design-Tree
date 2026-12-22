// 22 Dec 2026: QS works (QS Head Dashboard spec v1.0, Appendix A). The spec text says 45 works;
// its list and the client's own screens hold these 39.
// Keep web/src/lib/qsWorkRules.js and api/src/utils/qsWorkRules.js identical (a test compares them).
const STAGE_WORKS = [
  ['Project Start / Drawings', ['Receive Architectural & Structural Drawings', 'Drawing Arrangement & P-Line Setup', 'Checklist / Technical Queries / Comments Checking']],
  ['Costing & Coefficients', ['Budgetary Costing', 'Cost Comparison', 'Coefficients Preparation']],
  ['Quantity Take-Off & BOQ Preparation', ['Quantity Take-Off (Cubicost)', 'BOI – Specification Preparation', 'BOQ Preparation (All Structural Works)', 'BOQ Cross Checking', 'Revised BOQ (After Design Changes)']],
  ['Specialized BOQs', ['Geo Investigation BOQ', 'General Excavation BOQ', 'Pile Works BOQ', 'Shoring BOQ', 'Structural Steel Canopy BOQ', 'Structural Steel Works BOQ', 'Retrofitting Works BOQ', 'Marketing Office / Mock-up Flat / Site Office BOQ']],
  ['External Development Works BOQ', ['Compound Wall BOQ', 'Roads BOQ', 'Storm Water Drain BOQ', 'Entry / Exit Gates', 'Security Cabin', 'Electrical Trench BOQ', 'Flyover / Bridge BOQ', 'Barricading Works BOQ', 'Misc. Works (HSD Yard, Recharge Pit, Inspection Chambers, etc.)']],
  ['BBS Preparation – All RCC Elements (GFC)', ['Foundations – Footing / Raft', 'Columns', 'Shear / Core Walls', 'Non-Structural RC Walls', 'Slabs', 'Beams', 'Spandrels', 'Misc. RCC (Retaining Wall, Staircase, UG Sump, STP, OHT, etc.)']],
  ['Environmental & Compliance', ['MOEF Preparation', 'IGBC Calculation', 'Procurement Steel Preparation']],
];
export const QS_WORK_STAGES = STAGE_WORKS.map(([name], i) => ({ no: i + 1, name }));
export const QS_WORKS = STAGE_WORKS.flatMap(([stage, works], i) => works.map((name, j) => ({ no: `${i + 1}.${j + 1}`, stageNo: i + 1, stage, name })));

export const ITEM_STATUSES = ['Not started', 'In progress', 'Submitted', 'Revise', 'Resubmitted', 'Approved', 'N.A.'];
export const REQUEST_STATUSES = ['New – awaiting allotment', 'Not Started', 'In Progress', 'Revision Required', 'All Works Approved', 'Returned to Structural Design', 'Completed', 'On Hold'];
export const DELAY_REASONS = ['Awaiting drawings / design input', 'Design changes / revised drawings', 'Clarification pending from Structural Design', 'Higher-priority work assigned', 'Scope larger than estimated', 'Leave / absence', 'Software / data issue', 'Other'];
export const QUERY_TYPES = ['Missing drawings', 'Design clarification', 'Revised drawings', 'Quantity discrepancy', 'Project scope change'];
export const DOC_TYPES = ['Structural drawings', 'BOQ Excel', 'Quantity calculation sheet', 'Revision document', 'Review comments', 'Approved final BOQ'];
export const PRIORITIES = ['High', 'Medium', 'Low'];
export const STATUS_TONE = {
  'New – awaiting allotment': 'amber', 'Not Started': 'neutral', 'In Progress': 'teal', 'Revision Required': 'rust', 'All Works Approved': 'forest', 'Returned to Structural Design': 'blueprint', Completed: 'forest', 'On Hold': 'violet',
  'Not started': 'neutral', 'In progress': 'teal', Submitted: 'amber', Revise: 'rust', Resubmitted: 'amber', Approved: 'forest', 'N.A.': 'neutral',
};
// Statuses set by an action; the works never change them.
export const ACTION_STATUSES = ['On Hold', 'Returned to Structural Design', 'Completed'];
const CHECK = ['Submitted', 'Resubmitted'];

export const itemLabel = (i) => (i.status === 'Revise' ? `Revise R${i.revisionNo || 1}` : i.status);
export const applicable = (items) => items.filter((i) => i.status !== 'N.A.');
// The request status follows its works (spec section 3).
export function requestStatusFromItems(items) {
  const rows = applicable(items);
  if (!rows.length || rows.some((i) => !i.engineer && i.status === 'Not started')) {
    // Works still to allot keep a request "New" only until the first work is under way.
    if (!rows.some((i) => i.status !== 'Not started')) return rows.some((i) => i.engineer) ? 'Not Started' : 'New – awaiting allotment';
  }
  if (rows.some((i) => i.status === 'Revise')) return 'Revision Required';
  if (rows.every((i) => i.status === 'Approved')) return 'All Works Approved';
  if (rows.some((i) => i.status !== 'Not started')) return 'In Progress';
  return 'Not Started';
}
export function pendingWith(status, { hasUnallotted = false, awaitingInput = '' } = {}) {
  if (awaitingInput) return 'Structural Design TL';
  switch (status) {
    case 'New – awaiting allotment': return 'QS Head';
    case 'Not Started': return hasUnallotted ? 'QS Head / QS engineers' : 'QS engineers';
    case 'In Progress': return 'QS engineers / QS Head';
    case 'Revision Required': return 'QS engineer';
    case 'All Works Approved': return 'QS Head';
    case 'Returned to Structural Design': return 'Structural Design TL';
    case 'On Hold': return 'QS Head / Design team';
    default: return '—';
  }
}
const day = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : '');
export const isItemOpen = (i) => !['Approved', 'N.A.'].includes(i.status);
export const isItemOverdue = (i, today) => isItemOpen(i) && !!i.targetDate && day(i.targetDate) < today;
// An overdue work stays flagged until a delay with an expected date that has not passed is saved.
export const delayUnexplained = (i, today) => isItemOverdue(i, today) && !CHECK.includes(i.status) && !(i.delayExpected && day(i.delayExpected) >= today);
export const isRequestOverdue = (r, today) => !['All Works Approved', ...ACTION_STATUSES].includes(r.status) && !!r.requiredBy && day(r.requiredBy) < today;
