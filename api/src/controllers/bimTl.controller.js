import { istDayKey } from '../config/attendance.js';
import { isSuperRole } from '../config/roles.js';
import { nextNumber } from '../models/Counter.js';
import { BIM_ALLOCATION_STATUSES, BIM_PRIORITIES, BIM_STAGES, BimAllocation } from '../models/BimAllocation.js';
import { BIM_DISCIPLINES, BIM_ISSUE_DONE, BIM_ISSUE_STATUSES, BIM_ISSUE_TYPES, BimIssue } from '../models/BimIssue.js';
import { BIM_FILE_CATEGORIES, BimFile } from '../models/BimFile.js';
import {
  BIM_DONE_STATUSES, BIM_ENGINEER_STATUSES, BIM_REVIEW_STAGES, BIM_TASK_CATEGORIES, BIM_TASK_STATUSES, BimTask,
} from '../models/BimTask.js';
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { ServiceHandover } from '../models/ServiceHandover.js';
import { Team } from '../models/Team.js';
import { User } from '../models/User.js';
import { notifyEmployees, notifyUsers } from '../services/bimAlerts.js';
import { dueBucket, bucketCounts, DUE_BUCKETS } from '../utils/dueBuckets.js';
import { serviceLeads } from '../utils/serviceLeads.js';
import { removeFile, sendDownload, uploadMany, uploadSingle } from '../utils/storage.js';
import { sendTablePdf } from '../utils/tablePdf.js';
import * as S from '../validation/bimTl.schema.js';

// BIM Team Lead dashboard (15 Dec 2026): allocation, tasks, model review & QC, pending & follow-ups,
// performance, coordination issues, documents with version control, escalation and audit trail.
// Access: the BIM Team Lead (flag bimLead) and superusers read and write; the Design Management Head,
// Technical Directors and Associate Directors read only. Everyone else gets 403.
const OID = /^[0-9a-fA-F]{24}$/;
const MODEL_FILE_BYTES = 200 * 1024 * 1024;
const OVERSIGHT_ROLES = ['design_mgmt_head', 'technical_director', 'assoc_technical_director', 'associate_director', 'executive_director'];
const ESCALATION_ROLES = ['technical_director', 'assoc_technical_director', 'design_mgmt_head', 'associate_director'];
const REVIEW_QUEUE = ['Submitted for Review', 'Resubmitted', 'Under Review'];
const OPEN_ISSUE = { $nin: BIM_ISSUE_DONE };

// Standard activities of the BIM TL document §3, offered when creating tasks.
export const ACTIVITY_TEMPLATES = {
  Modelling: [
    'Structural BIM model creation', 'Architectural model integration', 'Foundation and footing modelling',
    'Column and beam modelling', 'Slab modelling', 'Shear wall modelling', 'Staircase modelling', 'Retaining wall modelling',
    'Structural elements and connections modelling', 'Model updating based on revised structural drawings',
  ],
  Coordination: [
    'Coordination with Structural Design Team', 'Architectural and MEP model coordination', 'Identification of model clashes',
    'Clash detection and clash resolution', 'Coordination issue tracking', 'Model consistency and accuracy verification',
  ],
  Deliverables: [
    'Revit model preparation', 'IFC model export', 'Clash detection report', 'Model review report',
    'Drawing extraction from BIM model', 'Final BIM model submission', 'Revision-wise model update',
  ],
};

const id = (v) => String(v?._id ?? v ?? '');
const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const asDate = (day) => (day ? new Date(`${day}T00:00:00.000Z`) : undefined);
const issueText = (err) => err.issues?.[0]?.message ?? 'Invalid request.';
const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ').trim() || e?.empId || '';
const isDone = (t) => BIM_DONE_STATUSES.includes(t.status);
const isOverdueTask = (t, today) => !isDone(t) && t.status !== 'On Hold' && !!t.dueDate && dayOf(t.dueDate) < today;
const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const round1 = (n) => Math.round(n * 10) / 10;
const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
const bad = (res, message, status = 400) => res.status(status).json({ message });

// ---- access -----------------------------------------------------------------------------------------
async function access(user) {
  const [flags, me] = await Promise.all([
    serviceLeads(user),
    User.findById(user.id).select('name email role employee')
      .populate('employee', 'firstName middleName lastName empId department designation branch email').lean(),
  ]);
  const sup = isSuperRole(user.role);
  return {
    me, user, emp: me?.employee ?? null, byName: me?.name || user.email || 'Unknown user',
    lead: !!flags.bimLead || sup,
    oversight: OVERSIGHT_ROLES.includes(user.role),
    all: sup || user.role === 'bim_head' || OVERSIGHT_ROLES.includes(user.role),
  };
}

// Express middleware version of the same check (used before file uploads, so nothing is stored for a 403).
export const guard = (write = false) => async (req, res, next) => {
  try {
    const ctx = await access(req.user);
    return ctx.lead || (!write && ctx.oversight) ? next() : bad(res, 'You do not have access to this area.', 403);
  } catch (err) { return next(err); }
};

// Wraps a handler: (req, res, ctx) with the access check. Writes need the TL (or a superuser).
const handle = (fn, { write = false } = {}) => async (req, res, next) => {
  try {
    const ctx = await access(req.user);
    if (!(ctx.lead || (!write && ctx.oversight))) return bad(res, 'You do not have access to this area.', 403);
    return await fn(req, res, ctx);
  } catch (err) { return next(err); }
};

// Allocations this login may see: all for Head / oversight / superuser, otherwise the TL's own.
function visibility(c) {
  if (c.all) return null;
  const or = [{ allocatedBy: c.me._id }];
  if (c.emp?._id) or.push({ lead: c.emp._id });
  return { $or: or };
}

async function logEntry(doc, c, action, { fromStatus, toStatus, note } = {}) {
  doc.history.push({ by: c.me?._id, byName: c.byName, action, fromStatus, toStatus, note });
}

// ---- BIM project pool (projects allotted to BIM by the Design Management Team) ------------------------
async function poolProjects({ all = false } = {}) {
  const [handovers, teams] = await Promise.all([
    ServiceHandover.find({ toServices: /^\s*BIM\s*$/i }).select('project').lean(),
    Team.find({ service: /^\s*BIM\s*$/i, active: { $ne: false } }).select('projects').lean(),
  ]);
  const ids = [...handovers.map((h) => h.project), ...teams.flatMap((t) => t.projects ?? [])];
  const filter = all ? {} : {
    $or: [{ services: /^\s*BIM\s*$/i }, { 'scope.service': /^\s*BIM\s*$/i }, { 'bimWorkOrder.no': { $exists: true, $ne: '' } }, { _id: { $in: ids } }],
  };
  return Project.find(filter).select('name code branch location jobNumber bimWorkOrder currentStage expectedCompletion').sort({ name: 1 }).limit(all ? 1500 : 1000).lean();
}
const poolRow = (p) => ({
  _id: p._id, name: p.name, code: p.jobNumber || p.code, branch: p.branch, workOrderNo: p.bimWorkOrder?.no || p.jobNumber || '',
  location: [p.location?.city, p.location?.state].filter(Boolean).join(', '), stage: p.currentStage,
});

// ---- data loading -----------------------------------------------------------------------------------------
function allocationQuery(c, f) {
  const clauses = [];
  const vis = visibility(c);
  if (vis) clauses.push(vis);
  if (OID.test(f.project ?? '')) clauses.push({ project: f.project });
  if (f.branch) clauses.push({ branch: String(f.branch) });
  if (BIM_STAGES.includes(f.stage)) clauses.push({ stage: f.stage });
  if (OID.test(f.employee ?? '')) clauses.push({ $or: [{ lead: f.employee }, { engineers: f.employee }, { modellers: f.employee }] });
  return clauses.length ? { $and: clauses } : {};
}

const inRange = (d, f) => !d || ((!f.from || dayOf(d) >= f.from) && (!f.to || dayOf(d) <= f.to));

export function deriveStatus(a, tasks) {
  if (a.cancelled) return 'Cancelled';
  if (['On Hold', 'Completed'].includes(a.status)) return a.status;
  if (!tasks.length) return (a.engineers?.length || a.modellers?.length) ? 'Not Started' : 'Yet to be Assigned';
  const has = (s) => tasks.some((t) => t.status === s);
  if (tasks.every((t) => t.status === 'On Hold')) return 'On Hold';
  if (tasks.every(isDone)) return tasks.every((t) => t.status === 'Completed') ? 'Completed' : 'Approved';
  for (const s of ['Revision Required', 'Resubmitted', 'Submitted for Review', 'Under Review', 'Coordination Pending', 'In Progress']) if (has(s)) return s;
  return tasks.some(isDone) ? 'In Progress' : 'Not Started';
}

async function nameMap(idLists) {
  const ids = [...new Set(idLists.flat().map(id).filter((v) => OID.test(v)))];
  const rows = ids.length ? await Employee.find({ _id: { $in: ids } }).select('firstName middleName lastName empId designation department branch email').lean() : [];
  return new Map(rows.map((e) => [id(e), { _id: e._id, name: empName(e), empId: e.empId, designation: e.designation, department: e.department, branch: e.branch }]));
}

// Everything the dashboard computes from: filtered allocations + their tasks + issues, with names.
async function world(c, f = {}) {
  const today = istDayKey();
  let allocations = await BimAllocation.find(allocationQuery(c, f)).populate('project', 'name code branch location jobNumber').sort({ createdAt: -1 }).limit(2000).lean();
  allocations = allocations.filter((a) => inRange(a.targetDate, f));
  const allocIds = allocations.map((a) => a._id);
  const projectIds = [...new Set(allocations.map((a) => id(a.project)))];
  const [rawTasks, rawIssues] = await Promise.all([
    BimTask.find({ allocation: { $in: allocIds } }).select('-history -updates').populate('project', 'name code jobNumber').lean(),
    BimIssue.find({ project: { $in: projectIds } }).select('-history -comments').populate('project', 'name code jobNumber').lean(),
  ]);
  const emp = OID.test(f.employee ?? '') ? f.employee : '';
  let tasks = rawTasks.filter((t) => inRange(t.dueDate, f) && (!emp || id(t.assignee) === emp) && (!f.status || t.status === f.status));
  const issues = rawIssues.filter((i) => !emp || id(i.assignee) === emp || id(i.raisedByEmployee) === emp);
  const names = await nameMap([
    allocations.flatMap((a) => [a.lead, ...a.engineers, ...a.modellers]), rawTasks.map((t) => t.assignee),
    issues.flatMap((i) => [i.assignee, i.raisedByEmployee]),
  ]);
  const byAlloc = new Map();
  for (const t of rawTasks) byAlloc.set(id(t.allocation), [...(byAlloc.get(id(t.allocation)) ?? []), t]);
  if (f.status) {
    const keep = new Set(allocations.filter((a) => deriveStatus(a, byAlloc.get(id(a._id)) ?? []) === f.status).map((a) => id(a._id)));
    tasks.forEach((t) => keep.add(id(t.allocation)));
    allocations = allocations.filter((a) => keep.has(id(a._id)));
  }
  tasks = tasks.filter((t) => allocations.some((a) => id(a._id) === id(t.allocation)));
  return { today, allocations, tasks, allTasks: rawTasks, issues, names, byAlloc };
}

