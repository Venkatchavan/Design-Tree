// 22 Dec 2026: My QS Works, the QS engineer's side (spec: QS Engineer Dashboard v1.0).
import { istDayKey } from '../config/attendance.js';
import { Employee } from '../models/Employee.js';
import { userIdsForEmployees } from '../models/Notification.js';
import { QsAllocation } from '../models/QsAllocation.js';
import { QsMessage } from '../models/QsMessage.js';
import { QsTimesheet } from '../models/QsTimesheet.js';
import { QsWorkItem } from '../models/QsWorkItem.js';
import {
  CHECK_STATUSES, DAY_MS, LOCKED_STATUSES, addDays, addLog, assertUnlocked, byWorkNo, claimItem, closeAutoFollowUp, empName, fail,
  handle, id, isoDay, itemShape, logEntry, needId, parse, populateRequest, projectName, projectRef, recalcRequest, requestRef, round,
  tellHead, toDate, today, worksAccess,
} from '../services/qsWorks.js';
import { QS_WORK_STAGES, applicable, delayUnexplained, isItemOverdue, isRequestOverdue } from '../utils/qsWorkRules.js';
import { delaySchema, emptySchema, logWorkSchema, resubmitSchema, submitSchema, textSchema, timesheetUpdateSchema } from '../validation/qsWorks.schema.js';
import { messageShape, notificationRows } from './qsWorks.controller.js';

const EDIT_WINDOW_MS = 2 * DAY_MS;
const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);
const sum = (list, pick) => list.reduce((s, x) => s + (pick(x) ?? 0), 0);

// Own works for a QS engineer; the QS Head may look at anyone's with ?engineer= (read only).
async function viewer(req, { write = false } = {}) {
  const c = await worksAccess(req.user);
  const asked = req.query?.engineer;
  if (asked !== undefined) {
    if (write) throw fail(403, 'This view is read-only.');
    if (c.level !== 'head') throw fail(403, 'Only the QS Head views another engineer\'s works.');
    const e = await Employee.findById(needId(asked, 'Engineer')).select('firstName middleName lastName empId').lean();
    if (!e) throw fail(404, 'Engineer not found.');
    return { c, employee: id(e), name: empName(e), readOnly: true };
  }
  if (!c.qsMember || !c.myEmp) throw fail(403, 'My QS Works is for QS engineers.');
  return { c, employee: c.myEmp, name: empName(c.emp), readOnly: false };
}

// Requests of these works, deleted ones left out.
async function requestsFor(items) {
  const rows = await populateRequest(QsAllocation.find({ _id: { $in: items.map((i) => i.request) }, flow: 'works', status: { $ne: 'Cancelled' } })
    .select('number stage status requiredBy project allocatedBy allocatedByName qsHead')).lean();
  return new Map(rows.map((r) => [id(r), r]));
}
async function worksOf(employee) {
  const items = await QsWorkItem.find({ engineer: employee }).lean();
  const requests = await requestsFor(items);
  return { requests, items: items.filter((i) => requests.has(id(i.request))) };
}

const myItem = (i, r, day = today()) => ({
  ...itemShape(i, r.project, day),
  locked: LOCKED_STATUSES.includes(r.status),
  request: { ...requestRef(r), status: r.status, requiredBy: r.requiredBy ?? null },
});

const rank = (i) => (i.status === 'Revise' ? 0 : i.overdue ? 1 : 2);
const worksOrder = (a, b) => rank(a) - rank(b)
  || (isoDay(a.targetDate) || '9999').localeCompare(isoDay(b.targetDate) || '9999')
  || byWorkNo(a, b);

export const works = handle(async (req, res) => {
  const v = await viewer(req);
  const { items, requests } = await worksOf(v.employee);
  const day = today();
  const week = addDays(day, 7);
  const rows = items.map((i) => myItem(i, requests.get(id(i.request)), day)).sort(worksOrder);
  const open = rows.filter((i) => i.status !== 'Approved');
  return res.json({
    readOnly: v.readOnly,
    engineer: { _id: v.employee, name: v.name },
    cards: {
      open: open.length,
      due7: open.filter((i) => i.targetDate && isoDay(i.targetDate) >= day && isoDay(i.targetDate) <= week).length,
      overdue: open.filter((i) => i.overdue).length,
      unexplained: open.filter((i) => i.delayUnexplained).length,
      revise: open.filter((i) => i.status === 'Revise').length,
      waiting: open.filter((i) => CHECK_STATUSES.includes(i.status)).length,
      approved: rows.length - open.length,
    },
    items: rows,
  });
});

