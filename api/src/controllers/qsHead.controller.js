import * as XLSX from 'xlsx';
import { istDayKey } from '../config/attendance.js';
import { isSuperRole } from '../config/roles.js';
import { Employee } from '../models/Employee.js';
import { allocatedToYou, notify, userIdsForEmployees } from '../models/Notification.js';
import { Project } from '../models/Project.js';
import {
  QS_ACTIVITY_STATUSES, QS_ALLOCATION_STATUSES, QS_AWAITING_KINDS, QS_COORDINATION_KINDS, QS_DOC_CATEGORIES,
  QS_ESCALATION_ROLES, QS_PRIORITIES, QS_STAGES, QsAllocation,
} from '../models/QsAllocation.js';
import { QS_BOQ_ELEMENTS, QS_BOQ_FILE_CATEGORIES, QsBoq } from '../models/QsBoq.js';
import { User } from '../models/User.js';
import { mailLogLine, sendMail } from '../services/mailer.js';
import { bucketCounts, dueBucket } from '../utils/dueBuckets.js';
import { removeFile, sendDownload, uploadMany } from '../utils/storage.js';
import { sendTablePdf } from '../utils/tablePdf.js';
import {
  activitySchema, assignSchema, boqUpdateSchema, coordinationCreateSchema, coordinationUpdateSchema, documentFieldsSchema,
  escalateSchema, filterSchema, followUpCreateSchema, followUpUpdateSchema, headReviewSchema, reasonSchema,
  resolveEscalationSchema, submitSchema, tlReviewSchema,
} from '../validation/qsHead.schema.js';
import { qsAllocationAccess } from './qsAllocation.controller.js';

// 15 Dec 2026: QS Head dashboard (Structural quantity surveying / BOQ only).
//  - QS Head: every allocation, allocates to a QS Team Lead + QS Engineers, approves / returns BOQs.
//  - QS Team Lead: allocations where they are the Team Lead; reviews the engineers' BOQs.
//  - QS Engineer: allocations they are on; prepares and submits the BOQ.
//  - Directors / DMH / TD / ATD / AD: read-only (escalation recipients).
// Everything is written to the allocation's `log` (activity log + approval audit trail).
const OID = /^[0-9a-fA-F]{24}$/;
// 22 Dec 2026: QS works requests (flow 'works') live in the v1.0 dashboard (/api/qs-works).
const WORKS_ONLY = 'This request is managed in the QS Head Dashboard.';
const DAY_MS = 86400000;
const DEVIATION_PCT = 5;
const id = (v) => String(v?._id ?? v ?? '');
const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ').trim() || e?.empId || '';
const asDate = (day) => new Date(`${day}T00:00:00.000Z`);
const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const addDays = (day, n) => new Date(asDate(day).getTime() + n * DAY_MS);
const projectLabel = (p) => p?.name || p?.code || '';
const round1 = (n) => Math.round(n * 10) / 10;
const avg = (list) => (list.length ? round1(list.reduce((s, n) => s + n, 0) / list.length) : null);
const daysBetween = (a, b) => (new Date(b) - new Date(a)) / DAY_MS;

export const DASHBOARD_CARDS = [
  ['total', 'Total Projects Allotted'],
  ['yetToAllocate', 'Projects Yet to be Allocated'],
  ['inProgress', 'BOQ Preparation - In Progress'],
  ['pendingReview', 'BOQ Pending for Review'],
  ['pendingApproval', 'BOQ Pending for Approval'],
  ['revisionRequired', 'Revision Required'],
  ['approved', 'Approved BOQs'],
  ['overdue', 'Overdue Projects'],
  ['completed', 'Completed Projects'],
];

// Quantity-surveying checklist (structural quantity estimation, then BOQ preparation and verification).
export const ACTIVITY_TEMPLATE = [
  ['Structural Quantity Estimation', 'concrete', 'Concrete quantity calculations', 'm3'],
  ['Structural Quantity Estimation', 'reinforcement', 'Reinforcement steel quantity calculations', 'MT'],
  ['Structural Quantity Estimation', 'formwork', 'Formwork quantity calculations', 'm2'],
  ['Structural Quantity Estimation', 'footing', 'Footing and foundation quantities', 'm3'],
  ['Structural Quantity Estimation', 'column', 'Column quantities', 'm3'],
  ['Structural Quantity Estimation', 'beam', 'Beam quantities', 'm3'],
  ['Structural Quantity Estimation', 'slab', 'Slab quantities', 'm3'],
  ['Structural Quantity Estimation', 'shear-wall', 'Shear wall quantities', 'm3'],
  ['Structural Quantity Estimation', 'staircase', 'Staircase quantities', 'm3'],
  ['Structural Quantity Estimation', 'retaining-wall', 'Retaining wall quantities', 'm3'],
  ['Structural Quantity Estimation', 'other-elements', 'Other structural elements', ''],
  ['BOQ Preparation and Verification', 'boq-prepare', 'Preparation of structural BOQ', ''],
  ['BOQ Preparation and Verification', 'element-breakup', 'Element-wise quantity breakup', ''],
  ['BOQ Preparation and Verification', 'cross-verify', 'Drawing and BOQ cross-verification', ''],
  ['BOQ Preparation and Verification', 'reconcile', 'Quantity reconciliation', ''],
  ['BOQ Preparation and Verification', 'revision-compare', 'Revision-wise quantity comparison', ''],
  ['BOQ Preparation and Verification', 'deviation', 'Quantity deviation identification', ''],
  ['BOQ Preparation and Verification', 'final-boq', 'Final BOQ preparation and submission', ''],
].map(([group, key, label, unit]) => ({ group, key, label, unit }));

const DONE_STATES = ['Completed', 'Cancelled'];
const FINISHED = ['Approved', 'Completed', 'Cancelled'];
const PRE_SUBMIT = ['Allocated', 'Accepted', 'Not Started', 'In Progress', 'Revision Required'];
const BOQ_START_OK = ['Accepted', 'Not Started', 'In Progress', 'Revision Required'];
const OPEN_BOQ = ['Draft', 'With QS Team Lead', 'With QS Head'];
const isActive = (status) => !FINISHED.includes(status) && status !== 'On Hold';
const displayStatus = (s) => (s === 'Allocated' ? 'Yet to be assigned' : s);

const issue = (err) => err.issues?.[0]?.message ?? 'Invalid request.';
function parse(schema, body, res) {
  const r = schema.safeParse(body ?? {});
  if (!r.success) { res.status(400).json({ message: issue(r.error) }); return null; }
  return r.data;
}

// ---- access ------------------------------------------------------------
async function accessOf(user) {
  const a = await qsAllocationAccess(user);
  const observer = !a.qsMember && (QS_ESCALATION_ROLES.includes(user.role) || isSuperRole(user.role));
  if (!a.qsMember && !observer) return null;
  return { user, me: a.me, name: a.me?.name || 'Unknown user', emp: a.emp, myEmp: id(a.emp), head: !!a.qsHead, observer };
}
async function gate(req, res) {
  const c = await accessOf(req.user);
  if (!c) { res.status(403).json({ message: 'You do not have access to this area.' }); return null; }
  return c;
}
const scopeFilter = (c) => {
  if (c.head || c.observer) return {};
  return c.myEmp ? { $or: [{ qsTeamLead: c.myEmp }, { qsTeam: c.myEmp }] } : { _id: null };
};
function rolesOn(c, a) {
  return {
    head: c.head,
    observer: c.observer,
    tl: !!c.myEmp && id(a.qsTeamLead) === c.myEmp,
    engineer: !!c.myEmp && (a.qsTeam ?? []).some((m) => id(m) === c.myEmp),
  };
}
const canWrite = (r) => r.head || r.tl || r.engineer;

const populate = (q) => q
  .populate('project', 'name code jobNumber branch')
  .populate('allocatedBy', 'name')
  .populate('qsHead', 'firstName middleName lastName empId designation')
  .populate('qsTeamLead', 'firstName middleName lastName empId designation')
  .populate('qsTeam', 'firstName middleName lastName empId designation');

async function boqsFor(ids, full = false) {
  const q = QsBoq.find({ allocation: { $in: ids } }).sort({ version: 1 });
  if (!full) q.select('-elements -files -history');
  const rows = await q.lean();
  const map = new Map();
  for (const b of rows) {
    const k = id(b.allocation);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(b);
  }
  return map;
}

// ---- row shaping -------------------------------------------------------
function activityStats(a) {
  const merged = mergedActivities(a);
  const applicable = merged.filter((x) => x.status !== 'Not Applicable');
  const done = applicable.filter((x) => x.status === 'Completed').length;
  return { total: applicable.length, done, pct: applicable.length ? Math.round((done / applicable.length) * 100) : 0 };
}
function mergedActivities(a) {
  const have = new Map((a.activities ?? []).map((x) => [x.key, x]));
  return ACTIVITY_TEMPLATE.map((t) => {
    const x = have.get(t.key);
    return { key: t.key, group: t.group, label: t.label, unit: x?.unit ?? t.unit, status: x?.status ?? 'Not Started', quantity: x?.quantity ?? null, remarks: x?.remarks ?? '', updatedByName: x?.updatedByName ?? '', updatedAt: x?.updatedAt ?? null };
  });
}
const followUpDue = (f) => f.revisedDue ?? f.due;
const followUpBucket = (f, today) => dueBucket({ dueDate: followUpDue(f), done: f.status === 'Done' }, today);

