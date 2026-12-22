// 22 Dec 2026: QS works, QS Head / Structural Design TL / management side (spec: QS Head Dashboard v1.0).
import { istDayKey } from '../config/attendance.js';
import { SUPER_ROLES } from '../config/roles.js';
import { STAGE_FINAL_APPROVER_EMAILS } from '../config/stageApproval.js';
import { nextNumber } from '../models/Counter.js';
import { Employee } from '../models/Employee.js';
import { Notification } from '../models/Notification.js';
import { Project } from '../models/Project.js';
import { QS_STAGES, QsAllocation } from '../models/QsAllocation.js';
import { QsMessage } from '../models/QsMessage.js';
import { QsTimesheet } from '../models/QsTimesheet.js';
import { QsWorkItem } from '../models/QsWorkItem.js';
import { User } from '../models/User.js';
import { mailLogLine, sendMail } from '../services/mailer.js';
import {
  CHECK_STATUSES, DAY_MS, LOCKED_STATUSES, PROJECT_FIELDS, RETURNED, STALE, addDays, addLog, assertUnlocked, byWorkNo, claimItem,
  closeAutoFollowUp, empName, fail, findRequest, handle, headAccess, id, isoDay, itemShape, loadRequests, logEntry, needId,
  openAutoFollowUp, parse, projectName, projectRef, recalcRequest, requestRef, requestRow, round, rowOf, screenAccess,
  setAwaitingInput, tell, tellEngineer, tellHead, tellTl, toDate, today, worksAccess,
} from '../services/qsWorks.js';
import { projectScopeIds } from '../utils/projectScope.js';
import { QS_WORKS, QS_WORK_STAGES, REQUEST_STATUSES, applicable, isItemOverdue } from '../utils/qsWorkRules.js';
import {
  allotSchema, createRequestSchema, documentSchema, emptySchema, escalateSchema, followUpCreateSchema, followUpUpdateSchema,
  querySchema, reasonSchema, remarksSchema, respondSchema, returnSchema, settingsSchema, textSchema,
} from '../validation/qsWorks.schema.js';
import { qsHeadEmployees } from './qsAllocation.controller.js';

const STAGE_OF = { CD: 'Concept', SD: 'Schematic', DD: 'Design development', TD: 'Tender', GFC: 'GFC' };
const HISTORY_ACTIONS = new Set(['Work approved', 'Sent back for revision', 'Work reopened', 'Work resubmitted', 'Returned to Structural Design']);
const average = (list) => (list.length ? round(list.reduce((s, n) => s + n, 0) / list.length) : null);
const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);
const projectOf = (requestOrId) => Project.findById(requestOrId.project?._id ?? requestOrId.project).select(PROJECT_FIELDS).lean();

// Active QS department people; a person whose every login is switched off is left out.
async function qsStaff() {
  const people = await Employee.find({ status: { $ne: 'Exited' }, $or: [{ department: /^\s*qs\s*$/i }, { designation: /\bqs\b/i }] })
    .select('firstName middleName lastName empId designation').sort({ firstName: 1 }).lean();
  const logins = await User.find({ employee: { $in: people.map((p) => p._id) } }).select('employee isActive').lean();
  const active = new Set(logins.filter((u) => u.isActive !== false).map((u) => id(u.employee)));
  const known = new Set(logins.map((u) => id(u.employee)));
  return people.filter((p) => !known.has(id(p)) || active.has(id(p)));
}

// Design Management Head and Directors.
const escalationTargets = (extra = {}) => User.find({
  ...extra, isActive: { $ne: false }, $or: [{ role: { $in: [...SUPER_ROLES, 'design_mgmt_head'] } }, { email: { $in: STAGE_FINAL_APPROVER_EMAILS } }],
}).select('name role email').sort({ name: 1 }).lean();

// ---- response shapes ------------------------------------------------------
const followUpShape = (r, f) => ({
  _id: f._id, requestId: r._id, number: r.number, project: projectRef(r.project), workNo: f.workNo ?? '', subject: f.subject || f.remarks || '',
  remarks: f.remarks ?? '', due: f.due, revisedDue: f.revisedDue ?? null, actionTaken: f.actionTaken ?? '', status: f.status, auto: !!f.auto,
  ownerName: f.ownerName ?? '', createdByName: f.createdByName ?? '', createdAt: f.createdAt ?? null, doneAt: f.doneAt ?? null,
});
const queryState = (x) => (x.status === 'Resolved' ? 'Closed' : x.response ? 'Answered' : 'Open');
const queryShape = (r, x) => ({
  _id: x._id, requestId: r._id, type: x.type || x.kind || '', text: x.text || [x.subject, x.details].filter(Boolean).join(' - '),
  dueDate: x.dueDate ?? null, state: queryState(x), status: queryState(x), response: x.response ?? '', raisedBy: x.raisedBy ?? null,
  raisedByName: x.raisedByName ?? '', at: x.raisedAt ?? null, respondedByName: x.respondedByName ?? '', respondedAt: x.respondedAt ?? null,
  closedByName: x.resolvedByName ?? '', closedAt: x.resolvedAt ?? null,
});
const documentShape = (r, d) => ({
  _id: d._id, requestId: r._id, type: d.category ?? '', title: d.name ?? '', link: d.link ?? '', by: d.by ?? null, byName: d.byName ?? '', at: d.at ?? null,
});
const escalationShape = (e) => ({
  _id: e._id, toName: e.toName, toRole: e.toRole, reason: e.reason, byName: e.byName, at: e.at, status: e.status, mail: e.mail ?? '',
});
const logShape = (l) => ({ _id: l._id, at: l.at, byName: l.byName ?? '', action: l.action, workNo: l.workNo ?? '', note: l.note ?? '' });
// Messages between the engineer and the QS Head are not the Structural TL's to read.
const logFor = (c, log = []) => (c.level === 'tl' ? log.filter((l) => !l.action.startsWith('Message to ')) : log);
export const messageShape = (m, workNo) => ({ _id: m._id, itemId: m.item, workNo: workNo ?? '', fromName: m.fromName ?? '', to: m.to, text: m.text, at: m.at });

