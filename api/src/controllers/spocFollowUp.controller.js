import { z } from 'zod';
import { istDayKey } from '../config/attendance.js';
import { isSuperRole } from '../config/roles.js';
import { Employee } from '../models/Employee.js';
import { FollowUpActivity } from '../models/FollowUpActivity.js';
import { Project } from '../models/Project.js';
import { FOLLOW_UP_RESPONSES, FOLLOW_UP_TYPES, LEGACY_KINDS, SpocFollowUp } from '../models/SpocFollowUp.js';
import { User } from '../models/User.js';
import { notify, userIdsForEmployees } from '../models/Notification.js';
import { sendMail } from '../services/mailer.js';
import { projectScopeIds } from '../utils/projectScope.js';

// 04 Dec 2026 (DT-MIS Due Date Tracking): SPOC Dashboard → Pending & Follow-ups.
// SPOCs add, edit, reschedule (reason mandatory), complete and reopen follow-ups
// for their own projects; the Design Management Head (and the directors) see
// every SPOC's follow-ups read-only. Every change goes to the append-only
// FollowUpActivity log; "Updated by" is always the logged-in user.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const id = z.string().regex(/^[0-9a-fA-F]{24}$/);
const fields = {
  project: id,
  kind: z.enum(FOLLOW_UP_TYPES),
  item: z.string().trim().min(1, 'Description / action required is mandatory.').max(1000),
  assignee: id,
  dueDate: z.string().regex(DAY, 'Due date is mandatory.'),
  service: z.string().trim().max(40).optional(),
  remarks: z.string().trim().max(1000).optional(),
};
const createSchema = z.object(fields).strict();
const updateSchema = z.object({
  ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()])),
  reason: z.string().trim().max(500).optional(),
}).strict();
const respondSchema = z.object({
  status: z.enum(FOLLOW_UP_RESPONSES),
  note: z.string().trim().max(1000).optional(),
}).strict();
const completeSchema = z.object({
  completedOn: z.string().regex(DAY, 'Enter the completion date.'),
  remarks: z.string().trim().max(1000).optional(),
}).strict();

// Only SPOCs write. A SPOC reads their own projects; the Design Management Head
// and other management (not project-scoped) read every SPOC's follow-ups.
export const FOLLOW_UP_WRITERS = ['coordinator'];
const canWrite = (user) => isSuperRole(user?.role) || FOLLOW_UP_WRITERS.includes(user?.role);

// null = all projects.
const scope = (user) => projectScopeIds(user);
async function visible(user, project) {
  const ids = await scope(user);
  return !ids || ids.includes(String(project));
}

const asDate = (day) => new Date(`${day}T00:00:00.000Z`);
const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const issue = (err) => err.issues?.[0]?.message ?? 'Invalid follow-up.';
const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ').trim();
const daysBetween = (a, b) => Math.round((asDate(b) - asDate(a)) / DAY_MS);

// Upcoming / Due Today / Overdue / Completed, worked out from the due date.
export function derivedStatus(f, today = istDayKey()) {
  if (f.status !== 'Open') return 'Completed';
  const due = dayOf(f.dueDate);
  if (due > today) return 'Upcoming';
  if (due === today) return 'Due Today';
  return 'Overdue';
}

async function actorName(user) {
  if (!user?.id) return 'System';
  const u = await User.findById(user.id).select('name').lean();
  return u?.name || user.email || 'Unknown user';
}
async function logEntries(f, user, entries) {
  if (!entries.length) return;
  const byName = await actorName(user);
  const at = new Date();
  await FollowUpActivity.insertMany(entries.map(([action, detail]) => ({
    followUp: f._id, project: f.project?._id ?? f.project, at, by: user?.id ?? null, byName, action, detail,
  })));
}