async function findWork(itemId) {
  const item = await QsWorkItem.findById(needId(itemId, 'Work')).lean();
  const request = item && (await requestsFor([item])).get(id(item.request));
  if (!request) throw fail(404, 'Work not found.');
  return { item, request };
}

const timesheetShape = (t, editable) => ({
  _id: t._id, date: isoDay(t.date), hours: t.hours, progress: t.progress, remark: t.remark, editable,
});
const canCorrect = (t, request) => !!request && !LOCKED_STATUSES.includes(request.status) && Date.now() - new Date(t.createdAt).getTime() <= EDIT_WINDOW_MS;

export const work = handle(async (req, res) => {
  const c = await worksAccess(req.user);
  // The QS Head opens any work read-only; everyone else only their own.
  const v = req.query.engineer === undefined && c.level === 'head' ? null : await viewer(req);
  const { item, request } = await findWork(req.params.itemId);
  const owner = v?.employee ?? c.myEmp;
  const mine = id(item.engineer) === owner;
  if (v && !mine) throw fail(404, 'Work not found.');
  const readOnly = v ? v.readOnly : !mine;
  const [full, messages, sheet] = await Promise.all([
    QsAllocation.findById(request._id).select('log').lean(),
    QsMessage.find({ item: item._id }).sort({ at: 1 }).lean(),
    QsTimesheet.find({ item: item._id }).sort({ date: -1, createdAt: -1 }).populate('employee', 'firstName middleName lastName empId').lean(),
  ]);
  return res.json({
    readOnly,
    item: myItem(item, request),
    log: (full.log ?? []).filter((l) => l.workNo === item.workNo).reverse()
      .map((l) => ({ _id: l._id, at: l.at, byName: l.byName ?? '', action: l.action, workNo: l.workNo, note: l.note ?? '' })),
    messages: messages.map((m) => messageShape(m, item.workNo)),
    timesheet: sheet.map((t) => ({
      ...timesheetShape(t, !readOnly && id(t.employee) === owner && canCorrect(t, request)),
      byName: empName(t.employee),
    })),
  });
});

// ---- actions on my own work -------------------------------------------------
async function ownWork(req) {
  const v = await viewer(req, { write: true });
  const { item, request } = await findWork(req.params.itemId);
  if (id(item.engineer) !== v.employee) throw fail(404, 'Work not found.');
  assertUnlocked(request);
  return { c: v.c, item, request };
}
// Only while it still has the status and engineer the caller saw.
const claimOwn = (item, update) => claimItem({ _id: item._id, status: item.status, engineer: item.engineer }, update);
const label = (i) => `${i.workNo} ${i.name}`;
const answer = async (res, request, itemId, status = 200) => {
  const [item, fresh] = await Promise.all([QsWorkItem.findById(itemId).lean(), QsAllocation.findById(request._id).select('status').lean()]);
  return res.status(status).json({ item: myItem(item, { ...request, status: fresh.status }) });
};

export const start = handle(async (req, res) => {
  const { c, item, request } = await ownWork(req);
  parse(emptySchema, req.body);
  if (item.status !== 'Not started') throw fail(409, 'This work has already been started.');
  await claimOwn(item, { $set: { status: 'In progress', startedAt: new Date() } });
  await addLog(request._id, logEntry(c, 'Work started', { workNo: item.workNo, note: item.name }));
  await recalcRequest(request._id);
  return answer(res, request, item._id);
});

export const logWork = handle(async (req, res) => {
  const { c, item, request } = await ownWork(req);
  const b = parse(logWorkSchema, req.body);
  if (b.date > today()) throw fail(400, 'The date cannot be in the future.');
  if (!['Not started', 'In progress', 'Revise'].includes(item.status)) throw fail(409, 'Time is logged while the work is not started, in progress or sent back.');
  const starting = item.status === 'Not started';
  await claimOwn(item, {
    $set: { progress: b.progress, ...(starting ? { status: 'In progress', startedAt: new Date() } : {}) },
    $inc: { hours: b.hours },
  });
  try {
    await QsTimesheet.create({
      item: item._id, request: request._id, project: item.project, employee: item.engineer,
      date: toDate(b.date), hours: b.hours, progress: b.progress, remark: b.remark,
    });
  } catch (err) {
    await QsWorkItem.updateOne({ _id: item._id }, { $inc: { hours: -b.hours } });
    throw err;
  }
  await addLog(request._id, logEntry(c, 'Time logged', { workNo: item.workNo, note: `${b.date} · ${b.hours} h · ${b.progress}% · ${b.remark}` }));
  if (starting) await recalcRequest(request._id);
  return answer(res, request, item._id);
});