const person = (names, v) => (v ? names.get(id(v)) ?? { _id: id(v), name: '' } : null);

function shapeAllocation(a, w) {
  const tasks = w.byAlloc.get(id(a._id)) ?? [];
  const done = tasks.filter(isDone);
  const progress = tasks.length ? Math.round(avg(tasks.map((t) => (isDone(t) ? 100 : t.progressPct ?? 0)))) : 0;
  return {
    ...a,
    projectName: a.project?.name || a.project?.code || '',
    projectCode: a.project?.jobNumber || a.project?.code || '',
    projectId: id(a.project),
    lead: person(w.names, a.lead),
    engineers: a.engineers.map((e) => person(w.names, e)),
    modellers: a.modellers.map((e) => person(w.names, e)),
    derivedStatus: deriveStatus(a, tasks),
    progressPct: progress,
    taskCounts: {
      total: tasks.length, done: done.length,
      overdue: tasks.filter((t) => isOverdueTask(t, w.today)).length,
      inProgress: tasks.filter((t) => t.status === 'In Progress').length,
    },
    openIssues: w.issues.filter((i) => id(i.project) === id(a.project) && !BIM_ISSUE_DONE.includes(i.status)).length,
    overdue: !['Completed'].includes(a.status) && !a.cancelled && !!a.targetDate && dayOf(a.targetDate) < w.today,
    history: undefined,
  };
}

function shapeTask(t, w) {
  const latest = t.submissions?.at(-1) ?? null;
  const done = isDone(t);
  return {
    ...t,
    projectName: t.project?.name || t.project?.code || '',
    projectId: id(t.project),
    assignee: person(w.names, t.assignee),
    done,
    overdue: isOverdueTask(t, w.today),
    bucket: dueBucket({ dueDate: t.dueDate, done }, w.today),
    latestSubmission: latest ? { _id: latest._id, version: latest.version, status: latest.status, date: latest.date, remarks: latest.remarks, forwardedTo: latest.forwardedTo } : null,
    submissionCount: t.submissions?.length ?? 0,
  };
}

function shapeIssue(i, w) {
  const done = BIM_ISSUE_DONE.includes(i.status);
  return {
    ...i,
    projectName: i.project?.name || i.project?.code || '',
    projectId: id(i.project),
    assignee: person(w.names, i.assignee),
    raisedByEmployee: person(w.names, i.raisedByEmployee),
    done,
    bucket: dueBucket({ dueDate: i.dueDate, done }, w.today),
  };
}

// ---- dashboard cards (§1) ----------------------------------------------------------------------------
export const CARD_DEFS = [
  ['total', 'Total Projects Allotted', 'projects'],
  ['yet', 'Projects Yet to be Allocated', 'projects'],
  ['inProgress', 'BIM Modelling – In Progress', 'projects'],
  ['review', 'Projects Pending for Review', 'projects'],
  ['coordination', 'Projects Pending for Coordination', 'projects'],
  ['approval', 'Projects Pending for Approval', 'projects'],
  ['revision', 'Revision Required', 'projects'],
  ['approved', 'Approved Models', 'models'],
  ['overdue', 'Overdue Projects', 'projects'],
  ['completed', 'Completed Projects', 'projects'],
];

async function unallocatedPool(c, f) {
  const [pool, active] = await Promise.all([poolProjects(), BimAllocation.distinct('project', { active: true })]);
  const taken = new Set(active.map(id));
  const needle = String(f.q ?? '').trim().toLowerCase();
  return pool.filter((p) => !taken.has(id(p))
    && (!f.branch || p.branch === f.branch) && (!OID.test(f.project ?? '') || id(p) === f.project)
    && (!needle || [p.name, p.jobNumber, p.code].some((v) => String(v ?? '').toLowerCase().includes(needle))));
}

function cardSets(w, pool) {
  const sets = Object.fromEntries(CARD_DEFS.map(([k]) => [k, { allocs: new Map(), pool: [], tasks: [], issues: [] }]));
  const tby = new Map();
  for (const t of w.tasks) tby.set(id(t.allocation), [...(tby.get(id(t.allocation)) ?? []), t]);
  const allocById = new Map(w.allocations.map((a) => [id(a._id), a]));
  const addAlloc = (key, a) => sets[key].allocs.set(id(a._id), a);
  const addTask = (key, t) => { sets[key].tasks.push(t); const a = allocById.get(id(t.allocation)); if (a) addAlloc(key, a); };
  for (const a of w.allocations) {
    const tasks = tby.get(id(a._id)) ?? [];
    const derived = deriveStatus(a, w.byAlloc.get(id(a._id)) ?? []);
    addAlloc('total', a);
    if (a.active && derived === 'Yet to be Assigned') addAlloc('yet', a);
    if (derived === 'Completed') addAlloc('completed', a);
    if (a.active && ((a.targetDate && dayOf(a.targetDate) < w.today) || tasks.some((t) => isOverdueTask(t, w.today)))) addAlloc('overdue', a);
    for (const t of tasks) {
      if (t.category === 'Modelling' && t.status === 'In Progress') addTask('inProgress', t);
      if (REVIEW_QUEUE.includes(t.status)) addTask('review', t);
      if (t.status === 'Coordination Pending') addTask('coordination', t);
      if (t.status === 'Approved' && ['QA/QC', 'Peer Review'].includes(t.reviewStage)) addTask('approval', t);
      if (t.status === 'Revision Required') addTask('revision', t);
      if (isDone(t)) addTask('approved', t);
      if (isOverdueTask(t, w.today)) sets.overdue.tasks.push(t);
    }
  }
  for (const i of w.issues) {
    if (BIM_ISSUE_DONE.includes(i.status) || !['Clash', 'Coordination'].includes(i.type)) continue;
    sets.coordination.issues.push(i);
    for (const a of w.allocations) if (id(a.project) === id(i.project) && a.active) addAlloc('coordination', a);
  }
  sets.total.pool = pool;
  sets.yet.pool = pool;
  return sets;
}

const cardCount = (key, s) => {
  if (key === 'approved') return s.tasks.length;
  const projects = new Set([...[...s.allocs.values()].map((a) => id(a.project)), ...s.pool.map(id)]);
  return projects.size;
};

// GET /api/bim-tl/dashboard?branch=&project=&employee=&stage=&status=&from=&to=
export const dashboard = handle(async (req, res, c) => {
  const w = await world(c, req.query);
  const pool = await unallocatedPool(c, req.query);
  const sets = cardSets(w, req.query.status || req.query.employee ? [] : pool);
  const branches = {};
  for (const a of w.allocations) {
    const b = a.branch || 'Not set';
    branches[b] ??= { branch: b, projects: 0, inProgress: 0, completed: 0, overdue: 0 };
    const d = deriveStatus(a, w.byAlloc.get(id(a._id)) ?? []);
    branches[b].projects += 1;
    if (d === 'In Progress') branches[b].inProgress += 1;
    if (d === 'Completed') branches[b].completed += 1;
    if (a.active && a.targetDate && dayOf(a.targetDate) < w.today) branches[b].overdue += 1;
  }
  return res.json({
    today: w.today,
    cards: CARD_DEFS.map(([key, label, unit]) => ({ key, label, unit, count: cardCount(key, sets[key]) })),
    branchSummary: Object.values(branches).sort((a, b) => a.branch.localeCompare(b.branch)),
    buckets: bucketCounts(w.tasks, (t) => ({ dueDate: t.dueDate, done: isDone(t) }), w.today),
  });
});

// GET /api/bim-tl/cards/:key — projects and tasks behind one card.
export const cardDetail = handle(async (req, res, c) => {
  const def = CARD_DEFS.find(([k]) => k === req.params.key);
  if (!def) return bad(res, 'Unknown card.', 404);
  const w = await world(c, req.query);
  const pool = await unallocatedPool(c, req.query);
  const s = cardSets(w, req.query.status || req.query.employee ? [] : pool)[def[0]];
  return res.json({
    key: def[0], label: def[1], unit: def[2], count: cardCount(def[0], s),
    projects: [...s.allocs.values()].map((a) => shapeAllocation(a, w)),
    pool: s.pool.map(poolRow),
    tasks: s.tasks.map((t) => shapeTask(t, w)),
    issues: s.issues.map((i) => shapeIssue(i, w)),
  });
});

// ---- meta / pool ----------------------------------------------------------------------------------------------
async function bimPeople() {
  const teams = await Team.find({ service: /^\s*BIM\s*$/i, active: { $ne: false } }).select('lead members.employee').lean();
  const teamIds = teams.flatMap((t) => [t.lead, ...(t.members ?? []).map((m) => m.employee)]).filter(Boolean);
  const people = await Employee.find({ status: { $ne: 'Exited' }, $or: [{ department: /^\s*bim\s*$/i }, { _id: { $in: teamIds } }] })
    .select('firstName middleName lastName empId designation branch department').sort({ firstName: 1 }).lean();
  return people.map((e) => ({ _id: e._id, name: empName(e), empId: e.empId, designation: e.designation, branch: e.branch }));
}

async function escalationTargets() {
  const users = await User.find({ role: { $in: ESCALATION_ROLES }, isActive: { $ne: false } }).select('name role').sort({ name: 1 }).lean();
  return users.map((u) => ({ _id: u._id, name: u.name, role: u.role }));
}

// GET /api/bim-tl/meta
export const meta = handle(async (req, res, c) => {
  const [people, targets, branches] = await Promise.all([bimPeople(), escalationTargets(), Project.distinct('branch')]);
  return res.json({
    canWrite: c.lead,
    me: c.emp ? { _id: c.emp._id, name: empName(c.emp), branch: c.emp.branch } : null,
    stages: BIM_STAGES, priorities: BIM_PRIORITIES, allocationStatuses: BIM_ALLOCATION_STATUSES,
    taskStatuses: BIM_TASK_STATUSES, engineerStatuses: BIM_ENGINEER_STATUSES, reviewStages: BIM_REVIEW_STAGES,
    categories: BIM_TASK_CATEGORIES, activities: ACTIVITY_TEMPLATES,
    issueTypes: BIM_ISSUE_TYPES, issueStatuses: BIM_ISSUE_STATUSES, disciplines: BIM_DISCIPLINES,
    fileCategories: BIM_FILE_CATEGORIES, buckets: DUE_BUCKETS,
    people, escalationTargets: targets, branches: branches.filter(Boolean).sort(),
    modelFileLimitMb: MODEL_FILE_BYTES / 1024 / 1024,
  });
});

// GET /api/bim-tl/projects/pool?all=1&q=  — projects allotted to BIM that have no allocation yet.
export const pool = handle(async (req, res, c) => {
  if (req.query.all) {
    const rows = await poolProjects({ all: true });
    return res.json({ items: rows.map(poolRow) });
  }
  return res.json({ items: (await unallocatedPool(c, req.query)).map(poolRow) });
});

// ---- allocations (§2) ----------------------------------------------------------------------------------------
async function loadAllocation(req, res, c) {
  if (!OID.test(req.params.id)) { bad(res, 'Allocation not found.', 404); return null; }
  const vis = visibility(c);
  const doc = await BimAllocation.findOne({ _id: req.params.id, ...(vis ?? {}) });
  if (!doc) { bad(res, 'Allocation not found.', 404); return null; }
  return doc;
}