const respondRow = async (res, c, requestId, status = 200) => res.status(status).json({ item: await rowOf(c, requestId) });

// Status change made by an action, only from the status the caller saw.
async function moveRequest(request, c, set, action, { note, unset } = {}) {
  const res = await QsAllocation.updateOne(
    { _id: request._id, status: request.status },
    {
      $set: set, ...(unset ? { $unset: unset } : {}),
      $push: { log: logEntry(c, action, { note, fromStatus: request.status, toStatus: set.status }) },
    },
  );
  if (!res.modifiedCount) throw fail(409, 'This request was changed by someone else. Refresh and try again.');
}

// ---- meta / allocation ------------------------------------------------------
export const meta = handle(async (req, res) => {
  const c = await worksAccess(req.user);
  const out = {
    level: c.level, canAllocate: c.canAllocate, name: c.name, _id: c.userId,
    engineers: [], designStages: QS_STAGES, tls: [], branches: [], escalateTo: [],
  };
  if (c.level === 'engineer') return res.json(out);
  const [staff, visible, cancelled] = await Promise.all([
    qsStaff(),
    QsAllocation.find(c.level === 'tl' ? { flow: 'works', allocatedBy: c.userId } : { flow: 'works' })
      .select('project allocatedBy').populate('project', 'branch').populate('allocatedBy', 'name').lean(),
    QsAllocation.distinct('_id', { flow: 'works', status: 'Cancelled' }),
  ]);
  const open = await QsWorkItem.aggregate([
    { $match: { engineer: { $in: staff.map((e) => e._id) }, status: { $nin: ['Approved', 'N.A.'] }, request: { $nin: cancelled } } },
    { $group: { _id: '$engineer', n: { $sum: 1 } } },
  ]);
  const load = new Map(open.map((o) => [id(o._id), o.n]));
  out.engineers = staff.map((e) => ({ _id: e._id, name: empName(e), designation: e.designation ?? '', openWorks: load.get(id(e)) ?? 0 }));
  out.tls = [...new Map(visible.filter((r) => r.allocatedBy).map((r) => [id(r.allocatedBy), { _id: r.allocatedBy._id, name: r.allocatedBy.name }])).values()]
    .sort((a, b) => a.name.localeCompare(b.name));
  out.branches = [...new Set(visible.map((r) => r.project?.branch).filter(Boolean))].sort();
  if (c.level === 'head') out.escalateTo = (await escalationTargets()).map((u) => ({ _id: u._id, name: u.name, role: u.role }));
  return res.json(out);
});

export const allocatableProjects = handle(async (req, res) => {
  const c = await worksAccess(req.user);
  if (!c.canAllocate) throw fail(403, 'Only Structural Design team leads allocate projects for BOQ.');
  const ids = await projectScopeIds(req.user);
  const taken = await QsAllocation.distinct('project', { flow: 'works', status: { $nin: ['Completed', 'Cancelled'] } });
  const busy = new Set(taken.map(String));
  const projects = await Project.find(ids ? { _id: { $in: ids } } : {}).select(`${PROJECT_FIELDS} currentStage`).sort({ name: 1 }).lean();
  return res.json({
    items: projects.filter((p) => !busy.has(id(p))).map((p) => ({
      ...projectRef(p), workOrderNo: p.jobNumber || '', branch: p.branch || '',
      client: p.clientName || p.contacts?.client?.company || p.contacts?.client?.name || '', stage: STAGE_OF[p.currentStage] ?? '',
    })),
  });
});

export const createRequest = handle(async (req, res) => {
  const c = await worksAccess(req.user);
  if (!c.canAllocate) throw fail(403, 'Only Structural Design team leads allocate projects for BOQ.');
  const b = parse(createRequestSchema, req.body);
  const ids = await projectScopeIds(req.user);
  const project = ids && !ids.includes(b.project) ? null : await Project.findById(b.project).select(PROJECT_FIELDS).lean();
  if (!project) throw fail(404, 'Project not found.');
  const duplicate = () => fail(409, `${projectName(project)} already has an open BOQ request.`);
  if (await QsAllocation.exists({ project: b.project, flow: 'works', status: { $nin: ['Completed', 'Cancelled'] } })) throw duplicate();
  const [head] = await qsHeadEmployees();
  if (!head) throw fail(400, 'No QS Head is set up yet. Ask Admin to create the QS Head login.');
  const scope = b.scope || 'BOQ';
  let doc;
  try {
    doc = await QsAllocation.create({
      number: await nextNumber('qs-allocation', 'QSA'),
      flow: 'works', openWorksProject: b.project, project: b.project, stage: b.stage, scope, priority: b.priority, requiredBy: toDate(b.requiredBy),
      allocatedBy: c.userId, allocatedByEmployee: c.emp?._id, allocatedByName: c.name, allocatedByDesignation: c.emp?.designation,
      qsHead: head._id, qsHeadName: empName(head), status: 'New – awaiting allotment',
      log: [logEntry(c, 'Project allocated for BOQ', { toStatus: 'New – awaiting allotment', note: `${b.stage} · required by ${b.requiredBy} · ${b.priority} priority\n${scope}` })],
    });
  } catch (err) {
    if (err?.code === 11000) throw duplicate();
    throw err;
  }
  try {
    await QsWorkItem.insertMany(QS_WORKS.map((w) => ({ request: doc._id, project: b.project, workNo: w.no, stageNo: w.stageNo, stage: w.stage, name: w.name })));
  } catch (err) {
    await Promise.all([QsAllocation.deleteOne({ _id: doc._id }), QsWorkItem.deleteMany({ request: doc._id })]);
    throw err;
  }
  await tellHead(c, doc, {
    type: 'allocated', mail: true, title: `BOQ request: ${projectName(project)}`,
    detail: `${c.name} · ${b.stage} · required by ${b.requiredBy}: ${scope}`,
  });
  return respondRow(res, c, doc._id, 201);
});