function buildRow(c, a, boqs, today) {
  const latest = boqs.at(-1);
  const approvedBoq = [...boqs].reverse().find((b) => b.status === 'Approved');
  const roles = rolesOn(c, a);
  const open = !DONE_STATES.includes(a.status);
  const target = a.targetSubmissionDate ?? null;
  const bucket = dueBucket({ dueDate: target, done: FINISHED.includes(a.status) || a.status === 'On Hold' }, today);
  const openCoord = (a.coordination ?? []).filter((x) => x.status === 'Open');
  const hasOpenBoq = !!latest && OPEN_BOQ.includes(latest.status);
  const row = {
    _id: a._id,
    number: a.number,
    project: { _id: a.project?._id, name: projectLabel(a.project), code: a.project?.jobNumber || a.project?.code },
    workOrderNo: a.workOrderNo || a.project?.jobNumber || a.project?.code || '',
    branch: a.project?.branch || '',
    stage: a.stage,
    scope: a.scope,
    priority: a.priority ?? 'Medium',
    targetSubmissionDate: target,
    remarks: a.remarks || '',
    status: a.status,
    displayStatus: displayStatus(a.status),
    holdReason: a.status === 'On Hold' ? a.holdReason || '' : '',
    allocatedByName: a.allocatedByName || a.allocatedBy?.name || '',
    allocatedAt: a.createdAt,
    qsHead: a.qsHead ? { _id: a.qsHead._id ?? a.qsHead, name: empName(a.qsHead) || a.qsHeadName } : null,
    teamLead: a.qsTeamLead ? { _id: a.qsTeamLead._id, name: empName(a.qsTeamLead) } : null,
    engineers: (a.qsTeam ?? []).map((m) => ({ _id: m._id, name: empName(m), designation: m.designation })),
    latestBoq: latest ? { _id: latest._id, version: latest.version, status: latest.status, submittedAt: latest.submittedAt ?? null } : null,
    boqVersions: boqs.length,
    hasApprovedBoq: !!approvedBoq,
    revisions: boqs.filter((b) => ['Returned by TL', 'Returned by Head'].includes(b.status)).length,
    bucket,
    overdue: bucket === 'Overdue',
    completion: activityStats(a),
    openCoordination: openCoord.length,
    awaitingInputs: openCoord.some((x) => QS_AWAITING_KINDS.includes(x.kind)),
    openFollowUps: (a.followUps ?? []).filter((f) => f.status === 'Open').length,
    escalated: (a.escalations ?? []).some((e) => e.status === 'Open'),
    role: roles.head ? 'head' : roles.observer ? 'observer' : roles.tl ? 'tl' : 'engineer',
    can: {
      assign: roles.head && open,
      hold: roles.head && open && a.status !== 'On Hold',
      resume: roles.head && a.status === 'On Hold',
      complete: roles.head && a.status === 'Approved',
      escalate: roles.head && open,
      startBoq: roles.engineer && BOQ_START_OK.includes(a.status) && !hasOpenBoq && !approvedBoq,
      review: (roles.tl && latest?.status === 'With QS Team Lead') || (roles.head && latest?.status === 'With QS Head'),
      followUp: (roles.head || roles.tl) && open,
      coordinate: canWrite(roles) && open,
      upload: canWrite(roles) && open,
      activity: canWrite(roles) && isActive(a.status),
    },
  };
  return row;
}

const CARD_TESTS = {
  total: (r) => r.status !== 'Cancelled',
  yetToAllocate: (r) => !r.teamLead && !DONE_STATES.includes(r.status),
  inProgress: (r) => r.status === 'In Progress',
  pendingReview: (r) => ['Submitted for Review', 'Resubmitted'].includes(r.status),
  pendingApproval: (r) => r.status === 'Under Review',
  revisionRequired: (r) => r.status === 'Revision Required',
  approved: (r) => r.hasApprovedBoq && r.status !== 'Cancelled',
  overdue: (r) => r.overdue,
  completed: (r) => r.status === 'Completed',
};

async function loadScoped(c, today = istDayKey()) {
  const rows = await populate(QsAllocation.find({ ...scopeFilter(c), flow: { $ne: 'works' } }).sort({ createdAt: -1 }).limit(2000)).lean();
  const boqMap = await boqsFor(rows.map((a) => a._id));
  return rows.map((a) => ({ a, boqs: boqMap.get(id(a._id)) ?? [], row: buildRow(c, a, boqMap.get(id(a._id)) ?? [], today) }));
}

function cleanQuery(q) {
  const out = {};
  for (const [k, v] of Object.entries(q ?? {})) if (typeof v === 'string' && v.trim()) out[k] = v.trim();
  return out;
}
function applyFilters(entries, f) {
  return entries.filter(({ a, row }) => {
    if (f.branch && row.branch !== f.branch) return false;
    if (f.project && id(a.project) !== f.project) return false;
    if (f.tl && id(a.qsTeamLead) !== f.tl) return false;
    if (f.engineer && !(a.qsTeam ?? []).some((m) => id(m) === f.engineer)) return false;
    if (f.stage && a.stage !== f.stage) return false;
    if (f.status && !(f.status === row.status || f.status === row.displayStatus)) return false;
    if (f.from || f.to) {
      const d = dayOf(a.targetSubmissionDate ?? a.requiredBy ?? a.createdAt);
      if (f.from && d < f.from) return false;
      if (f.to && d > f.to) return false;
    }
    return true;
  });
}
function filterOptions(entries) {
  const uniq = (list) => [...new Map(list.filter((x) => x._id).map((x) => [id(x._id), x])).values()].sort((a, b) => a.name.localeCompare(b.name));
  return {
    branches: [...new Set(entries.map((e) => e.row.branch).filter(Boolean))].sort(),
    projects: uniq(entries.map((e) => ({ _id: e.row.project._id, name: e.row.project.name }))),
    tls: uniq(entries.map((e) => e.row.teamLead).filter(Boolean)),
    engineers: uniq(entries.flatMap((e) => e.row.engineers)),
    stages: QS_STAGES,
    statuses: QS_ALLOCATION_STATUSES,
  };
}
function parseFilters(req, res) {
  const r = filterSchema.safeParse(cleanQuery(req.query));
  if (!r.success) { res.status(400).json({ message: 'Invalid filter.' }); return null; }
  return r.data;
}
const levelOf = (c, entries) => (c.head ? 'head' : c.observer ? 'observer' : entries.some((e) => e.row.role === 'tl') ? 'tl' : 'engineer');

// ---- notifications / log -----------------------------------------------
const linkOf = (a) => ({ view: 'qs-head-dashboard', id: a._id });
async function tell(c, a, employees, title, detail, type = 'qs-head') {
  const users = (await userIdsForEmployees(employees.filter(Boolean))).filter((u) => u !== String(c.user.id));
  if (!users.length) return;
  await notify({ users, project: a.project?._id ?? a.project, link: linkOf(a), type, title, detail }).catch(() => {});
}
async function tellUsers(c, a, users, title, detail, type = 'qs-head') {
  const list = [...new Set(users.filter(Boolean).map(String))].filter((u) => u !== String(c.user.id));
  if (!list.length) return;
  await notify({ users: list, project: a.project?._id ?? a.project, link: linkOf(a), type, title, detail }).catch(() => {});
}
const logOf = (a, c, action, extra = {}) => a.log.push({ by: c.user.id, byName: c.name, action, ...extra });
const projectName = async (a) => projectLabel(a.project?.name ? a.project : await Project.findById(a.project).select('name code jobNumber').lean());

function moveStatus(a, c, status, action, note) {
  const from = a.status;
  if (from === status) return;
  a.status = status;
  if (status === 'Completed') a.completedAt = new Date();
  else if (from === 'Completed') a.completedAt = undefined;
  logOf(a, c, action, { fromStatus: from, toStatus: status, note });
}

// Automatic follow-up log: opened when work moves to someone, closed when they act.
function closeAuto(a, c, actionTaken) {
  for (const f of a.followUps) {
    if (f.auto && f.status === 'Open') { f.status = 'Done'; f.doneAt = new Date(); f.actionTaken = f.actionTaken || actionTaken; }
  }
}
function openAuto(a, { stage, due, remarks, owner, ownerName }) {
  a.followUps.push({ due, origDue: due, remarks, auto: true, stage, owner, ownerName, createdByName: 'System' });
}
const employeesOf = (a) => [a.qsTeamLead, ...(a.qsTeam ?? [])];