// Records saved before 04 Dec: map the old types and "Done", set the original
// due date, and move the embedded log into the Activity Log table.
let migrated = false;
export async function migrateLegacyFollowUps() {
  if (migrated) return;
  const raw = SpocFollowUp.collection;
  const legacy = await raw.find({ origDue: { $exists: false } }).toArray();
  for (const f of legacy) {
    const users = new Map((await User.find({ _id: { $in: (f.log ?? []).map((l) => l.by).filter(Boolean) } }).select('name').lean()).map((u) => [String(u._id), u.name]));
    const rows = (f.log ?? []).map((l) => ({
      followUp: f._id, project: f.project, at: l.at ?? f.createdAt ?? new Date(), by: l.by ?? null,
      byName: l.auto ? 'System' : users.get(String(l.by)) || 'Unknown user', action: l.auto ? 'Reminder' : 'Update', detail: l.text,
    }));
    if (rows.length) await FollowUpActivity.insertMany(rows);
    const remarks = [f.remarks, f.party ? `From: ${f.party}` : ''].filter(Boolean).join(' · ');
    await raw.updateOne({ _id: f._id }, {
      $set: {
        kind: LEGACY_KINDS[f.kind] ?? f.kind,
        status: f.status === 'Done' ? 'Completed' : f.status,
        origDue: f.dueDate,
        spoc: f.spoc ?? f.createdBy ?? null,
        ...(f.status === 'Done' ? { completedOn: f.doneAt ?? f.updatedAt, completedBy: null } : {}),
        ...(remarks ? { remarks } : {}),
        overdueNotifiedFor: f.overdueLoggedAt ? f.dueDate : null,
        revisions: f.revisions ?? [],
      },
      $unset: { log: '', party: '', service: '', meetingDate: '', doneAt: '', dueSoonLoggedAt: '', overdueLoggedAt: '' },
    });
  }
  migrated = true;
}

function serialize(f, today) {
  return { ...f, derivedStatus: derivedStatus(f, today) };
}
const populateList = (q) => q
  .populate('project', 'name code jobNumber')
  .populate('spoc', 'name')
  .populate('createdBy', 'name')
  .populate('completedBy', 'name')
  .populate('revisions.by', 'name');

// The logged-in user's Employee id ('' when the login has no HR record).
async function myEmployee(user) {
  const u = await User.findById(user.id).select('employee').lean();
  return u?.employee ? String(u.employee) : '';
}
const escapeRegex = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/spoc/follow-ups?project=&service=&assignedToMe=true
export async function listFollowUps(req, res, next) {
  try {
    await migrateLegacyFollowUps();
    const project = String(req.query.project ?? '');
    const service = String(req.query.service ?? '').trim();
    if (project && !/^[0-9a-fA-F]{24}$/.test(project)) return res.status(400).json({ message: 'Invalid project.' });
    const me = await myEmployee(req.user);
    // 09 Dec 2026: follow-ups assigned to the signed-in person, whatever project they sit on.
    if (req.query.assignedToMe === 'true') {
      const mine = me ? { assignee: me } : { _id: { $in: [] } };
      await runFollowUpAlerts(new Date(), mine);
      const today = istDayKey();
      const items = await populateList(SpocFollowUp.find(mine).sort({ dueDate: 1, _id: 1 })).lean();
      return res.json({ items: items.map((f) => serialize(f, today)), total: items.length, today, canEdit: false, me });
    }
    const ids = await scope(req.user);
    if (project && ids && !ids.includes(project)) return res.status(404).json({ message: 'Project not found.' });
    const filter = project ? { project } : ids ? { project: { $in: ids } } : {};
    if (service) filter.service = new RegExp(`^${escapeRegex(service)}$`, 'i');
    // "Became overdue" is recorded the first time an item is found overdue.
    await runFollowUpAlerts(new Date(), filter);
    const today = istDayKey();
    const items = await populateList(SpocFollowUp.find(filter).sort({ dueDate: 1, _id: 1 })).lean();
    return res.json({ items: items.map((f) => serialize(f, today)), total: items.length, today, canEdit: canWrite(req.user), me });
  } catch (err) { return next(err); }
}

// GET /api/spoc/follow-ups/activity?project=&followUp=  (newest first)
export async function listFollowUpActivity(req, res, next) {
  try {
    await migrateLegacyFollowUps();
    const project = String(req.query.project ?? '');
    const followUp = String(req.query.followUp ?? '');
    const ids = await scope(req.user);
    const filter = {};
    if (followUp) {
      if (!/^[0-9a-fA-F]{24}$/.test(followUp)) return res.status(400).json({ message: 'Invalid follow-up.' });
      const f = await SpocFollowUp.findById(followUp).select('project').lean();
      if (!f || (ids && !ids.includes(String(f.project)))) return res.status(404).json({ message: 'Follow-up not found.' });
      filter.followUp = followUp;
    } else if (project) {
      if (!/^[0-9a-fA-F]{24}$/.test(project)) return res.status(400).json({ message: 'Invalid project.' });
      if (ids && !ids.includes(project)) return res.status(404).json({ message: 'Project not found.' });
      filter.project = project;
    } else if (ids) filter.project = { $in: ids };
    const items = await FollowUpActivity.find(filter).sort({ at: -1, _id: -1 }).limit(2000)
      .populate('project', 'name code jobNumber')
      .populate('followUp', 'kind item')
      .lean();
    return res.json({ items });
  } catch (err) { return next(err); }
}