async function checkPeople(ids) {
  const unique = [...new Set(ids)];
  if (!unique.length) return true;
  return (await Employee.countDocuments({ _id: { $in: unique }, status: { $ne: 'Exited' } })) === unique.length;
}

async function allocationResponse(doc, c, res, status = 200) {
  const w = await world(c, { project: id(doc.project) });
  const fresh = await BimAllocation.findById(doc._id).populate('project', 'name code branch location jobNumber').lean();
  const names = await nameMap([[fresh.lead, ...fresh.engineers, ...fresh.modellers]]);
  w.names = new Map([...w.names, ...names]);
  w.byAlloc.set(id(fresh._id), w.byAlloc.get(id(fresh._id)) ?? []);
  return res.status(status).json({ item: { ...shapeAllocation(fresh, w), history: fresh.history } });
}

// POST /api/bim-tl/allocations
export const allocate = handle(async (req, res, c) => {
  const parsed = S.allocateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const b = parsed.data;
  const project = await Project.findById(b.project).select('name code branch jobNumber bimWorkOrder').lean();
  if (!project) return bad(res, 'Project not found.', 404);
  const dup = await BimAllocation.findOne({ project: b.project, stage: b.stage, active: true }).select('number').lean();
  if (dup) return bad(res, `${project.name} is already allocated for ${b.stage} (${dup.number}).`, 409);
  if (!(await checkPeople([...b.engineers, ...b.modellers]))) return bad(res, 'Pick BIM Engineers and Modellers from the list.');
  let doc;
  try {
    doc = await BimAllocation.create({
      number: await nextNumber('bim-allocation', 'BIMA'),
      project: b.project, branch: project.branch, stage: b.stage, scope: b.scope,
      workOrderNo: b.workOrderNo || project.bimWorkOrder?.no || project.jobNumber || undefined,
      lead: c.emp?._id, leadName: c.emp ? empName(c.emp) : c.byName,
      engineers: b.engineers, modellers: b.modellers, priority: b.priority,
      targetDate: asDate(b.targetDate), remarks: b.remarks,
      status: b.engineers.length || b.modellers.length ? 'Not Started' : 'Yet to be Assigned',
      allocatedBy: c.me._id, allocatedByName: c.byName,
      history: [{ by: c.me._id, byName: c.byName, action: 'Allocated', toStatus: b.engineers.length || b.modellers.length ? 'Not Started' : 'Yet to be Assigned', note: `Stage ${b.stage} · ${b.scope}` }],
    });
  } catch (err) {
    if (err?.code === 11000) return bad(res, `${project.name} is already allocated for ${b.stage}.`, 409);
    throw err;
  }
  await notifyEmployees([...b.engineers, ...b.modellers], {
    title: `New BIM project allocation: ${project.name}`, detail: `Stage ${b.stage} · target ${b.targetDate || 'not set'} · priority ${b.priority}`,
    project: project._id, type: 'bim-allocation',
  });
  return allocationResponse(doc, c, res, 201);
}, { write: true });

// GET /api/bim-tl/allocations?branch=&project=&employee=&stage=&status=&from=&to=&q=
export const listAllocations = handle(async (req, res, c) => {
  const w = await world(c, req.query);
  const needle = String(req.query.q ?? '').trim().toLowerCase();
  let rows = w.allocations.map((a) => shapeAllocation(a, w));
  if (needle) rows = rows.filter((a) => [a.number, a.projectName, a.projectCode, a.scope, a.workOrderNo].some((v) => String(v ?? '').toLowerCase().includes(needle)));
  return res.json({ items: rows });
});

// GET /api/bim-tl/allocations/:id — allocation with its tasks, issues and latest documents.
export const getAllocation = handle(async (req, res, c) => {
  const doc = await loadAllocation(req, res, c);
  if (!doc) return undefined;
  const [tasks, issues, files] = await Promise.all([
    BimTask.find({ allocation: doc._id }).select('-history').populate('project', 'name code jobNumber').lean(),
    BimIssue.find({ project: doc.project }).select('-history').populate('project', 'name code jobNumber').lean(),
    BimFile.find({ project: doc.project, isLatest: true }).sort({ createdAt: -1 }).lean(),
  ]);
  const fresh = await BimAllocation.findById(doc._id).populate('project', 'name code branch location jobNumber').lean();
  const names = await nameMap([[fresh.lead, ...fresh.engineers, ...fresh.modellers], tasks.map((t) => t.assignee), issues.flatMap((i) => [i.assignee, i.raisedByEmployee])]);
  const w = { today: istDayKey(), names, issues, byAlloc: new Map([[id(fresh._id), tasks]]) };
  return res.json({
    item: { ...shapeAllocation(fresh, w), history: fresh.history },
    tasks: tasks.map((t) => shapeTask(t, w)), issues: issues.map((i) => shapeIssue(i, w)), files,
  });
});

// PUT /api/bim-tl/allocations/:id — reassign team, priority, target date, scope, remarks.
export const updateAllocation = handle(async (req, res, c) => {
  const doc = await loadAllocation(req, res, c);
  if (!doc) return undefined;
  const parsed = S.allocationUpdateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  if (!doc.active) return bad(res, 'A completed or cancelled allocation cannot be changed.', 409);
  const b = parsed.data;
  const notes = [];
  const added = [];
  for (const key of ['engineers', 'modellers']) {
    if (!b[key]) continue;
    if (!(await checkPeople(b[key]))) return bad(res, 'Pick BIM Engineers and Modellers from the list.');
    const before = new Set(doc[key].map(id));
    added.push(...b[key].filter((e) => !before.has(e)));
    if (b[key].length !== before.size || b[key].some((e) => !before.has(e))) notes.push(`${key === 'engineers' ? 'Engineers' : 'Modellers'} reassigned`);
    doc[key] = b[key];
  }
  const priorityChanged = b.priority && b.priority !== doc.priority;
  if (priorityChanged) { notes.push(`Priority ${doc.priority} → ${b.priority}`); doc.priority = b.priority; }
  if (b.targetDate !== undefined && dayOf(doc.targetDate) !== b.targetDate) { notes.push(`Target date ${dayOf(doc.targetDate) || 'not set'} → ${b.targetDate || 'not set'}`); doc.targetDate = asDate(b.targetDate); }
  if (b.scope && b.scope !== doc.scope) { notes.push('Scope updated'); doc.scope = b.scope; }
  if (b.remarks !== undefined && b.remarks !== (doc.remarks ?? '')) { notes.push('Remarks updated'); doc.remarks = b.remarks; }
  if (doc.status === 'Yet to be Assigned' && (doc.engineers.length || doc.modellers.length)) doc.status = 'Not Started';
  if (doc.status === 'Not Started' && !doc.engineers.length && !doc.modellers.length) doc.status = 'Yet to be Assigned';
  if (!notes.length) return allocationResponse(doc, c, res);
  await logEntry(doc, c, 'Updated', { note: [...notes, b.note].filter(Boolean).join(' · ') });
  await doc.save();
  const project = await Project.findById(doc.project).select('name code jobNumber').lean();
  await notifyEmployees(added, { title: `New BIM project allocation: ${project?.name ?? ''}`, detail: `Stage ${doc.stage} · target ${dayOf(doc.targetDate) || 'not set'}`, project: doc.project, type: 'bim-allocation' });
  if (priorityChanged) await notifyEmployees([...doc.engineers, ...doc.modellers].filter((e) => !added.includes(id(e))), { title: `Project priority changed: ${project?.name ?? ''}`, detail: `Now ${doc.priority}`, project: doc.project, type: 'bim-priority' });
  return allocationResponse(doc, c, res);
}, { write: true });

// POST /api/bim-tl/allocations/:id/status {status: On Hold | Completed | Not Started (resume)}
export const setAllocationStatus = handle(async (req, res, c) => {
  const doc = await loadAllocation(req, res, c);
  if (!doc) return undefined;
  const parsed = S.allocationStatusSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  if (doc.cancelled) return bad(res, 'This allocation was cancelled.', 409);
  const from = doc.status;
  doc.status = parsed.data.status;
  doc.completedAt = parsed.data.status === 'Completed' ? new Date() : undefined;
  await logEntry(doc, c, parsed.data.status === 'Not Started' ? 'Resumed' : `Marked ${parsed.data.status}`, { fromStatus: from, toStatus: parsed.data.status, note: parsed.data.note });
  await doc.save();
  return allocationResponse(doc, c, res);
}, { write: true });

// POST /api/bim-tl/allocations/:id/cancel {note}
export const cancelAllocation = handle(async (req, res, c) => {
  const doc = await loadAllocation(req, res, c);
  if (!doc) return undefined;
  const parsed = S.cancelSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  doc.cancelled = true;
  await logEntry(doc, c, 'Cancelled', { fromStatus: doc.status, note: parsed.data.note });
  await doc.save();
  return allocationResponse(doc, c, res);
}, { write: true });

// GET /api/bim-tl/workload — individual workload, team-wise and branch-wise allocation.
export const workload = handle(async (req, res, c) => {
  const w = await world(c, {});
  const people = await bimPeople();
  const byEmp = new Map(people.map((p) => [id(p), { ...p, projects: new Set(), open: 0, overdue: 0, dueSoon: 0, inProgress: 0, done: 0, total: 0 }]));
  const row = (eid) => { if (!byEmp.has(eid) && w.names.has(eid)) byEmp.set(eid, { ...w.names.get(eid), projects: new Set(), open: 0, overdue: 0, dueSoon: 0, inProgress: 0, done: 0, total: 0 }); return byEmp.get(eid); };
  for (const a of w.allocations.filter((x) => x.active)) for (const e of [...a.engineers, ...a.modellers]) row(id(e))?.projects.add(id(a.project));
  const soon = istDayKey(new Date(Date.now() + 3 * 86400000));
  for (const t of w.allTasks.filter((x) => x.assignee)) {
    const r = row(id(t.assignee));
    if (!r) continue;
    r.total += 1; r.projects.add(id(t.project));
    if (isDone(t)) r.done += 1;
    else if (t.status !== 'On Hold') {
      r.open += 1;
      if (t.status === 'In Progress') r.inProgress += 1;
      if (isOverdueTask(t, w.today)) r.overdue += 1;
      else if (t.dueDate && dayOf(t.dueDate) <= soon) r.dueSoon += 1;
    }
  }
  const employees = [...byEmp.values()].map((r) => ({ ...r, projects: r.projects.size })).sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
  const rowsOf = (keyFn, label) => {
    const m = new Map();
    for (const a of w.allocations) {
      const k = keyFn(a) || 'Not set';
      const r = m.get(k) ?? { [label]: k, projects: 0, active: 0, completed: 0, members: new Set() };
      r.projects += 1;
      if (a.active) r.active += 1;
      if (deriveStatus(a, w.byAlloc.get(id(a._id)) ?? []) === 'Completed') r.completed += 1;
      [...a.engineers, ...a.modellers].forEach((e) => r.members.add(w.names.get(id(e))?.name));
      m.set(k, r);
    }
    return [...m.values()].map((r) => ({ ...r, members: [...r.members].filter(Boolean).sort() }));
  };
  return res.json({
    employees,
    byBranch: rowsOf((a) => a.branch, 'branch'),
    byTeam: rowsOf((a) => a.leadName || w.names.get(id(a.lead))?.name, 'team'),
  });
});

