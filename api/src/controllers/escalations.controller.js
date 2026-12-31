import { z } from 'zod';
import { istDayKey } from '../config/attendance.js';
import { expandServices } from '../config/services.js';
import { nextNumber } from '../models/Counter.js';
import { GbsProject } from '../models/gbs/GbsProject.js';
import { GbsTask } from '../models/gbs/GbsTask.js';
import {
  ESCALATION_CATEGORIES, ESCALATION_LEVELS, ESCALATION_PRIORITIES, ESCALATION_STATUSES,
  ESCALATION_RAISER_ROLES, Escalation, levelOfRole,
} from '../models/Escalation.js';
import { notify } from '../models/Notification.js';
import { Project } from '../models/Project.js';
import { Team } from '../models/Team.js';
import { User } from '../models/User.js';
import { sendMail } from '../services/mailer.js';
import { approverScope, approverUserIdsFor } from '../utils/approverScope.js';
import { projectScopeIds } from '../utils/projectScope.js';

// 04 Dec 2026: DT-MIS Escalation Management Module.
//  - Only SPOCs (login role "coordinator") and, from 30 Dec 2026, the GBS login raise
//    escalations, for their allotted projects / services. No other role can create one.
//  - Every escalation has one responsible authority (assignedTo) at a level of
//    SPOC → TL/PTL → ATD/TD → Associate Director → Executive / Founding Directors;
//    the SPOC may escalate directly to a higher level.
//  - TL/PTL and ATD/TD acknowledge, comment, take action and forward; the
//    Associate Director also assigns; Executive / Founding Directors also
//    intervene and resolve. The responsible authority resolves; the SPOC (or an
//    Executive / Founding Director) records final closure.
//  - Management sees escalations by reporting hierarchy and authority;
//    confidential ones only reach the SPOC, the people who have held it and the
//    Executive / Founding Directors.
const OID = /^[0-9a-fA-F]{24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const TOP_ROLES = ['executive_director', 'founding_director'];
const ASSIGN_ROLES = ['associate_director', ...TOP_ROLES];
const AWAITING_ACK = ['Submitted', 'Pending Acknowledgement', 'Forwarded'];
const DONE = ['Resolved', 'Closed'];
const id = (v) => String(v?._id ?? v ?? '');
const issue = (err) => err.issues?.[0]?.message ?? 'Invalid request.';
// The person who raises: a SPOC or the GBS login.
const isSpoc = (user) => ESCALATION_RAISER_ROLES.includes(user?.role);
// The GBS login's projects are also the Green Building projects it manages or has a task in.
async function raiserProjectIds(user) {
  const ids = (await projectScopeIds(user)) ?? [];
  if (user.role !== 'gbs') return ids;
  const { employee } = (await User.findById(user.id).select('employee').lean()) ?? {};
  if (!employee) return ids;
  const [own, tasks] = await Promise.all([GbsProject.find({ $or: [{ pm: employee }, { sm: employee }] }).select('project').lean(), GbsTask.distinct('project', { assignee: employee })]);
  return [...new Set([...ids, ...own.map((g) => id(g.project)), ...tasks.map(id)])];
}
const isTop = (user) => TOP_ROLES.includes(user?.role);

const createSchema = z.object({
  scope: z.enum(['Project', 'Service']),
  project: z.string().regex(OID, 'Select the project.'),
  service: z.string().trim().max(60).optional(),
  category: z.enum(ESCALATION_CATEGORIES, { message: 'Select the category.' }),
  priority: z.enum(ESCALATION_PRIORITIES, { message: 'Select the priority.' }),
  subject: z.string().trim().min(1, 'Enter the subject.').max(200),
  description: z.string().trim().min(1, 'Describe the issue.').max(4000),
  requiredBy: z.string().regex(DAY, 'Enter the date a resolution is required by.'),
  confidential: z.boolean().optional(),
  level: z.number().int().min(1).max(4),
  assignedTo: z.string().regex(OID, 'Select the responsible authority.'),
}).strict();
const noteSchema = (required) => z.object({ note: required ? z.string().trim().min(1, 'Enter a note.').max(2000) : z.string().trim().max(2000).optional() }).strict();
const targetSchema = z.object({ to: z.string().regex(OID, 'Select the authority.'), note: z.string().trim().max(2000).optional() }).strict();

async function meOf(user) {
  return User.findById(user.id).select('name email role employee').populate('employee', 'department branch firstName middleName lastName').lean();
}

// Mongo filter of the escalations this user may see.
async function visibilityFilter(user) {
  if (isSpoc(user)) return { raisedBy: user.id };
  if (isTop(user)) return {};
  if (!levelOfRole(user.role)) return { _id: { $in: [] } };
  const scope = await approverScope(user);
  const inChain = scope.all ? {} : { raisedByEmployee: { $in: scope.ids } };
  return { $or: [{ involved: user.id }, { confidential: { $ne: true }, ...inChain }] };
}
async function canView(user, doc) {
  if (isSpoc(user)) return id(doc.raisedBy) === id(user.id);
  if (isTop(user)) return true;
  if (!levelOfRole(user.role)) return false;
  if ((doc.involved ?? []).some((u) => id(u) === id(user.id))) return true;
  if (doc.confidential) return false;
  const scope = await approverScope(user);
  return scope.all || scope.ids.includes(id(doc.raisedByEmployee));
}

const populate = (q) => q
  .populate('project', 'name code jobNumber branch')
  .populate('raisedBy', 'name')
  .populate('assignedTo', 'name role')
  .populate('resolvedBy', 'name');

function shape(doc, user) {
  const today = istDayKey();
  const open = !DONE.includes(doc.status);
  const due = doc.requiredBy ? new Date(doc.requiredBy).toISOString().slice(0, 10) : '';
  const end = doc.resolvedAt ?? doc.closedAt ?? new Date();
  return {
    ...doc,
    overdue: open && due && due < today,
    ageDays: Math.max(0, Math.floor((new Date(end) - new Date(doc.createdAt)) / DAY_MS)),
    levelLabel: ESCALATION_LEVELS.find((l) => l.level === doc.level)?.label ?? '',
    isMine: id(doc.assignedTo) === id(user.id),
  };
}

// Tell people about an escalation: bell + email. Never throws.
async function tell(userIds, doc, title, detail) {
  const ids = [...new Set(userIds.map(id).filter((v) => OID.test(v)))];
  if (!ids.length) return;
  await notify({ users: ids, project: doc.project?._id ?? doc.project, link: { view: 'escalations' }, type: 'escalation', title, detail }).catch(() => {});
  const users = await User.find({ _id: { $in: ids } }).select('email').lean();
  await sendMail({
    to: users.map((u) => u.email),
    subject: `DT-MIS: ${title}`,
    text: [title, '', detail, '', 'Open DT-MIS → Escalation for the full history.'].filter((l) => l !== undefined).join('\n'),
  }).catch(() => {});
}
const label = (doc) => `${doc.number} · ${doc.subject}`;

async function authorityUser(uid) {
  const u = await User.findById(uid).select('name role isActive employee').populate('employee', 'department').lean();
  if (!u || u.isActive === false || !levelOfRole(u.role)) return null;
  return u;
}

// GET /api/escalations/meta
export async function escalationMeta(req, res) {
  return res.json({
    categories: ESCALATION_CATEGORIES,
    priorities: ESCALATION_PRIORITIES,
    statuses: ESCALATION_STATUSES,
    levels: ESCALATION_LEVELS.map(({ level, label: l }) => ({ level, label: l })),
    canRaise: isSpoc(req.user),
    myLevel: levelOfRole(req.user.role),
    canAssign: ASSIGN_ROLES.includes(req.user.role),
    canIntervene: isTop(req.user),
  });
}

// GET /api/escalations/projects — the SPOC's allotted projects and their services.
export async function escalationProjects(req, res, next) {
  try {
    if (!isSpoc(req.user)) return res.status(403).json({ message: 'Only SPOCs raise escalations.' });
    const ids = await raiserProjectIds(req.user);
    const projects = await Project.find({ _id: { $in: ids } }).select('name code jobNumber branch services').sort({ name: 1 }).lean();
    return res.json({ items: projects.map((p) => ({ _id: p._id, name: p.name || p.code, branch: p.branch, services: expandServices(p.services ?? []) })) });
  } catch (err) { return next(err); }
}

// GET /api/escalations/authorities?level=&project=  — people who can hold an
// escalation at a level; the ones in the reporting hierarchy are suggested.
export async function escalationAuthorities(req, res, next) {
  try {
    const level = Number(req.query.level);
    const def = ESCALATION_LEVELS.find((l) => l.level === level);
    if (!def) return res.status(400).json({ message: 'Select the escalation level.' });
    const project = String(req.query.project ?? '');
    const users = await User.find({ role: { $in: def.roles }, isActive: { $ne: false } })
      .select('name role employee').populate('employee', 'department branch').sort({ name: 1 }).lean();
    const suggested = new Set();
    // The SPOC's reporting chain (TL / PTL / ATD / TD / AD who approve for them).
    const me = await User.findById(req.user.id).select('employee').lean();
    if (me?.employee) for (const uid of await approverUserIdsFor(me.employee)) suggested.add(uid);
    // TL / PTL: the project's principal team leads and team leads.
    if (level === 1 && OID.test(project)) {
      const [p, teams] = await Promise.all([
        Project.findById(project).select('principalTeamLeads').lean(),
        Team.find({ projects: project, active: { $ne: false } }).select('lead').lean(),
      ]);
      const leadEmps = new Set([...(p?.principalTeamLeads ?? []).map((t) => id(t.employee)), ...teams.map((t) => id(t.lead))].filter(Boolean));
      for (const u of users) if (leadEmps.has(id(u.employee))) suggested.add(id(u));
    }
    const items = users.map((u) => ({
      _id: u._id, name: u.name, role: u.role, department: u.employee?.department ?? '', branch: u.employee?.branch ?? '', suggested: suggested.has(id(u)),
    })).sort((a, b) => Number(b.suggested) - Number(a.suggested) || a.name.localeCompare(b.name));
    return res.json({ items });
  } catch (err) { return next(err); }
}

// GET /api/escalations
export async function listEscalations(req, res, next) {
  try {
    const filter = await visibilityFilter(req.user);
    const items = await populate(Escalation.find(filter).select('-history.note -history.by -history.byName -history.fromStatus -history.toStatus -history.to -history.toName').sort({ createdAt: -1 })).lean();
    // `forwarded`: sent on to higher management at least once (SPOC "Forwarded Escalations").
    return res.json({
      items: items.map((d) => ({ ...shape(d, req.user), forwarded: (d.history ?? []).some((h) => h.action === 'Forwarded'), history: undefined })),
      today: istDayKey(),
    });
  } catch (err) { return next(err); }
}

// GET /api/escalations/:id
export async function getEscalation(req, res, next) {
  try {
    if (!OID.test(req.params.id)) return res.status(404).json({ message: 'Escalation not found.' });
    const doc = await populate(Escalation.findById(req.params.id)).lean();
    if (!doc || !(await canView(req.user, doc))) return res.status(404).json({ message: 'Escalation not found.' });
    return res.json({ item: shape(doc, req.user) });
  } catch (err) { return next(err); }
}

// POST /api/escalations — SPOC only.
export async function createEscalation(req, res, next) {
  try {
    if (!isSpoc(req.user)) return res.status(403).json({ message: 'Only SPOCs can raise escalations.' });
    const parsed = createSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const b = parsed.data;
    const ids = await raiserProjectIds(req.user);
    if (!ids.includes(b.project)) return res.status(404).json({ message: 'Project not found among your allotted projects.' });
    if (b.scope === 'Service' && !b.service) return res.status(400).json({ message: 'Select the service.' });
    const authority = await authorityUser(b.assignedTo);
    if (!authority || levelOfRole(authority.role) !== b.level) return res.status(400).json({ message: 'Select a responsible authority at the chosen level.' });
    const [me, project] = await Promise.all([meOf(req.user), Project.findById(b.project).select('name code jobNumber branch').lean()]);
    const doc = await Escalation.create({
      number: await nextNumber('escalation', 'ESC'),
      scope: b.scope, project: b.project, service: b.scope === 'Service' ? b.service : undefined, branch: project?.branch,
      category: b.category, priority: b.priority, subject: b.subject, description: b.description,
      requiredBy: new Date(`${b.requiredBy}T00:00:00.000Z`), confidential: !!b.confidential,
      status: 'Submitted', raisedBy: req.user.id, raisedByEmployee: me?.employee?._id,
      assignedTo: authority._id, level: b.level, department: authority.employee?.department,
      involved: [authority._id],
      history: [{ by: req.user.id, byName: me?.name, action: 'Raised', note: b.description, toStatus: 'Submitted', to: authority._id, toName: authority.name }],
    });
    await tell([authority._id], doc, `New escalation: ${label(doc)}`, `${b.priority} · ${b.category} · ${project?.name ?? ''}${b.service ? ` · ${b.service}` : ''} — raised by ${me?.name ?? 'SPOC'}. Please acknowledge it.`);
    return res.status(201).json({ item: doc });
  } catch (err) { return next(err); }
}

// Shared loader for the actions below.
async function load(req, res) {
  if (!OID.test(req.params.id)) { res.status(404).json({ message: 'Escalation not found.' }); return null; }
  const doc = await Escalation.findById(req.params.id);
  if (!doc || !(await canView(req.user, doc))) { res.status(404).json({ message: 'Escalation not found.' }); return null; }
  return doc;
}
async function push(doc, req, entry, set = {}) {
  const me = await User.findById(req.user.id).select('name').lean();
  const from = doc.status;
  Object.assign(doc, set);
  doc.history.push({ by: req.user.id, byName: me?.name, fromStatus: from, toStatus: doc.status !== from ? doc.status : undefined, ...entry });
  await doc.save();
  return me?.name ?? 'Someone';
}
const deny = (res, message) => res.status(403).json({ message });
const bad = (res, message) => res.status(400).json({ message });

// POST /api/escalations/:id/:action
export async function escalationAction(req, res, next) {
  try {
    const action = req.params.action;
    const doc = await load(req, res);
    if (!doc) return undefined;
    const me = id(req.user.id);
    const mine = id(doc.assignedTo) === me;
    const myLevel = levelOfRole(req.user.role);
    const open = !DONE.includes(doc.status);

    if (action === 'comment') {
      const p = noteSchema(true).safeParse(req.body ?? {});
      if (!p.success) return bad(res, issue(p.error));
      // The SPOC answering a request for information moves it back to In Progress.
      const answered = isSpoc(req.user) && doc.status === 'Awaiting Information';
      const who = await push(doc, req, { action: answered ? 'Information provided' : 'Comment', note: p.data.note }, answered ? { status: 'In Progress' } : {});
      const others = isSpoc(req.user) ? [doc.assignedTo] : [doc.raisedBy, ...(mine ? [] : [doc.assignedTo])].filter((u) => id(u) !== me);
      await tell(others, doc, `${answered ? 'Information provided' : 'Comment'} on escalation ${label(doc)}`, `${who}: ${p.data.note}`);
      return res.json({ ok: true });
    }

    if (isSpoc(req.user)) {
      if (action !== 'close') return deny(res, 'SPOCs track their escalations and record closure once resolved.');
    } else if (!myLevel) return deny(res, 'No access to the escalation module.');

    switch (action) {
      case 'acknowledge': {
        if (!mine) return deny(res, 'Only the assigned authority acknowledges an escalation.');
        if (!AWAITING_ACK.includes(doc.status)) return bad(res, 'This escalation is not awaiting acknowledgement.');
        const p = noteSchema(false).safeParse(req.body ?? {});
        if (!p.success) return bad(res, issue(p.error));
        const who = await push(doc, req, { action: 'Acknowledged', note: p.data.note }, { status: 'Acknowledged', acknowledgedAt: doc.acknowledgedAt ?? new Date() });
        await tell([doc.raisedBy], doc, `Escalation acknowledged: ${label(doc)}`, `${who} acknowledged the escalation.${p.data.note ? ` ${p.data.note}` : ''}`);
        return res.json({ ok: true });
      }
      case 'action': {
        if (!mine) return deny(res, 'Only the assigned authority updates the action status.');
        if (!open || AWAITING_ACK.includes(doc.status)) return bad(res, 'Acknowledge the escalation before taking action.');
        const p = noteSchema(true).safeParse(req.body ?? {});
        if (!p.success) return bad(res, issue(p.error));
        const who = await push(doc, req, { action: 'Action taken', note: p.data.note }, { status: 'In Progress' });
        await tell([doc.raisedBy], doc, `Action on escalation ${label(doc)}`, `${who}: ${p.data.note}`);
        return res.json({ ok: true });
      }
      case 'request-info': {
        if (!mine) return deny(res, 'Only the assigned authority requests information.');
        if (!open) return bad(res, 'This escalation is already resolved.');
        const p = noteSchema(true).safeParse(req.body ?? {});
        if (!p.success) return bad(res, issue(p.error));
        const who = await push(doc, req, { action: 'Information requested', note: p.data.note }, { status: 'Awaiting Information', acknowledgedAt: doc.acknowledgedAt ?? new Date() });
        await tell([doc.raisedBy], doc, `Information required: ${label(doc)}`, `${who}: ${p.data.note}`);
        return res.json({ ok: true });
      }
      case 'forward': {
        // The assigned authority, or higher management, sends it to a higher level.
        if (!mine && myLevel <= doc.level) return deny(res, 'Only the assigned authority or higher management forwards this escalation.');
        if (!open) return bad(res, 'This escalation is already resolved.');
        const p = targetSchema.safeParse(req.body ?? {});
        if (!p.success) return bad(res, issue(p.error));
        const target = await authorityUser(p.data.to);
        const tLevel = levelOfRole(target?.role);
        if (!target || tLevel <= doc.level) return bad(res, 'Forward to an authority at a higher level.');
        const prev = doc.assignedTo;
        const who = await push(doc, req, { action: 'Forwarded', note: p.data.note, to: target._id, toName: target.name }, {
          status: 'Forwarded', assignedTo: target._id, level: tLevel, department: target.employee?.department, pendingReminderAt: undefined,
          involved: [...new Set([...(doc.involved ?? []).map(id), id(target._id)])],
        });
        await tell([target._id], doc, `Escalation forwarded to you: ${label(doc)}`, `${who} forwarded it.${p.data.note ? ` ${p.data.note}` : ''} Please acknowledge it.`);
        await tell([doc.raisedBy, prev].filter((u) => id(u) !== me), doc, `Escalation forwarded: ${label(doc)}`, `${who} forwarded it to ${target.name}.`);
        return res.json({ ok: true });
      }
      case 'assign': {
        if (!ASSIGN_ROLES.includes(req.user.role)) return deny(res, 'Only the Associate Director and Executive / Founding Directors assign escalations.');
        if (!open) return bad(res, 'This escalation is already resolved.');
        const p = targetSchema.safeParse(req.body ?? {});
        if (!p.success) return bad(res, issue(p.error));
        const target = await authorityUser(p.data.to);
        if (!target) return bad(res, 'Select a responsible authority.');
        const prev = doc.assignedTo;
        const who = await push(doc, req, { action: 'Assigned', note: p.data.note, to: target._id, toName: target.name }, {
          status: 'Pending Acknowledgement', assignedTo: target._id, level: levelOfRole(target.role), department: target.employee?.department, pendingReminderAt: undefined,
          involved: [...new Set([...(doc.involved ?? []).map(id), id(target._id)])],
        });
        await tell([target._id], doc, `Escalation assigned to you: ${label(doc)}`, `${who} assigned it to you.${p.data.note ? ` ${p.data.note}` : ''} Please acknowledge it.`);
        await tell([doc.raisedBy, prev].filter((u) => id(u) !== me && id(u) !== id(target._id)), doc, `Escalation reassigned: ${label(doc)}`, `${who} assigned it to ${target.name}.`);
        return res.json({ ok: true });
      }
      case 'intervene': {
        if (!isTop(req.user)) return deny(res, 'Only Executive / Founding Directors intervene.');
        if (!open) return bad(res, 'This escalation is already resolved.');
        const p = noteSchema(false).safeParse(req.body ?? {});
        if (!p.success) return bad(res, issue(p.error));
        const me2 = await authorityUser(req.user.id);
        const prev = doc.assignedTo;
        const who = await push(doc, req, { action: 'Intervened', note: p.data.note, to: req.user.id, toName: me2?.name }, {
          status: 'In Progress', assignedTo: req.user.id, level: 4, department: me2?.employee?.department, acknowledgedAt: doc.acknowledgedAt ?? new Date(),
          involved: [...new Set([...(doc.involved ?? []).map(id), me])],
        });
        await tell([doc.raisedBy, prev].filter((u) => id(u) !== me), doc, `Management intervention: ${label(doc)}`, `${who} has taken over the escalation.${p.data.note ? ` ${p.data.note}` : ''}`);
        return res.json({ ok: true });
      }
      case 'resolve': {
        if (!mine && !isTop(req.user)) return deny(res, 'Only the responsible authority or Executive / Founding Directors resolve an escalation.');
        if (!open) return bad(res, 'This escalation is already resolved.');
        const p = noteSchema(true).safeParse(req.body ?? {});
        if (!p.success) return bad(res, issue(p.error));
        const who = await push(doc, req, { action: 'Resolved', note: p.data.note }, { status: 'Resolved', resolvedAt: new Date(), resolvedBy: req.user.id, resolution: p.data.note });
        await tell([doc.raisedBy, ...(mine ? [] : [doc.assignedTo])], doc, `Escalation resolved: ${label(doc)}`, `${who}: ${p.data.note}`);
        return res.json({ ok: true });
      }
      case 'close': {
        if (id(doc.raisedBy) !== me && !isTop(req.user)) return deny(res, 'Only the SPOC who raised it or Executive / Founding Directors record closure.');
        if (doc.status !== 'Resolved') return bad(res, 'Only a resolved escalation can be closed.');
        const p = noteSchema(false).safeParse(req.body ?? {});
        if (!p.success) return bad(res, issue(p.error));
        const who = await push(doc, req, { action: 'Closed', note: p.data.note }, { status: 'Closed', closedAt: new Date() });
        await tell([doc.assignedTo, doc.raisedBy].filter((u) => id(u) !== me), doc, `Escalation closed: ${label(doc)}`, `${who} recorded final closure.${p.data.note ? ` ${p.data.note}` : ''}`);
        return res.json({ ok: true });
      }
      default:
        return res.status(404).json({ message: 'Unknown action.' });
    }
  } catch (err) { return next(err); }
}

// Hourly sweep: an escalation still awaiting acknowledgement 24 hours after it
// reached the authority gets one "pending" reminder (authority + SPOC).
export async function runEscalationReminders(now = new Date()) {
  const cutoff = new Date(now.getTime() - DAY_MS);
  const items = await Escalation.find({ status: { $in: AWAITING_ACK }, pendingReminderAt: null, updatedAt: { $lte: cutoff } })
    .select('number subject project assignedTo raisedBy status').lean();
  let sent = 0;
  for (const e of items) {
    const claimed = await Escalation.updateOne({ _id: e._id, pendingReminderAt: null, status: e.status }, { $set: { pendingReminderAt: now } }, { timestamps: false });
    if (!claimed.modifiedCount) continue;
    await tell([e.assignedTo], e, `Escalation pending acknowledgement: ${label(e)}`, 'This escalation has been awaiting your acknowledgement for more than 24 hours.');
    await tell([e.raisedBy], e, `Escalation still pending: ${label(e)}`, 'The assigned authority has not acknowledged it yet.');
    sent += 1;
  }
  return sent;
}