// ---- lists ---------------------------------------------------------------
export const overview = handle(async (req, res) => {
  const c = await screenAccess(req.user);
  const { entries } = await loadRequests(c, req.query);
  const count = (test) => entries.filter((e) => test(e.row)).length;
  const is = (status) => count((r) => r.status === status);
  const works = entries.flatMap((e) => e.mine);
  const cards = [
    ['requests', 'BOQ requests', entries.length],
    ['new', 'New – works to allot', is('New – awaiting allotment')],
    ['inProgress', 'Works in progress', is('In Progress')],
    ['awaitingCheck', 'Works awaiting PTL check', works.filter((i) => CHECK_STATUSES.includes(i.status)).length],
    ['revision', 'Revision required', is('Revision Required')],
    ['toReturn', 'All works approved – to return', is('All Works Approved')],
    ['returned', 'Returned to Structural Design', is(RETURNED)],
    ['overdue', 'Overdue', count((r) => r.overdue)],
    ['completed', 'Completed (acknowledged)', is('Completed')],
  ].map(([key, label, n]) => ({ key, label, count: n }));
  const needed = applicable(works);
  return res.json({
    level: c.level,
    cards,
    statusSummary: REQUEST_STATUSES.map((status) => ({ status, count: is(status) })),
    byStage: QS_WORK_STAGES.map(({ no, name }) => {
      const rows = needed.filter((i) => i.stageNo === no);
      return { no, name, approved: rows.filter((i) => i.status === 'Approved').length, applicable: rows.length };
    }),
    items: entries.map((e) => e.row),
  });
});

export const detail = handle(async (req, res) => {
  const c = await screenAccess(req.user);
  const r = await findRequest(req.params.id);
  if (c.level === 'tl' && id(r.allocatedBy) !== c.userId) throw fail(404, 'Request not found.');
  await QsAllocation.populate(r, [{ path: 'project', select: PROJECT_FIELDS }, { path: 'allocatedBy', select: 'name' }]);
  const [items, messages] = await Promise.all([
    QsWorkItem.find({ request: r._id }).lean(),
    QsMessage.find({ request: r._id }).sort({ at: 1 }).lean(),
  ]);
  items.sort(byWorkNo);
  const day = today();
  const workNo = new Map(items.map((i) => [id(i), i.workNo]));
  return res.json({
    item: requestRow(c, r, items, day),
    works: items.map((i) => itemShape(i, r.project, day)),
    followUps: (r.followUps ?? []).map((f) => followUpShape(r, f)),
    queries: (r.coordination ?? []).map((x) => queryShape(r, x)),
    documents: (r.documents ?? []).map((d) => documentShape(r, d)),
    escalations: (r.escalations ?? []).map(escalationShape),
    log: [...logFor(c, r.log)].reverse().map(logShape),
    messages: c.level === 'tl' ? [] : messages.map((m) => messageShape(m, workNo.get(id(m.item)))),
  });
});

// ---- request actions -------------------------------------------------------
export const settings = handle(async (req, res) => {
  const c = await headAccess(req.user, 'changes the request settings');
  const b = parse(settingsSchema, req.body);
  const r = await findRequest(req.params.id);
  if (['Completed', 'Cancelled', RETURNED].includes(r.status)) assertUnlocked(r);
  const set = {};
  const notes = [];
  if (b.requiredBy && b.requiredBy !== isoDay(r.requiredBy)) { set.requiredBy = toDate(b.requiredBy); notes.push(`Required by ${b.requiredBy}`); }
  if (b.priority && b.priority !== r.priority) { set.priority = b.priority; notes.push(`Priority ${b.priority}`); }
  const awaiting = b.awaitingInput !== undefined && b.awaitingInput !== (r.awaitingInput ?? '');
  if (awaiting) notes.push(b.awaitingInput ? `Awaiting design input: ${b.awaitingInput}` : 'Design input received');
  if (Object.keys(set).length) await QsAllocation.updateOne({ _id: r._id }, { $set: set });
  if (awaiting) await setAwaitingInput(r._id, b.awaitingInput);
  if (notes.length) await addLog(r._id, logEntry(c, 'Settings changed', { note: notes.join(' · ') }));
  return respondRow(res, c, r._id);
});

export const hold = handle(async (req, res) => {
  const c = await headAccess(req.user, 'puts a request on hold');
  const { reason } = parse(reasonSchema, req.body);
  const r = await findRequest(req.params.id);
  assertUnlocked(r);
  await moveRequest(r, c, { status: 'On Hold', workStatusBeforeHold: r.status, holdReason: reason }, 'Put on hold', { note: reason });
  return respondRow(res, c, r._id);
});

export const resume = handle(async (req, res) => {
  const c = await headAccess(req.user, 'resumes a request');
  parse(emptySchema, req.body);
  const r = await findRequest(req.params.id);
  if (r.status !== 'On Hold') throw fail(409, 'The request is not on hold.');
  await moveRequest(r, c, { status: r.workStatusBeforeHold || 'New – awaiting allotment' }, 'Resumed', { unset: { holdReason: 1, workStatusBeforeHold: 1 } });
  await recalcRequest(r._id);
  return respondRow(res, c, r._id);
});

export const returnToTl = handle(async (req, res) => {
  const c = await headAccess(req.user, 'returns a request');
  const { note } = parse(returnSchema, req.body);
  const r = await findRequest(req.params.id);
  const open = await QsWorkItem.exists({ request: r._id, status: { $nin: ['Approved', 'N.A.'] } });
  if (r.status !== 'All Works Approved' || open) throw fail(409, 'Approve every required work before returning the request.');
  await moveRequest(r, c, { status: RETURNED, returnedOn: new Date(), returnNote: note ?? '', returnedByName: c.name, awaitingInput: '' }, 'Returned to Structural Design', { note });
  // A work reopened at the same moment wins: the request goes back to the QS Head.
  if (await QsWorkItem.exists({ request: r._id, status: { $nin: ['Approved', 'N.A.'] } })) {
    await QsAllocation.updateOne({ _id: r._id, status: RETURNED }, { $set: { status: 'All Works Approved' }, $unset: { returnedOn: 1, returnNote: 1, returnedByName: 1 } });
    await recalcRequest(r._id);
    throw fail(409, 'A work was reopened while the request was being returned. Refresh and try again.');
  }
  await closeAutoFollowUp(r._id, { stage: 'Design input' }, 'Returned to Structural Design');
  const project = await projectOf(r);
  await tellTl(c, r, { type: 'returned', mail: true, title: `BOQ returned: ${projectName(project)}`, detail: note || `All QS works approved (${r.number}). Please acknowledge.` });
  return respondRow(res, c, r._id);
});