// ---- GET /meta ---------------------------------------------------------
export async function meta(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const out = {
      level: c.head ? 'head' : c.observer ? 'observer' : 'member',
      cards: DASHBOARD_CARDS.map(([key, label]) => ({ key, label })),
      stages: QS_STAGES,
      statuses: QS_ALLOCATION_STATUSES,
      priorities: QS_PRIORITIES,
      activityStatuses: QS_ACTIVITY_STATUSES,
      elements: QS_BOQ_ELEMENTS,
      fileCategories: QS_BOQ_FILE_CATEGORIES,
      docCategories: QS_DOC_CATEGORIES,
      coordinationKinds: QS_COORDINATION_KINDS,
      deviationPct: DEVIATION_PCT,
      teamLeads: [], engineers: [], escalateTo: [],
    };
    if (c.head) {
      const people = await Employee.find({ status: { $ne: 'Exited' }, $or: [{ department: /^\s*qs\s*$/i }, { designation: /\bqs\b/i }] })
        .select('firstName middleName lastName empId designation branch').sort({ firstName: 1 }).lean();
      const shape = (e) => ({ _id: e._id, name: empName(e), empId: e.empId, designation: e.designation, branch: e.branch, isLead: /lead|principal|head|manager/i.test(e.designation ?? '') });
      out.engineers = people.map(shape);
      out.teamLeads = people.map(shape).sort((x, y) => Number(y.isLead) - Number(x.isLead));
      const users = await User.find({ role: { $in: QS_ESCALATION_ROLES }, isActive: { $ne: false } }).select('name role').sort({ name: 1 }).lean();
      out.escalateTo = users.map((u) => ({ _id: u._id, name: u.name, role: u.role }));
    }
    return res.json(out);
  } catch (err) { return next(err); }
}

// ---- GET /dashboard ----------------------------------------------------
export async function dashboard(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const f = parseFilters(req, res);
    if (!f) return undefined;
    const today = istDayKey();
    const all = await loadScoped(c, today);
    const filtered = applyFilters(all, f);
    const cards = DASHBOARD_CARDS.map(([key, label]) => ({ key, label, count: filtered.filter((e) => CARD_TESTS[key](e.row)).length }));
    let shown = filtered;
    if (f.card) {
      if (!CARD_TESTS[f.card]) return res.status(400).json({ message: 'Unknown card.' });
      shown = filtered.filter((e) => CARD_TESTS[f.card](e.row));
    } else if (!f.status) shown = filtered.filter((e) => e.row.status !== 'Cancelled');
    return res.json({ level: levelOf(c, all), today, cards, items: shown.map((e) => e.row), filters: filterOptions(all) });
  } catch (err) { return next(err); }
}

// ---- allocation detail -------------------------------------------------
async function loadAlloc(c, req, res, { lean = false } = {}) {
  if (!OID.test(req.params.id)) { res.status(404).json({ message: 'Allocation not found.' }); return null; }
  const q = QsAllocation.findOne({ _id: req.params.id, ...scopeFilter(c) });
  const doc = lean ? await populate(q).lean() : await q;
  if (!doc) { res.status(404).json({ message: 'Allocation not found.' }); return null; }
  if (doc.flow === 'works' && req.method !== 'GET') { res.status(409).json({ message: WORKS_ONLY }); return null; }
  return doc;
}
// Populated lean copy for responses.
async function freshOf(a) {
  return populate(QsAllocation.findById(a._id)).lean();
}

function totalsOf(elements) {
  const map = new Map();
  for (const e of elements ?? []) {
    const k = `${e.element}||${e.unit ?? ''}`;
    const cur = map.get(k) ?? { element: e.element, unit: e.unit ?? '', quantity: 0, items: 0 };
    cur.quantity = round3(cur.quantity + e.quantity);
    cur.items += 1;
    map.set(k, cur);
  }
  return [...map.values()];
}
const round3 = (n) => Math.round(n * 1000) / 1000;

function boqView(c, a, b) {
  const roles = rolesOn(c, a);
  const hold = a.status === 'On Hold';
  const mine = !!c.myEmp && id(b.engineer) === c.myEmp;
  const draft = b.status === 'Draft' && roles.engineer && mine && !hold;
  return {
    ...b,
    files: (b.files ?? []).map(({ file, ...rest }) => rest),
    totals: totalsOf(b.elements),
    can: {
      edit: draft,
      submit: draft,
      tlReview: roles.tl && b.status === 'With QS Team Lead' && !hold,
      headReview: roles.head && b.status === 'With QS Head' && !hold,
      download: b.status === 'Approved',
    },
  };
}

function documentRecords(a, boqs) {
  const out = [];
  for (const d of a.documents ?? []) out.push({ _id: d._id, category: d.category, name: d.name, note: d.note, byName: d.byName, at: d.at, source: 'Project record', downloadable: true });
  for (const x of a.coordination ?? []) {
    for (const d of x.files ?? []) out.push({ _id: d._id, category: d.category || 'Structural drawings', name: d.name, note: `Coordination: ${x.subject}`, byName: d.byName, at: d.at, source: 'Coordination', downloadable: true });
  }
  for (const b of boqs) {
    for (const d of b.files ?? []) {
      out.push({ _id: d._id, category: d.category, name: d.name, note: `BOQ v${b.version}`, byName: d.byName, at: d.at, source: `BOQ v${b.version}`, downloadable: true });
      if (b.status === 'Approved' && d.category === 'BOQ Excel files') out.push({ _id: d._id, category: 'Approved final BOQ', name: d.name, note: `Approved BOQ v${b.version}`, byName: d.byName, at: b.approvedAt, source: `BOQ v${b.version}`, downloadable: true });
    }
    for (const [who, r] of [['Team Lead', b.tlReview], ['QS Head', b.headReview]]) {
      if (r?.remarks) out.push({ category: 'Review comments', name: `${who} review - v${b.version} (${r.decision})`, note: r.remarks, byName: r.byName, at: r.at, source: `BOQ v${b.version}`, downloadable: false });
    }
  }
  return out.sort((x, y) => new Date(y.at ?? 0) - new Date(x.at ?? 0));
}

// GET /api/qs-head/allocations/:id
export async function detail(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const a = await loadAlloc(c, req, res, { lean: true });
    if (!a) return undefined;
    const today = istDayKey();
    const boqs = await QsBoq.find({ allocation: a._id }).sort({ version: 1 }).lean();
    const light = boqs.map(({ elements, files, history, ...rest }) => rest);
    const row = buildRow(c, a, light, today);
    const log = [...(a.log ?? [])].reverse();
    return res.json({
      item: row,
      activities: mergedActivities(a),
      followUps: (a.followUps ?? []).map((f) => ({ ...f, effectiveDue: followUpDue(f), bucket: followUpBucket(f, today) })),
      escalations: a.escalations ?? [],
      coordination: (a.coordination ?? []).map((x) => ({ ...x, files: (x.files ?? []).map(({ file, ...rest }) => rest) })),
      documents: documentRecords(a, boqs),
      boqs: boqs.map((b) => boqView(c, a, b)),
      log,
    });
  } catch (err) { return next(err); }
}

// ---- allocate / reassign ----------------------------------------------
// POST /api/qs-head/allocations/:id/assign
export async function assign(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    if (!c.head) return res.status(403).json({ message: 'Only the QS Head allocates projects to the QS team.' });
    const b = parse(assignSchema, req.body, res);
    if (!b) return undefined;
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    if (DONE_STATES.includes(a.status)) return res.status(409).json({ message: `This allocation is ${a.status}.` });
    if (b.engineers.includes(b.qsTeamLead)) return res.status(400).json({ message: 'The QS Team Lead cannot also be assigned as an engineer.' });
    const wanted = [...new Set([b.qsTeamLead, ...b.engineers])];
    const people = await Employee.find({ _id: { $in: wanted }, status: { $ne: 'Exited' } }).select('firstName middleName lastName empId department designation').lean();
    const qsOnly = people.length === wanted.length && people.every((p) => /^\s*qs\s*$/i.test(p.department ?? '') || /\bqs\b/i.test(p.designation ?? ''));
    if (!qsOnly) return res.status(400).json({ message: 'Pick QS department members only.' });
    const byId = new Map(people.map((p) => [id(p), p]));
    const first = !a.qsTeamLead;
    const before = { tl: id(a.qsTeamLead), team: (a.qsTeam ?? []).map(id) };
    const addedEng = b.engineers.filter((e) => !before.team.includes(e));
    const removedEng = before.team.filter((e) => !b.engineers.includes(e));
    const tlChanged = before.tl !== b.qsTeamLead;
    const targetChanged = dayOf(a.targetSubmissionDate) !== b.targetSubmissionDate;
    a.qsTeamLead = b.qsTeamLead;
    a.qsTeam = b.engineers;
    a.priority = b.priority;
    a.targetSubmissionDate = asDate(b.targetSubmissionDate);
    if (b.workOrderNo !== undefined) a.workOrderNo = b.workOrderNo;
    if (b.remarks !== undefined) a.remarks = b.remarks;
    a.assignedAt ??= new Date();
    if (['Allocated', 'Accepted'].includes(a.status)) moveStatus(a, c, 'Not Started', 'Status -> Not Started', 'Allocated to the QS Team Lead and engineers.');
    if (!a.activities.length) a.activities = ACTIVITY_TEMPLATE.map((t) => ({ key: t.key, group: t.group, label: t.label, unit: t.unit, status: 'Not Started' }));
    const names = (ids) => ids.map((e) => empName(byId.get(e))).filter(Boolean).join(', ');
    const parts = [
      tlChanged ? `QS Team Lead: ${empName(byId.get(b.qsTeamLead))}` : '',
      addedEng.length ? `Engineers added: ${names(addedEng)}` : '',
      removedEng.length ? `Engineers removed: ${removedEng.length}` : '',
      `Priority: ${b.priority}`, `Target: ${b.targetSubmissionDate}`,
      b.remarks ? `Remarks: ${b.remarks}` : '',
    ].filter(Boolean);
    logOf(a, c, first ? 'Allocated to QS Team Lead' : 'Reassigned', { note: parts.join(' · ') });
    if (isActive(a.status) && !['Submitted for Review', 'Under Review', 'Resubmitted'].includes(a.status)) {
      // Keep one automatic "BOQ submission" follow-up pointing at the target date.
      const open = a.followUps.find((f) => f.auto && f.status === 'Open' && f.stage === 'BOQ submission');
      const due = asDate(b.targetSubmissionDate);
      const ownerName = empName(byId.get(b.qsTeamLead));
      if (!open) openAuto(a, { stage: 'BOQ submission', due, remarks: 'BOQ submission due', owner: b.qsTeamLead, ownerName });
      else if (targetChanged || tlChanged) { open.revisedDue = due; open.owner = b.qsTeamLead; open.ownerName = ownerName; open.remarks = 'BOQ submission due (target date revised)'; }
    }
    await a.save();
    const name = await projectName(a);
    if (tlChanged) {
      await tell(c, a, [b.qsTeamLead], allocatedToYou({ name }), `QS Team Lead · ${a.stage} · target ${b.targetSubmissionDate} · ${b.priority} priority`, 'qs-head-allocation');
    }
    await tell(c, a, addedEng, `New QS task: ${name} (${a.stage})`, `BOQ preparation · target ${b.targetSubmissionDate} · ${b.priority} priority`, 'qs-head-task');
    return res.status(first ? 201 : 200).json({ item: buildRow(c, await freshOf(a), (await boqsFor([a._id])).get(id(a._id)) ?? [], istDayKey()) });
  } catch (err) { return next(err); }
}

