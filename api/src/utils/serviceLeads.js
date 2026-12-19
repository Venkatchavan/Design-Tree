import { QAQC_APPROVER_EMAILS } from '../config/qaqc.js';
import { qsAllocationAccess } from '../controllers/qsAllocation.controller.js';
import { Team } from '../models/Team.js';
import { User } from '../models/User.js';

// 15 Dec 2026: per-login service-lead flags (no new role keys). The left nav,
// the home view and the QA/QC, QS and BIM APIs all read the same flags.
//  - qaqcLead:  department QA/QC and a "lead" designation (e.g. Principal Team Lead - QA/QC)
//  - qsHead / qsMember: as qsAllocationAccess() works them out today
//  - bimLead:   role bim_head, lead of a BIM team, or BIM department with a "lead" designation
//  - bimMember: role bim, or BIM department
const LEAD = /\blead\b/i;
const isQaqcDept = (emp) => /^\s*qa\s*[/&-]?\s*qc\s*$/i.test(emp?.department ?? '');
const isBimDept = (emp) => /^\s*bim\s*$/i.test(emp?.department ?? '');

// Pure part, so it can be unit-tested without Mongo.
export function leadFlags({ role, employee: emp, bimTeamLead = false, email } = {}) {
  // 19 Dec 2026: QA/QC approvers on the allow-list also count as QA/QC leads.
  return {
    qaqcLead: (!!emp && isQaqcDept(emp) && LEAD.test(emp.designation ?? '')) || QAQC_APPROVER_EMAILS.includes(String(email ?? '').trim().toLowerCase()),
    bimLead: role === 'bim_head' || bimTeamLead || (!!emp && isBimDept(emp) && LEAD.test(emp.designation ?? '')),
    bimMember: role === 'bim' || (!!emp && isBimDept(emp)),
  };
}

// → { qaqcLead, qsHead, qsMember, bimLead, bimMember }
export async function serviceLeads(user) {
  const none = { qaqcLead: false, qsHead: false, qsMember: false, bimLead: false, bimMember: false };
  if (!user?.id) return none;
  const [me, qs] = await Promise.all([
    User.findById(user.id).select('role email employee').populate('employee', 'department designation status').lean(),
    qsAllocationAccess(user),
  ]);
  const emp = me?.employee ?? null;
  const bimTeamLead = emp?._id
    ? !!(await Team.exists({ lead: emp._id, service: /^\s*BIM\s*$/i, active: { $ne: false } }))
    : false;
  return { ...leadFlags({ role: user.role, employee: emp, bimTeamLead, email: me?.email ?? user.email }), qsHead: !!qs.qsHead, qsMember: !!qs.qsMember };
}