// Only the person who allocated the project.
export const acknowledge = handle(async (req, res) => {
  const c = await worksAccess(req.user);
  parse(emptySchema, req.body);
  const r = await findRequest(req.params.id);
  if (id(r.allocatedBy) !== c.userId) throw fail(403, 'Only the Structural Design TL who allocated the project acknowledges it.');
  if (r.status !== RETURNED) throw fail(409, 'Only a returned request can be acknowledged.');
  const now = new Date();
  await moveRequest(r, c, { status: 'Completed', acknowledgedOn: now, completedAt: now }, 'Acknowledged', { unset: { openWorksProject: 1 } });
  const project = await projectOf(r);
  await tellHead(c, r, { type: 'acknowledged', title: `BOQ acknowledged: ${projectName(project)}`, detail: `${c.name} · ${r.number}` });
  return respondRow(res, c, r._id);
});

export const escalate = handle(async (req, res) => {
  const c = await headAccess(req.user, 'escalates a delay');
  const b = parse(escalateSchema, req.body);
  const r = await findRequest(req.params.id);
  if (['Completed', 'Cancelled'].includes(r.status)) assertUnlocked(r);
  const [target] = await escalationTargets({ _id: b.to });
  if (!target) throw fail(400, 'Escalate to the Design Management Head or a Director.');
  const project = await projectOf(r);
  const subject = `QS escalation: ${projectName(project)} (${r.number})`;
  const mail = await sendMail({
    to: [target.email], subject,
    text: [`${c.name} (QS Head) has escalated a delayed QS request to you.`, '', `Project: ${projectName(project)}`, `Request: ${r.number} - ${r.stage}`,
      `Status: ${r.status}`, `BOQ required by: ${isoDay(r.requiredBy) || 'not set'}`, `Reason: ${b.reason}`].join('\n'),
  });
  const escalation = { to: target._id, toName: target.name, toRole: target.role, reason: b.reason, by: c.userId, byName: c.name, mail: mailLogLine(mail, subject) };
  const saved = await QsAllocation.findOneAndUpdate(
    { _id: r._id },
    { $push: { escalations: escalation, log: logEntry(c, `Escalated to ${target.name}`, { note: b.reason }) } },
    { returnDocument: 'after' },
  ).select('escalations').lean();
  await tell({ users: [target._id], except: c.userId, project: r.project, view: 'qs-head-dashboard', id: r._id, type: 'escalation', title: subject, detail: `${c.name}: ${b.reason}` });
  return res.status(201).json({ escalation: escalationShape(saved.escalations.at(-1)) });
});

export const remove = handle(async (req, res) => {
  const c = await headAccess(req.user, 'deletes a request');
  const { reason } = parse(reasonSchema, req.body);
  const r = await findRequest(req.params.id);
  if (['Completed', 'Cancelled'].includes(r.status)) assertUnlocked(r);
  await moveRequest(r, c, { status: 'Cancelled' }, 'Request deleted', { note: reason, unset: { openWorksProject: 1 } });
  const project = await projectOf(r);
  await tellTl(c, r, { type: 'deleted', title: `BOQ request deleted: ${projectName(project)}`, detail: reason });
  return respondRow(res, c, r._id);
});