// POST /api/qs-head/allocations/:id/hold | /resume | /complete
export async function hold(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    if (!c.head) return res.status(403).json({ message: 'Only the QS Head puts a project on hold.' });
    const b = parse(reasonSchema, req.body, res);
    if (!b) return undefined;
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    if (DONE_STATES.includes(a.status) || a.status === 'On Hold') return res.status(409).json({ message: `This allocation is ${a.status}.` });
    a.statusBeforeHold = a.status;
    a.holdReason = b.reason;
    moveStatus(a, c, 'On Hold', 'Put on hold', b.reason);
    await a.save();
    await tell(c, a, [a.qsTeamLead, ...(a.qsTeam ?? [])], `QS project on hold: ${await projectName(a)}`, b.reason);
    return res.json({ item: buildRow(c, await freshOf(a), (await boqsFor([a._id])).get(id(a._id)) ?? [], istDayKey()) });
  } catch (err) { return next(err); }
}
export async function resume(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    if (!c.head) return res.status(403).json({ message: 'Only the QS Head resumes a project.' });
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    if (a.status !== 'On Hold') return res.status(409).json({ message: 'The allocation is not on hold.' });
    moveStatus(a, c, a.statusBeforeHold && a.statusBeforeHold !== 'On Hold' ? a.statusBeforeHold : 'In Progress', 'Resumed', req.body?.note);
    a.holdReason = undefined;
    await a.save();
    await tell(c, a, [a.qsTeamLead, ...(a.qsTeam ?? [])], `QS project resumed: ${await projectName(a)}`, '');
    return res.json({ item: buildRow(c, await freshOf(a), (await boqsFor([a._id])).get(id(a._id)) ?? [], istDayKey()) });
  } catch (err) { return next(err); }
}
export async function complete(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    if (!c.head) return res.status(403).json({ message: 'Only the QS Head completes a project.' });
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    if (a.status !== 'Approved') return res.status(409).json({ message: 'Approve the BOQ before marking the project completed.' });
    moveStatus(a, c, 'Completed', 'Completed', 'Final BOQ approved and issued.');
    closeAuto(a, c, 'Project completed');
    await a.save();
    await tell(c, a, employeesOf(a), `QS project completed: ${await projectName(a)}`, '', 'qs-head-approval');
    return res.json({ item: buildRow(c, await freshOf(a), (await boqsFor([a._id])).get(id(a._id)) ?? [], istDayKey()) });
  } catch (err) { return next(err); }
}

// ---- activities ----------------------------------------------------------
// PUT /api/qs-head/allocations/:id/activities/:key
export async function updateActivity(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const b = parse(activitySchema, req.body, res);
    if (!b) return undefined;
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    if (!canWrite(rolesOn(c, a))) return res.status(403).json({ message: 'Only the QS team on this project updates its activities.' });
    if (!isActive(a.status)) return res.status(409).json({ message: `The allocation is ${a.status}.` });
    const tpl = ACTIVITY_TEMPLATE.find((t) => t.key === req.params.key);
    if (!tpl) return res.status(404).json({ message: 'Activity not found.' });
    let x = a.activities.find((y) => y.key === tpl.key);
    if (!x) { a.activities.push({ key: tpl.key, group: tpl.group, label: tpl.label, unit: tpl.unit }); x = a.activities.at(-1); }
    const was = x.status;
    x.status = b.status;
    if (b.quantity !== undefined) x.quantity = b.quantity ?? undefined;
    if (b.unit !== undefined) x.unit = b.unit;
    if (b.remarks !== undefined) x.remarks = b.remarks;
    x.updatedBy = c.user.id; x.updatedByName = c.name; x.updatedAt = new Date();
    logOf(a, c, `Activity: ${tpl.label}`, { note: `${was} -> ${b.status}${b.quantity != null ? ` · ${b.quantity} ${b.unit ?? tpl.unit}` : ''}${b.remarks ? ` · ${b.remarks}` : ''}` });
    if (['Not Started', 'Accepted'].includes(a.status) && b.status !== 'Not Started') moveStatus(a, c, 'In Progress', 'Status -> In Progress', 'First activity started.');
    await a.save();
    return res.json({ activities: mergedActivities(a), completion: activityStats(a), status: a.status });
  } catch (err) { return next(err); }
}

// ---- BOQ ------------------------------------------------------------------
async function loadBoq(c, req, res) {
  if (!OID.test(req.params.boqId ?? req.params.id)) { res.status(404).json({ message: 'BOQ not found.' }); return null; }
  const b = await QsBoq.findById(req.params.boqId ?? req.params.id);
  const a = b ? await QsAllocation.findOne({ _id: b.allocation, ...scopeFilter(c) }) : null;
  if (!b || !a) { res.status(404).json({ message: 'BOQ not found.' }); return null; }
  if (a.flow === 'works' && req.method !== 'GET') { res.status(409).json({ message: WORKS_ONLY }); return null; }
  return { b, a };
}
const hist = (b, c, action, extra = {}) => b.history.push({ by: c.user.id, byName: c.name, action, ...extra });

// POST /api/qs-head/allocations/:id/boq — the engineer opens the next BOQ version.
export async function createBoq(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    if (!rolesOn(c, a).engineer) return res.status(403).json({ message: 'Only the QS Engineers on this project prepare the BOQ.' });
    if (a.status === 'On Hold') return res.status(409).json({ message: 'The allocation is on hold.' });
    if (!BOQ_START_OK.includes(a.status)) return res.status(409).json({ message: `A BOQ cannot be started while the allocation is ${displayStatus(a.status)}.` });
    const boqs = await QsBoq.find({ allocation: a._id }).sort({ version: 1 });
    const latest = boqs.at(-1);
    if (latest && OPEN_BOQ.includes(latest.status)) return res.status(409).json({ message: `BOQ v${latest.version} is still ${latest.status === 'Draft' ? 'a draft' : 'in review'}.` });
    if (latest?.status === 'Approved') return res.status(409).json({ message: 'The BOQ is already approved.' });
    const doc = await QsBoq.create({
      allocation: a._id, project: a.project, version: (latest?.version ?? 0) + 1, previous: latest?._id,
      engineer: c.myEmp, engineerName: c.name, status: 'Draft',
      elements: (latest?.elements ?? []).map((e) => ({ element: e.element, item: e.item, unit: e.unit, quantity: e.quantity, remarks: e.remarks })),
      history: [{ by: c.user.id, byName: c.name, action: `BOQ v${(latest?.version ?? 0) + 1} started`, toStatus: 'Draft', note: latest ? `Started from v${latest.version}.` : undefined }],
    }).catch((err) => { if (err?.code === 11000) return null; throw err; });
    if (!doc) return res.status(409).json({ message: 'Another BOQ version was just opened. Reload and try again.' });
    if (['Not Started', 'Accepted'].includes(a.status)) moveStatus(a, c, 'In Progress', 'Status -> In Progress', `BOQ v${doc.version} started.`);
    logOf(a, c, `BOQ v${doc.version} started`);
    await a.save();
    return res.status(201).json({ item: boqView(c, a, doc.toObject()) });
  } catch (err) { return next(err); }
}

