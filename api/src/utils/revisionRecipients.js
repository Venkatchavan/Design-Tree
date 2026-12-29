// 13 Nov 2026: automated revision notifications, service-wise and project-wise.
// 19 Dec 2026: S2 — also Admin, the project+service team and their nominating directors.
// 29 Dec 2026: client PDF p9 — a revision for service S on project P notifies only:
//   - the four founding directors (login emails in config/leadership.js),
//   - the one Admin login (admin@), not the other Admin logins,
//   - the directors the Design Management Head nominated for S on P
//     (principalTeamLeads[].nominatedBy), i.e. the concerned department heads,
//   - the project's own team for S (team lead and members, principalTeamLeads people).
// No other ED / Founding / Working Director or Admin login, and no reporting-chain walk.
import { Employee } from '../models/Employee.js';
import { User } from '../models/User.js';
import { Team } from '../models/Team.js';
import { Project } from '../models/Project.js';
import { expandServices } from '../config/services.js';
import { FOUNDING_DIRECTOR_EMAILS, REVISION_ADMIN_EMAIL } from '../config/leadership.js';

const id = (v) => String(v?._id ?? v ?? '');
const norm = (v) => String(v ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const fullName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ');

const ROLE_LABEL = {
  assoc_technical_director: 'ATD',
  technical_director: 'TD',
  associate_director: 'AD',
  executive_director: 'ED',
  founding_director: 'Founding Director',
  working_director: 'Working Director',
};

// services: individual service names (Structural, Electrical, …) or codes.
export async function revisionRecipients(projectId, services = []) {
  const wanted = expandServices(services);
  const [employees, users, teams, project] = await Promise.all([
    Employee.find({ status: { $ne: 'Exited' } }).select('firstName middleName lastName empId email designation department').lean(),
    User.find({ isActive: { $ne: false } }).select('name email role employee').lean(),
    Team.find({ projects: projectId, active: { $ne: false } }).select('service lead members').lean(),
    Project.findById(projectId).select('principalTeamLeads').lean(),
  ]);
  const empById = new Map(employees.map((e) => [id(e), e]));
  const userByEmp = new Map(users.filter((u) => u.employee).map((u) => [id(u.employee), u]));
  const alias = new Map();
  const add = (key, e) => { const k = norm(key); if (!k) return; alias.set(k, alias.has(k) && alias.get(k) !== id(e) ? null : id(e)); };
  for (const e of employees) for (const k of [e._id, e.empId, e.email, fullName(e), [e.firstName, e.lastName].filter(Boolean).join(' ')]) add(k, e);
  for (const u of users) if (u.employee && empById.has(id(u.employee))) for (const k of [u.name, u.email]) add(k, u.employee);
  const resolve = (key) => alias.get(norm(key)) ?? null;

  const out = new Map(); // employeeId (or user:<id>) -> { employee, user, label, services }
  const takeAs = (empId, service, label) => {
    const e = empById.get(empId);
    if (!e) return;
    const user = userByEmp.get(empId);
    const cur = out.get(empId);
    if (cur) { if (!cur.services.includes(service)) cur.services.push(service); return; }
    out.set(empId, { employee: e, user, label, services: [service] });
  };

  for (const service of wanted) {
    // The project's own team for the service: team leads and members.
    for (const st of teams.filter((t) => expandServices([t.service]).includes(service))) {
      if (st.lead) takeAs(id(st.lead), service, 'Team lead');
      for (const m of st.members ?? []) takeAs(id(m.employee), service, 'Team member');
    }
    // project.principalTeamLeads matching the service, labelled by the row's role.
    for (const ptl of project?.principalTeamLeads ?? []) {
      if (ptl.approvalStatus !== 'Proposed' && expandServices([ptl.service]).includes(service)) {
        takeAs(id(ptl.employee), service, /lead/i.test(String(ptl.role ?? '')) ? 'Team lead' : 'Team member');
      }
    }
  }

  // Admin (the one admin@ login) and the four founding directors: every project, every service.
  const everyService = (u, label) => {
    const key = u.employee ? id(u.employee) : `user:${id(u)}`;
    if (out.has(key)) return;
    out.set(key, { employee: u.employee ? empById.get(id(u.employee)) ?? null : null, user: u, label, services: ['All services'] });
  };
  const byEmail = new Map(users.map((u) => [norm(u.email), u]));
  const admin = byEmail.get(norm(REVISION_ADMIN_EMAIL));
  if (admin) everyService(admin, 'Admin');
  for (const email of FOUNDING_DIRECTOR_EMAILS) {
    const u = byEmail.get(norm(email));
    if (u) everyService(u, ROLE_LABEL[u.role] ?? 'Director');
  }

  // The concerned department heads: directors nominated by the Design Management Head for the service.
  for (const ptl of project?.principalTeamLeads ?? []) {
    if (ptl.approvalStatus === 'Proposed' || !ptl.nominatedBy) continue;
    if (!expandServices([ptl.service]).some((s) => wanted.includes(s))) continue;
    const nid = resolve(ptl.nominatedBy);
    if (!nid || out.has(nid)) continue;
    const user = userByEmp.get(nid);
    out.set(nid, { employee: empById.get(nid), user, label: ROLE_LABEL[user?.role] ?? 'Director', services: expandServices([ptl.service]).filter((s) => wanted.includes(s)) }); // the nominated service, not 'All services'
  }

  return [...out.values()];
}