// GET /api/spoc/follow-ups/options — projects the SPOC may use, and the employee list.
export async function followUpOptions(req, res, next) {
  try {
    const ids = await scope(req.user);
    const [projects, employees] = await Promise.all([
      Project.find(ids ? { _id: { $in: ids } } : {}).select('name code jobNumber').sort({ name: 1 }).lean(),
      Employee.find({ status: { $ne: 'Exited' } }).select('firstName middleName lastName empId branch department').sort({ firstName: 1 }).lean(),
    ]);
    return res.json({
      projects: projects.map((p) => ({ _id: p._id, name: p.name || p.code })),
      employees: employees.map((e) => ({ _id: e._id, name: empName(e), empId: e.empId, branch: e.branch, department: e.department })),
    });
  } catch (err) { return next(err); }
}

async function assigneeOf(eid) {
  const e = await Employee.findById(eid).select('firstName middleName lastName').lean();
  return e ? empName(e) : null;
}

// Tell the person a follow-up is assigned to (bell + push). Best-effort.
async function notifyAssignee(f, verb) {
  try {
    if (!f.assignee) return;
    const project = await Project.findById(f.project?._id ?? f.project).select('name code jobNumber').lean();
    await notify({
      users: await userIdsForEmployees([f.assignee]),
      project: f.project?._id ?? f.project,
      link: { view: 'project-detail', id: String(f.project?._id ?? f.project) },
      type: 'follow-up',
      title: `Follow-up ${verb}: ${f.kind}${project ? ` (${project.name || project.code})` : ''}`,
      detail: `${f.item} · due ${dayOf(f.dueDate)}`,
    });
  } catch { /* best-effort */ }
}

// POST /api/spoc/follow-ups
export async function createFollowUp(req, res, next) {
  try {
    const parsed = createSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const b = parsed.data;
    if (!(await visible(req.user, b.project))) return res.status(404).json({ message: 'Project not found.' });
    const assigneeName = await assigneeOf(b.assignee);
    if (!assigneeName) return res.status(400).json({ message: 'Select the person responsible from the employee list.' });
    const due = asDate(b.dueDate);
    const doc = await SpocFollowUp.create({
      project: b.project, kind: b.kind, item: b.item, assignee: b.assignee, assigneeName,
      dueDate: due, origDue: due, service: b.service || undefined, remarks: b.remarks || undefined, status: 'Open',
      spoc: req.user.id, createdBy: req.user.id,
    });
    await logEntries(doc, req.user, [['Follow-up created',
      [`Type: ${b.kind}`, b.service ? `Service: ${b.service}` : '', `Assigned to: ${assigneeName}`, `Original due date: ${b.dueDate}`, b.remarks ? `Remarks: ${b.remarks}` : ''].filter(Boolean).join(' · ')]]);
    await notifyAssignee(doc, 'assigned to you');
    return res.status(201).json({ item: doc });
  } catch (err) { return next(err); }
}

async function loadEditable(req, res) {
  await migrateLegacyFollowUps();
  const doc = await SpocFollowUp.findById(req.params.id);
  if (!doc || !(await visible(req.user, doc.project))) {
    res.status(404).json({ message: 'Follow-up not found.' });
    return null;
  }
  return doc;
}

