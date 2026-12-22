// 22 Dec 2026: shared rules for QS works requests (flow 'works'): access, shaping, status recalculation, notices.
import { istDayKey } from '../config/attendance.js';
import { isSuperRole } from '../config/roles.js';
import { STAGE_FINAL_APPROVER_EMAILS } from '../config/stageApproval.js';
import { qsAllocationAccess } from '../controllers/qsAllocation.controller.js';
import { notify, userIdsForEmployees } from '../models/Notification.js';
import { QsAllocation } from '../models/QsAllocation.js';
import { QsWorkItem } from '../models/QsWorkItem.js';
import { User } from '../models/User.js';
import {
  ACTION_STATUSES, QS_WORKS, applicable, delayUnexplained, isItemOverdue, isRequestOverdue, pendingWith, requestStatusFromItems,
} from '../utils/qsWorkRules.js';
import { sendMail } from './mailer.js';

export const DAY_MS = 86400000;
export const RETURNED = 'Returned to Structural Design';
export const CHECK_STATUSES = ['Submitted', 'Resubmitted'];
export const LOCKED_STATUSES = [...ACTION_STATUSES, 'Cancelled'];
export const STALE = 'This work was changed by someone else. Refresh and try again.';
const OID = /^[0-9a-fA-F]{24}$/;

export const id = (v) => String(v?._id ?? v ?? '');
export const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ').trim() || e?.empId || '';
export const projectName = (p) => p?.name || p?.code || '';
export const isoDay = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
export const toDate = (day) => new Date(`${day}T00:00:00.000Z`);
export const today = () => istDayKey(new Date());
export const addDays = (day, n) => isoDay(toDate(day).getTime() + n * DAY_MS);
export const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / DAY_MS);
export const round = (n, places = 1) => Math.round(n * 10 ** places) / 10 ** places;
export const clip = (s, max = 2000) => (s && s.length > max ? `${s.slice(0, max - 1)}…` : s);

// ---- errors -------------------------------------------------------------
export const fail = (status, message) => Object.assign(new Error(message), { status, expected: true });
export const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err?.expected) return res.status(err.status).json({ message: err.message });
    return next(err);
  }
  return undefined;
};
export function parse(schema, body) {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw fail(400, r.error.issues?.[0]?.message ?? 'Invalid request.');
  return r.data;
}
export const needId = (value, what) => {
  if (!OID.test(String(value ?? ''))) throw fail(404, `${what} not found.`);
  return String(value);
};

// ---- access -------------------------------------------------------------
// head: everything. management: read-only everything. tl: own allocations. engineer: own works.
export async function worksAccess(user) {
  const a = await qsAllocationAccess(user);
  const email = String(user?.email ?? '').trim().toLowerCase();
  const management = isSuperRole(user?.role) || user?.role === 'design_mgmt_head' || STAGE_FINAL_APPROVER_EMAILS.includes(email);
  const level = a.qsHead ? 'head' : management ? 'management' : a.allocate ? 'tl' : a.qsMember ? 'engineer' : null;
  if (!level) throw fail(403, 'You do not have access to this area.');
  return {
    level,
    canAllocate: !!a.allocate,
    qsMember: !!a.qsMember,
    userId: id(user.id),
    name: a.me?.name || 'Unknown user',
    emp: a.emp ?? null,
    myEmp: id(a.emp),
  };
}
export async function screenAccess(user) {
  const c = await worksAccess(user);
  if (c.level === 'engineer') throw fail(403, 'QS engineers work from My QS Works.');
  return c;
}
export async function headAccess(user, what = 'does this') {
  const c = await worksAccess(user);
  if (c.level !== 'head') throw fail(403, `Only the QS Head ${what}.`);
  return c;
}
export const requestScope = (c) => (c.level === 'tl' ? { flow: 'works', allocatedBy: c.userId } : { flow: 'works' });

export function assertUnlocked(request) {
  if (!LOCKED_STATUSES.includes(request.status)) return;
  const why = {
    'On Hold': 'is on hold', [RETURNED]: 'has been returned to Structural Design', Completed: 'is completed', Cancelled: 'is cancelled',
  }[request.status];
  throw fail(409, `This request ${why}. Its works are read-only.`);
}

export async function findRequest(requestId, select = '-activities') {
  const doc = await QsAllocation.findOne({ _id: needId(requestId, 'Request'), flow: 'works' }).select(select).lean();
  if (!doc) throw fail(404, 'Request not found.');
  return doc;
}