// ---- allotment ---------------------------------------------------------------
export const allot = handle(async (req, res) => {
  const c = await headAccess(req.user, 'allots works');
  const b = parse(allotSchema, req.body);
  const r = await findRequest(b.request);
  assertUnlocked(r);
  const hasFields = ['engineer', 'startDate', 'targetDate', 'instructions'].some((k) => b[k] !== undefined);
  if (!hasFields && b.required === undefined) throw fail(400, 'Nothing to change.');
  if (b.required === false && b.engineer) throw fail(400, 'A work that is not required cannot be allotted.');
  let engineer = null;
  if (b.engineer) {
    engineer = (await qsStaff()).find((e) => id(e) === b.engineer);
    if (!engineer) throw fail(400, 'Pick an active QS department engineer.');
  }
  const workNos = [...new Set(b.workNos)];
  const items = (await QsWorkItem.find({ request: r._id, workNo: { $in: workNos } }).lean()).sort(byWorkNo);
  if (items.length !== workNos.length) throw fail(404, 'Work not found on this request.');
  // A bulk call leaves alone what it cannot change; a single row says why.
  const bulk = workNos.length > 1;
  let updated = 0;
  let skipped = 0;
  const skip = (message) => {
    if (!bulk) throw fail(409, message);
    skipped += 1;
  };
  const logs = [];
  const allotted = [];
  for (const item of items) {
    const set = {};
    const notes = [];
    let action = '';
    if (b.required === false) {
      if (item.status === 'N.A.') continue;
      if (item.status !== 'Not started') { skip('Only a work that has not started can be marked N.A.'); continue; }
      Object.assign(set, { status: 'N.A.', engineer: null, engineerName: '' });
      action = 'Marked N.A.';
    } else {
      if (item.status === 'Approved') { skip('This work is approved. Reopen it before changing it.'); continue; }
      if (item.status === 'N.A.') {
        if (b.required !== true) { skip('This work is marked N.A. Restore it first.'); continue; }
        // "Apply to stage" must not undo an N.A. decision.
        if (bulk && hasFields) { skipped += 1; continue; }
        set.status = 'Not started';
        action = 'Restored';
      }
      if (b.engineer !== undefined && (b.engineer || '') !== id(item.engineer)) {
        if (!b.engineer && !['Not started', 'N.A.'].includes(item.status)) { skip('This work has started. Choose another engineer instead.'); continue; }
        set.engineer = b.engineer || null;
        set.engineerName = b.engineer ? empName(engineer) : '';
        action = !b.engineer ? 'Allotment removed' : item.engineer ? 'Work re-allotted' : 'Work allotted';
        notes.push(item.engineer ? `${item.engineerName} → ${set.engineerName || 'not allotted'}` : set.engineerName);
      }
      for (const [key, label, changed] of [['startDate', 'Start', 'Start date changed'], ['targetDate', 'Target', 'Target date changed']]) {
        if (b[key] === undefined || b[key] === isoDay(item[key])) continue;
        set[key] = b[key] ? toDate(b[key]) : null;
        action ||= changed;
        notes.push(`${label} ${b[key] || 'cleared'}`);
      }
      if (b.instructions !== undefined && b.instructions !== (item.instructions ?? '')) {
        set.instructions = b.instructions;
        action ||= 'Instructions changed';
        notes.push(b.instructions ? `Instructions: ${b.instructions}` : 'Instructions cleared');
      }
    }
    if (!Object.keys(set).length) continue;
    // A new engineer or target date is reminded afresh.
    if ('engineer' in set || 'targetDate' in set) Object.assign(set, { targetNotifiedFor: null, overdueNotifiedFor: null });
    const saved = await QsWorkItem.findOneAndUpdate(
      { _id: item._id, status: item.status, engineer: item.engineer ?? null }, { $set: set }, { returnDocument: 'after' },
    ).lean();
    if (!saved) {
      if (!bulk) throw fail(409, STALE);
      skipped += 1;
      continue;
    }
    updated += 1;
    logs.push(logEntry(c, action, { workNo: item.workNo, note: notes.join(' · ') }));
    if (set.engineer) allotted.push(saved);
  }
  if (updated) {
    await addLog(r._id, ...logs);
    await recalcRequest(r._id);
  }
  if (allotted.length) {
    const project = await projectOf(r);
    // One notice per engineer per call.
    await tellEngineer(c, r, allotted[0], {
      type: 'allotted', mail: true, title: `QS works allotted to you: ${projectName(project)}`,
      detail: allotted.map((i) => `${i.workNo} ${i.name}`).join(', '),
    });
  }
  const due = isoDay(r.requiredBy);
  const warnings = updated && b.targetDate && due && b.targetDate > due ? [`Target date is later than the BOQ required-by date (${due}).`] : [];
  return res.json({ updated, skipped, warnings });
});

// ---- checking ------------------------------------------------------------------
async function headItem(user, itemId, what) {
  const c = await headAccess(user, what);
  const item = await QsWorkItem.findById(needId(itemId, 'Work')).lean();
  if (!item) throw fail(404, 'Work not found.');
  const request = await findRequest(item.request);
  assertUnlocked(request);
  return { c, item, request };
}

export const approve = handle(async (req, res) => {
  const { c, item, request } = await headItem(req.user, req.params.id, 'approves works');
  parse(emptySchema, req.body);
  if (!CHECK_STATUSES.includes(item.status)) throw fail(409, 'Only a submitted work can be approved.');
  const saved = await claimItem(
    { _id: item._id, status: item.status, engineer: item.engineer },
    { $set: { status: 'Approved', approvedAt: new Date(), progress: 100 } },
  );
  await closeAutoFollowUp(request._id, { stage: 'Revision', workNo: item.workNo }, 'Approved');
  await addLog(request._id, logEntry(c, 'Work approved', { workNo: item.workNo, note: item.name }));
  await recalcRequest(request._id);
  const project = await projectOf(request);
  await tellEngineer(c, request, saved, { type: 'approved', title: `Work approved: ${item.workNo} ${item.name}`, detail: projectName(project) });
  return res.json({ item: itemShape(saved, project) });
});

// Revise a submitted work, or reopen an approved one: both count as a revision.
async function sendBack(res, { c, item, request }, remarks, action) {
  const saved = await claimItem(
    { _id: item._id, status: item.status, engineer: item.engineer },
    { $set: { status: 'Revise', headRemark: remarks }, $inc: { revisionNo: 1 }, $unset: { approvedAt: 1 } },
  );
  await openAutoFollowUp(request._id, {
    stage: 'Revision', workNo: item.workNo, subject: `Revision R${saved.revisionNo}: ${item.workNo} ${item.name}`, remarks, days: 3,
    owner: item.engineer, ownerName: item.engineerName,
  });
  await addLog(request._id, logEntry(c, action, { workNo: item.workNo, note: `R${saved.revisionNo}: ${remarks}` }));
  await recalcRequest(request._id);
  const project = await projectOf(request);
  await tellEngineer(c, request, saved, {
    type: 'revision', mail: true, title: `Revise R${saved.revisionNo}: ${item.workNo} ${item.name}`, detail: `${projectName(project)} · ${remarks}`,
  });
  return res.json({ item: itemShape(saved, project) });
}

export const revise = handle(async (req, res) => {
  const ctx = await headItem(req.user, req.params.id, 'sends a work back');
  const { remarks } = parse(remarksSchema, req.body);
  if (!CHECK_STATUSES.includes(ctx.item.status)) throw fail(409, 'Only a submitted work can be sent back.');
  return sendBack(res, ctx, remarks, 'Sent back for revision');
});

export const reopen = handle(async (req, res) => {
  const ctx = await headItem(req.user, req.params.id, 'reopens a work');
  const { remarks } = parse(remarksSchema, req.body);
  if (ctx.item.status !== 'Approved') throw fail(409, 'Only an approved work can be reopened.');
  return sendBack(res, ctx, remarks, 'Work reopened');
});

export const itemMessage = handle(async (req, res) => {
  const { c, item, request } = await headItem(req.user, req.params.id, 'replies here');
  const { text } = parse(textSchema, req.body);
  if (!item.engineer) throw fail(409, 'Allot the work to an engineer first.');
  const message = await QsMessage.create({ item: item._id, request: request._id, from: c.userId, fromName: c.name, to: 'engineer', text });
  await addLog(request._id, logEntry(c, 'Message to engineer', { workNo: item.workNo, note: text }));
  await tellEngineer(c, request, item, { type: 'message', title: `Message from ${c.name}: ${item.workNo} ${item.name}`, detail: text });
  return res.status(201).json({ item: messageShape(message, item.workNo) });
});