// PATCH /api/spoc/follow-ups/:id — edit details / remarks / due date (reason mandatory).
export async function updateFollowUp(req, res, next) {
  try {
    const parsed = updateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const doc = await loadEditable(req, res);
    if (!doc) return undefined;
    if (doc.status !== 'Open') return res.status(400).json({ message: 'Reopen the follow-up before editing it.' });
    const b = parsed.data;
    const entries = [];
    const changes = [];
    let tellAssignee = false;

    if (b.dueDate && b.dueDate !== dayOf(doc.dueDate)) {
      if (!b.reason) return res.status(400).json({ message: 'A reason for the date change is mandatory.' });
      const from = dayOf(doc.dueDate);
      doc.revisions.push({ from: doc.dueDate, to: asDate(b.dueDate), reason: b.reason, by: req.user.id, at: new Date() });
      doc.dueDate = asDate(b.dueDate);
      tellAssignee = true;
      entries.push(['Due date revised', `${from} → ${b.dueDate} · Reason: ${b.reason} · Original due date: ${dayOf(doc.origDue)}`]);
    }
    if (b.project && b.project !== String(doc.project)) {
      if (!(await visible(req.user, b.project))) return res.status(404).json({ message: 'Project not found.' });
      const [a, z2] = await Promise.all([Project.findById(doc.project).select('name code jobNumber').lean(), Project.findById(b.project).select('name code jobNumber').lean()]);
      if (!z2) return res.status(404).json({ message: 'Project not found.' });
      changes.push(`Project: ${a?.name || a?.code || '—'} → ${z2.name || z2.code}`);
      doc.project = b.project;
    }
    if (b.kind && b.kind !== doc.kind) { changes.push(`Type: ${doc.kind} → ${b.kind}`); doc.kind = b.kind; }
    if (b.item && b.item !== doc.item) { changes.push(`Action: ${doc.item} → ${b.item}`); doc.item = b.item; tellAssignee = true; }
    if (b.service !== undefined && (b.service || '') !== (doc.service || '')) { changes.push(`Service: ${doc.service || '—'} → ${b.service || '—'}`); doc.service = b.service || undefined; }
    if (b.assignee && b.assignee !== String(doc.assignee ?? '')) {
      const name = await assigneeOf(b.assignee);
      if (!name) return res.status(400).json({ message: 'Select the person responsible from the employee list.' });
      changes.push(`Assigned to: ${doc.assigneeName || '—'} → ${name}`);
      doc.assignee = b.assignee;
      doc.assigneeName = name;
      tellAssignee = true;
    }
    if (changes.length) entries.push(['Details edited', changes.join(' · ')]);
    if (b.remarks !== undefined && (b.remarks || '') !== (doc.remarks || '')) {
      doc.remarks = b.remarks || undefined;
      entries.push(['Remarks updated', b.remarks || '(cleared)']);
    }
    // Nothing changed → nothing logged.
    if (!entries.length) return res.json({ item: doc, unchanged: true });
    await doc.save();
    await logEntries(doc, req.user, entries);
    if (tellAssignee) await notifyAssignee(doc, 'updated');
    return res.json({ item: doc });
  } catch (err) { return next(err); }
}

// POST /api/spoc/follow-ups/:id/complete
export async function completeFollowUp(req, res, next) {
  try {
    const parsed = completeSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const doc = await loadEditable(req, res);
    if (!doc) return undefined;
    if (doc.status !== 'Open') return res.status(400).json({ message: 'This follow-up is already completed.' });
    const { completedOn, remarks } = parsed.data;
    const previous = derivedStatus(doc);
    const late = daysBetween(dayOf(doc.dueDate), completedOn);
    doc.status = 'Completed';
    doc.completedOn = asDate(completedOn);
    doc.completedBy = req.user.id;
    await doc.save();
    await logEntries(doc, req.user, [['Status changed → Completed',
      [`Previous status: ${previous}`, `Completed on: ${completedOn}`, late > 0 ? `${late} day${late === 1 ? '' : 's'} after the due date` : '', remarks ? `Closing remarks: ${remarks}` : ''].filter(Boolean).join(' · ')]]);
    return res.json({ item: doc });
  } catch (err) { return next(err); }
}