// PUT /api/qs-head/boq/:boqId — element-wise quantity breakup (draft only).
export async function updateBoq(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const body = parse(boqUpdateSchema, req.body, res);
    if (!body) return undefined;
    const ctx = await loadBoq(c, req, res);
    if (!ctx) return undefined;
    const { b, a } = ctx;
    const view = boqView(c, a, b.toObject());
    if (!view.can.edit) return res.status(403).json({ message: 'Only the engineer who started this draft edits it.' });
    if (body.elements) b.elements = body.elements;
    if (body.remarks !== undefined) b.remarks = body.remarks;
    if (body.drawingVerified !== undefined) b.drawingVerified = body.drawingVerified;
    if (body.reconciled !== undefined) b.reconciled = body.reconciled;
    await b.save();
    return res.json({ item: boqView(c, a, b.toObject()) });
  } catch (err) { return next(err); }
}

const boqUpload = uploadMany('files', 'qs-head', 10, 25 * 1024 * 1024);
// The access check runs before multer, so nothing is stored for a login without QS access.
const withUpload = (handler) => async (req, res, next) => {
  try {
    if (!(await accessOf(req.user))) return res.status(403).json({ message: 'You do not have access to this area.' });
  } catch (err) { return next(err); }
  return boqUpload(req, res, (err) => (err ? next(err) : handler(req, res, next)));
};
const stored = (f) => `qs-head/${f.filename}`;
const discard = (req) => { for (const f of req.files ?? []) removeFile(stored(f)); };
const fileDocs = (req, c, category) => (req.files ?? []).map((f) => ({ name: f.originalname, file: stored(f), category, size: f.size, by: c.user.id, byName: c.name }));

// POST /api/qs-head/boq/:boqId/files — BOQ Excel, calculation sheets, drawings (draft only)
export const addBoqFiles = withUpload(async (req, res, next) => {
  try {
    const c = await gate(req, res);
    if (!c) { discard(req); return undefined; }
    const category = String(req.body?.category || 'BOQ Excel files');
    if (!QS_BOQ_FILE_CATEGORIES.includes(category)) { discard(req); return res.status(400).json({ message: 'Pick the file category.' }); }
    if (!req.files?.length) return res.status(400).json({ message: 'Choose a file to upload.' });
    const ctx = await loadBoq(c, req, res);
    if (!ctx) { discard(req); return undefined; }
    const { b, a } = ctx;
    if (!boqView(c, a, b.toObject()).can.edit) { discard(req); return res.status(403).json({ message: 'Only the engineer who started this draft attaches files.' }); }
    const docs = fileDocs(req, c, category);
    b.files.push(...docs);
    hist(b, c, 'Files attached', { note: `${category}: ${docs.map((d) => d.name).join(', ')}` });
    await b.save();
    return res.status(201).json({ item: boqView(c, a, b.toObject()) });
  } catch (err) { discard(req); return next(err); }
});

// DELETE /api/qs-head/boq/:boqId/files/:fileId
export async function removeBoqFile(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const ctx = await loadBoq(c, req, res);
    if (!ctx) return undefined;
    const { b, a } = ctx;
    if (!boqView(c, a, b.toObject()).can.edit) return res.status(403).json({ message: 'Only the engineer who started this draft removes files.' });
    const f = b.files.id(req.params.fileId);
    if (!f) return res.status(404).json({ message: 'File not found.' });
    removeFile(f.file);
    hist(b, c, 'File removed', { note: f.name });
    f.deleteOne();
    await b.save();
    return res.json({ item: boqView(c, a, b.toObject()) });
  } catch (err) { return next(err); }
}

// POST /api/qs-head/boq/:boqId/submit — engineer sends v<n> to the Team Lead.
export async function submitBoq(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const body = parse(submitSchema, req.body, res);
    if (!body) return undefined;
    const ctx = await loadBoq(c, req, res);
    if (!ctx) return undefined;
    const { b, a } = ctx;
    if (!boqView(c, a, b.toObject()).can.submit) return res.status(403).json({ message: 'Only the engineer who started this draft submits it.' });
    if (!b.elements.length) return res.status(400).json({ message: 'Add the element-wise quantity breakup before submitting.' });
    if (body.remarks !== undefined) b.remarks = body.remarks;
    const toTl = !!a.qsTeamLead;
    const to = toTl ? 'With QS Team Lead' : 'With QS Head';
    const from = b.status;
    b.status = to;
    b.submittedAt = new Date();
    hist(b, c, b.version > 1 ? 'Resubmitted' : 'Submitted', { fromStatus: from, toStatus: to, note: b.remarks });
    const resub = b.version > 1;
    moveStatus(a, c, toTl ? (resub ? 'Resubmitted' : 'Submitted for Review') : 'Under Review', resub ? `BOQ v${b.version} resubmitted` : `BOQ v${b.version} submitted`, b.remarks);
    closeAuto(a, c, `BOQ v${b.version} submitted`);
    openAuto(a, {
      stage: toTl ? 'TL review' : 'Head approval', due: addDays(istDayKey(), 2), remarks: `${toTl ? 'Team Lead review' : 'QS Head approval'} pending for BOQ v${b.version}`,
      owner: toTl ? a.qsTeamLead : a.qsHead, ownerName: toTl ? 'QS Team Lead' : 'QS Head',
    });
    await b.save();
    await a.save();
    const name = await projectName(a);
    const title = resub ? `BOQ resubmitted: ${name} (v${b.version})` : `BOQ submitted for review: ${name} (v${b.version})`;
    await tell(c, a, [toTl ? a.qsTeamLead : a.qsHead], title, `${c.name} · ${a.stage}`, resub ? 'qs-head-resubmission' : 'qs-head-review');
    return res.json({ item: boqView(c, a, b.toObject()), status: a.status });
  } catch (err) { return next(err); }
}

// POST /api/qs-head/boq/:boqId/tl-review {decision: forward|return, remarks}
export async function tlReview(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const body = parse(tlReviewSchema, req.body, res);
    if (!body) return undefined;
    const ctx = await loadBoq(c, req, res);
    if (!ctx) return undefined;
    const { b, a } = ctx;
    if (a.status === 'On Hold') return res.status(409).json({ message: 'The allocation is on hold.' });
    if (!rolesOn(c, a).tl) return res.status(403).json({ message: 'Only the QS Team Lead of this project reviews at this step.' });
    if (b.status !== 'With QS Team Lead') return res.status(409).json({ message: `BOQ v${b.version} is not with the Team Lead (${b.status}).` });
    const forward = body.decision === 'forward';
    const to = forward ? 'With QS Head' : 'Returned by TL';
    const from = b.status;
    b.status = to;
    b.tlReview = { decision: forward ? 'Forwarded to QS Head' : 'Returned for revision', remarks: body.remarks, by: c.user.id, byName: c.name, at: new Date() };
    hist(b, c, forward ? 'Team Lead forwarded to QS Head' : 'Team Lead returned for revision', { fromStatus: from, toStatus: to, note: body.remarks });
    moveStatus(a, c, forward ? 'Under Review' : 'Revision Required', forward ? `BOQ v${b.version} forwarded to QS Head` : `BOQ v${b.version} returned by Team Lead`, body.remarks);
    closeAuto(a, c, forward ? 'Team Lead forwarded to QS Head' : 'Team Lead returned for revision');
    if (forward) openAuto(a, { stage: 'Head approval', due: addDays(istDayKey(), 2), remarks: `QS Head approval pending for BOQ v${b.version}`, owner: a.qsHead, ownerName: 'QS Head' });
    else openAuto(a, { stage: 'Revision', due: addDays(istDayKey(), 3), remarks: `Revision of BOQ v${b.version} pending`, owner: b.engineer, ownerName: b.engineerName });
    await b.save();
    await a.save();
    const name = await projectName(a);
    if (forward) await tell(c, a, [a.qsHead], `BOQ submitted for approval: ${name} (v${b.version})`, `Forwarded by ${c.name}${body.remarks ? `: ${body.remarks}` : ''}`, 'qs-head-review');
    else await tell(c, a, [b.engineer], `Revision requested: ${name} (v${b.version})`, `${c.name}: ${body.remarks}`, 'qs-head-revision');
    return res.json({ item: boqView(c, a, b.toObject()), status: a.status });
  } catch (err) { return next(err); }
}