// ---- upload plumbing --------------------------------------------------------------------------------------------
// Multer errors (file too large, too many files) become clean 4xx answers.
const guardUpload = (middleware) => (req, res, next) => middleware(req, res, (err) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return bad(res, `A file is larger than the ${MODEL_FILE_BYTES / 1024 / 1024} MB limit.`, 413);
  if (err.name === 'MulterError') return bad(res, 'The upload was not accepted. Check the number and size of the files.', 400);
  return next(err);
});
export const attachmentsUpload = guardUpload(uploadMany('files', 'bim', 10, MODEL_FILE_BYTES));
export const documentUpload = guardUpload(uploadSingle('file', 'bim', MODEL_FILE_BYTES));
const refOf = (f) => ({ file: `bim/${f.filename}`, name: f.originalname, size: f.size, mime: f.mimetype });
const dropFiles = (files) => (Array.isArray(files) ? files : files ? [files] : []).forEach((f) => removeFile(`bim/${f.filename}`));

// ---- tasks (§3) ------------------------------------------------------------------------------------------------------
async function visibleAllocation(c, allocationId) {
  if (!OID.test(String(allocationId ?? ''))) return null;
  return BimAllocation.findOne({ _id: allocationId, ...(visibility(c) ?? {}) });
}

async function loadTask(req, res, c) {
  if (!OID.test(req.params.id)) { bad(res, 'Task not found.', 404); return null; }
  const task = await BimTask.findById(req.params.id).populate('project', 'name code jobNumber');
  if (!task || !(await visibleAllocation(c, task.allocation))) { bad(res, 'Task not found.', 404); return null; }
  return task;
}

const taskTitle = (t) => `${t.activity}${t.project?.name ? ` (${t.project.name})` : ''}`;
const notifyAssignee = (t, title, detail, type) => notifyEmployees([t.assignee], { title, detail, project: t.project?._id ?? t.project, type });

async function taskResponse(task, c, res, status = 200) {
  const fresh = await BimTask.findById(task._id).populate('project', 'name code jobNumber').lean();
  const names = await nameMap([[fresh.assignee]]);
  return res.status(status).json({ item: shapeTask(fresh, { names, today: istDayKey() }) });
}

// POST /api/bim-tl/tasks
export const createTask = handle(async (req, res, c) => {
  const parsed = S.taskCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const b = parsed.data;
  const alloc = await visibleAllocation(c, b.allocation);
  if (!alloc) return bad(res, 'Allocation not found.', 404);
  if (!alloc.active) return bad(res, 'This allocation is closed.', 409);
  let assignee;
  if (b.assignee) {
    const inTeam = [...alloc.engineers, ...alloc.modellers].map(id).includes(b.assignee);
    if (!inTeam) return bad(res, 'Add this person to the project team first (Allocation → Reassign).');
    assignee = await Employee.findById(b.assignee).select('firstName middleName lastName empId').lean();
  }
  const project = await Project.findById(alloc.project).select('name code jobNumber').lean();
  const task = new BimTask({
    number: await nextNumber('bim-task', 'BIMT'),
    allocation: alloc._id, project: alloc.project, category: b.category, activity: b.activity, element: b.element,
    description: b.description, assignee: assignee?._id, assigneeName: assignee ? empName(assignee) : undefined,
    assignedBy: c.me._id, dueDate: asDate(b.dueDate), origDue: asDate(b.dueDate), priority: b.priority, tlRemarks: b.tlRemarks,
  });
  task.history.push({ by: c.me._id, byName: c.byName, action: assignee ? 'Task assigned' : 'Task created', toStatus: 'Not Started', note: `${b.category} · ${b.activity}${assignee ? ` → ${empName(assignee)}` : ''}` });
  await task.save();
  task.project = project;
  if (assignee) await notifyAssignee(task, `New BIM task assigned: ${taskTitle(task)}`, `${b.category} · due ${b.dueDate || 'not set'} · priority ${b.priority}${b.tlRemarks ? ` · ${b.tlRemarks}` : ''}`, 'bim-task-assigned');
  return taskResponse(task, c, res, 201);
}, { write: true });

// GET /api/bim-tl/tasks?category=&bucket=&status=&employee=&project=&branch=&stage=&from=&to=&q=
export const listTasks = handle(async (req, res, c) => {
  const w = await world(c, req.query);
  const needle = String(req.query.q ?? '').trim().toLowerCase();
  let rows = w.tasks.map((t) => shapeTask(t, w));
  if (BIM_TASK_CATEGORIES.includes(req.query.category)) rows = rows.filter((t) => t.category === req.query.category);
  if (DUE_BUCKETS.includes(req.query.bucket)) rows = rows.filter((t) => t.bucket === req.query.bucket);
  if (needle) rows = rows.filter((t) => [t.number, t.activity, t.element, t.projectName, t.assignee?.name].some((v) => String(v ?? '').toLowerCase().includes(needle)));
  rows.sort((a, b) => String(dayOf(a.dueDate) || '9999').localeCompare(dayOf(b.dueDate) || '9999'));
  const byCategory = Object.fromEntries(BIM_TASK_CATEGORIES.map((k) => [k, {
    total: rows.filter((t) => t.category === k).length,
    done: rows.filter((t) => t.category === k && t.done).length,
    overdue: rows.filter((t) => t.category === k && t.overdue).length,
  }]));
  return res.json({ items: rows, byCategory });
});

// GET /api/bim-tl/tasks/:id — full record with daily updates, submissions and history.
export const getTask = handle(async (req, res, c) => {
  if (!OID.test(req.params.id)) return bad(res, 'Task not found.', 404);
  const task = await BimTask.findById(req.params.id).populate('project', 'name code jobNumber').lean();
  if (!task || !(await visibleAllocation(c, task.allocation))) return bad(res, 'Task not found.', 404);
  const names = await nameMap([[task.assignee]]);
  return res.json({ item: shapeTask(task, { names, today: istDayKey() }) });
});

// PUT /api/bim-tl/tasks/:id — priority, due date (reason required), remarks, description.
export const updateTask = handle(async (req, res, c) => {
  const task = await loadTask(req, res, c);
  if (!task) return undefined;
  const parsed = S.taskUpdateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const b = parsed.data;
  const notes = [];
  let priorityChanged = false;
  let dueChanged = false;
  let remarksChanged = false;
  if (b.activity && b.activity !== task.activity) { notes.push('Activity changed'); task.activity = b.activity; }
  if (b.element !== undefined && b.element !== (task.element ?? '')) { notes.push('Element changed'); task.element = b.element; }
  if (b.description !== undefined && b.description !== (task.description ?? '')) { notes.push('Description updated'); task.description = b.description; }
  if (b.priority && b.priority !== task.priority) { notes.push(`Priority ${task.priority} → ${b.priority}`); task.priority = b.priority; priorityChanged = true; }
  if (b.dueDate && b.dueDate !== dayOf(task.dueDate)) {
    if (task.dueDate && !b.reason?.trim()) return bad(res, 'Give the reason for changing the due date.');
    if (task.dueDate) task.dueRevisions.push({ from: task.dueDate, to: asDate(b.dueDate), reason: b.reason, by: c.me._id });
    else task.origDue = asDate(b.dueDate);
    notes.push(`Due date ${dayOf(task.dueDate) || 'not set'} → ${b.dueDate}`);
    task.dueDate = asDate(b.dueDate);
    dueChanged = true;
  }
  if (b.tlRemarks !== undefined && b.tlRemarks !== (task.tlRemarks ?? '')) { notes.push('Team Lead remarks updated'); task.tlRemarks = b.tlRemarks; remarksChanged = true; }
  if (!notes.length) return taskResponse(task, c, res);
  await logEntry(task, c, 'Task updated', { note: [...notes, b.reason].filter(Boolean).join(' · ') });
  await task.save();
  if (priorityChanged) await notifyAssignee(task, `Task priority changed: ${taskTitle(task)}`, `Now ${task.priority}`, 'bim-priority');
  if (dueChanged) await notifyAssignee(task, `Task due date changed: ${taskTitle(task)}`, `New due date ${dayOf(task.dueDate)}${b.reason ? ` · ${b.reason}` : ''}`, 'bim-task-updated');
  if (remarksChanged) await notifyAssignee(task, `New Team Lead instruction: ${taskTitle(task)}`, task.tlRemarks, 'bim-instruction');
  return taskResponse(task, c, res);
}, { write: true });

// POST /api/bim-tl/tasks/:id/reassign {assignee, note}
export const reassignTask = handle(async (req, res, c) => {
  const task = await loadTask(req, res, c);
  if (!task) return undefined;
  const parsed = S.taskReassignSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  if (isDone(task)) return bad(res, 'An approved task cannot be reassigned.', 409);
  const alloc = await visibleAllocation(c, task.allocation);
  if (![...alloc.engineers, ...alloc.modellers].map(id).includes(parsed.data.assignee)) return bad(res, 'Add this person to the project team first (Allocation → Reassign).');
  const next = await Employee.findById(parsed.data.assignee).select('firstName middleName lastName empId').lean();
  if (!next) return bad(res, 'Employee not found.', 404);
  const previous = task.assignee;
  const from = task.assigneeName;
  task.assignee = next._id;
  task.assigneeName = empName(next);
  await logEntry(task, c, 'Task reassigned', { note: `${from || 'Unassigned'} → ${task.assigneeName}${parsed.data.note ? ` · ${parsed.data.note}` : ''}` });
  await task.save();
  await notifyAssignee(task, `New BIM task assigned: ${taskTitle(task)}`, `${task.category} · due ${dayOf(task.dueDate) || 'not set'} · priority ${task.priority}`, 'bim-task-assigned');
  if (previous) await notifyEmployees([previous], { title: `Task reassigned: ${taskTitle(task)}`, detail: `Now with ${task.assigneeName}`, project: task.project?._id, type: 'bim-task-updated' });
  return taskResponse(task, c, res);
}, { write: true });

const TL_TASK_STATUSES = ['Not Started', 'In Progress', 'On Hold', 'Coordination Pending'];
// POST /api/bim-tl/tasks/:id/status {status, note} — hold / resume / coordination pending.
export const setTaskStatus = handle(async (req, res, c) => {
  const task = await loadTask(req, res, c);
  if (!task) return undefined;
  const parsed = S.taskStatusSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  if (!TL_TASK_STATUSES.includes(parsed.data.status)) return bad(res, 'Use Review & QC to return, approve or complete a model.');
  if (isDone(task) || REVIEW_QUEUE.includes(task.status)) return bad(res, 'Review the submitted model first.', 409);
  const from = task.status;
  task.status = parsed.data.status;
  await logEntry(task, c, `Marked ${parsed.data.status}`, { fromStatus: from, toStatus: parsed.data.status, note: parsed.data.note });
  await task.save();
  await notifyAssignee(task, `Task marked ${parsed.data.status}: ${taskTitle(task)}`, parsed.data.note, 'bim-task-updated');
  return taskResponse(task, c, res);
}, { write: true });

