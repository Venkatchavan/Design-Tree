import { Employee } from '../models/Employee.js';
import { OPEN_STATUSES, Project } from '../models/Project.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { expandServices, isPeerReviewService } from '../config/services.js';
import { employeeOwnership } from './directorTeams.js';

const id = value => String(value?._id ?? value ?? '');
const HIERARCHY_ROLES = new Set(['team_lead', 'assoc_technical_director']);

// Projects an employee works on without being a member of a Team document:
//  1. projects of tasks assigned to them (TLs assign from their saved
//     reporting team, which is not always a project Team), and
//  2. Executive Director hierarchy: every project carrying the ED's service
//     (Electrical for Mitra) is reflected under all of that ED's Team Leads
//     (05 Nov 2026 client request; team members dropped 27 Nov 2026).
// Returns [{ project, service, via }] with project ids as strings.
export async function derivedProjectLinks(user) {
  const me = await User.findById(user.id).select('employee role').lean();
  if (!me?.employee) return [];
  const own = id(me.employee);
  const links = new Map();
  const tasks = await Task.find({ members: own }).select('project').lean();
  for (const t of tasks) links.set(id(t.project), { project: id(t.project), service: '', via: 'task' });

  // 27 Nov 2026: engineers and other team members see only the projects
  // assigned to them; the ED's service-wide list stays with leads.
  // 03 Dec 2026: engineers / drafters may also open and log work against the
  // projects allotted up their Team Lead's reporting hierarchy.
  if ((me.role ?? user.role) === 'engineer_drafter') {
    const { projectIds } = await ptlHierarchyProjects(own);
    for (const pid of projectIds) if (!links.has(pid)) links.set(pid, { project: pid, service: '', via: 'ptl-hierarchy' });
  }
  if (!HIERARCHY_ROLES.has(me.role ?? user.role)) return [...links.values()];
  const eds = await User.find({ role: 'executive_director' }).select('employee').lean();
  if (eds.length) {
    const [employees, users] = await Promise.all([
      Employee.find({ status: { $ne: 'Exited' } })
        .select('firstName middleName lastName empId email director reportingManager teamViewOf headOfDepartments department status').lean(),
      User.find({}).select('name email employee').lean(),
    ]);
    const byId = new Map(employees.map(e => [id(e), e]));
    const services = new Set();
    for (const ed of eds) {
      const edEmployee = byId.get(id(ed.employee));
      if (!edEmployee) continue;
      const { reporting } = employeeOwnership({ id: id(ed._id) }, employees, users);
      if (!reporting.has(own) || own === id(ed.employee)) continue;
      for (const s of expandServices([edEmployee.department])) services.add(s);
    }
    if (services.size) {
      const projects = await Project.find({ status: { $in: OPEN_STATUSES } }).select('services').lean();
      for (const p of projects) {
        const match = expandServices(p.services ?? []).find(s => services.has(s));
        if (match && !links.has(id(p))) links.set(id(p), { project: id(p), service: match, via: 'hierarchy' });
      }
    }
  }
  return [...links.values()];
}

// 03 Dec 2026 (Engineer / Drafter "Projects under my PTL"): projects allotted
// anywhere up the reporting hierarchy of the engineer's Team Lead(s) — the TL
// and the ATD / TD / AD / ED they report to. A project is "allotted under" a
// person in that chain when they are on its saved team (principalTeamLeads or
// an active Team as lead), nominated its allocation as Director, are its
// single-service Team Lead, or are the Technical Director on its service
// dashboard. Open projects only. Example: Shobhith (TL) reports to H N Prakash
// (TD), so every project allotted under Prakash shows for Shobhith's team.
const HIERARCHY_TTL_MS = 60_000;
const hierarchyCache = new Map();