// POST /api/qs-head/boq/:boqId/head-review {decision: approve|return, remarks}
export async function headReview(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const body = parse(headReviewSchema, req.body, res);
    if (!body) return undefined;
    const ctx = await loadBoq(c, req, res);
    if (!ctx) return undefined;
    const { b, a } = ctx;
    if (!c.head) return res.status(403).json({ message: 'Only the QS Head approves or returns a BOQ at this step.' });
    if (a.status === 'On Hold') return res.status(409).json({ message: 'The allocation is on hold.' });
    if (b.status !== 'With QS Head') return res.status(409).json({ message: `BOQ v${b.version} is not with the QS Head (${b.status}).` });
    const approve = body.decision === 'approve';
    const to = approve ? 'Approved' : 'Returned by Head';
    const from = b.status;
    b.status = to;
    b.headReview = { decision: approve ? 'Approved' : 'Returned for revision', remarks: body.remarks, by: c.user.id, byName: c.name, at: new Date() };
    if (approve) b.approvedAt = new Date();
    hist(b, c, approve ? 'QS Head approved (final approval)' : 'QS Head returned for revision', { fromStatus: from, toStatus: to, note: body.remarks });
    moveStatus(a, c, approve ? 'Approved' : 'Revision Required', approve ? `BOQ v${b.version} approved` : `BOQ v${b.version} returned by QS Head`, body.remarks);
    closeAuto(a, c, approve ? 'BOQ approved' : 'QS Head returned for revision');
    if (!approve) openAuto(a, { stage: 'Revision', due: addDays(istDayKey(), 3), remarks: `Revision of BOQ v${b.version} pending`, owner: b.engineer, ownerName: b.engineerName });
    await b.save();
    await a.save();
    const name = await projectName(a);
    if (approve) {
      await tell(c, a, employeesOf(a), `BOQ approved: ${name} (v${b.version})`, `Final approval by ${c.name}${body.remarks ? `: ${body.remarks}` : ''}`, 'qs-head-approval');
      await tellUsers(c, a, [a.allocatedBy], `QS BOQ approved: ${name} (${a.stage})`, `Final approval by ${c.name}`, 'qs-head-approval');
    } else {
      await tell(c, a, [b.engineer, a.qsTeamLead], `Revision requested: ${name} (v${b.version})`, `${c.name}: ${body.remarks}`, 'qs-head-revision');
    }
    return res.json({ item: boqView(c, a, b.toObject()), status: a.status });
  } catch (err) { return next(err); }
}

// ---- compare / revisions / download ---------------------------------------
const keyOf = (e) => `${e.element}||${String(e.item).trim().toLowerCase()}||${String(e.unit ?? '').trim().toLowerCase()}`;
// Pure: revision-wise quantity comparison with deviation flags.
export function compareBoq(from, to, threshold = DEVIATION_PCT) {
  const prev = new Map((from?.elements ?? []).map((e) => [keyOf(e), e]));
  const next = new Map((to?.elements ?? []).map((e) => [keyOf(e), e]));
  const rows = [];
  for (const [k, e] of next) {
    const p = prev.get(k);
    if (!p) { rows.push({ element: e.element, item: e.item, unit: e.unit ?? '', from: null, to: e.quantity, delta: e.quantity, pct: null, change: 'Added', deviation: true }); continue; }
    const delta = round3(e.quantity - p.quantity);
    const pct = p.quantity ? round1((delta / p.quantity) * 100) : (delta ? null : 0);
    const change = delta === 0 ? 'Unchanged' : 'Changed';
    rows.push({ element: e.element, item: e.item, unit: e.unit ?? '', from: p.quantity, to: e.quantity, delta, pct, change, deviation: change === 'Changed' && (pct === null || Math.abs(pct) >= threshold) });
  }
  for (const [k, p] of prev) if (!next.has(k)) rows.push({ element: p.element, item: p.item, unit: p.unit ?? '', from: p.quantity, to: null, delta: -p.quantity, pct: -100, change: 'Removed', deviation: true });
  const byElement = new Map();
  for (const t of totalsOf(from?.elements)) byElement.set(`${t.element}||${t.unit}`, { element: t.element, unit: t.unit, from: t.quantity, to: 0 });
  for (const t of totalsOf(to?.elements)) {
    const k = `${t.element}||${t.unit}`;
    byElement.set(k, { element: t.element, unit: t.unit, from: byElement.get(k)?.from ?? 0, to: t.quantity });
  }
  const summary = {
    added: rows.filter((r) => r.change === 'Added').length,
    removed: rows.filter((r) => r.change === 'Removed').length,
    changed: rows.filter((r) => r.change === 'Changed').length,
    unchanged: rows.filter((r) => r.change === 'Unchanged').length,
    deviations: rows.filter((r) => r.deviation).length,
  };
  return {
    threshold, rows, summary,
    byElement: [...byElement.values()].map((e) => ({ ...e, delta: round3(e.to - e.from), pct: e.from ? round1(((e.to - e.from) / e.from) * 100) : null })),
  };
}

// GET /api/qs-head/allocations/:id/compare?from=<version>&to=<version>
export async function compare(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const a = await loadAlloc(c, req, res, { lean: true });
    if (!a) return undefined;
    const boqs = await QsBoq.find({ allocation: a._id }).sort({ version: 1 }).select('-files -history').lean();
    if (boqs.length < 2 && !req.query.from) return res.status(409).json({ message: 'There is only one BOQ version to compare.' });
    const pick = (v, fallback) => (v ? boqs.find((b) => b.version === Number(v) || id(b._id) === String(v)) : fallback);
    const from = pick(req.query.from, boqs.at(-2));
    const to = pick(req.query.to, boqs.at(-1));
    if (!from || !to) return res.status(404).json({ message: 'BOQ version not found.' });
    const meta = (b) => ({ _id: b._id, version: b.version, status: b.status, submittedAt: b.submittedAt, engineerName: b.engineerName });
    return res.json({ from: meta(from), to: meta(to), ...compareBoq(from, to) });
  } catch (err) { return next(err); }
}

// GET /api/qs-head/allocations/:id/revisions — revision history (every version and who did what)
export async function revisions(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const a = await loadAlloc(c, req, res, { lean: true });
    if (!a) return undefined;
    const boqs = await QsBoq.find({ allocation: a._id }).sort({ version: 1 }).select('-files').lean();
    return res.json({
      items: boqs.map((b) => ({
        _id: b._id, version: b.version, status: b.status, engineerName: b.engineerName, submittedAt: b.submittedAt, approvedAt: b.approvedAt,
        itemCount: b.elements?.length ?? 0, totals: totalsOf(b.elements), tlReview: b.tlReview ?? null, headReview: b.headReview ?? null, history: b.history ?? [],
      })),
    });
  } catch (err) { return next(err); }
}

// GET /api/qs-head/boq/:boqId/download?format=xlsx|pdf — approved BOQs only.
export async function downloadBoq(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const ctx = await loadBoq(c, req, res);
    if (!ctx) return undefined;
    const { b, a } = ctx;
    if (b.status !== 'Approved') return res.status(409).json({ message: 'Only an approved BOQ can be downloaded.' });
    const proj = await Project.findById(a.project).select('name code jobNumber branch').lean();
    const base = `BOQ-${a.number}-v${b.version}`;
    const rows = b.elements.map((e, i) => ({ sl: i + 1, element: e.element, item: e.item, unit: e.unit ?? '', quantity: e.quantity, remarks: e.remarks ?? '' }));
    if (String(req.query.format ?? 'xlsx') === 'pdf') {
      return sendTablePdf(res, {
        title: `Approved BOQ - ${projectLabel(proj)} (v${b.version})`,
        subtitle: `${a.number} | ${a.stage} | Approved ${dayOf(b.approvedAt)} by ${b.headReview?.byName ?? ''}`,
        filename: `${base}.pdf`, orientation: 'portrait',
        columns: [{ key: 'sl', label: 'SL', width: 0.4 }, { key: 'element', label: 'Element', width: 1.6 }, { key: 'item', label: 'Item', width: 3 }, { key: 'unit', label: 'Unit', width: 0.6 }, { key: 'quantity', label: 'Quantity', width: 1 }, { key: 'remarks', label: 'Remarks', width: 2 }],
        rows,
      });
    }
    const wb = XLSX.utils.book_new();
    const head = [
      ['Approved BOQ', projectLabel(proj)], ['Allocation', a.number], ['Stage', a.stage], ['Version', b.version],
      ['Approved on', dayOf(b.approvedAt)], ['Approved by', b.headReview?.byName ?? ''], [],
      ['SL', 'Element', 'Item', 'Unit', 'Quantity', 'Remarks'],
      ...rows.map((r) => [r.sl, r.element, r.item, r.unit, r.quantity, r.remarks]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(head), 'Approved BOQ');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
    logOf(a, c, `Downloaded approved BOQ v${b.version}`);
    await a.save();
    return res.send(buf);
  } catch (err) { return next(err); }
}

// ---- documents / files ------------------------------------------------------
// POST /api/qs-head/allocations/:id/documents — project-wise document record (multipart)
export const addDocument = withUpload(async (req, res, next) => {
  try {
    const c = await gate(req, res);
    if (!c) { discard(req); return undefined; }
    const fields = documentFieldsSchema.safeParse({ category: req.body?.category, ...(req.body?.note ? { note: req.body.note } : {}) });
    if (!fields.success) { discard(req); return res.status(400).json({ message: issue(fields.error) }); }
    if (!req.files?.length) return res.status(400).json({ message: 'Choose a file to upload.' });
    const a = await loadAlloc(c, req, res);
    if (!a) { discard(req); return undefined; }
    if (!canWrite(rolesOn(c, a))) { discard(req); return res.status(403).json({ message: 'Only the QS team on this project adds documents.' }); }
    const docs = fileDocs(req, c, fields.data.category).map((d) => ({ ...d, note: fields.data.note }));
    a.documents.push(...docs);
    logOf(a, c, 'Document added', { note: `${fields.data.category}: ${docs.map((d) => d.name).join(', ')}` });
    await a.save();
    const boqs = await QsBoq.find({ allocation: a._id }).select('-elements').lean();
    return res.status(201).json({ documents: documentRecords(a.toObject(), boqs) });
  } catch (err) { discard(req); return next(err); }
});