// POST /api/bim-tl/tasks/:id/follow-up {remarks, actionTaken, revisedDue} — Pending & Follow-ups entry.
export const taskFollowUp = handle(async (req, res, c) => {
  const task = await loadTask(req, res, c);
  if (!task) return undefined;
  const parsed = S.followUpSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const b = parsed.data;
  if (!b.remarks && !b.actionTaken && !b.revisedDue) return bad(res, 'Enter remarks, the action taken or a revised due date.');
  const notes = [];
  if (b.remarks) notes.push(`Remarks: ${b.remarks}`);
  if (b.actionTaken) notes.push(`Action taken: ${b.actionTaken}`);
  if (b.revisedDue && b.revisedDue !== dayOf(task.dueDate)) {
    if (!b.remarks?.trim()) return bad(res, 'Enter the remarks (reason) for the revised due date.');
    if (task.dueDate) task.dueRevisions.push({ from: task.dueDate, to: asDate(b.revisedDue), reason: b.remarks, by: c.me._id });
    else task.origDue = asDate(b.revisedDue);
    notes.push(`Revised due date ${dayOf(task.dueDate) || 'not set'} → ${b.revisedDue}`);
    task.dueDate = asDate(b.revisedDue);
  }
  task.followUp = { remarks: b.remarks, actionTaken: b.actionTaken, at: new Date(), byName: c.byName };
  await logEntry(task, c, 'Follow-up', { note: notes.join(' · ') });
  await task.save();
  if (b.revisedDue) await notifyAssignee(task, `Task due date revised: ${taskTitle(task)}`, `New due date ${b.revisedDue}${b.remarks ? ` · ${b.remarks}` : ''}`, 'bim-task-updated');
  return taskResponse(task, c, res);
}, { write: true });

// POST /api/bim-tl/tasks/:id/attachments (multipart files[]) — reference drawings / instructions.
export const addAttachments = handle(async (req, res, c) => {
  const task = await loadTask(req, res, c);
  if (!task) { dropFiles(req.files); return undefined; }
  if (!req.files?.length) return bad(res, 'Choose at least one file.');
  task.attachments.push(...req.files.map(refOf));
  await logEntry(task, c, 'Attachment added', { note: req.files.map((f) => f.originalname).join(', ') });
  await task.save();
  await notifyAssignee(task, `New Team Lead instruction: ${taskTitle(task)}`, `${req.files.length} reference file(s) added`, 'bim-instruction');
  return taskResponse(task, c, res);
}, { write: true });

// ---- model review & quality check (§4) -------------------------------------------------------------------
// BIM Engineer / Modeller -> BIM Team Lead -> QA/QC or Peer Review (where applicable) -> Final submission.
// All review actions work on the task's latest submission.
const lastOf = (task) => task.submissions[task.submissions.length - 1];

async function reviewTarget(req, res, c, allowed, message) {
  const task = await loadTask(req, res, c);
  if (!task) return null;
  const sub = lastOf(task);
  if (!sub || !allowed(task)) { bad(res, message, 409); return null; }
  return { task, sub };
}

function comment(sub, c, decision, text) {
  sub.reviewComments.push({ by: c.me._id, byName: c.byName, decision, text });
  sub.reviewedBy = c.me._id;
  sub.reviewedAt = new Date();
}

// GET /api/bim-tl/reviews — models waiting for the TL, models forwarded to QA/QC / Peer Review, recent decisions.
export const reviewQueue = handle(async (req, res, c) => {
  const w = await world(c, req.query);
  const rows = w.tasks.filter((t) => t.submissions?.length).map((t) => shapeTask(t, w));
  const by = (fn) => rows.filter(fn).sort((a, b) => String(a.latestSubmission?.date ?? '').localeCompare(String(b.latestSubmission?.date ?? '')));
  return res.json({
    pending: by((t) => REVIEW_QUEUE.includes(t.status)),
    forwarded: by((t) => t.status === 'Approved' && ['QA/QC', 'Peer Review'].includes(t.reviewStage)),
    returned: by((t) => t.status === 'Revision Required'),
    approved: by((t) => isDone(t) && !['QA/QC', 'Peer Review'].includes(t.reviewStage)),
  });
});

// POST /api/bim-tl/tasks/:id/review/start — pick up the submission (Under Review).
export const startReview = handle(async (req, res, c) => {
  const t = await reviewTarget(req, res, c, (task) => ['Submitted for Review', 'Resubmitted'].includes(task.status), 'There is no submitted model to review.');
  if (!t) return undefined;
  const from = t.task.status;
  t.task.status = 'Under Review';
  t.sub.status = 'Under Review';
  comment(t.sub, c, 'Under Review', 'Review started');
  await logEntry(t.task, c, 'Review started', { fromStatus: from, toStatus: 'Under Review', note: `Version ${t.sub.version}` });
  await t.task.save();
  return taskResponse(t.task, c, res);
}, { write: true });

// POST /api/bim-tl/tasks/:id/review/approve {note, checks, forwardTo}
export const approveReview = handle(async (req, res, c) => {
  const t = await reviewTarget(req, res, c, (task) => REVIEW_QUEUE.includes(task.status), 'There is no submitted model to approve.');
  if (!t) return undefined;
  const parsed = S.approveSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const { task, sub } = t;
  const { note, checks, forwardTo } = parsed.data;
  const from = task.status;
  sub.status = 'Approved';
  if (checks) sub.checks = checks;
  comment(sub, c, 'Approved', note || 'Approved');
  task.status = 'Approved';
  task.progressPct = 100;
  if (forwardTo) {
    sub.forwardedTo = forwardTo;
    sub.forwardedAt = new Date();
    task.reviewStage = forwardTo;
    comment(sub, c, 'Forwarded', `Forwarded to ${forwardTo}${note ? ` · ${note}` : ''}`);
  } else task.reviewStage = 'Final';
  await logEntry(task, c, forwardTo ? `Approved and forwarded to ${forwardTo}` : 'Approved', { fromStatus: from, toStatus: 'Approved', note });
  await task.save();
  await notifyAssignee(task, `Model approved: ${taskTitle(task)}`, forwardTo ? `Forwarded to ${forwardTo}.${note ? ` ${note}` : ''}` : note, 'bim-model-approved');
  return taskResponse(task, c, res);
}, { write: true });

// POST /api/bim-tl/tasks/:id/review/return {remarks (mandatory), checks}
export const returnReview = handle(async (req, res, c) => {
  const parsed = S.returnSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const t = await reviewTarget(req, res, c, (task) => REVIEW_QUEUE.includes(task.status) || (task.status === 'Approved' && ['QA/QC', 'Peer Review'].includes(task.reviewStage)), 'There is no submitted model to return.');
  if (!t) return undefined;
  const { task, sub } = t;
  const from = task.status;
  sub.status = 'Revision Required';
  if (parsed.data.checks) sub.checks = parsed.data.checks;
  comment(sub, c, 'Returned', parsed.data.remarks);
  task.status = 'Revision Required';
  task.reviewStage = 'Team Lead';
  task.revisions += 1;
  task.progressPct = Math.min(task.progressPct ?? 0, 95);
  await logEntry(task, c, 'Returned for correction', { fromStatus: from, toStatus: 'Revision Required', note: parsed.data.remarks });
  await task.save();
  await notifyAssignee(task, `Revision requested: ${taskTitle(task)}`, parsed.data.remarks, 'bim-revision-requested');
  return taskResponse(task, c, res);
}, { write: true });

// POST /api/bim-tl/tasks/:id/review/forward {to: QA/QC | Peer Review, note}
export const forwardReview = handle(async (req, res, c) => {
  const parsed = S.forwardSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const t = await reviewTarget(req, res, c, (task) => task.status === 'Approved' && !['QA/QC', 'Peer Review'].includes(task.reviewStage), 'Approve the model before forwarding it.');
  if (!t) return undefined;
  const { task, sub } = t;
  sub.forwardedTo = parsed.data.to;
  sub.forwardedAt = new Date();
  comment(sub, c, 'Forwarded', `Forwarded to ${parsed.data.to}${parsed.data.note ? ` · ${parsed.data.note}` : ''}`);
  task.reviewStage = parsed.data.to;
  await logEntry(task, c, `Forwarded to ${parsed.data.to}`, { note: parsed.data.note });
  await task.save();
  return taskResponse(task, c, res);
}, { write: true });

// POST /api/bim-tl/tasks/:id/review/stage-result {result: cleared | returned, note} — outcome from QA/QC / Peer Review.
export const stageResult = handle(async (req, res, c) => {
  const parsed = S.stageResultSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  if (parsed.data.result === 'returned' && !parsed.data.note?.trim()) return bad(res, 'Remarks are mandatory when a model is returned for correction.');
  const t = await reviewTarget(req, res, c, (task) => task.status === 'Approved' && ['QA/QC', 'Peer Review'].includes(task.reviewStage), 'This model is not with QA/QC or Peer Review.');
  if (!t) return undefined;
  const { task, sub } = t;
  const stage = task.reviewStage;
  if (parsed.data.result === 'cleared') {
    task.reviewStage = 'Final';
    comment(sub, c, 'Cleared', `${stage} cleared${parsed.data.note ? ` · ${parsed.data.note}` : ''}`);
    await logEntry(task, c, `${stage} cleared`, { note: parsed.data.note });
    await task.save();
    await notifyAssignee(task, `${stage} cleared: ${taskTitle(task)}`, parsed.data.note, 'bim-model-approved');
    return taskResponse(task, c, res);
  }
  sub.status = 'Revision Required';
  comment(sub, c, 'Returned', `${stage}: ${parsed.data.note}`);
  task.status = 'Revision Required';
  task.reviewStage = 'Team Lead';
  task.revisions += 1;
  await logEntry(task, c, `Returned by ${stage}`, { fromStatus: 'Approved', toStatus: 'Revision Required', note: parsed.data.note });
  await task.save();
  await notifyAssignee(task, `Revision requested: ${taskTitle(task)}`, `${stage}: ${parsed.data.note}`, 'bim-revision-requested');
  return taskResponse(task, c, res);
}, { write: true });

// POST /api/bim-tl/tasks/:id/review/final {note} — final submission (task Completed).
export const finalizeTask = handle(async (req, res, c) => {
  const parsed = S.optionalNoteSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const t = await reviewTarget(req, res, c, (task) => task.status === 'Approved' && !['QA/QC', 'Peer Review'].includes(task.reviewStage), 'Only an approved model that has cleared QA/QC / Peer Review can be finalised.');
  if (!t) return undefined;
  const { task } = t;
  task.status = 'Completed';
  task.reviewStage = 'Final';
  task.completedAt = new Date();
  task.progressPct = 100;
  await logEntry(task, c, 'Final submission', { fromStatus: 'Approved', toStatus: 'Completed', note: parsed.data.note });
  await task.save();
  await notifyAssignee(task, `Final approval: ${taskTitle(task)}`, parsed.data.note || 'Final BIM deliverable submitted.', 'bim-final-approval');
  return taskResponse(task, c, res);
}, { write: true });

// ---- coordination & communication (§7) -----------------------------------------------------------------------
async function canSeeProject(c, projectId) {
  if (!OID.test(String(projectId ?? ''))) return false;
  if (await BimAllocation.exists({ project: projectId, ...(visibility(c) ?? {}) })) return true;
  return (await poolProjects()).some((p) => id(p) === String(projectId));
}

async function loadIssue(req, res, c) {
  if (!OID.test(req.params.id)) { bad(res, 'Issue not found.', 404); return null; }
  const issue = await BimIssue.findById(req.params.id).populate('project', 'name code jobNumber');
  if (!issue || !(await BimAllocation.exists({ project: id(issue.project), ...(visibility(c) ?? {}) }))) { bad(res, 'Issue not found.', 404); return null; }
  return issue;
}