// ---- work & checks / pending ----------------------------------------------------
const withRequest = (r, i, day) => ({ ...itemShape(i, r.project, day), request: requestRef(r) });

export const checks = handle(async (req, res) => {
  const c = await screenAccess(req.user);
  const { entries, filters, day } = await loadRequests(c, req.query, { extra: 'log' });
  const history = entries.flatMap(({ r, mine }) => {
    const own = filters.engineer ? new Set(mine.map((i) => i.workNo)) : null;
    return (r.log ?? [])
      .filter((l) => HISTORY_ACTIONS.has(l.action) && (!own || !l.workNo || own.has(l.workNo)))
      .map((l) => ({ ...logShape(l), request: { _id: r._id, number: r.number }, project: projectRef(r.project) }));
  });
  return res.json({
    awaiting: entries.flatMap(({ r, mine }) => mine.filter((i) => CHECK_STATUSES.includes(i.status)).map((i) => withRequest(r, i, day)))
      .sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt)),
    toAllot: entries.filter(({ r, row }) => row.counts.unallotted > 0 && !LOCKED_STATUSES.includes(r.status)).map((e) => e.row),
    toReturn: entries.filter(({ r }) => r.status === 'All Works Approved').map((e) => e.row),
    history: history.sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 200),
  });
});

export const pending = handle(async (req, res) => {
  const c = await screenAccess(req.user);
  const { entries, filters, day } = await loadRequests(c, req.query, { extra: 'followUps' });
  const in14 = addDays(day, 14);
  const requests = (test) => entries.filter(test).map((e) => e.row);
  const works = (test) => entries.flatMap(({ r, mine }) => mine.filter(test).map((i) => withRequest(r, i, day)));
  const lists = [
    ['new', 'New requests – works to allot', 'request', requests(({ r, row }) => row.counts.unallotted > 0 && !LOCKED_STATUSES.includes(r.status))],
    ['awaitingCheck', 'Works awaiting PTL check', 'item', works((i) => CHECK_STATUSES.includes(i.status))],
    ['revision', 'Revision requests pending', 'item', works((i) => i.status === 'Revise')],
    ['toReturn', 'All works approved – to return', 'request', requests(({ r }) => r.status === 'All Works Approved')],
    ['returned', 'Returned – awaiting acknowledgement', 'request', requests(({ r }) => r.status === RETURNED)],
    ['due14', 'Due in the next 14 days', 'request', requests(({ r }) => !['All Works Approved', ...LOCKED_STATUSES].includes(r.status)
      && !!r.requiredBy && isoDay(r.requiredBy) >= day && isoDay(r.requiredBy) <= in14)],
    ['overdue', 'Overdue', 'request', requests(({ row }) => row.overdue)],
    ['pastTarget', 'Works past their target date', 'item', works((i) => isItemOverdue(i, day))],
    ['awaitingInput', 'Awaiting drawings / design input', 'request', requests(({ r }) => !!r.awaitingInput && r.status !== 'Completed')],
  ].map(([key, label, kind, items]) => ({ key, label, kind, items }));
  const effective = (f) => new Date(f.revisedDue ?? f.due);
  const followUps = entries.flatMap(({ r, mine }) => {
    const own = filters.engineer ? new Set(mine.map((i) => i.workNo)) : null;
    return (r.followUps ?? []).filter((f) => !own || !f.workNo || own.has(f.workNo)).map((f) => followUpShape(r, f));
  }).sort((a, b) => Number(a.status === 'Done') - Number(b.status === 'Done') || effective(a) - effective(b));
  return res.json({ lists, followUps });
});

// ---- follow-ups --------------------------------------------------------------
async function followUpAnswer(res, request, followUpId, status = 200) {
  const r = await QsAllocation.findById(request._id).select('number project followUps').populate('project', PROJECT_FIELDS).lean();
  const f = r.followUps.find((x) => id(x) === String(followUpId));
  return res.status(status).json({ followUp: followUpShape(r, f) });
}

export const addFollowUp = handle(async (req, res) => {
  const c = await headAccess(req.user, 'adds follow-ups');
  const b = parse(followUpCreateSchema, req.body);
  const r = await findRequest(req.params.id);
  if (['Completed', 'Cancelled'].includes(r.status)) assertUnlocked(r);
  const item = b.workNo ? await QsWorkItem.findOne({ request: r._id, workNo: b.workNo }).select('engineer engineerName').lean() : null;
  const followUpId = new QsAllocation.base.Types.ObjectId();
  await QsAllocation.updateOne({ _id: r._id }, {
    $push: {
      followUps: {
        _id: followUpId, subject: b.subject, remarks: b.remarks, workNo: b.workNo, due: toDate(b.due), origDue: toDate(b.due),
        owner: item?.engineer ?? undefined, ownerName: item?.engineerName || c.name, createdBy: c.userId, createdByName: c.name,
      },
      log: logEntry(c, 'Follow-up added', { workNo: b.workNo, note: `Due ${b.due}: ${b.subject}` }),
    },
  });
  return followUpAnswer(res, r, followUpId, 201);
});

export const updateFollowUp = handle(async (req, res) => {
  const c = await headAccess(req.user, 'updates follow-ups');
  const b = parse(followUpUpdateSchema, req.body);
  const r = await findRequest(req.params.id);
  if (r.status === 'Cancelled') assertUnlocked(r);
  const f = (r.followUps ?? []).find((x) => id(x) === String(req.params.fid));
  if (!f) throw fail(404, 'Follow-up not found.');
  const set = {};
  const notes = [];
  if (b.actionTaken !== undefined && b.actionTaken !== (f.actionTaken ?? '')) { set['followUps.$.actionTaken'] = b.actionTaken; notes.push(`Action taken: ${b.actionTaken}`); }
  if (b.revisedDue && b.revisedDue !== isoDay(f.revisedDue)) {
    set['followUps.$.revisedDue'] = toDate(b.revisedDue);
    set['followUps.$.overdueNotifiedFor'] = null;
    notes.push(`Revised deadline ${b.revisedDue}`);
  }
  if (b.close && f.status === 'Open') { set['followUps.$.status'] = 'Done'; set['followUps.$.doneAt'] = new Date(); notes.push('Closed'); }
  if (notes.length) {
    await QsAllocation.updateOne(
      { _id: r._id, 'followUps._id': f._id },
      { $set: set, $push: { log: logEntry(c, 'Follow-up updated', { workNo: f.workNo, note: `${f.subject || f.remarks || 'Follow-up'} · ${notes.join(' · ')}` }) } },
    );
  }
  return followUpAnswer(res, r, f._id);
});