// GET /api/qs-head/allocations/:id/files/:fileId
export async function downloadFile(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const a = await loadAlloc(c, req, res, { lean: true });
    if (!a) return undefined;
    const fid = String(req.params.fileId);
    let hit = (a.documents ?? []).find((d) => id(d) === fid);
    for (const x of a.coordination ?? []) hit ??= (x.files ?? []).find((d) => id(d) === fid);
    if (!hit) {
      const boqs = await QsBoq.find({ allocation: a._id }).select('files').lean();
      for (const b of boqs) hit ??= (b.files ?? []).find((d) => id(d) === fid);
    }
    if (!hit) return res.status(404).json({ message: 'File not found.' });
    return sendDownload(res, hit.file, next);
  } catch (err) { return next(err); }
}

// ---- coordination with the Structural design team ----------------------------
// POST /api/qs-head/allocations/:id/coordination
export async function addCoordination(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const body = parse(coordinationCreateSchema, req.body, res);
    if (!body) return undefined;
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    if (!canWrite(rolesOn(c, a))) return res.status(403).json({ message: 'Only the QS team on this project raises coordination items.' });
    if (DONE_STATES.includes(a.status)) return res.status(409).json({ message: `The allocation is ${a.status}.` });
    a.coordination.push({ ...body, raisedBy: c.user.id, raisedByName: c.name });
    logOf(a, c, `Coordination raised: ${body.kind}`, { note: body.subject });
    await a.save();
    await tellUsers(c, a, [a.allocatedBy], `QS needs from Structural: ${body.kind} - ${await projectName(a)}`, `${body.subject}${body.details ? ` - ${body.details}` : ''} (by ${c.name})`, 'qs-head-coordination');
    return res.status(201).json({ coordination: a.toObject().coordination });
  } catch (err) { return next(err); }
}

// PUT /api/qs-head/allocations/:id/coordination/:cid — respond / resolve (+ optional files)
export const updateCoordination = withUpload(async (req, res, next) => {
  try {
    const c = await gate(req, res);
    if (!c) { discard(req); return undefined; }
    const body = coordinationUpdateSchema.safeParse({ status: req.body?.status, ...(req.body?.response ? { response: req.body.response } : {}) });
    if (!body.success) { discard(req); return res.status(400).json({ message: issue(body.error) }); }
    const a = await loadAlloc(c, req, res);
    if (!a) { discard(req); return undefined; }
    if (!canWrite(rolesOn(c, a))) { discard(req); return res.status(403).json({ message: 'Only the QS team on this project updates coordination items.' }); }
    const x = a.coordination.id(req.params.cid);
    if (!x) { discard(req); return res.status(404).json({ message: 'Coordination item not found.' }); }
    x.status = body.data.status;
    if (body.data.response !== undefined) x.response = body.data.response;
    if (body.data.status === 'Resolved') { x.resolvedAt = new Date(); x.resolvedByName = c.name; } else { x.resolvedAt = undefined; x.resolvedByName = undefined; }
    x.files.push(...fileDocs(req, c, String(req.body?.category || 'Structural drawings')));
    logOf(a, c, `Coordination ${body.data.status.toLowerCase()}: ${x.kind}`, { note: [x.subject, body.data.response].filter(Boolean).join(' - ') });
    await a.save();
    return res.json({ coordination: a.toObject().coordination.map((y) => ({ ...y, files: (y.files ?? []).map(({ file, ...rest }) => rest) })) });
  } catch (err) { discard(req); return next(err); }
});

// ---- follow-ups ---------------------------------------------------------------
// POST /api/qs-head/allocations/:id/follow-ups
export async function addFollowUp(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const body = parse(followUpCreateSchema, req.body, res);
    if (!body) return undefined;
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    const roles = rolesOn(c, a);
    if (!(roles.head || roles.tl)) return res.status(403).json({ message: 'Only the QS Head and the Team Lead add follow-ups.' });
    if (DONE_STATES.includes(a.status)) return res.status(409).json({ message: `The allocation is ${a.status}.` });
    let ownerName;
    if (body.owner) {
      const e = await Employee.findById(body.owner).select('firstName middleName lastName empId').lean();
      if (!e) return res.status(400).json({ message: 'Choose a valid owner.' });
      ownerName = empName(e);
    }
    a.followUps.push({ due: asDate(body.due), origDue: asDate(body.due), remarks: body.remarks, owner: body.owner, ownerName, createdBy: c.user.id, createdByName: c.name });
    logOf(a, c, 'Follow-up added', { note: `Due ${body.due}: ${body.remarks}` });
    await a.save();
    return res.status(201).json({ followUps: a.toObject().followUps });
  } catch (err) { return next(err); }
}

// PUT /api/qs-head/allocations/:id/follow-ups/:fid — action taken, revised deadline, close
export async function updateFollowUp(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const body = parse(followUpUpdateSchema, req.body, res);
    if (!body) return undefined;
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    const roles = rolesOn(c, a);
    if (!(roles.head || roles.tl)) return res.status(403).json({ message: 'Only the QS Head and the Team Lead update follow-ups.' });
    const f = a.followUps.id(req.params.fid);
    if (!f) return res.status(404).json({ message: 'Follow-up not found.' });
    const notes = [];
    if (body.actionTaken !== undefined) { f.actionTaken = body.actionTaken; notes.push(`Action taken: ${body.actionTaken}`); }
    if (body.remarks !== undefined) f.remarks = body.remarks;
    if (body.revisedDue) {
      if (!body.actionTaken && !body.remarks) return res.status(400).json({ message: 'Give the reason for the revised deadline in the remarks or action taken.' });
      f.revisedDue = asDate(body.revisedDue);
      f.overdueNotifiedFor = null;
      notes.push(`Revised deadline: ${body.revisedDue}`);
    }
    if (body.done === true && f.status === 'Open') { f.status = 'Done'; f.doneAt = new Date(); notes.push('Closed'); }
    if (body.done === false && f.status === 'Done') { f.status = 'Open'; f.doneAt = undefined; notes.push('Reopened'); }
    logOf(a, c, 'Follow-up updated', { note: notes.join(' · ') || undefined });
    await a.save();
    return res.json({ followUps: a.toObject().followUps.map((x) => ({ ...x, effectiveDue: followUpDue(x), bucket: followUpBucket(x, istDayKey()) })) });
  } catch (err) { return next(err); }
}

// GET /api/qs-head/pending — Pending & Follow-ups (+ the follow-up log with due buckets)
export async function pending(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const f = parseFilters(req, res);
    if (!f) return undefined;
    const today = istDayKey();
    const entries = applyFilters(await loadScoped(c, today), f).filter((e) => e.row.status !== 'Cancelled');
    const in7 = istDayKey(new Date(Date.now() + 7 * DAY_MS));
    const SECTIONS = [
      ['awaitingAllocation', 'Projects awaiting allocation', (r) => !r.teamLead && !DONE_STATES.includes(r.status)],
      ['boqPending', 'BOQ preparation pending', (r) => !!r.teamLead && ['Accepted', 'Not Started', 'In Progress'].includes(r.status)],
      ['withTeamLead', 'BOQs pending with Team Leads', (r) => ['Submitted for Review', 'Resubmitted'].includes(r.status)],
      ['withHead', 'BOQs pending with QS Head', (r) => r.status === 'Under Review'],
      ['revisionPending', 'Revision requests pending', (r) => r.status === 'Revision Required'],
      ['upcoming', 'Upcoming submission deadlines', (r) => isActive(r.status) && ['Upcoming', 'Due Today'].includes(r.bucket) && !!r.targetSubmissionDate && dayOf(r.targetSubmissionDate) <= in7],
      ['overdueSubmissions', 'Overdue BOQ submissions', (r) => r.overdue && PRE_SUBMIT.includes(r.status)],
      ['awaitingInputs', 'Projects awaiting structural drawings or design inputs', (r) => r.awaitingInputs && !DONE_STATES.includes(r.status)],
    ];
    const sections = SECTIONS.map(([key, label, test]) => {
      const items = entries.filter((e) => test(e.row)).map((e) => e.row);
      return { key, label, count: items.length, items };
    });
    const followUps = entries.flatMap(({ a, row }) => (a.followUps ?? []).map((x) => ({
      _id: x._id, allocation: a._id, number: a.number, project: row.project.name, branch: row.branch, stage: a.stage,
      teamLead: row.teamLead?.name ?? '', due: x.due, revisedDue: x.revisedDue ?? null, effectiveDue: followUpDue(x), remarks: x.remarks, actionTaken: x.actionTaken ?? '',
      auto: !!x.auto, followUpStage: x.stage ?? '', ownerName: x.ownerName ?? '', status: x.status, bucket: followUpBucket(x, today), createdByName: x.createdByName ?? '', canEdit: (row.role === 'head' || row.role === 'tl') && !DONE_STATES.includes(a.status),
    }))).sort((x, y) => new Date(x.effectiveDue) - new Date(y.effectiveDue));
    return res.json({ today, sections, followUps, buckets: bucketCounts(followUps, (x) => ({ dueDate: x.effectiveDue, done: x.status === 'Done' }), today) });
  } catch (err) { return next(err); }
}