// ---- shaping ------------------------------------------------------------
export const projectRef = (p) => ({ _id: p?._id ?? null, name: projectName(p), code: p?.jobNumber || p?.code || '' });
const person = (v, name) => (v ? { _id: v._id ?? v, name: name ?? v.name ?? '' } : null);
const ORDER = new Map(QS_WORKS.map((w, i) => [w.no, i]));
export const byWorkNo = (a, b) => ORDER.get(a.workNo) - ORDER.get(b.workNo);

export function itemShape(i, project, day = today()) {
  const overdue = isItemOverdue(i, day);
  return {
    _id: i._id,
    requestId: i.request,
    project: projectRef(project),
    workNo: i.workNo,
    stageNo: i.stageNo,
    stage: i.stage,
    name: i.name,
    status: i.status,
    revisionNo: i.revisionNo ?? 0,
    engineer: i.engineer ? { _id: i.engineer, name: i.engineerName || '' } : null,
    startDate: i.startDate ?? null,
    targetDate: i.targetDate ?? null,
    instructions: i.instructions ?? '',
    startedAt: i.startedAt ?? null,
    submittedAt: i.submittedAt ?? null,
    approvedAt: i.approvedAt ?? null,
    engineerNote: i.engineerNote ?? '',
    outputLink: i.outputLink ?? '',
    selfCheckedAt: i.selfCheckedAt ?? null,
    lateReason: i.lateReason ?? '',
    headRemark: i.headRemark ?? '',
    progress: i.progress ?? 0,
    hours: round(i.hours ?? 0, 2),
    delay: i.delayReason
      ? { reason: i.delayReason, expected: i.delayExpected ?? null, details: i.delayDetails ?? '', reportedAt: i.delayReportedAt ?? null }
      : null,
    delayExpected: i.delayExpected ?? null,
    overdue,
    daysLate: overdue ? daysBetween(isoDay(i.targetDate), day) : 0,
    delayUnexplained: delayUnexplained(i, day),
  };
}

export const requestRef = (r) => ({ _id: r._id, number: r.number, stage: r.stage });

export function requestRow(c, r, items, day = today()) {
  const rows = applicable(items);
  const counts = {
    applicable: rows.length,
    approved: rows.filter((i) => i.status === 'Approved').length,
    awaitingCheck: rows.filter((i) => CHECK_STATUSES.includes(i.status)).length,
    unallotted: rows.filter((i) => i.status === 'Not started' && !i.engineer).length,
  };
  const overdue = isRequestOverdue(r, day);
  const p = r.project;
  const head = c.level === 'head';
  const locked = LOCKED_STATUSES.includes(r.status);
  const closed = ['Completed', 'Cancelled'].includes(r.status);
  const engineers = new Map(items.filter((i) => i.engineer).map((i) => [id(i.engineer), { _id: i.engineer, name: i.engineerName || '' }]));
  return {
    _id: r._id,
    requestId: r._id,
    flow: 'works',
    number: r.number,
    project: {
      ...projectRef(p),
      workOrderNo: r.workOrderNo || p?.jobNumber || '',
      branch: p?.branch || '',
      client: p?.clientName || p?.contacts?.client?.company || p?.contacts?.client?.name || '',
    },
    stage: r.stage,
    status: r.status,
    priority: r.priority || 'Medium',
    requiredBy: r.requiredBy ?? null,
    overdue,
    daysLate: overdue ? daysBetween(isoDay(r.requiredBy), day) : 0,
    allocatedBy: person(r.allocatedBy, r.allocatedBy?.name || r.allocatedByName || ''),
    allocatedOn: r.createdAt ?? null,
    scope: r.scope,
    engineers: [...engineers.values()].sort((a, b) => a.name.localeCompare(b.name)),
    counts,
    pendingWith: pendingWith(r.status, {
      hasUnallotted: counts.unallotted > 0,
      awaitingInput: [RETURNED, 'Completed', 'Cancelled'].includes(r.status) ? '' : r.awaitingInput,
    }),
    awaitingInput: r.awaitingInput ?? '',
    approvedOn: r.approvedOn ?? null,
    returnedOn: r.returnedOn ?? null,
    returnNote: r.returnNote ?? '',
    returnedByName: r.returnedByName ?? '',
    acknowledgedOn: r.acknowledgedOn ?? null,
    can: {
      allot: head && !locked,
      settings: head && !closed && r.status !== RETURNED,
      hold: head && !locked,
      resume: head && r.status === 'On Hold',
      return: head && r.status === 'All Works Approved',
      acknowledge: r.status === RETURNED && id(r.allocatedBy) === c.userId,
      delete: head && !closed,
      escalate: head && !closed,
    },
  };
}