async function issueResponse(issue, res, status = 200) {
  const fresh = await BimIssue.findById(issue._id).populate('project', 'name code jobNumber').lean();
  const names = await nameMap([[fresh.assignee, fresh.raisedByEmployee]]);
  return res.status(status).json({ item: shapeIssue(fresh, { names, today: istDayKey() }) });
}

const issueTitle = (i) => `${i.number}${i.project?.name ? ` (${i.project.name})` : ''}`;

// POST /api/bim-tl/issues — raise a query / clash / coordination issue / drawing request.
export const createIssue = handle(async (req, res, c) => {
  const parsed = S.issueCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const b = parsed.data;
  let alloc = b.allocation ? await visibleAllocation(c, b.allocation) : null;
  if (!alloc) alloc = await BimAllocation.findOne({ project: b.project, ...(visibility(c) ?? {}) }).sort({ createdAt: -1 });
  if (!alloc || id(alloc.project) !== b.project) return bad(res, 'Allocate this project to the BIM team first.', 404);
  let assignee;
  if (b.assignee) {
    assignee = await Employee.findOne({ _id: b.assignee, status: { $ne: 'Exited' } }).select('firstName middleName lastName empId').lean();
    if (!assignee) return bad(res, 'Pick the person responsible from the list.');
  }
  const project = await Project.findById(b.project).select('name code jobNumber').lean();
  const issue = await BimIssue.create({
    number: await nextNumber('bim-issue', 'BIMI'), project: b.project, allocation: alloc._id, task: b.task || undefined,
    type: b.type, title: b.title, element: b.element, discipline: b.discipline, description: b.description, priority: b.priority,
    status: assignee || b.team ? 'Reported' : 'Open', raisedBy: c.me._id, raisedByEmployee: c.emp?._id, raisedByName: c.byName,
    assignee: assignee?._id, assigneeName: assignee ? empName(assignee) : undefined, team: b.team, dueDate: asDate(b.dueDate),
    raisedNotifiedAt: new Date(),
    history: [{ by: c.me._id, byName: c.byName, action: `${b.type} raised`, toStatus: assignee || b.team ? 'Reported' : 'Open', note: `${b.element || 'Element not given'}${b.team ? ` · to ${b.team}` : ''}${assignee ? ` · responsible ${empName(assignee)}` : ''}` }],
  });
  if (assignee) await notifyEmployees([assignee._id], { title: `Coordination issue assigned to you: ${issue.number} (${project?.name ?? ''})`, detail: `${b.type} · ${b.element || ''} · ${b.description.slice(0, 200)}`, project: b.project, type: 'bim-issue-assigned' });
  return issueResponse(issue, res, 201);
}, { write: true });

// GET /api/bim-tl/issues?type=&status=&bucket=&project=&branch=&employee=&q=
export const listIssues = handle(async (req, res, c) => {
  const w = await world(c, { ...req.query, status: '' });
  const needle = String(req.query.q ?? '').trim().toLowerCase();
  let rows = w.issues.map((i) => shapeIssue(i, w));
  if (BIM_ISSUE_TYPES.includes(req.query.type)) rows = rows.filter((i) => i.type === req.query.type);
  if (BIM_ISSUE_STATUSES.includes(req.query.status)) rows = rows.filter((i) => i.status === req.query.status);
  if (req.query.unresolved) rows = rows.filter((i) => !i.done);
  if (DUE_BUCKETS.includes(req.query.bucket)) rows = rows.filter((i) => i.bucket === req.query.bucket);
  if (needle) rows = rows.filter((i) => [i.number, i.element, i.description, i.projectName, i.team, i.assignee?.name].some((v) => String(v ?? '').toLowerCase().includes(needle)));
  rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return res.json({ items: rows });
});

// GET /api/bim-tl/issues/:id — with the communication history.
export const getIssue = handle(async (req, res, c) => {
  if (!OID.test(req.params.id)) return bad(res, 'Issue not found.', 404);
  const issue = await BimIssue.findById(req.params.id).populate('project', 'name code jobNumber').lean();
  if (!issue || !(await BimAllocation.exists({ project: id(issue.project), ...(visibility(c) ?? {}) }))) return bad(res, 'Issue not found.', 404);
  const names = await nameMap([[issue.assignee, issue.raisedByEmployee]]);
  return res.json({ item: shapeIssue(issue, { names, today: istDayKey() }) });
});

// POST /api/bim-tl/issues/:id/assign {assignee, team, dueDate, note} — clash resolution responsibility.
export const assignIssue = handle(async (req, res, c) => {
  const issue = await loadIssue(req, res, c);
  if (!issue) return undefined;
  const parsed = S.issueAssignSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const b = parsed.data;
  if (!b.assignee && !b.team) return bad(res, 'Pick the person or the team responsible.');
  let assignee;
  if (b.assignee) {
    assignee = await Employee.findOne({ _id: b.assignee, status: { $ne: 'Exited' } }).select('firstName middleName lastName empId').lean();
    if (!assignee) return bad(res, 'Pick the person responsible from the list.');
    issue.assignee = assignee._id;
    issue.assigneeName = empName(assignee);
  }
  if (b.team !== undefined) issue.team = b.team;
  if (b.dueDate) issue.dueDate = asDate(b.dueDate);
  const from = issue.status;
  if (issue.status === 'Open') issue.status = 'Reported';
  await logEntry(issue, c, 'Responsibility assigned', { fromStatus: from, toStatus: issue.status, note: [assignee ? empName(assignee) : '', b.team, b.note].filter(Boolean).join(' · ') });
  await issue.save();
  if (assignee) await notifyEmployees([assignee._id], { title: `Coordination issue assigned to you: ${issueTitle(issue)}`, detail: `${issue.type} · ${issue.element || ''} · ${b.note || issue.description.slice(0, 200)}`, project: issue.project?._id, type: 'bim-issue-assigned' });
  return issueResponse(issue, res);
}, { write: true });

// POST /api/bim-tl/issues/:id/status {status, note}
export const setIssueStatus = handle(async (req, res, c) => {
  const issue = await loadIssue(req, res, c);
  if (!issue) return undefined;
  const parsed = S.issueStatusSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const from = issue.status;
  issue.status = parsed.data.status;
  issue.resolvedAt = parsed.data.status === 'Resolved' ? new Date() : parsed.data.status === 'Closed' ? issue.resolvedAt ?? new Date() : undefined;
  issue.closedAt = parsed.data.status === 'Closed' ? new Date() : undefined;
  await logEntry(issue, c, `Status changed to ${parsed.data.status}`, { fromStatus: from, toStatus: parsed.data.status, note: parsed.data.note });
  await issue.save();
  await notifyEmployees([issue.raisedByEmployee], { title: `Coordination response: ${issueTitle(issue)}`, detail: `${parsed.data.status}${parsed.data.note ? ` · ${parsed.data.note}` : ''}`, project: issue.project?._id, type: 'bim-coordination-response' });
  return issueResponse(issue, res);
}, { write: true });

// POST /api/bim-tl/issues/:id/comment {note} — remarks and instructions.
export const commentIssue = handle(async (req, res, c) => {
  const issue = await loadIssue(req, res, c);
  if (!issue) return undefined;
  const parsed = S.noteSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  issue.comments.push({ by: c.me._id, byName: c.byName, text: parsed.data.note });
  await logEntry(issue, c, 'Remark added', { note: parsed.data.note });
  await issue.save();
  await notifyEmployees([issue.raisedByEmployee, issue.assignee].filter((e) => e && id(e) !== id(c.emp)), { title: `Coordination response: ${issueTitle(issue)}`, detail: parsed.data.note, project: issue.project?._id, type: 'bim-coordination-response' });
  return issueResponse(issue, res);
}, { write: true });

// POST /api/bim-tl/issues/:id/files?kind=screenshots|corrected|comment (multipart files[])
export const addIssueFiles = handle(async (req, res, c) => {
  const issue = await loadIssue(req, res, c);
  if (!issue) { dropFiles(req.files); return undefined; }
  if (!req.files?.length) return bad(res, 'Choose at least one file.');
  const refs = req.files.map(refOf);
  const kind = ['screenshots', 'corrected', 'comment'].includes(req.query.kind) ? req.query.kind : 'screenshots';
  if (kind === 'corrected') issue.correctedScreenshots.push(...refs);
  else if (kind === 'screenshots') issue.screenshots.push(...refs);
  else issue.comments.push({ by: c.me._id, byName: c.byName, text: String(req.body?.note ?? '').slice(0, 2000), files: refs });
  await logEntry(issue, c, kind === 'corrected' ? 'Corrected model screenshots added' : 'Files added', { note: req.files.map((f) => f.originalname).join(', ') });
  await issue.save();
  return issueResponse(issue, res);
}, { write: true });

// ---- document & model management (§8) ------------------------------------------------------------------------
async function visibleProjectIds(c) {
  const alloc = await BimAllocation.distinct('project', visibility(c) ?? {});
  const pool = await poolProjects();
  return [...new Set([...alloc.map(id), ...pool.map(id)])];
}

// POST /api/bim-tl/files (multipart file + project, category, name, revision, remarks) — a new version supersedes the latest.
export const uploadFile = handle(async (req, res, c) => {
  const file = req.file;
  const fail = (message, status = 400) => { dropFiles(file); return bad(res, message, status); };
  if (!file) return bad(res, 'Choose the file to upload.');
  const parsed = S.fileUploadSchema.safeParse(req.body ?? {});
  if (!parsed.success) return fail(issueText(parsed.error));
  const b = parsed.data;
  if (!(await canSeeProject(c, b.project))) return fail('Project not found.', 404);
  const alloc = b.allocation ? await visibleAllocation(c, b.allocation) : await BimAllocation.findOne({ project: b.project, ...(visibility(c) ?? {}) }).sort({ createdAt: -1 });
  const previous = await BimFile.findOne({ project: b.project, category: b.category, name: b.name, isLatest: true });
  const doc = await BimFile.create({
    project: b.project, allocation: alloc?._id, category: b.category, name: b.name, revision: b.revision, remarks: b.remarks,
    version: (previous?.version ?? 0) + 1, supersedes: previous?._id,
    file: `bim/${file.filename}`, originalName: file.originalname, size: file.size, mime: file.mimetype,
    uploadedBy: c.me._id, uploadedByName: c.byName,
  });
  if (previous) await BimFile.updateOne({ _id: previous._id }, { $set: { isLatest: false, supersededBy: doc._id } });
  return res.status(201).json({ item: doc.toObject(), supersededVersion: previous?.version ?? null });
}, { write: true });

// GET /api/bim-tl/files?project=&category=&latest=1&q=
export const listFiles = handle(async (req, res, c) => {
  const visible = await visibleProjectIds(c);
  const filter = { project: { $in: visible } };
  if (OID.test(req.query.project ?? '')) filter.project = visible.includes(req.query.project) ? req.query.project : { $in: [] };
  if (BIM_FILE_CATEGORIES.includes(req.query.category)) filter.category = req.query.category;
  if (req.query.latest) filter.isLatest = true;
  const needle = String(req.query.q ?? '').trim();
  if (needle) filter.name = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const rows = await BimFile.find(filter).populate('project', 'name code jobNumber').sort({ createdAt: -1 }).limit(1000).lean();
  return res.json({ items: rows.map((f) => ({ ...f, projectName: f.project?.name || f.project?.code || '', projectId: id(f.project) })) });
});