// POST /api/spoc/follow-ups/:id/respond — the assignee answers (any internal login).
export async function respondFollowUp(req, res, next) {
  try {
    const parsed = respondSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: 'Select a response.' });
    await migrateLegacyFollowUps();
    const doc = /^[0-9a-fA-F]{24}$/.test(req.params.id) ? await SpocFollowUp.findById(req.params.id) : null;
    const me = await myEmployee(req.user);
    if (!doc || (!isSuperRole(req.user.role) && (!me || String(doc.assignee ?? '') !== me))) {
      return res.status(404).json({ message: 'Follow-up not found.' });
    }
    if (doc.status !== 'Open') return res.status(400).json({ message: 'This follow-up is already completed.' });
    const { status, note } = parsed.data;
    const byName = await actorName(req.user);
    doc.lastResponse = { status, note: note || undefined, at: new Date(), by: req.user.id, byName };
    await doc.save();
    await logEntries(doc, req.user, [[`Assignee response → ${status}`, note || '']]);
    if (doc.spoc) {
      try {
        const project = await Project.findById(doc.project).select('name code jobNumber').lean();
        await notify({
          users: [doc.spoc], project: doc.project, link: { view: 'my-coordination' }, type: 'follow-up-response',
          title: `Follow-up response: ${status}${project ? ` (${project.name || project.code})` : ''}`,
          detail: `${byName} · ${doc.item}${note ? ` · ${note.slice(0, 120)}` : ''}`,
        });
      } catch { /* best-effort */ }
    }
    return res.json({ item: doc });
  } catch (err) { return next(err); }
}

// POST /api/spoc/follow-ups/:id/reopen
export async function reopenFollowUp(req, res, next) {
  try {
    const doc = await loadEditable(req, res);
    if (!doc) return undefined;
    if (doc.status === 'Open') return res.status(400).json({ message: 'This follow-up is already open.' });
    doc.status = 'Open';
    doc.completedOn = undefined;
    doc.completedBy = undefined;
    await doc.save();
    await logEntries(doc, req.user, [['Status changed → Reopened', 'Completed → Reopened']]);
    return res.json({ item: doc });
  } catch (err) { return next(err); }
}

// Overdue job (§10.3): Open items with due < today whose overdue notice has not
// been sent for the current due date. Writes "Became overdue — SPOC notified",
// sets overdueNotifiedFor = due, and tells the SPOC (bell + email). Runs from
// the scheduled sweep and whenever the list is opened.
export async function runFollowUpAlerts(now = new Date(), filter = {}) {
  await migrateLegacyFollowUps();
  const today = istDayKey(now);
  const items = await SpocFollowUp.find({
    ...filter,
    status: 'Open',
    dueDate: { $lt: asDate(today) },
    $expr: { $ne: ['$overdueNotifiedFor', '$dueDate'] },
  }).populate('project', 'name code jobNumber').populate('spoc', 'name email').lean();
  let sent = 0;
  for (const f of items) {
    // Claim first so two API instances never double-log.
    const claimed = await SpocFollowUp.updateOne(
      { _id: f._id, status: 'Open', dueDate: f.dueDate, overdueNotifiedFor: f.overdueNotifiedFor ?? null },
      { $set: { overdueNotifiedFor: f.dueDate } },
    );
    if (!claimed.modifiedCount) continue;
    const due = dayOf(f.dueDate);
    const spocName = f.spoc?.name || 'SPOC';
    await FollowUpActivity.create({
      followUp: f._id, project: f.project?._id ?? f.project, at: now, by: null, byName: 'System',
      action: 'Became overdue — SPOC notified', detail: `Due date: ${due} · SPOC notified: ${spocName}`,
    });
    const projectName = f.project?.name || f.project?.code || '';
    const title = `Follow-up overdue: ${f.kind}${projectName ? ` (${projectName})` : ''}`;
    if (f.spoc?._id) {
      await notify({
        users: [f.spoc._id], project: f.project?._id, link: { view: 'my-coordination' },
        type: 'follow-up-overdue', title, detail: `${f.item} · due ${due} · assigned to ${f.assigneeName || '—'}`,
      }).catch(() => {});
      await sendMail({
        to: [f.spoc.email],
        subject: `DT-MIS: ${title}`,
        text: [`Dear ${spocName},`, '', 'The following follow-up is overdue:', '',
          `Project: ${projectName}`, `Type: ${f.kind}`, `Action required: ${f.item}`,
          `Assigned to: ${f.assigneeName || '—'}`, `Due date: ${due}`, `Original due date: ${dayOf(f.origDue)}`,
          '', 'Please update it under SPOC Dashboard → Pending & Follow-ups in DT-MIS.'].join('\n'),
      }).catch(() => {});
    }
    sent += 1;
  }
  return sent;
}
