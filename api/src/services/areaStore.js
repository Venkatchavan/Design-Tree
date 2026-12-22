// 22 Dec 2026: Project Area & SFT data loading, audit trail, numbering and notifications.
import { qsHeadEmployees } from '../controllers/qsAllocation.controller.js';
import { AreaAudit } from '../models/area/AreaAudit.js';
import { AreaConfig } from '../models/area/AreaConfig.js';
import { AreaEntry } from '../models/area/AreaEntry.js';
import { AreaSubmission } from '../models/area/AreaSubmission.js';
import { AreaVariation } from '../models/area/AreaVariation.js';
import { Counter } from '../models/Counter.js';
import { Employee } from '../models/Employee.js';
import { notify, userIdsForEmployees } from '../models/Notification.js';
import { Project } from '../models/Project.js';
import { QaqcAllocation } from '../models/QaqcAllocation.js';
import { QsAllocation } from '../models/QsAllocation.js';
import { Team } from '../models/Team.js';
import { User } from '../models/User.js';
import { expandServices } from '../config/services.js';
import { DESIGN_SERVICES } from '../utils/areaRules.js';
import { QAQC_SERVICE } from '../utils/qaqcScope.js';
import { qaqcHeadUserIds, qaqcLeadUserIds } from './qaqcAlerts.js';

// ObjectIds become id strings and Dates ISO strings: the shared rules compare strings.
export const plain = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));
const sid = (v) => String(v?._id ?? v ?? '');

export const shapeRecord = (doc) => {
  const { __v, ...rest } = plain(doc);
  return rest;
};

export const CONFIG_DEFAULTS = {
  towers: [], basements: 0, podiums: 0, stilts: 0, clubhouses: 0, clubFloors: 1, parkingLevels: 0, units: 0, ancillary: [],
  stageReached: 'CD', qaqcLead: null, services: [], deadlines: { CD: {}, TD: {}, GFC: {} }, constructionDueDay: 7,
  mandatory: { drawingNo: true, drawingRev: true, measRef: true },
};
// Only the writable keys, so the page can send a config back unchanged.
export function shapeConfig(doc) {
  const d = plain(doc) ?? {};
  const out = Object.fromEntries(Object.entries(CONFIG_DEFAULTS).map(([k, fallback]) => [k, d[k] ?? fallback]));
  out.towers = out.towers.map((t) => ({ name: t.name, floors: t.floors, refuge: t.refuge ?? [], service: t.service ?? [] }));
  out.deadlines = { CD: {}, TD: {}, GFC: {}, ...out.deadlines };
  return out;
}

// Everything the rules need for one project. The server always sees every department.
export async function loadRulesState(project) {
  const [config, entries, submissions, variations] = await Promise.all([
    AreaConfig.findOne({ project }).lean(),
    AreaEntry.find({ project }).sort({ _id: 1 }).lean(),
    AreaSubmission.find({ project }).lean(),
    AreaVariation.find({ project }).sort({ _id: 1 }).lean(),
  ]);
  return {
    configs: config ? { [String(project)]: shapeConfig(config) } : {},
    entries: entries.map(shapeRecord), submissions: submissions.map(shapeRecord), variations: variations.map(shapeRecord),
  };
}

