import { User } from '../models/User.js';

// SPOC, team leads and engineers/drafters only see data for projects they are
// allocated to. Every other role keeps company-wide access.
export const PROJECT_SCOPED_ROLES = ['coordinator', 'team_lead', 'engineer_drafter', 'qs', 'qaqc', 'bim', 'gbs', 'peer_reviewer'];

// null → unrestricted. Array → the only project ids this user may see.
export async function projectScopeIds(user) {
  if (!user || !PROJECT_SCOPED_ROLES.includes(user.role)) return null;
  const me = await User.findById(user.id).select('employee').lean();
  if (!me?.employee) return [];
  const empId = me.employee;
  if (user.role === 'coordinator') {
    const own = await coordinatorProjectIds(empId);
    // 15 Dec 2026: a SPOC whose employee record names another SPOC in teamViewOf
    // (Krishna M → Shruthi N) also reads that SPOC's projects.
    const seen = await teamViewSpocId(empId);
    return seen ? [...new Set([...own, ...(await coordinatorProjectIds(seen))])] : own;
  }
  const { Team } = await import('../models/Team.js');
  const teams = await Team.find({ $or: [{ lead: empId }, { 'members.employee': empId }] })
    .select('projects')
    .lean();
  // Projects reached through assigned tasks or the Executive Director hierarchy
  // are readable too; otherwise assigned work answers "Not found".
  const { derivedProjectLinks } = await import('./derivedProjects.js');
  const derived = await derivedProjectLinks(user);
  // 04 Dec 2026: projects Structural allocated to QS are readable by the QS Head
  // and the QS team picked on the allocation.
  const { QsAllocation } = await import('../models/QsAllocation.js');
  const qs = await QsAllocation.find({ status: { $ne: 'Cancelled' }, $or: [{ qsHead: empId }, { qsTeam: empId }] }).select('project').lean();
  // 15 Dec 2026: QA/QC and BIM allocations / teams (each module owns its stub).
  const { qaqcScopeIds } = await import('./qaqcScope.js');
  const { bimScopeIds } = await import('./bimScope.js');
  const [qaqc, bim] = await Promise.all([qaqcScopeIds(user, empId), bimScopeIds(user, empId)]);
  return [...new Set([...teams.flatMap((t) => (t.projects ?? []).map(String)), ...derived.map((d) => d.project), ...qs.map((a) => String(a.project)), ...(qaqc ?? []).map(String), ...(bim ?? []).map(String)])];
}

// Projects a SPOC owns: approved / proposed allocations plus projects whose activation names them.
async function coordinatorProjectIds(empId) {
  const { SpocAllocation } = await import('../models/SpocAllocation.js');
  const rows = await SpocAllocation.find({ coordinator: empId, active: { $ne: false }, status: { $in: ['Approved', 'Proposed'] } }).select('project').lean();
  const { Project } = await import('../models/Project.js');
  const projects = await Project.find({ $or: [{ _id: { $in: rows.map(r=>r.project) } }, { 'activation.spoc': empId }] }).select('activation.spoc').lean();
  return projects.filter(p=>!p.activation?.spoc || String(p.activation.spoc)===String(empId)).map(p=>String(p._id));
}

// The coordinator employee named by this employee's teamViewOf (empId, email or
// full name; exactly one match, and that employee has a coordinator login).
async function teamViewSpocId(empId) {
  const { Employee } = await import('../models/Employee.js');
  const self = await Employee.findById(empId).select('teamViewOf').lean();
  const key = String(self?.teamViewOf ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!key) return null;
  const name = (e) => [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ').normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
  const people = await Employee.find({ status: { $ne: 'Exited' } }).select('empId email firstName middleName lastName').lean();
  const matches = people.filter((e) => String(e._id) !== String(empId)
    && [e.empId, e.email, name(e), [e.firstName, e.lastName].filter(Boolean).join(' ').toLowerCase()].some((v) => String(v ?? '').toLowerCase() === key));
  if (matches.length !== 1) return null;
  const login = await User.exists({ employee: matches[0]._id, role: 'coordinator' });
  return login ? String(matches[0]._id) : null;
}

// Narrow a Mongo filter on a project-reference field to the allowed ids.
export function narrowByProject(filter, field, ids) {
  if (!ids) return filter;
  const current = filter[field];
  if (typeof current === 'string' && current) {
    if (!ids.includes(current)) filter[field] = { $in: [] };
    return filter;
  }
  filter[field] = { $in: ids };
  return filter;
}

export function projectIdOf(doc) {
  return String(doc?.project?._id ?? doc?.project ?? '');
}

export async function canReadProject(user, project) {
  const ids = await projectScopeIds(user);
  return ids === null || ids.includes(String(project?._id ?? project));
}
