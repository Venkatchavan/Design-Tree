import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { Employee } from '../models/Employee.js';
import { Team } from '../models/Team.js';
import { SpocAllocation } from '../models/SpocAllocation.js';
import { STAGE_FINAL_APPROVER_EMAILS } from '../config/stageApproval.js';
import { serviceKey } from './stageTimeline.js';
import { FOUNDING_DIRECTORS } from '../config/leadership.js';

// 09 Dec 2026: the Project Directory is built automatically from the project's
// own data — leadership, the project SPOC, the Team Leads mapped per service,
// the service Teams, the working members the SPOC adds, and the external contacts.
const FIELDS = 'empId firstName lastName designation department email mobile phone status branch';
const id = value => String(value?._id ?? value ?? '');
const fullName = e => [e?.firstName, e?.lastName].filter(Boolean).join(' ') || e?.empId || '';
const phoneOf = e => e?.mobile || e?.phone || '';
function person(role, employee, fallback = {}) {
  return {
    role,
    name: employee ? fullName(employee) : fallback.name || '',
    designation: employee?.designation || fallback.designation || '',
    email: employee?.email || fallback.email || '',
    phone: employee ? phoneOf(employee) : fallback.phone || '',
    branch: employee?.branch || fallback.branch || '',
  };
}

async function loginPerson(label, user) {
  if (!user) return { role: label, name: '', designation: '', email: '', phone: '' };
  const employee = user.employee?.firstName ? user.employee : user.employee ? await Employee.findById(user.employee).select(FIELDS).lean() : null;
  return person(label, employee, { name: user.name, email: user.email });
}