// ---- queries, documents, comments --------------------------------------------
// Who may write on a request besides the head: the allocator and engineers with a work on it.
async function participant(user, requestId) {
  const c = await worksAccess(user);
  const r = await findRequest(requestId);
  const as = c.level === 'head' ? 'head'
    : id(r.allocatedBy) === c.userId ? 'tl'
      : c.myEmp && await QsWorkItem.exists({ request: r._id, engineer: c.myEmp }) ? 'engineer' : null;
  if (!as) {
    if (c.level === 'management') throw fail(403, 'This view is read-only.');
    throw fail(404, 'Request not found.');
  }
  if (r.status === 'Cancelled' || as === 'engineer') assertUnlocked(r);
  return { c, r, as };
}

async function queryAnswer(res, request, queryId, status = 200) {
  const r = await QsAllocation.findById(request._id).select('coordination').lean();
  return res.status(status).json({ query: queryShape(r, r.coordination.find((x) => id(x) === String(queryId))) });
}

export const addQuery = handle(async (req, res) => {
  const { c, r, as } = await participant(req.user, req.params.id);
  if (as === 'tl') throw fail(403, 'Design queries are raised by the QS team.');
  if (r.status === 'Completed') assertUnlocked(r);
  const b = parse(querySchema, req.body);
  const queryId = new QsAllocation.base.Types.ObjectId();
  await QsAllocation.updateOne({ _id: r._id }, {
    $push: {
      coordination: { _id: queryId, type: b.type, text: b.text, dueDate: b.dueDate ? toDate(b.dueDate) : undefined, raisedBy: c.userId, raisedByName: c.name },
      log: logEntry(c, 'Design query raised', { note: `${b.type}: ${b.text}` }),
    },
  });
  if (!r.awaitingInput) await setAwaitingInput(r._id, b.type);
  const project = await projectOf(r);
  await tellTl(c, r, { type: 'query', mail: true, title: `QS query - ${b.type}: ${projectName(project)}`, detail: b.text });
  return queryAnswer(res, r, queryId, 201);
});

export const respondQuery = handle(async (req, res) => {
  const c = await worksAccess(req.user);
  const r = await findRequest(req.params.id);
  if (id(r.allocatedBy) !== c.userId) throw fail(403, 'Only the Structural Design TL who allocated the project answers design queries.');
  const { response } = parse(respondSchema, req.body);
  if (r.status === 'Cancelled') assertUnlocked(r);
  const x = (r.coordination ?? []).find((q) => id(q) === String(req.params.qid));
  if (!x) throw fail(404, 'Query not found.');
  const done = await QsAllocation.updateOne(
    { _id: r._id, coordination: { $elemMatch: { _id: x._id, status: 'Open' } } },
    {
      $set: { 'coordination.$.response': response, 'coordination.$.respondedByName': c.name, 'coordination.$.respondedAt': new Date() },
      $push: { log: logEntry(c, 'Design query answered', { note: `${x.type}: ${response}` }) },
    },
  );
  if (!done.matchedCount) throw fail(409, 'This query is already closed.');
  const project = await projectOf(r);
  await tellHead(c, r, { type: 'response', mail: true, title: `Query answered - ${x.type}: ${projectName(project)}`, detail: response });
  return queryAnswer(res, r, x._id);
});

export const closeQuery = handle(async (req, res) => {
  const c = await worksAccess(req.user);
  const r = await findRequest(req.params.id);
  parse(emptySchema, req.body);
  const x = (r.coordination ?? []).find((q) => id(q) === String(req.params.qid));
  if (c.level !== 'head' && id(x?.raisedBy) !== c.userId) throw fail(403, 'Only the QS Head or the person who raised it closes a query.');
  if (!x) throw fail(404, 'Query not found.');
  if (r.status === 'Cancelled') assertUnlocked(r);
  const done = await QsAllocation.updateOne(
    { _id: r._id, coordination: { $elemMatch: { _id: x._id, status: 'Open' } } },
    {
      $set: { 'coordination.$.status': 'Resolved', 'coordination.$.resolvedAt': new Date(), 'coordination.$.resolvedByName': c.name },
      $push: { log: logEntry(c, 'Design query closed', { note: `${x.type}: ${x.text ?? ''}` }) },
    },
  );
  if (!done.modifiedCount) throw fail(409, 'This query is already closed.');
  if (!await QsAllocation.exists({ _id: r._id, coordination: { $elemMatch: { status: 'Open' } } })) await setAwaitingInput(r._id, '');
  return queryAnswer(res, r, x._id);
});

export const addDocument = handle(async (req, res) => {
  const { c, r } = await participant(req.user, req.params.id);
  const b = parse(documentSchema, req.body);
  const documentId = new QsAllocation.base.Types.ObjectId();
  const document = { _id: documentId, name: b.title, category: b.type, link: b.link, by: c.userId, byName: c.name, at: new Date() };
  await QsAllocation.updateOne({ _id: r._id }, { $push: { documents: document, log: logEntry(c, 'Document added', { note: `${b.type}: ${b.title}` }) } });
  return res.status(201).json({ document: documentShape(r, document) });
});