// Submit (from In progress) and resubmit (from Revise) differ only in the note and the statuses.
async function hand(req, res, { schema, from, to, action, wrongStatus, noteOf }) {
  const { c, item, request } = await ownWork(req);
  const b = parse(schema, req.body);
  if (item.status !== from) throw fail(409, wrongStatus(item.status));
  const late = !!item.targetDate && isoDay(item.targetDate) < today();
  if (late && !b.lateReason) throw fail(400, 'The target date has passed. Give the reason for submitting late.');
  const now = new Date();
  const note = noteOf(b);
  await claimOwn(item, {
    $set: {
      status: to, submittedAt: now, firstSubmittedAt: item.firstSubmittedAt ?? now, engineerNote: note, outputLink: b.outputLink ?? '',
      selfCheckedAt: now, progress: 100, lateReason: late ? b.lateReason : '',
    },
  });
  if (to === 'Resubmitted') await closeAutoFollowUp(request._id, { stage: 'Revision', workNo: item.workNo }, `Resubmitted: ${note}`);
  await addLog(request._id, logEntry(c, action, {
    workNo: item.workNo,
    note: [note, late ? `Late: ${b.lateReason}` : '', b.outputLink ? `Output: ${b.outputLink}` : '', 'Self-checked'].filter(Boolean).join(' · '),
  }));
  await recalcRequest(request._id);
  await tellHead(c, request, {
    type: 'submitted', title: `${action}: ${label(item)}`,
    detail: `${projectName(request.project)} · ${c.name}${note ? ` · ${note}` : ''}`,
  });
  return answer(res, request, item._id);
}

export const submit = handle((req, res) => hand(req, res, {
  schema: submitSchema, from: 'In progress', to: 'Submitted', action: 'Work submitted', noteOf: (b) => b.note ?? '',
  wrongStatus: (status) => (status === 'Revise' ? 'This work was sent back. Use Resubmit.' : 'Only a work in progress can be submitted.'),
}));
export const resubmit = handle((req, res) => hand(req, res, {
  schema: resubmitSchema, from: 'Revise', to: 'Resubmitted', action: 'Work resubmitted', noteOf: (b) => b.corrected,
  wrongStatus: () => 'Only a work sent back for revision can be resubmitted.',
}));

export const delay = handle(async (req, res) => {
  const { c, item, request } = await ownWork(req);
  const b = parse(delaySchema, req.body);
  if (b.expected < today()) throw fail(400, 'The expected completion date must be today or later.');
  if (!['Not started', 'In progress', 'Revise'].includes(item.status)) throw fail(409, 'A delay is explained while the work is with you.');
  await claimOwn(item, {
    $set: { delayReason: b.reason, delayExpected: toDate(b.expected), delayDetails: b.details, delayReportedAt: new Date() },
    $inc: { delayCount: 1 },
  });
  const note = `${b.reason} · expected ${b.expected} · ${b.details}`;
  await addLog(request._id, logEntry(c, 'Delay explained', { workNo: item.workNo, note }));
  await tellHead(c, request, { type: 'delay', title: `Delay explained: ${label(item)}`, detail: `${projectName(request.project)} · ${c.name} · ${note}` });
  return answer(res, request, item._id);
});

export const message = handle(async (req, res) => {
  const { c, item, request } = await ownWork(req);
  const { text } = parse(textSchema, req.body);
  await QsMessage.create({ item: item._id, request: request._id, from: c.userId, fromName: c.name, to: 'head', text });
  await addLog(request._id, logEntry(c, 'Message to QS Head', { workNo: item.workNo, note: text }));
  await tellHead(c, request, { type: 'message', title: `Message from ${c.name}: ${label(item)}`, detail: text });
  return answer(res, request, item._id, 201);
});