export const PROJECT_FIELDS = 'name code jobNumber branch clientName contacts.client';
export const populateRequest = (q) => q.populate('project', PROJECT_FIELDS).populate('allocatedBy', 'name');

export async function itemsByRequest(requestIds) {
  const items = await QsWorkItem.find({ request: { $in: requestIds } }).lean();
  const map = new Map();
  for (const i of items.sort(byWorkNo)) {
    const k = id(i.request);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(i);
  }
  return map;
}

export async function rowOf(c, requestId) {
  const [r, items] = await Promise.all([
    populateRequest(QsAllocation.findById(requestId).select('-log -activities')).lean(),
    QsWorkItem.find({ request: requestId }).lean(),
  ]);
  return requestRow(c, r, items.sort(byWorkNo));
}

// ---- filters ------------------------------------------------------------
export function parseFilters(query) {
  const f = {};
  for (const k of ['branch', 'tl', 'engineer', 'stage', 'status', 'from', 'to', 'q']) {
    const v = query?.[k];
    if (typeof v === 'string' && v.trim()) f[k] = v.trim();
  }
  if ((f.tl && !OID.test(f.tl)) || (f.engineer && !OID.test(f.engineer)) || [f.from, f.to].some((d) => d && !/^\d{4}-\d{2}-\d{2}$/.test(d))) {
    throw fail(400, 'Invalid filter.');
  }
  return f;
}

// Visible requests after the filter bar, each with its works and row. `mine` is the works the engineer filter keeps.
export async function loadRequests(c, query, { extra = '', includeCancelled = false } = {}) {
  const f = parseFilters(query);
  const day = today();
  const and = [requestScope(c)];
  if (!includeCancelled) and.push({ status: { $ne: 'Cancelled' } });
  if (f.status) and.push({ status: f.status });
  if (f.stage) and.push({ stage: f.stage });
  if (f.tl) and.push({ allocatedBy: f.tl });
  const dropped = ['activities', 'log', 'followUps', 'escalations', 'coordination', 'documents'].filter((k) => !extra.split(' ').includes(k));
  const rows = await populateRequest(QsAllocation.find({ $and: and }).select(dropped.map((k) => `-${k}`).join(' '))).lean();
  const items = await itemsByRequest(rows.map((r) => r._id));
  const needle = f.q?.toLowerCase();
  const out = [];
  for (const r of rows) {
    const all = items.get(id(r._id)) ?? [];
    const due = isoDay(r.requiredBy);
    if (f.branch && r.project?.branch !== f.branch) continue;
    if (f.engineer && !all.some((i) => id(i.engineer) === f.engineer)) continue;
    if (f.from && (!due || due < f.from)) continue;
    if (f.to && (!due || due > f.to)) continue;
    if (needle && ![r.project?.name, r.project?.code, r.project?.jobNumber, r.workOrderNo, r.number].some((v) => String(v ?? '').toLowerCase().includes(needle))) continue;
    out.push({ r, items: all, mine: f.engineer ? all.filter((i) => id(i.engineer) === f.engineer) : all, row: requestRow(c, r, all, day) });
  }
  out.sort((a, b) => (isoDay(a.r.requiredBy) || '9999').localeCompare(isoDay(b.r.requiredBy) || '9999'));
  return { entries: out, filters: f, day };
}

// ---- log / follow-ups ---------------------------------------------------
export const logEntry = (c, action, { workNo, note, fromStatus, toStatus } = {}) => ({
  at: new Date(), by: c.userId, byName: c.name, action, workNo, note: clip(note), fromStatus, toStatus,
});
export const addLog = (requestId, ...entries) => (entries.length
  ? QsAllocation.updateOne({ _id: requestId }, { $push: { log: { $each: entries } } })
  : null);

// Automatic follow-up, only one open per (stage, work).
export async function openAutoFollowUp(requestId, { stage, workNo, subject, remarks, days, ownerName, owner }) {
  const due = toDate(addDays(today(), days));
  const match = { auto: true, status: 'Open', stage, ...(workNo ? { workNo } : {}) };
  await QsAllocation.updateOne(
    { _id: requestId, followUps: { $not: { $elemMatch: match } } },
    { $push: { followUps: { auto: true, stage, workNo, subject, remarks: clip(remarks, 1000), due, origDue: due, owner, ownerName, createdByName: 'System' } } },
  );
}
export async function closeAutoFollowUp(requestId, { stage, workNo }, actionTaken) {
  const match = { 'f.auto': true, 'f.status': 'Open', 'f.stage': stage, ...(workNo ? { 'f.workNo': workNo } : {}) };
  await QsAllocation.updateOne(
    { _id: requestId },
    { $set: { 'followUps.$[f].actionTaken': clip(actionTaken, 1000) } },
    { arrayFilters: [{ ...match, 'f.actionTaken': { $in: [null, ''] } }] },
  );
  await QsAllocation.updateOne(
    { _id: requestId },
    { $set: { 'followUps.$[f].status': 'Done', 'followUps.$[f].doneAt': new Date() } },
    { arrayFilters: [match] },
  );
}