export async function buildDirectory(projectId) {
  const project = await Project.findById(projectId).lean();
  if (!project) return null;
  const [leaders, designMgmt, allocations, teams] = await Promise.all([
    User.find({ role: { $in: ['founding_director', 'working_director'] }, isActive: { $ne: false } }).select('name email role employee').populate('employee', FIELDS).sort({ createdAt: 1 }).lean(),
    User.find({ $or: [{ email: { $in: STAGE_FINAL_APPROVER_EMAILS } }, { role: 'design_mgmt_head' }], isActive: { $ne: false } }).select('name email role employee').populate('employee', FIELDS).lean(),
    SpocAllocation.find({ project: project._id, status: 'Approved', active: { $ne: false } }).select('coordinator').lean(),
    Team.find({ projects: project._id, active: { $ne: false } }).select('service lead members').lean(),
  ]);
  const spocId = id(project.activation?.spoc) || id(allocations[0]?.coordinator);
  const approvedLeads = (project.principalTeamLeads ?? []).filter(t => t.approvalStatus !== 'Proposed' && (t.employee || t.name));
  // One lookup for every employee referenced below.
  const wanted = new Set([spocId, ...approvedLeads.map(t => id(t.employee)), ...teams.flatMap(t => [id(t.lead), ...(t.members ?? []).map(m => id(m.employee))]), ...(project.directoryMembers ?? []).map(m => id(m.employee))].filter(Boolean));
  const employees = await Employee.find({ $or: [{ _id: { $in: [...wanted] } }, { status: { $ne: 'Exited' } }] }).select(FIELDS).lean();
  const byId = new Map(employees.map(e => [id(e), e]));
  const byName = new Map(employees.map(e => [fullName(e).toLowerCase(), e]));
  const lookup = ref => byId.get(id(ref)) ?? null;

  const common = [
    await loginPerson('Managing Director', leaders.find(u => u.role === 'founding_director')),
    await loginPerson('Jt. Managing Director', leaders.find(u => u.role === 'working_director')),
    // 19 Dec 2026: the two Directors are listed after the Jt. Managing Director (static rows, no lookup).
    person('Director', null, { name: FOUNDING_DIRECTORS.pruthviraj.name, designation: 'Director', email: FOUNDING_DIRECTORS.pruthviraj.email, branch: 'DT-Karnataka' }),
    person('Director', null, { name: FOUNDING_DIRECTORS.manjunath.name, designation: 'Director', email: FOUNDING_DIRECTORS.manjunath.email, branch: 'DT-Karnataka' }),
    await loginPerson('Design Management Head', designMgmt.find(u => STAGE_FINAL_APPROVER_EMAILS.includes(u.email)) ?? designMgmt[0]),
    person('Project SPOC', lookup(spocId)),
  ];

  const groups = new Map();
  const group = service => {
    const key = serviceKey(service);
    if (!groups.has(key)) groups.set(key, { service, rows: [], people: new Map() });
    return groups.get(key);
  };
  const add = (g, role, employee, fallback, source, extra = {}) => {
    const row = { ...person(role, employee, fallback), source, ...extra };
    if (!row.name) return;
    // 2 Jan 2027: one row per person and service. The same person can be the nominating Director, the mapped
    // Team Lead, on the service team and a working member added by the SPOC; they were listed once for each.
    const key = employee ? id(employee) : row.name.toLowerCase();
    const listed = g.people.get(key);
    if (!listed) {
      g.people.set(key, row);
      g.rows.push(row);
      return;
    }
    if (role === 'Team lead') listed.role = role;
    // Keeps the SPOC's Delete button for the working members they added.
    if (source === 'spoc') Object.assign(listed, { source, ...extra });
  };
  // 21 Dec 2026: people added from the directory are on the service team too; list them once.
  const viaDirectory = new Set((project.directoryMembers ?? []).map(m => `${serviceKey(m.service)}|${id(m.employee)}`));
  // Director (nominated by) and Team Lead rows come from the approved TL mapping.
  for (const t of approvedLeads) {
    const g = group(t.service || 'Other');
    if (t.nominatedBy) add(g, 'Director', byName.get(String(t.nominatedBy).toLowerCase()) ?? null, { name: t.nominatedBy }, 'mapping');
  }
  for (const t of approvedLeads) {
    if (!/lead/i.test(String(t.role ?? '')) && viaDirectory.has(`${serviceKey(t.service)}|${id(t.employee)}`)) continue;
    const g = group(t.service || 'Other');
    // Team members are saved in the same list as the Team Leads, without a lead role.
    add(g, /lead/i.test(String(t.role ?? '')) ? 'Team lead' : 'Team member', lookup(t.employee) ?? byName.get(String(t.name ?? '').toLowerCase()) ?? null, { name: t.name }, 'mapping');
  }
  for (const team of teams) {
    const g = group(team.service);
    add(g, 'Team lead', lookup(team.lead), {}, 'team');
    for (const m of team.members ?? []) if (!viaDirectory.has(`${serviceKey(team.service)}|${id(m.employee)}`)) add(g, 'Team member', lookup(m.employee), {}, 'team');
  }
  for (const m of project.directoryMembers ?? []) {
    add(group(m.service), 'Working member', lookup(m.employee), { name: m.name, designation: m.designation }, 'spoc', { employee: id(m.employee), service: m.service });
  }
  const services = [...groups.values()].map(({ service, rows }) => ({ service, rows }));

  const contacts = project.contacts ?? {};
  const external = [['Client', contacts.client], ['Architect', contacts.architect], ['PMC', contacts.pmc], ['Peer review', contacts.peerReview]]
    .filter(([, c]) => c && (c.name || c.company || c.email || c.phone))
    .map(([role, c]) => ({ role, name: [c.salutation, c.name].filter(Boolean).join(' '), designation: c.designation || '', company: c.company || '', email: c.email || '', phone: c.phone || '' }));

  const loc = project.location ?? {};
  return {
    project: {
      _id: project._id,
      name: project.name,
      currentName: project.currentName || '',
      commonEmail: project.commonEmail || '',
      code: project.code,
      jobNumber: project.jobNumber || '',
      clientName: project.clientName || contacts.client?.company || '',
      location: [loc.label, loc.address1, loc.address2, loc.city, loc.state].filter(Boolean).join(', '),
    },
    common,
    services,
    external,
  };
}