// ---- projects, timesheet, notifications, performance ------------------------
export const projects = handle(async (req, res) => {
  const v = await viewer(req);
  const { items, requests } = await worksOf(v.employee);
  const all = await QsWorkItem.find({ request: { $in: [...requests.keys()] } }).select('request status').lean();
  const day = today();
  const rows = [...requests.values()].map((r) => {
    const mine = items.filter((i) => id(i.request) === id(r));
    const whole = applicable(all.filter((i) => id(i.request) === id(r)));
    const next = mine.filter((i) => i.status !== 'Approved' && i.targetDate).sort((a, b) => a.targetDate - b.targetDate)[0];
    const approved = mine.filter((i) => i.status === 'Approved').length;
    return {
      _id: r._id,
      requestId: r._id,
      projectId: r.project?._id ?? null,
      name: projectName(r.project),
      code: projectRef(r.project).code,
      branch: r.project?.branch ?? '',
      status: r.status,
      stage: r.stage,
      tl: { _id: r.allocatedBy?._id ?? null, name: r.allocatedBy?.name || r.allocatedByName || '' },
      myWorks: { approved, allotted: mine.length, total: mine.length },
      progress: percent(whole.filter((i) => i.status === 'Approved').length, whole.length) ?? 0,
      requiredBy: isoDay(r.requiredBy) || null,
      overdue: isRequestOverdue(r, day),
      nextDue: next ? isoDay(next.targetDate) : null,
      nextWork: next ? { workNo: next.workNo, name: next.name } : null,
    };
  }).sort((a, b) => (a.requiredBy || '9999').localeCompare(b.requiredBy || '9999'));
  return res.json({ readOnly: v.readOnly, items: rows });
});

export const timesheet = handle(async (req, res) => {
  const v = await viewer(req);
  const sheet = await QsTimesheet.find({ employee: v.employee }).sort({ date: -1, createdAt: -1 }).limit(1000).lean();
  const items = await QsWorkItem.find({ _id: { $in: sheet.map((t) => t.item) } }).select('request workNo name').lean();
  const requests = await requestsFor(items);
  const itemOf = new Map(items.map((i) => [id(i), i]));
  // Hours on deleted requests are not shown.
  const rows = sheet.filter((t) => requests.has(id(t.request)) && itemOf.has(id(t.item)));
  const day = today();
  const hoursBy = (from, keyOf) => {
    const map = new Map();
    for (const t of rows.filter((x) => isoDay(x.date) >= from)) map.set(keyOf(t), (map.get(keyOf(t)) ?? 0) + t.hours);
    return map;
  };
  const byDay = hoursBy(addDays(day, -13), (t) => isoDay(t.date));
  const projectOfRequest = (t) => requests.get(id(t.request)).project;
  const byProject = hoursBy(addDays(day, -29), (t) => id(projectOfRequest(t)));
  const names = new Map(rows.map((t) => [id(projectOfRequest(t)), projectName(projectOfRequest(t))]));
  return res.json({
    readOnly: v.readOnly,
    days: Array.from({ length: 14 }, (_, n) => addDays(day, n - 13)).map((date) => ({ date, hours: round(byDay.get(date) ?? 0, 2) })),
    byProject: [...byProject].map(([projectId, hours]) => ({ projectId, project: names.get(projectId), hours: round(hours, 2) })).sort((a, b) => b.hours - a.hours),
    entries: rows.map((t) => {
      const item = itemOf.get(id(t.item));
      const r = requests.get(id(t.request));
      return {
        ...timesheetShape(t, !v.readOnly && canCorrect(t, r)),
        itemId: t.item, requestId: t.request, project: projectName(r.project), code: projectRef(r.project).code, workNo: item.workNo, name: item.name,
      };
    }),
  });
});