// "Awaiting design input" carries its own follow-up (due in 5 days).
export async function setAwaitingInput(requestId, value) {
  await QsAllocation.updateOne({ _id: requestId }, { $set: { awaitingInput: value } });
  if (!value) return closeAutoFollowUp(requestId, { stage: 'Design input' }, 'Design input received');
  return openAutoFollowUp(requestId, { stage: 'Design input', subject: 'Awaiting design input', remarks: value, days: 5, ownerName: 'Structural Design TL' });
}

// ---- notifications ------------------------------------------------------
async function emailsOfUsers(userIds) {
  const rows = await User.find({ _id: { $in: userIds }, isActive: { $ne: false } }).select('email').lean();
  return rows.map((u) => u.email);
}
// Never fails the request: in-app first, then mail where the spec asks for it (not awaited).
export async function tell({ users, except, project, view, id: target, type, title, detail, mail = false }) {
  try {
    const list = [...new Set((users ?? []).filter(Boolean).map(String))].filter((u) => u !== String(except ?? ''));
    if (!list.length) return;
    await notify({ users: list, project: project?._id ?? project, link: { view, id: target }, type: `qs-works-${type}`, title, detail: clip(detail, 500) });
    if (mail) emailsOfUsers(list).then((to) => sendMail({ to, subject: title, text: `${title}\n${detail ?? ''}` })).catch(() => {});
  } catch (err) {
    console.error('QS works notice failed:', err?.message);
  }
}
export async function tellHead(c, request, { type, title, detail, mail }) {
  const users = await userIdsForEmployees([request.qsHead]);
  await tell({ users, except: c?.userId, project: request.project, view: 'qs-head-dashboard', id: request._id, type, title, detail, mail });
}
export async function tellEngineer(c, request, item, { type, title, detail, mail }) {
  const users = await userIdsForEmployees([item.engineer]);
  await tell({ users, except: c?.userId, project: request.project, view: 'my-qs-works', id: item._id, type, title, detail, mail });
}
export async function tellTl(c, request, { type, title, detail, mail }) {
  await tell({ users: [id(request.allocatedBy)], except: c?.userId, project: request.project, view: 'qs-allocation', id: request._id, type, title, detail, mail });
}

// ---- status -------------------------------------------------------------
// Call after every item change. Loops until the stored status matches the latest items, so two
// changes made at the same moment cannot leave a stale status behind.
export async function recalcRequest(requestId) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const r = await QsAllocation.findById(requestId).select('flow status project qsHead qsTeam number').lean();
    if (!r || r.flow !== 'works') return;
    const items = await QsWorkItem.find({ request: requestId }).select('status engineer').lean();
    const team = [...new Set(items.map((i) => id(i.engineer)).filter(Boolean))].sort();
    const status = LOCKED_STATUSES.includes(r.status) ? r.status : requestStatusFromItems(items);
    const sameTeam = team.join() === (r.qsTeam ?? []).map(id).sort().join();
    if (status === r.status && sameTeam) return;
    const update = { $set: { qsTeam: team } };
    if (status !== r.status) {
      update.$set.status = status;
      if (status === 'All Works Approved') update.$set.approvedOn = new Date();
      else update.$unset = { approvedOn: 1 };
    }
    const res = await QsAllocation.updateOne({ _id: requestId, status: r.status }, update);
    if (res.modifiedCount && status !== r.status && status === 'All Works Approved') {
      await tellHead(null, r, { type: 'all-approved', title: `All QS works approved: ${r.number}`, detail: 'Return the request to the Structural Design TL.' });
    }
  }
}

// Atomic item change: `filter` carries the status the caller saw.
export async function claimItem(filter, update) {
  const item = await QsWorkItem.findOneAndUpdate(filter, update, { returnDocument: 'after', runValidators: true }).lean();
  if (!item) throw fail(409, STALE);
  return item;
}