export const deleteDocument = handle(async (req, res) => {
  const { c, r, as } = await participant(req.user, req.params.id);
  const d = (r.documents ?? []).find((x) => id(x) === String(req.params.did));
  if (!d) throw fail(404, 'Document not found.');
  if (as !== 'head' && id(d.by) !== c.userId) throw fail(403, 'Only the QS Head or the person who added it removes a document.');
  await QsAllocation.updateOne({ _id: r._id }, { $pull: { documents: { _id: d._id } }, $push: { log: logEntry(c, 'Document removed', { note: `${d.category}: ${d.name}` }) } });
  return res.json({ ok: true });
});

export const addComment = handle(async (req, res) => {
  const { c, r } = await participant(req.user, req.params.id);
  const { text } = parse(textSchema, req.body);
  const entry = logEntry(c, 'Comment', { note: text });
  await addLog(r._id, entry);
  return res.status(201).json({ entry: logShape(entry) });
});

export const coordination = handle(async (req, res) => {
  const c = await screenAccess(req.user);
  const { entries } = await loadRequests(c, req.query, { extra: 'coordination documents' });
  const rows = (pick, shape) => entries.flatMap(({ r }) => (pick(r) ?? []).map((x) => ({ ...shape(r, x), request: requestRef(r), project: projectRef(r.project) })))
    .sort((a, b) => new Date(b.at ?? 0) - new Date(a.at ?? 0));
  return res.json({ queries: rows((r) => r.coordination, queryShape), documents: rows((r) => r.documents, documentShape) });
});

// ---- performance (spec 5.8) ------------------------------------------------------
export const performance = handle(async (req, res) => {
  const c = await screenAccess(req.user);
  const { entries, filters, day } = await loadRequests(c, req.query);
  const works = entries.flatMap((e) => e.mine).filter((i) => i.engineer && i.status !== 'N.A.');
  const hours = await QsTimesheet.aggregate([
    { $match: { request: { $in: entries.map((e) => e.r._id) } } },
    { $group: { _id: '$employee', hours: { $sum: '$hours' } } },
  ]);
  const hoursOf = new Map(hours.map((h) => [id(h._id), h.hours]));
  const byEngineer = new Map();
  for (const i of works) {
    const k = id(i.engineer);
    if (!byEngineer.has(k)) byEngineer.set(k, { _id: i.engineer, name: i.engineerName, items: [] });
    byEngineer.get(k).items.push(i);
  }
  // Hours stay with the person who logged them, even after the work moved to someone else.
  const movedOn = [...hoursOf.keys()].filter((k) => !byEngineer.has(k) && (!filters.engineer || k === filters.engineer));
  if (movedOn.length) {
    for (const e of await Employee.find({ _id: { $in: movedOn } }).select('firstName middleName lastName empId').lean()) byEngineer.set(id(e), { _id: e._id, name: empName(e), items: [] });
  }
  const engineers = [...byEngineer.values()].map(({ _id, name, items }) => {
    const approved = items.filter((i) => i.status === 'Approved');
    const targeted = approved.filter((i) => i.targetDate);
    const awaitingCheck = items.filter((i) => CHECK_STATUSES.includes(i.status)).length;
    return {
      _id,
      name,
      projects: new Set(items.map((i) => id(i.request))).size,
      allotted: items.length,
      approved: approved.length,
      awaitingCheck,
      inHand: items.length - approved.length - awaitingCheck,
      completionPct: percent(approved.length, items.length),
      pastTarget: items.filter((i) => isItemOverdue(i, day)).length,
      onTimePct: percent(targeted.filter((i) => i.submittedAt && istDayKey(i.submittedAt) <= isoDay(i.targetDate)).length, targeted.length),
      revisions: items.reduce((s, i) => s + (i.revisionNo ?? 0), 0),
      avgDays: average(approved.filter((i) => i.approvedAt && i.startedAt).map((i) => (i.approvedAt - i.startedAt) / DAY_MS)),
      hours: round(hoursOf.get(id(_id)) ?? 0, 2),
      delays: items.reduce((s, i) => s + (i.delayCount ?? 0), 0),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const byTl = new Map();
  for (const { r, row } of entries) {
    const k = id(row.allocatedBy?._id);
    if (!byTl.has(k)) byTl.set(k, { _id: row.allocatedBy?._id ?? null, name: row.allocatedBy?.name ?? '', rows: [] });
    byTl.get(k).rows.push(r);
  }
  const tls = [...byTl.values()].map(({ _id, name, rows }) => ({
    _id,
    name,
    requests: rows.length,
    open: rows.filter((r) => ![RETURNED, 'Completed'].includes(r.status)).length,
    returned: rows.filter((r) => r.returnedOn).length,
    acknowledged: rows.filter((r) => r.acknowledgedOn).length,
    avgTurnaroundDays: average(rows.filter((r) => r.returnedOn).map((r) => (r.returnedOn - r.createdAt) / DAY_MS)),
  })).sort((a, b) => a.name.localeCompare(b.name));

  const handed = entries.map((e) => e.r).filter((r) => r.returnedOn && r.requiredBy);
  const onTime = handed.filter((r) => istDayKey(r.returnedOn) <= isoDay(r.requiredBy)).length;
  return res.json({ engineers, tls, handBacks: { onTime, delayed: handed.length - onTime } });
});

// ---- notifications and audit trail -------------------------------------------------
export const notificationRows = async (userIds) => (await Notification.find({ users: { $in: userIds }, type: /^qs-works/ })
  .sort({ createdAt: -1 }).limit(100).select('title detail type link createdAt').lean())
  .map((n) => ({ _id: n._id, title: n.title, detail: n.detail ?? '', type: n.type, link: n.link ?? null, createdAt: n.createdAt, at: n.createdAt }));

export const activity = handle(async (req, res) => {
  const c = await screenAccess(req.user);
  // Deleted requests stay in the audit trail.
  const { entries } = await loadRequests(c, req.query, { extra: 'log', includeCancelled: true });
  const log = entries.flatMap(({ r }) => logFor(c, r.log).map((l) => ({ ...logShape(l), requestId: r._id, number: r.number, project: projectRef(r.project) })));
  return res.json({
    notifications: await notificationRows([c.userId]),
    log: log.sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 300),
  });
});