export const updateTimesheet = handle(async (req, res) => {
  const v = await viewer(req, { write: true });
  const b = parse(timesheetUpdateSchema, req.body);
  const entry = await QsTimesheet.findOne({ _id: needId(req.params.id, 'Entry'), employee: v.employee }).lean();
  if (!entry) throw fail(404, 'Entry not found.');
  const { item, request } = await findWork(entry.item);
  assertUnlocked(request);
  if (!canCorrect(entry, request)) throw fail(409, 'An entry can be corrected for 2 days after it is made.');
  if (b.date && b.date > today()) throw fail(400, 'The date cannot be in the future.');
  const set = { ...b, ...(b.date ? { date: toDate(b.date) } : {}) };
  if (!Object.keys(set).length) throw fail(400, 'Nothing to change.');
  // The entry as it was before this write gives the exact hours difference, even with two edits at once.
  const before = await QsTimesheet.findOneAndUpdate({ _id: entry._id }, { $set: set }, { returnDocument: 'before' }).lean();
  const after = { ...before, ...set };
  if (after.hours !== before.hours) await QsWorkItem.updateOne({ _id: item._id }, { $inc: { hours: after.hours - before.hours } });
  if (b.progress !== undefined) {
    const latest = await QsTimesheet.findOne({ item: item._id }).sort({ createdAt: -1 }).select('_id').lean();
    if (id(latest) === id(entry)) {
      await QsWorkItem.updateOne({ _id: item._id, engineer: v.employee, status: { $in: ['In progress', 'Revise'] } }, { $set: { progress: b.progress } });
    }
  }
  await addLog(request._id, logEntry(v.c, 'Time entry corrected', {
    workNo: item.workNo,
    note: `${isoDay(before.date)} ${before.hours} h ${before.progress}% → ${isoDay(after.date)} ${after.hours} h ${after.progress}% · ${after.remark}`,
  }));
  return res.json({ item: timesheetShape(after, true) });
});

export const notifications = handle(async (req, res) => {
  const v = await viewer(req);
  const users = v.readOnly ? await userIdsForEmployees([v.employee]) : [v.c.userId];
  return res.json({ items: await notificationRows(users) });
});

export const performance = handle(async (req, res) => {
  const v = await viewer(req);
  const { items, requests } = await worksOf(v.employee);
  const sheet = await QsTimesheet.aggregate([
    { $match: { employee: new QsAllocation.base.Types.ObjectId(v.employee) } },
    { $group: { _id: { item: '$item', request: '$request' }, hours: { $sum: '$hours' } } },
  ]);
  const deleted = new Set((await QsAllocation.distinct('_id', { flow: 'works', status: 'Cancelled' })).map(String));
  const hours = sheet.filter((s) => !deleted.has(id(s._id.request)));
  const day = today();
  const approved = items.filter((i) => i.status === 'Approved');
  const approvedIds = new Set(approved.map(id));
  const withTarget = approved.filter((i) => i.targetDate && i.approvedAt);
  const submitted = items.filter((i) => i.targetDate && i.firstSubmittedAt);
  const days = approved.filter((i) => i.approvedAt && i.startedAt).map((i) => (i.approvedAt - i.startedAt) / DAY_MS);
  const projectGroups = new Map();
  for (const i of items) {
    const p = requests.get(id(i.request)).project;
    if (!projectGroups.has(id(p))) projectGroups.set(id(p), { project: projectName(p), rows: [] });
    projectGroups.get(id(p)).rows.push(i);
  }
  return res.json({
    allotted: items.length,
    approved: approved.length,
    approvalRate: percent(approved.length, items.length),
    onTimePct: percent(withTarget.filter((i) => istDayKey(i.approvedAt) <= isoDay(i.targetDate)).length, withTarget.length),
    submittedOnTimePct: percent(submitted.filter((i) => istDayKey(i.firstSubmittedAt) <= isoDay(i.targetDate)).length, submitted.length),
    revisions: sum(items, (i) => i.revisionNo),
    avgDays: days.length ? round(sum(days, (d) => d) / days.length) : null,
    hours: round(sum(hours, (h) => h.hours), 2),
    avgHoursPerApproved: approved.length ? round(sum(hours.filter((h) => approvedIds.has(id(h._id.item))), (h) => h.hours) / approved.length, 2) : null,
    delays: sum(items, (i) => i.delayCount),
    unexplained: items.filter((i) => isItemOverdue(i, day) && delayUnexplained(i, day)).length,
    byStage: QS_WORK_STAGES.map(({ no, name }) => {
      const rows = items.filter((i) => i.stageNo === no);
      return { stage: name, allotted: rows.length, approved: rows.filter((i) => i.status === 'Approved').length };
    }).filter((s) => s.allotted),
    byProject: [...projectGroups.values()].map(({ project, rows }) => ({
      project,
      works: rows.length,
      approved: rows.filter((i) => i.status === 'Approved').length,
      overdue: rows.filter((i) => isItemOverdue(i, day)).length,
      revisions: sum(rows, (i) => i.revisionNo),
    })).sort((a, b) => a.project.localeCompare(b.project)),
  });
});
