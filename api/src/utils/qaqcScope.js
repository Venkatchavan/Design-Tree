import { Employee } from '../models/Employee.js';
import { QaqcAllocation } from '../models/QaqcAllocation.js';
import { ServiceHandover } from '../models/ServiceHandover.js';
import { Team } from '../models/Team.js';
import { leadFlags } from './serviceLeads.js';

// 15 Dec 2026: QA/QC project scope.
//  - an engineer reads the projects the QA/QC Team Lead allocated to them
//    (QaqcAllocation, not cancelled);
//  - the QA/QC Team Lead (department QA/QC, "lead" designation) also reads the QA/QC
//    pool: QA/QC teams, services handed over to QA/QC, and every QA/QC allocation.
export const QAQC_DEPT = /^\s*qa\s*[/&-]?\s*qc\s*$/i;
export const QAQC_SERVICE = /qa\s*[/&-]?\s*qc/i;

const sid = (v) => String(v?._id ?? v ?? '');

export const isQaqcEmployee = (emp) => !!emp && QAQC_DEPT.test(emp.department ?? '');

// Projects of every live QA/QC allocation, QA/QC teams and QA/QC handovers.
export async function qaqcPoolIds() {
  const [allocs, teams, handovers] = await Promise.all([
    QaqcAllocation.find({ status: { $ne: 'Cancelled' } }).select('project').lean(),
    Team.find({ service: QAQC_SERVICE, active: { $ne: false } }).select('projects').lean(),
    ServiceHandover.find({ toServices: QAQC_SERVICE }).select('project').lean(),
  ]);
  return [...new Set([
    ...allocs.map((a) => sid(a.project)),
    ...teams.flatMap((t) => (t.projects ?? []).map(sid)),
    ...handovers.map((h) => sid(h.project)),
  ])].filter(Boolean);
}

// Contract used by projectScopeIds: async (user, empId) → string[] of project ids.
export async function qaqcScopeIds(user, empId) {
  if (!empId) return [];
  const mine = await QaqcAllocation.find({ status: { $ne: 'Cancelled' }, 'engineers.employee': empId }).select('project').lean();
  const ids = new Set(mine.map((a) => sid(a.project)));
  if (user?.role === 'team_lead') {
    const emp = await Employee.findById(empId).select('department designation').lean();
    if (emp && leadFlags({ role: user.role, employee: emp }).qaqcLead) for (const p of await qaqcPoolIds()) ids.add(p);
  }
  return [...ids];
}