// ---- escalation ----------------------------------------------------------------
// POST /api/qs-head/allocations/:id/escalate
export async function escalate(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    if (!c.head) return res.status(403).json({ message: 'Only the QS Head escalates delayed projects.' });
    const body = parse(escalateSchema, req.body, res);
    if (!body) return undefined;
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    if (DONE_STATES.includes(a.status)) return res.status(409).json({ message: `The allocation is ${a.status}.` });
    const target = await User.findOne({ _id: body.to, role: { $in: QS_ESCALATION_ROLES }, isActive: { $ne: false } }).select('name email role').lean();
    if (!target) return res.status(400).json({ message: 'Escalate to the Design Management Head or a Director.' });
    const name = await projectName(a);
    const subject = `QS escalation: ${name} (${a.number})`;
    const text = [
      `${c.name} (QS Head) has escalated a delayed QS project to you.`, '',
      `Project: ${name}`, `Allocation: ${a.number} - ${a.stage}`, `Status: ${displayStatus(a.status)}`,
      `Target submission date: ${dayOf(a.targetSubmissionDate) || 'not set'}`, `Reason: ${body.reason}`,
    ].join('\n');
    const mail = await sendMail({ to: [target.email], subject, text });
    a.escalations.push({ to: target._id, toName: target.name, toRole: target.role, reason: body.reason, by: c.user.id, byName: c.name, mail: mailLogLine(mail, subject) });
    logOf(a, c, `Escalated to ${target.name}`, { note: body.reason });
    await a.save();
    await notify({ users: [target._id], project: a.project?._id ?? a.project, link: linkOf(a), type: 'qs-head-escalation', title: subject, detail: `${c.name}: ${body.reason}` }).catch(() => {});
    return res.status(201).json({ escalations: a.toObject().escalations });
  } catch (err) { return next(err); }
}

// POST /api/qs-head/allocations/:id/escalations/:eid/resolve
export async function resolveEscalation(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    if (!c.head) return res.status(403).json({ message: 'Only the QS Head closes an escalation.' });
    const body = parse(resolveEscalationSchema, req.body, res);
    if (!body) return undefined;
    const a = await loadAlloc(c, req, res);
    if (!a) return undefined;
    const e = a.escalations.id(req.params.eid);
    if (!e) return res.status(404).json({ message: 'Escalation not found.' });
    e.status = 'Resolved'; e.resolvedAt = new Date(); e.resolution = body.resolution;
    logOf(a, c, `Escalation to ${e.toName} resolved`, { note: body.resolution });
    await a.save();
    return res.json({ escalations: a.toObject().escalations });
  } catch (err) { return next(err); }
}

// ---- team performance --------------------------------------------------------------
function allocStats(entries) {
  const total = entries.filter((e) => e.row.status !== 'Cancelled');
  const firstSub = (e) => e.boqs.find((b) => b.submittedAt)?.submittedAt;
  const onTime = []; const delayed = [];
  const today = istDayKey();
  for (const e of total) {
    const target = dayOf(e.a.targetSubmissionDate);
    if (!target) continue;
    const s = firstSub(e);
    if (s) (dayOf(s) <= target ? onTime : delayed).push(e);
    else if (target < today && isActive(e.row.status)) delayed.push(e);
  }
  const prep = total.map((e) => (e.a.assignedAt && firstSub(e) ? daysBetween(e.a.assignedAt, firstSub(e)) : null)).filter((n) => n !== null && n >= 0);
  const review = total.map((e) => {
    const ap = e.boqs.find((b) => b.status === 'Approved');
    return firstSub(e) && ap?.approvedAt ? daysBetween(firstSub(e), ap.approvedAt) : null;
  }).filter((n) => n !== null && n >= 0);
  const revisions = total.filter((e) => e.boqs.length).map((e) => e.row.revisions);
  const done = total.filter((e) => e.row.hasApprovedBoq || e.row.status === 'Completed').length;
  return {
    projects: total.length, approved: total.filter((e) => e.row.hasApprovedBoq).length, completed: total.filter((e) => e.row.status === 'Completed').length,
    completionPct: total.length ? Math.round((done / total.length) * 100) : 0,
    onTime: onTime.length, delayed: delayed.length,
    onTimePct: onTime.length + delayed.length ? Math.round((onTime.length / (onTime.length + delayed.length)) * 100) : null,
    avgPrepDays: avg(prep), avgReviewDays: avg(review), avgRevisions: avg(revisions),
    pending: total.filter((e) => !e.row.hasApprovedBoq && !DONE_STATES.includes(e.row.status)).length,
    overdue: total.filter((e) => e.row.overdue).length,
  };
}

// GET /api/qs-head/performance
export async function performance(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const f = parseFilters(req, res);
    if (!f) return undefined;
    const entries = applyFilters(await loadScoped(c), f).filter((e) => e.row.status !== 'Cancelled');
    const group = (keyOf2, nameOf) => {
      const map = new Map();
      for (const e of entries) for (const k of keyOf2(e)) { if (!map.has(k)) map.set(k, { name: nameOf(e, k), entries: [] }); map.get(k).entries.push(e); }
      return [...map.entries()];
    };
    const branchWise = group((e) => [e.row.branch || 'Unassigned'], (e, k) => k).map(([name, g]) => ({
      branch: name, ...allocStats(g.entries),
      yetToAllocate: g.entries.filter((e) => CARD_TESTS.yetToAllocate(e.row)).length,
      inProgress: g.entries.filter((e) => CARD_TESTS.inProgress(e.row)).length,
      inReview: g.entries.filter((e) => ['Submitted for Review', 'Under Review', 'Resubmitted'].includes(e.row.status)).length,
    })).sort((x, y) => x.branch.localeCompare(y.branch));
    const tlWise = group((e) => (e.row.teamLead ? [id(e.row.teamLead._id)] : []), (e) => e.row.teamLead.name).map(([k, g]) => ({
      employee: k, name: g.name, engineers: new Set(g.entries.flatMap((e) => e.row.engineers.map((x) => id(x._id)))).size, ...allocStats(g.entries),
    })).sort((x, y) => x.name.localeCompare(y.name));
    const engineerWise = group((e) => e.row.engineers.map((x) => id(x._id)), (e, k) => e.row.engineers.find((x) => id(x._id) === k)?.name).map(([k, g]) => {
      const own = g.entries.flatMap((e) => e.boqs.filter((b) => id(b.engineer) === k && b.submittedAt).map((b) => ({ e, b })));
      const first = own.filter(({ e, b }) => b.version === (e.boqs.find((x) => id(x.engineer) === k && x.submittedAt)?.version));
      const onTime = first.filter(({ e, b }) => e.a.targetSubmissionDate && dayOf(b.submittedAt) <= dayOf(e.a.targetSubmissionDate)).length;
      const late = first.filter(({ e, b }) => e.a.targetSubmissionDate && dayOf(b.submittedAt) > dayOf(e.a.targetSubmissionDate)).length;
      const pendingWorkload = g.entries.filter((e) => !e.row.hasApprovedBoq && !DONE_STATES.includes(e.row.status)).length;
      return {
        employee: k, name: g.name, assigned: g.entries.length, pendingWorkload,
        boqsSubmitted: own.length, approved: own.filter(({ b }) => b.status === 'Approved').length, onTime, delayed: late,
        overdue: g.entries.filter((e) => e.row.overdue).length,
      };
    }).sort((x, y) => x.name.localeCompare(y.name));
    const visibleEngineers = c.head || c.observer || rolesOnAny(entries, 'tl') ? engineerWise : engineerWise.filter((x) => x.employee === c.myEmp);
    return res.json({ overall: allocStats(entries), branchWise, tlWise, engineerWise: visibleEngineers, workload: visibleEngineers.map((x) => ({ name: x.name, pending: x.pendingWorkload })) });
  } catch (err) { return next(err); }
}
const rolesOnAny = (entries, role) => entries.some((e) => e.row.role === role);

// GET /api/qs-head/audit — activity log and approval audit trail
export async function audit(req, res, next) {
  try {
    const c = await gate(req, res);
    if (!c) return undefined;
    const f = parseFilters(req, res);
    if (!f) return undefined;
    const entries = applyFilters(await loadScoped(c), f);
    const approval = /submitted|resubmitted|forwarded|returned|approved|revision|completed/i;
    const items = entries.flatMap(({ a, row }) => (a.log ?? []).map((l) => ({
      _id: l._id, at: l.at, byName: l.byName, action: l.action, fromStatus: l.fromStatus, toStatus: l.toStatus, note: l.note,
      allocation: a._id, number: a.number, project: row.project.name, approval: approval.test(l.action),
    }))).sort((x, y) => new Date(y.at) - new Date(x.at));
    return res.json({ items: items.slice(0, 1000), total: items.length });
  } catch (err) { return next(err); }
}