export async function nextSeq(name, prefix) {
  const doc = await Counter.findOneAndUpdate({ name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return `${prefix}-${String(doc.seq).padStart(4, '0')}`;
}

export const show = (v) => {
  if (v == null || v === '') return '—';
  if (typeof v === 'number') return v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
};
export const diff = (before, after, fields) => fields
  .map(([key, field]) => ({ field, from: show(before?.[key]), to: show(after?.[key]) }))
  .filter((c) => c.from !== c.to);

export async function audit(ctx, { project, service = null, stage = null, action, ref = '', changes = [], reason = '' }) {
  await AreaAudit.create({
    by: ctx.userId, byName: ctx.access.name, role: ctx.access.label,
    project, service, stage, action, ref, changes, reason,
  });
}

/* ---------------------------- notifications ---------------------------- */

export async function adminUserIds() {
  const rows = await User.find({ role: 'admin_billing', isActive: { $ne: false } }).select('_id').lean();
  return rows.map((u) => String(u._id));
}

// Who reviews a department's records (spec 6.1): Admin, plus the department's head.
export async function approverUserIds(service) {
  const ids = await adminUserIds();
  if (service === 'QS') {
    const [heads, byRole] = await Promise.all([qsHeadEmployees(), User.find({ role: 'qs_head', isActive: { $ne: false } }).select('_id').lean()]);
    ids.push(...byRole.map((u) => String(u._id)), ...(await userIdsForEmployees(heads.map((e) => e._id))));
  }
  if (service === 'QA/QC') ids.push(...(await qaqcHeadUserIds()), ...(await qaqcLeadUserIds()));
  return ids;
}

// The service leads of a design department on one project: [{ employee, name }].
export async function departmentLeads(project, department) {
  const [teams, doc] = await Promise.all([
    Team.find({ projects: project, active: { $ne: false } }).select('service lead').populate('lead', 'firstName lastName empId').lean(),
    Project.findById(project).select('principalTeamLeads').lean(),
  ]);
  const map = new Map();
  for (const t of teams) {
    if (t.lead && expandServices([t.service]).includes(department)) map.set(sid(t.lead), [t.lead.firstName, t.lead.lastName].filter(Boolean).join(' ') || t.lead.empId);
  }
  for (const t of doc?.principalTeamLeads ?? []) {
    if (t.employee && t.approvalStatus !== 'Proposed' && expandServices([t.service]).includes(department) && !map.has(sid(t.employee))) map.set(sid(t.employee), t.name ?? '');
  }
  return [...map].map(([employee, name]) => ({ employee, name }));
}

// Lead names per project and service, for the page: { [projectId]: { [service]: 'A, B' } }.
export async function leadNames(projectIds, configs) {
  const out = Object.fromEntries(projectIds.map((p) => [sid(p), {}]));
  const add = (project, service, name) => {
    const row = out[sid(project)];
    if (row && name && !(row[service] ?? '').split(', ').includes(name)) row[service] = row[service] ? `${row[service]}, ${name}` : name;
  };
  const fullName = (e) => [e?.firstName, e?.lastName].filter(Boolean).join(' ') || e?.empId || '';
  const [teams, projects, heads, qaqc] = await Promise.all([
    Team.find({ projects: { $in: projectIds }, active: { $ne: false } }).select('service lead projects').populate('lead', 'firstName lastName empId').lean(),
    Project.find({ _id: { $in: projectIds } }).select('principalTeamLeads').lean(),
    qsHeadEmployees(),
    Employee.find({ _id: { $in: configs.map((c) => c.qaqcLead).filter(Boolean) } }).select('firstName lastName empId').lean(),
  ]);
  for (const t of teams) for (const s of expandServices([t.service]).filter((x) => DESIGN_SERVICES.includes(x))) for (const p of t.projects ?? []) add(p, s, fullName(t.lead));
  for (const p of projects) for (const t of p.principalTeamLeads ?? []) {
    if (t.approvalStatus !== 'Proposed') for (const s of expandServices([t.service]).filter((x) => DESIGN_SERVICES.includes(x))) add(p._id, s, t.name);
  }
  for (const c of configs) {
    for (const h of heads) add(c.project, 'QS', fullName(h));
    add(c.project, 'QA/QC', fullName(qaqc.find((e) => sid(e) === sid(c.qaqcLead))));
  }
  return out;
}

// Lead and members of the QS or QA/QC teams that hold the project.
async function serviceTeamEmployees(project, pattern) {
  const teams = await Team.find({ projects: project, service: pattern, active: { $ne: false } }).select('lead members').lean();
  return teams.flatMap((t) => [t.lead, ...(t.members ?? []).map((m) => m.employee)]);
}

// The PTL, QS or QA/QC team on a project.
export async function teamUserIds({ project, role, department, config }) {
  if (role === 'PTL') return userIdsForEmployees((await departmentLeads(project, department)).map((l) => l.employee));
  if (role === 'QS') {
    const [rows, heads, members] = await Promise.all([
      QsAllocation.find({ project, status: { $ne: 'Cancelled' } }).select('qsHead qsTeamLead qsTeam').lean(),
      qsHeadEmployees(),
      serviceTeamEmployees(project, /^[ ]*qs([^a-z]|$)/i),
    ]);
    return userIdsForEmployees([...heads.map((e) => e._id), ...members, ...rows.flatMap((r) => [r.qsHead, r.qsTeamLead, ...(r.qsTeam ?? [])])]);
  }
  const [rows, members] = await Promise.all([
    QaqcAllocation.find({ project, status: { $ne: 'Cancelled' } }).select('engineers').lean(),
    serviceTeamEmployees(project, QAQC_SERVICE),
  ]);
  return userIdsForEmployees([config?.qaqcLead, ...members, ...rows.flatMap((r) => (r.engineers ?? []).map((e) => e.employee))]);
}

// Bell notification; never to the person acting, and a failure never fails the request.
export async function tell(ctx, { users, project, title, detail, type }) {
  try {
    const list = typeof users === 'function' ? await users() : users;
    const ids = [...new Set(list.map(sid))].filter((id) => id && id !== ctx.userId);
    if (ids.length) await notify({ users: ids, project, link: { view: 'area-sft', id: sid(project) }, type, title, detail });
  } catch (err) {
    console.error('area notification failed', err);
  }
}