// GET /api/bim-tl/files/:id/versions — upload history of one document, newest first.
export const fileVersions = handle(async (req, res, c) => {
  if (!OID.test(req.params.id)) return bad(res, 'File not found.', 404);
  const f = await BimFile.findById(req.params.id).lean();
  if (!f || !(await canSeeProject(c, f.project))) return bad(res, 'File not found.', 404);
  const rows = await BimFile.find({ project: f.project, category: f.category, name: f.name }).sort({ version: -1 }).lean();
  return res.json({ items: rows });
});

// POST /api/bim-tl/files/:id/approve — mark this revision as the approved one to model from.
export const approveFile = handle(async (req, res, c) => {
  if (!OID.test(req.params.id)) return bad(res, 'File not found.', 404);
  const f = await BimFile.findById(req.params.id);
  if (!f || !(await canSeeProject(c, f.project))) return bad(res, 'File not found.', 404);
  if (!f.isLatest) return bad(res, 'Only the latest version can be marked approved.', 409);
  await BimFile.updateMany({ project: f.project, category: f.category, name: f.name, _id: { $ne: f._id } }, { $set: { approved: false } });
  f.approved = true;
  f.approvedBy = c.me._id;
  f.approvedAt = new Date();
  await f.save();
  return res.json({ item: f.toObject() });
}, { write: true });

// GET /api/bim-tl/files/:id/download
export const downloadFile = handle(async (req, res, c) => {
  if (!OID.test(req.params.id)) return bad(res, 'File not found.', 404);
  const f = await BimFile.findById(req.params.id).lean();
  if (!f || !(await canSeeProject(c, f.project))) return bad(res, 'File not found.', 404);
  return sendDownload(res, f.file);
});

// GET /api/bim-tl/download/*splat — any stored BIM file (task / issue attachments) the TL may see.
export const downloadStored = handle(async (req, res, c) => {
  const stored = (req.params.splat ?? []).join('/');
  if (!stored.startsWith('bim/')) return bad(res, 'File not found.', 404);
  const [tasks, issues, files] = await Promise.all([
    BimTask.find({ $or: [{ 'attachments.file': stored }, { 'updates.screenshots.file': stored }, { 'submissions.modelFile.file': stored }, { 'submissions.ifcFile.file': stored }, { 'submissions.supportingDrawings.file': stored }] }).select('project').lean(),
    BimIssue.find({ $or: [{ 'screenshots.file': stored }, { 'correctedScreenshots.file': stored }, { 'comments.files.file': stored }] }).select('project').lean(),
    BimFile.find({ file: stored }).select('project').lean(),
  ]);
  for (const r of [...tasks, ...issues, ...files]) if (await canSeeProject(c, r.project)) return sendDownload(res, stored);
  return bad(res, 'File not found.', 404);
});

// ---- pending & follow-ups (§5) -----------------------------------------------------------------------------
export const FOLLOW_UP_KINDS = [
  'Project awaiting BIM allocation', 'Modelling activity pending', 'Activity pending', 'Model pending for Team Lead review',
  'Model pending for coordination', 'Unresolved clash', 'Awaiting revised structural drawings', 'Pending coordination clarification',
  'Pending QA/QC or Peer Review', 'Revision request awaiting action', 'Upcoming submission deadline', 'Overdue deliverable', 'Completed',
];
const SUBMIT_PENDING = ['Not Started', 'In Progress', 'Revision Required'];

function taskKind(t) {
  if (isDone(t) && !['QA/QC', 'Peer Review'].includes(t.reviewStage)) return 'Completed';
  if (REVIEW_QUEUE.includes(t.status)) return 'Model pending for Team Lead review';
  if (t.status === 'Coordination Pending') return 'Model pending for coordination';
  if (t.status === 'Approved') return 'Pending QA/QC or Peer Review';
  if (t.status === 'Revision Required') return 'Revision request awaiting action';
  return t.category === 'Modelling' ? 'Modelling activity pending' : 'Activity pending';
}

async function followUpData(c, f) {
  const w = await world(c, f);
  const pool = f.employee || f.status ? [] : await unallocatedPool(c, f);
  const weekEnd = istDayKey(new Date(Date.now() + 7 * 86400000));
  const rows = [];
  for (const t of w.tasks) {
    const done = isDone(t) && !['QA/QC', 'Peer Review'].includes(t.reviewStage);
    const flags = [];
    if (!done && SUBMIT_PENDING.includes(t.status) && t.dueDate && dayOf(t.dueDate) >= w.today && dayOf(t.dueDate) <= weekEnd) flags.push('Upcoming submission deadline');
    if (!done && t.category === 'Deliverables' && isOverdueTask(t, w.today)) flags.push('Overdue deliverable');
    rows.push({
      key: `task:${id(t._id)}`, refType: 'task', refId: id(t._id), kind: taskKind(t), flags,
      project: t.project?.name || t.project?.code || '', projectId: id(t.project), number: t.number, activity: t.activity,
      category: t.category, assignee: w.names.get(id(t.assignee))?.name || t.assigneeName || '',
      commitDate: t.assignedDate, origDue: t.origDue, dueDate: t.dueDate, revisedDue: t.dueRevisions?.length ? t.dueDate : null,
      status: t.status, done, bucket: dueBucket({ dueDate: t.dueDate, done }, w.today),
      remarks: t.followUp?.remarks || t.tlRemarks || '', actionTaken: t.followUp?.actionTaken || '', priority: t.priority,
    });
  }
  for (const i of w.issues) {
    const done = BIM_ISSUE_DONE.includes(i.status);
    const kind = done ? 'Completed' : i.type === 'Clash' ? 'Unresolved clash' : i.type === 'Drawing request' ? 'Awaiting revised structural drawings' : 'Pending coordination clarification';
    rows.push({
      key: `issue:${id(i._id)}`, refType: 'issue', refId: id(i._id), kind, flags: [], project: i.project?.name || i.project?.code || '',
      projectId: id(i.project), number: i.number, activity: `${i.type}: ${i.element || i.title || i.description.slice(0, 60)}`, category: 'Coordination',
      assignee: w.names.get(id(i.assignee))?.name || i.assigneeName || i.team || '', commitDate: i.createdAt, dueDate: i.dueDate, revisedDue: null,
      status: i.status, done, bucket: dueBucket({ dueDate: i.dueDate, done }, w.today), remarks: i.description, actionTaken: '', priority: i.priority,
    });
  }
  for (const p of pool) {
    rows.push({
      key: `pool:${id(p)}`, refType: 'project', refId: id(p), kind: 'Project awaiting BIM allocation', flags: [], project: p.name, projectId: id(p),
      number: p.jobNumber || p.code, activity: 'Allocate BIM Engineers / Modellers', category: '', assignee: '', commitDate: null, dueDate: null, revisedDue: null,
      status: 'Yet to be Assigned', done: false, bucket: 'Upcoming', remarks: p.branch || '', actionTaken: '', priority: '',
    });
  }
  const needle = String(f.q ?? '').trim().toLowerCase();
  const matches = (r) => (!f.kind || r.kind === f.kind || r.flags.includes(f.kind))
    && (!f.bucket || r.bucket === f.bucket)
    && (!needle || [r.project, r.activity, r.assignee, r.number].some((v) => String(v ?? '').toLowerCase().includes(needle)));
  const counts = bucketCounts(rows, (r) => ({ dueDate: r.dueDate, done: r.done }), w.today);
  const byKind = Object.fromEntries(FOLLOW_UP_KINDS.map((k) => [k, rows.filter((r) => r.kind === k || r.flags.includes(k)).length]));
  const shown = rows.filter(matches).sort((a, b) => (dayOf(a.dueDate) || '9999').localeCompare(dayOf(b.dueDate) || '9999'));
  return { rows: shown, counts, byKind, today: w.today };
}

// GET /api/bim-tl/follow-ups?bucket=Upcoming|Due Today|Overdue|Completed&kind=&q=&branch=&project=&employee=&stage=&from=&to=
export const followUps = handle(async (req, res, c) => {
  const data = await followUpData(c, req.query);
  return res.json({ items: data.rows, counts: data.counts, byKind: data.byKind, kinds: FOLLOW_UP_KINDS, today: data.today });
});

// ---- performance (§6) -----------------------------------------------------------------------------------------------
async function performanceData(c, f) {
  const w = await world(c, f);
  const allocById = new Map(w.allocations.map((a) => [id(a._id), a]));
  const stat = (tasks, issues = []) => {
    const done = tasks.filter(isDone);
    const submittedAt = (t) => t.firstSubmittedAt ?? t.submissions?.[0]?.date ?? null;
    const submitted = tasks.filter((t) => submittedAt(t));
    const onTime = submitted.filter((t) => !t.dueDate || dayOf(submittedAt(t)) <= dayOf(t.dueDate)).length;
    const lateOpen = tasks.filter((t) => !submittedAt(t) && isOverdueTask(t, w.today)).length;
    const prep = submitted.map((t) => (new Date(submittedAt(t)) - new Date(t.assignedDate ?? t.createdAt)) / 86400000).filter((d) => d >= 0);
    const modelling = tasks.filter((t) => t.category === 'Modelling');
    return {
      assigned: tasks.length, completed: done.length, pending: tasks.length - done.length,
      overdue: tasks.filter((t) => isOverdueTask(t, w.today)).length,
      completionPct: pct(done.length, tasks.length),
      modellingPct: modelling.length ? Math.round(avg(modelling.map((t) => (isDone(t) ? 100 : t.progressPct ?? 0)))) : 0,
      avgPrepDays: round1(avg(prep)),
      revisions: tasks.reduce((n, t) => n + (t.revisions ?? 0), 0),
      unresolvedIssues: issues.filter((i) => !BIM_ISSUE_DONE.includes(i.status)).length,
      onTime, delayed: submitted.length - onTime + lateOpen, submitted: submitted.length,
      projects: new Set(tasks.map((t) => id(t.project))).size,
    };
  };
  const emps = new Map();
  for (const t of w.tasks) if (t.assignee) emps.set(id(t.assignee), [...(emps.get(id(t.assignee)) ?? []), t]);
  for (const a of w.allocations) for (const e of [...a.engineers, ...a.modellers]) if (!emps.has(id(e))) emps.set(id(e), []);
  const employees = [...emps].map(([eid, tasks]) => ({
    employee: w.names.get(eid) ?? { _id: eid, name: '' },
    ...stat(tasks, w.issues.filter((i) => id(i.assignee) === eid || id(i.raisedByEmployee) === eid)),
    projects: new Set([...tasks.map((t) => id(t.project)), ...w.allocations.filter((a) => [...a.engineers, ...a.modellers].some((e) => id(e) === eid)).map((a) => id(a.project))]).size,
  })).filter((r) => r.employee.name).sort((a, b) => a.employee.name.localeCompare(b.employee.name));
  const group = (keyOf) => {
    const m = new Map();
    for (const t of w.tasks) m.set(keyOf(t), [...(m.get(keyOf(t)) ?? []), t]);
    return [...m].map(([name, tasks]) => ({ name, ...stat(tasks, w.issues.filter((i) => tasks.some((t) => id(t.project) === id(i.project)))) })).sort((a, b) => a.name.localeCompare(b.name));
  };
  return {
    totals: { ...stat(w.tasks, w.issues), projects: w.allocations.length, issues: w.issues.length },
    employees,
    byBranch: group((t) => allocById.get(id(t.allocation))?.branch || 'Not set'),
    byProject: group((t) => t.project?.name || t.project?.code || 'Project'),
  };
}