export async function ptlHierarchyProjects(employeeId) {
  const own = id(employeeId);
  if (!own) return { projectIds: [], chain: [] };
  const hit = hierarchyCache.get(own);
  if (hit && hit.at > Date.now() - HIERARCHY_TTL_MS) return hit.value;
  const { Team } = await import('../models/Team.js');
  const { ServiceDashboard } = await import('../models/ServiceDashboard.js');
  const [employees, users, myTeams] = await Promise.all([
    Employee.find({ status: { $ne: 'Exited' } })
      .select('firstName middleName lastName empId email director reportingManager teamViewOf headOfDepartments department designation status').lean(),
    User.find({}).select('name email employee role').lean(),
    Team.find({ active: { $ne: false }, 'members.employee': own, lead: { $ne: null } }).select('lead').lean(),
  ]);
  const byId = new Map(employees.map((e) => [id(e), e]));
  const { resolve } = employeeOwnership({ id: '' }, employees, users);
  // Start at the engineer's leads (team leads + saved reporting manager), then walk up.
  const start = [...myTeams.map((t) => id(t.lead)), resolve(byId.get(own)?.reportingManager), resolve(byId.get(own)?.director)]
    .filter((e) => e && e !== own && byId.has(e));
  // Only the TL and the ATD / TD / AD / ED above them count; anyone else on the
  // way up (e.g. a Founding Director) is walked through but not included.
  const roleOf = new Map(users.filter((u) => u.employee).map((u) => [id(u.employee), u.role]));
  const CHAIN_ROLES = new Set(['team_lead', 'assoc_technical_director', 'technical_director', 'associate_director', 'executive_director']);
  const direct = new Set(start);
  const chain = [];
  const seen = new Set([own]);
  const queue = [...start];
  while (queue.length && seen.size < 40) {
    const e = queue.shift();
    if (!e || seen.has(e) || !byId.has(e)) continue;
    seen.add(e);
    if (direct.has(e) || CHAIN_ROLES.has(roleOf.get(e))) chain.push(e);
    const emp = byId.get(e);
    for (const up of [resolve(emp.reportingManager), resolve(emp.director)]) if (up && !seen.has(up)) queue.push(up);
  }
  let projectIds = [];
  if (chain.length) {
    const chainSet = new Set(chain);
    const [projects, teams, dashboards] = await Promise.all([
      Project.find({ status: { $in: OPEN_STATUSES } }).select('principalTeamLeads.employee principalTeamLeads.nominatedBy principalTeamLeads.approvalStatus principalTeamLeads.service activation.teamLead activation.teamLeads activation.service').lean(),
      Team.find({ active: { $ne: false }, lead: { $in: chain } }).select('projects').lean(),
      ServiceDashboard.find({ technicalDirector: { $exists: true, $ne: '' } }).select('project technicalDirector').lean(),
    ]);
    const open = new Set(projects.map((p) => id(p)));
    const out = new Set();
    for (const p of projects) {
      // 07 Dec 2026: Peer Review assignments live under DT Peer Review, not here.
      if ([p.activation?.teamLead, ...(p.activation?.teamLeads ?? [])].some((t) => chainSet.has(id(t))) && !isPeerReviewService(p.activation?.service)) out.add(id(p));
      for (const r of p.principalTeamLeads ?? []) {
        if (r.approvalStatus === 'Proposed' || isPeerReviewService(r.service)) continue;
        if (chainSet.has(id(r.employee)) || (r.nominatedBy && chainSet.has(resolve(r.nominatedBy)))) out.add(id(p));
      }
    }
    for (const t of teams) for (const p of t.projects ?? []) if (open.has(id(p))) out.add(id(p));
    for (const d of dashboards) if (open.has(id(d.project)) && chainSet.has(resolve(d.technicalDirector))) out.add(id(d.project));
    projectIds = [...out];
  }
  const value = {
    projectIds,
    chain: chain.map((e) => {
      const emp = byId.get(e);
      return { _id: e, name: [emp.firstName, emp.lastName].filter(Boolean).join(' ') || emp.empId, designation: emp.designation ?? '' };
    }),
  };
  hierarchyCache.set(own, { at: Date.now(), value });
  if (hierarchyCache.size > 2000) hierarchyCache.delete(hierarchyCache.keys().next().value);
  return value;
}