// GET /api/bim-tl/performance?branch=&project=&employee=&stage=&from=&to=
export const performance = handle(async (req, res, c) => res.json(await performanceData(c, req.query)));

// ---- escalation (§9) ---------------------------------------------------------------------------------------------------
const ESCALATABLE = { task: BimTask, issue: BimIssue, allocation: BimAllocation };

// POST /api/bim-tl/escalate {kind: task|issue|allocation, id, to: user id, reason}
export const escalate = handle(async (req, res, c) => {
  const parsed = S.escalateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const b = parsed.data;
  const target = await User.findOne({ _id: b.to, role: { $in: ESCALATION_ROLES }, isActive: { $ne: false } }).select('name role').lean();
  if (!target) return bad(res, 'Choose a Technical Director or the Design Management Head from the list.');
  const doc = await ESCALATABLE[b.kind].findById(b.id).populate('project', 'name code jobNumber');
  const allocId = b.kind === 'allocation' ? doc?._id : doc?.allocation;
  const projectId = id(doc?.project);
  const seen = doc && (allocId ? await visibleAllocation(c, allocId) : await BimAllocation.exists({ project: projectId, ...(visibility(c) ?? {}) }));
  if (!doc || !seen) return bad(res, 'Item not found.', 404);
  const label = b.kind === 'allocation' ? `${doc.number} · ${doc.scope?.slice(0, 80)}` : b.kind === 'task' ? `${doc.number} · ${doc.activity}` : `${doc.number} · ${doc.type}: ${doc.element || doc.description.slice(0, 80)}`;
  doc.escalations.push({ by: c.me._id, byName: c.byName, to: target._id, toName: target.name, reason: b.reason });
  await logEntry(doc, c, `Escalated to ${target.name}`, { note: b.reason });
  await doc.save();
  const project = doc.project?.name || doc.project?.code || '';
  await notifyUsers([target._id], { title: `BIM escalation${project ? ` (${project})` : ''}: ${label}`, detail: `${c.byName}: ${b.reason}`, project: projectId, type: 'bim-escalation' });
  return res.status(201).json({ item: { kind: b.kind, id: b.id, escalations: doc.escalations } });
}, { write: true });

// GET /api/bim-tl/escalations — everything the TL has escalated, newest first.
export const listEscalations = handle(async (req, res, c) => {
  const w = await world(c, {});
  const [tasks, issues] = await Promise.all([
    BimTask.find({ allocation: { $in: w.allocations.map((a) => a._id) }, 'escalations.0': { $exists: true } }).select('number activity project escalations').populate('project', 'name code jobNumber').lean(),
    BimIssue.find({ project: { $in: w.allocations.map((a) => a.project?._id) }, 'escalations.0': { $exists: true } }).select('number type element project escalations').populate('project', 'name code jobNumber').lean(),
  ]);
  const rows = [
    ...w.allocations.filter((a) => a.escalations?.length).map((a) => ({ kind: 'allocation', refId: id(a._id), number: a.number, label: a.scope?.slice(0, 80), project: a.project?.name || '', escalations: a.escalations })),
    ...tasks.map((t) => ({ kind: 'task', refId: id(t._id), number: t.number, label: t.activity, project: t.project?.name || '', escalations: t.escalations })),
    ...issues.map((i) => ({ kind: 'issue', refId: id(i._id), number: i.number, label: `${i.type} ${i.element || ''}`.trim(), project: i.project?.name || '', escalations: i.escalations })),
  ].flatMap((r) => r.escalations.map((e) => ({ ...e, kind: r.kind, refId: r.refId, number: r.number, label: r.label, project: r.project })));
  rows.sort((a, b) => new Date(b.at) - new Date(a.at));
  return res.json({ items: rows });
});

// ---- audit trail (§10) ---------------------------------------------------------------------------------------------------
// GET /api/bim-tl/audit?project=&limit= — every logged action across allocations, tasks, issues and documents.
export const audit = handle(async (req, res, c) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 300, 1), 1000);
  const pf = OID.test(req.query.project ?? '') ? { project: req.query.project } : {};
  const allocs = await BimAllocation.find({ ...(visibility(c) ?? {}), ...pf }).select('number project history').populate('project', 'name code jobNumber').lean();
  const allocIds = allocs.map((a) => a._id);
  const projectIds = [...new Set(allocs.map((a) => id(a.project)))];
  const [tasks, issues, files] = await Promise.all([
    BimTask.find({ allocation: { $in: allocIds } }).select('number activity project history').populate('project', 'name code jobNumber').lean(),
    BimIssue.find({ project: { $in: projectIds } }).select('number type project history').populate('project', 'name code jobNumber').lean(),
    BimFile.find({ project: { $in: projectIds } }).select('name category version project uploadedByName createdAt').populate('project', 'name code jobNumber').lean(),
  ]);
  const rows = [];
  const push = (kind, ref, project, h) => rows.push({ at: h.at, kind, ref, project: project?.name || project?.code || '', byName: h.byName || '', action: h.action, fromStatus: h.fromStatus, toStatus: h.toStatus, note: h.note });
  for (const a of allocs) for (const h of a.history) push('Allocation', a.number, a.project, h);
  for (const t of tasks) for (const h of t.history) push('Task', `${t.number} · ${t.activity}`, t.project, h);
  for (const i of issues) for (const h of i.history) push('Issue', `${i.number} · ${i.type}`, i.project, h);
  for (const f of files) push('Document', `${f.name} v${f.version}`, f.project, { at: f.createdAt, byName: f.uploadedByName, action: `Uploaded (${f.category})` });
  rows.sort((a, b) => new Date(b.at) - new Date(a.at));
  return res.json({ items: rows.slice(0, limit), total: rows.length });
});

// ---- PDF reports ------------------------------------------------------------------------------------------------------------
const fmtDay = (d) => dayOf(d) || '—';
// GET /api/bim-tl/reports/:type?format=pdf  (type: allocations | tasks | follow-ups | performance) — same filters as the screens.
export const report = handle(async (req, res, c) => {
  const { type } = req.params;
  const filename = `bim-${type}-${istDayKey()}.pdf`;
  if (type === 'allocations') {
    const w = await world(c, req.query);
    const rows = w.allocations.map((a) => shapeAllocation(a, w)).map((a) => ({
      number: a.number, project: a.projectName, branch: a.branch, stage: a.stage, engineer: a.engineers.map((e) => e?.name).join(', '),
      modeller: a.modellers.map((e) => e?.name).join(', '), priority: a.priority, target: fmtDay(a.targetDate), status: a.derivedStatus, progress: `${a.progressPct}%`,
    }));
    return sendTablePdf(res, { title: 'BIM project allocation', filename, columns: [{ key: 'number', label: 'No.' }, { key: 'project', label: 'Project', width: 2 }, { key: 'branch', label: 'Branch' }, { key: 'stage', label: 'Stage', width: 0.6 }, { key: 'engineer', label: 'BIM Engineer', width: 1.5 }, { key: 'modeller', label: 'BIM Modeller', width: 1.5 }, { key: 'priority', label: 'Priority', width: 0.7 }, { key: 'target', label: 'Target', width: 0.9 }, { key: 'status', label: 'Status', width: 1.1 }, { key: 'progress', label: 'Progress', width: 0.7 }], rows });
  }
  if (type === 'tasks') {
    const w = await world(c, req.query);
    const rows = w.tasks.map((t) => shapeTask(t, w)).map((t) => ({ number: t.number, project: t.projectName, category: t.category, activity: t.activity, assignee: t.assignee?.name ?? '', due: fmtDay(t.dueDate), priority: t.priority, status: t.status, bucket: t.bucket }));
    return sendTablePdf(res, { title: 'BIM tasks', filename, columns: [{ key: 'number', label: 'No.' }, { key: 'project', label: 'Project', width: 2 }, { key: 'category', label: 'Type' }, { key: 'activity', label: 'Activity', width: 2.5 }, { key: 'assignee', label: 'Assigned to', width: 1.5 }, { key: 'due', label: 'Due', width: 0.9 }, { key: 'priority', label: 'Priority', width: 0.7 }, { key: 'status', label: 'Status', width: 1.2 }, { key: 'bucket', label: 'Due state', width: 0.9 }], rows });
  }
  if (type === 'follow-ups') {
    const data = await followUpData(c, req.query);
    const rows = data.rows.map((r) => ({ project: r.project, kind: r.kind, activity: r.activity, assignee: r.assignee, commit: fmtDay(r.commitDate), due: fmtDay(r.dueDate), revised: fmtDay(r.revisedDue), status: r.status, bucket: r.bucket, remarks: [r.remarks, r.actionTaken && `Action: ${r.actionTaken}`].filter(Boolean).join(' | ') }));
    return sendTablePdf(res, { title: 'BIM pending & follow-ups', filename, columns: [{ key: 'project', label: 'Project', width: 1.6 }, { key: 'kind', label: 'Pending item', width: 1.6 }, { key: 'activity', label: 'Activity', width: 1.8 }, { key: 'assignee', label: 'Assigned to', width: 1.2 }, { key: 'commit', label: 'Committed', width: 0.9 }, { key: 'due', label: 'Due', width: 0.9 }, { key: 'revised', label: 'Revised due', width: 0.9 }, { key: 'status', label: 'Status', width: 1 }, { key: 'bucket', label: 'State', width: 0.8 }, { key: 'remarks', label: 'Remarks / action taken', width: 2 }], rows });
  }
  if (type === 'performance') {
    const data = await performanceData(c, req.query);
    const rows = data.employees.map((e) => ({ name: e.employee.name, projects: e.projects, assigned: e.assigned, completed: e.completed, pending: e.pending, overdue: e.overdue, pct: `${e.modellingPct}%`, prep: e.avgPrepDays, revisions: e.revisions, issues: e.unresolvedIssues, onTime: e.onTime, delayed: e.delayed }));
    return sendTablePdf(res, { title: 'BIM team performance', filename, columns: [{ key: 'name', label: 'Employee', width: 2 }, { key: 'projects', label: 'Projects', width: 0.7 }, { key: 'assigned', label: 'Assigned', width: 0.7 }, { key: 'completed', label: 'Completed', width: 0.8 }, { key: 'pending', label: 'Pending', width: 0.7 }, { key: 'overdue', label: 'Overdue', width: 0.7 }, { key: 'pct', label: 'Modelling %', width: 0.9 }, { key: 'prep', label: 'Avg prep (days)', width: 1 }, { key: 'revisions', label: 'Revisions', width: 0.8 }, { key: 'issues', label: 'Open issues', width: 0.9 }, { key: 'onTime', label: 'On time', width: 0.7 }, { key: 'delayed', label: 'Delayed', width: 0.7 }], rows });
  }
  return bad(res, 'Unknown report.', 404);
});
