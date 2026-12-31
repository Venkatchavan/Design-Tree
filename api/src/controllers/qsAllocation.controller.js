import { z } from 'zod';
import { isSuperRole } from '../config/roles.js';
import { nextNumber } from '../models/Counter.js';
import { Employee } from '../models/Employee.js';
import { allocatedToYou, notify, userIdsForEmployees } from '../models/Notification.js';
import { Project } from '../models/Project.js';
import { QS_ALLOCATION_STATUSES, QS_STAGES, QsAllocation } from '../models/QsAllocation.js';
import { QsWorkItem } from '../models/QsWorkItem.js';
import { User } from '../models/User.js';
import { nominatedProjectIds } from '../utils/nominatedProjects.js';
import { projectScopeIds } from '../utils/projectScope.js';

// 04 Dec 2026: Structural → QS allocation.
//  - Structural AD / TD / ATD / PTL / TL / Sr. TL (login roles associate_director,
//    technical_director, assoc_technical_director, team_lead with a Structure
//    department or designation) allocate a project to the QS Head, with the
//    stage (dropdown) and a work brief of exactly what QS has to do.
//  - The QS Head (login role qs_head, or the QS department's Principal Team
//    Lead / Head, i.e. Sumathi) accepts it, picks the QS team, and moves it to
//    In Progress / Completed. The QS team members picked may update progress.
//  - Allocated projects become visible to the QS Head and the picked QS team.
const OID = /^[0-9a-fA-F]{24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const QS_ALLOCATOR_ROLES = ['associate_director', 'technical_director', 'assoc_technical_director', 'team_lead'];
// 22 Dec 2026: QS works requests (flow 'works') are only changed through /api/qs-works.
// Messages between a QS engineer and the QS Head stay out of the lists other people read.
const publicLog = (log) => (log ?? []).filter((l) => !l.action?.startsWith('Message to '));
const WORKS_ONLY = 'This request is managed in the QS Head Dashboard.';
// 30 Dec 2026 (client PDF p15): a Structural director sees the QS information of the projects nominated under them
// (and what they allocated). The Associate Director has it as a log: nothing to allocate, cancel or comment.
const DIRECTOR_ROLES = ['associate_director', 'technical_director', 'assoc_technical_director'];
const LOG_ONLY = 'You have a view of the QS allocations only.';
const OVERSIGHT_ROLES = ['founding_director', 'working_director', 'executive_director', 'associate_director', 'technical_director', 'assoc_technical_director'];
const id = (v) => String(v?._id ?? v ?? '');
const issue = (err) => err.issues?.[0]?.message ?? 'Invalid request.';
const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ').trim() || e?.empId || '';
const isStructural = (emp) => /struct/i.test(`${emp?.department ?? ''} ${emp?.designation ?? ''}`);
const isQsDept = (emp) => /^\s*qs\s*$/i.test(emp?.department ?? '') || /\bqs\b/i.test(emp?.designation ?? '');
const isQsHeadEmployee = (emp) => isQsDept(emp) && /principal|head/i.test(emp?.designation ?? '');

const createSchema = z.object({
  project: z.string().regex(OID, 'Select the project.'),
  stage: z.enum(QS_STAGES, { message: 'Select the stage.' }),
  scope: z.string().trim().min(1, 'Write the work QS has to do.').max(4000),
  requiredBy: z.string().regex(DAY).optional().or(z.literal('')),
  qsHead: z.string().regex(OID, 'Select the QS Head.'),
}).strict();
const statusSchema = z.object({
  status: z.enum(['Accepted', 'In Progress', 'Completed']),
  note: z.string().trim().max(2000).optional(),
}).strict();
const teamSchema = z.object({ members: z.array(z.string().regex(OID)).max(50) }).strict();
const noteSchema = z.object({ note: z.string().trim().min(1, 'Enter a note.').max(2000) }).strict();

async function meOf(user) {
  return User.findById(user.id).select('name role employee')
    .populate('employee', 'firstName middleName lastName empId department designation status')
    .lean();
}

// QS Heads: logins with the QS Head role, plus the QS department's Principal
// Team Lead / Head (Sumathi), whatever login role they hold.
export async function qsHeadEmployees() {
  const [byRole, byDesignation] = await Promise.all([
    User.find({ role: 'qs_head', employee: { $ne: null } }).select('employee').lean(),
    Employee.find({ status: { $ne: 'Exited' }, designation: /principal|head/i }).select('firstName middleName lastName empId department designation branch').lean(),
  ]);
  const map = new Map(byDesignation.filter(isQsHeadEmployee).map((e) => [id(e), e]));
  const missing = byRole.map((u) => id(u.employee)).filter((e) => !map.has(e));
  if (missing.length) {
    for (const e of await Employee.find({ _id: { $in: missing }, status: { $ne: 'Exited' } }).select('firstName middleName lastName empId department designation branch').lean()) map.set(id(e), e);
  }
  return [...map.values()];
}

export async function qsAllocationAccess(user) {
  if (!user?.id) return { allocate: false, qsHead: false, qsMember: false, oversight: false };
  const me = await meOf(user);
  const emp = me?.employee;
  const role = user.role;
  const structural = QS_ALLOCATOR_ROLES.includes(role) && isStructural(emp);
  const logOnly = structural && role === 'associate_director';
  const allocate = isSuperRole(role) || (structural && !logOnly);
  const qsHead = role === 'qs_head' || (!!emp && isQsHeadEmployee(emp));
  const qsMember = qsHead || role === 'qs' || (!!emp && isQsDept(emp));
  const oversight = OVERSIGHT_ROLES.includes(role) || allocate;
  return { allocate, logOnly, qsHead, qsMember, oversight, me, emp };
}

async function visibilityFilter(access, user) {
  if (access.qsHead || isSuperRole(user.role)) return {};
  const or = [{ allocatedBy: user.id }];
  if (DIRECTOR_ROLES.includes(user.role) && (access.allocate || access.logOnly)) or.push({ project: { $in: await nominatedProjectIds(user) } });
  if (access.emp?._id) or.push({ qsTeam: access.emp._id }, { qsHead: access.emp._id }, { qsTeamLead: access.emp._id });
  return { $or: or };
}

const populate = (q) => q
  .populate('project', 'name code jobNumber branch')
  .populate('allocatedBy', 'name')
  .populate('qsHead', 'firstName middleName lastName empId designation')
  .populate('qsTeamLead', 'firstName middleName lastName empId designation')
  .populate('qsTeam', 'firstName middleName lastName empId designation');

function shape(doc, user, access) {
  const myEmp = id(access.emp);
  const onTeam = (doc.qsTeam ?? []).some((m) => id(m) === myEmp) || (!!myEmp && id(doc.qsTeamLead) === myEmp);
  const isHead = access.qsHead && (id(doc.qsHead) === myEmp || user.role === 'qs_head' || isSuperRole(user.role));
  const open = !['Completed', 'Cancelled'].includes(doc.status);
  // Works requests: the allocator may still withdraw one before anything is allotted.
  const works = doc.flow === 'works';
  return {
    ...doc,
    log: publicLog(doc.log),
    qsHeadName: (doc.qsHead?.firstName ? empName(doc.qsHead) : '') || doc.qsHeadName,
    qsTeam: (doc.qsTeam ?? []).map((m) => ({ _id: m._id, name: empName(m), designation: m.designation })),
    can: {
      accept: !works && isHead && doc.status === 'Allocated',
      progress: !works && open && doc.status !== 'Allocated' && (isHead || onTeam),
      team: !works && open && isHead,
      cancel: open && !access.logOnly && (works
        ? id(doc.allocatedBy) === id(user.id) && !(doc.qsTeam ?? []).length
        : id(doc.allocatedBy) === id(user.id) || isSuperRole(user.role)),
    },
  };
}

async function loadVisible(req, res) {
  if (!OID.test(req.params.id)) { res.status(404).json({ message: 'Allocation not found.' }); return null; }
  const access = await qsAllocationAccess(req.user);
  const doc = await QsAllocation.findOne({ _id: req.params.id, ...(await visibilityFilter(access, req.user)) });
  if (!doc) { res.status(404).json({ message: 'Allocation not found.' }); return null; }
  // loadVisible is only used by the routes that change an allocation.
  if (access.logOnly) { res.status(403).json({ message: LOG_ONLY }); return null; }
  return { doc, access };
}

async function respond(res, doc, user, access, status = 200) {
  const fresh = await populate(QsAllocation.findById(doc._id)).lean();
  return res.status(status).json({ item: shape(fresh, user, access) });
}

const projectLabel = (p) => p?.name || p?.code || '';

// GET /api/qs-allocations/meta
export async function meta(req, res, next) {
  try {
    const access = await qsAllocationAccess(req.user);
    if (!access.allocate && !access.qsMember && !access.oversight) return res.status(403).json({ message: 'You do not have access to this area.' });
    const heads = await qsHeadEmployees();
    let team = [];
    if (access.qsHead) {
      const qsPeople = await Employee.find({ status: { $ne: 'Exited' }, $or: [{ department: /^\s*qs\s*$/i }, { designation: /\bqs\b/i }] })
        .select('firstName middleName lastName empId designation').sort({ firstName: 1 }).lean();
      team = qsPeople.map((e) => ({ _id: e._id, name: empName(e), empId: e.empId, designation: e.designation }));
    }
    return res.json({
      canAllocate: access.allocate,
      logOnly: access.logOnly,
      isQsHead: access.qsHead,
      isQsMember: access.qsMember,
      stages: QS_STAGES,
      statuses: QS_ALLOCATION_STATUSES,
      qsHeads: heads.map((e) => ({ _id: e._id, name: empName(e), empId: e.empId, designation: e.designation, branch: e.branch })),
      qsTeam: team,
    });
  } catch (err) { return next(err); }
}

// GET /api/qs-allocations/projects — projects the allocator may allocate to QS.
export async function projects(req, res, next) {
  try {
    const access = await qsAllocationAccess(req.user);
    if (!access.allocate) return res.status(403).json({ message: 'Only Structural TD / ATD / PTL / TL / Sr. TL allocate projects to QS.' });
    const ids = await projectScopeIds(req.user);
    const items = await Project.find(ids ? { _id: { $in: ids } } : {}).select('name code jobNumber branch').sort({ name: 1 }).lean();
    return res.json({ items: items.map((p) => ({ _id: p._id, name: projectLabel(p), branch: p.branch })) });
  } catch (err) { return next(err); }
}

// GET /api/qs-allocations
export async function list(req, res, next) {
  try {
    const access = await qsAllocationAccess(req.user);
    if (!access.allocate && !access.qsMember && !access.oversight) return res.status(403).json({ message: 'You do not have access to this area.' });
    const rows = await populate(QsAllocation.find(await visibilityFilter(access, req.user)).sort({ createdAt: -1 }).limit(2000)).lean();
    return res.json({ items: rows.map((r) => shape(r, req.user, access)) });
  } catch (err) { return next(err); }
}

// GET /api/qs-allocations/project/:projectId — project QS updates for the QS tab.
export async function byProject(req, res, next) {
  try {
    const projectId = String(req.params.projectId ?? '');
    if (!OID.test(projectId)) return res.status(404).json({ message: 'Project not found.' });
    const ids = await projectScopeIds(req.user);
    if (Array.isArray(ids) && !ids.includes(projectId)) return res.status(404).json({ message: 'Project not found.' });
    const project = await Project.findById(projectId).select('_id').lean();
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    const rows = await QsAllocation.find({ project: projectId })
      .sort({ updatedAt: -1 })
      .populate('qsHead', 'firstName middleName lastName empId')
      .populate('qsTeam', 'firstName middleName lastName empId')
      .lean();
    const items = rows.map((r) => {
      const log = publicLog(r.log);
      const last = log[log.length - 1];
      return {
        number: r.number,
        stage: r.stage,
        status: r.status,
        qsHeadName: (r.qsHead?.firstName ? empName(r.qsHead) : '') || r.qsHeadName || '',
        qsTeam: (r.qsTeam ?? []).map(empName),
        targetSubmissionDate: r.targetSubmissionDate ?? null,
        requiredBy: r.requiredBy ?? null,
        updatedAt: r.updatedAt ?? null,
        lastUpdate: last
          ? { at: last.at ?? null, byName: last.byName ?? '', action: last.action ?? '', toStatus: last.toStatus ?? '', note: last.note ?? '' }
          : null,
      };
    });
    return res.json({ items });
  } catch (err) { return next(err); }
}

// POST /api/qs-allocations
export async function create(req, res, next) {
  try {
    const access = await qsAllocationAccess(req.user);
    if (!access.allocate) return res.status(403).json({ message: 'Only Structural TD / ATD / PTL / TL / Sr. TL allocate projects to QS.' });
    const parsed = createSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const b = parsed.data;
    const ids = await projectScopeIds(req.user);
    if (ids && !ids.includes(b.project)) return res.status(404).json({ message: 'Project not found.' });
    const project = await Project.findById(b.project).select('name code jobNumber').lean();
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    const head = (await qsHeadEmployees()).find((e) => id(e) === b.qsHead);
    if (!head) return res.status(400).json({ message: 'Select the QS Head from the list.' });
    const dup = await QsAllocation.findOne({ project: b.project, stage: b.stage, status: { $nin: ['Completed', 'Cancelled'] } }).select('number').lean();
    if (dup) return res.status(409).json({ message: `${projectLabel(project)} is already allocated to QS for ${b.stage} (${dup.number}).` });
    const byName = access.me?.name || 'Unknown user';
    const doc = await QsAllocation.create({
      number: await nextNumber('qs-allocation', 'QSA'),
      project: b.project,
      stage: b.stage,
      scope: b.scope,
      requiredBy: b.requiredBy ? new Date(`${b.requiredBy}T00:00:00.000Z`) : undefined,
      allocatedBy: req.user.id,
      allocatedByEmployee: access.emp?._id,
      allocatedByName: byName,
      allocatedByDesignation: access.emp?.designation,
      qsHead: head._id,
      qsHeadName: empName(head),
      status: 'Allocated',
      log: [{ by: req.user.id, byName, action: 'Allocated to QS', toStatus: 'Allocated', note: `Stage: ${b.stage} · QS Head: ${empName(head)}\n${b.scope}` }],
    });
    const users = await userIdsForEmployees([head._id]);
    if (users.length) {
      await notify({
        users, project: b.project, link: { view: 'qs-allocation' }, type: 'qs-allocation',
        title: allocatedToYou(project), detail: `QS · ${b.stage} · by ${byName}: ${b.scope.slice(0, 200)}`,
      }).catch(() => {});
    }
    return respond(res, doc, req.user, access, 201);
  } catch (err) { return next(err); }
}

// POST /api/qs-allocations/:id/status — QS Head accepts; QS Head / QS team move progress.
export async function setStatus(req, res, next) {
  try {
    const parsed = statusSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const ctx = await loadVisible(req, res);
    if (!ctx) return undefined;
    const { doc, access } = ctx;
    if (doc.flow === 'works') return res.status(409).json({ message: WORKS_ONLY });
    const can = shape(doc.toObject(), req.user, access).can;
    const { status, note } = parsed.data;
    const allowed = status === 'Accepted' ? can.accept : can.progress;
    if (!allowed) return res.status(403).json({ message: status === 'Accepted' ? 'Only the QS Head accepts a new allocation.' : 'Only the QS Head and the QS team on this allocation update its progress.' });
    if (doc.status === status) return res.status(400).json({ message: `Already ${status}.` });
    const from = doc.status;
    doc.status = status;
    doc.completedAt = status === 'Completed' ? new Date() : undefined;
    doc.log.push({ by: req.user.id, byName: access.me?.name, action: `Status → ${status}`, fromStatus: from, toStatus: status, note });
    await doc.save();
    const project = await Project.findById(doc.project).select('name code jobNumber').lean();
    await notify({
      users: [doc.allocatedBy], project: doc.project, link: { view: 'qs-allocation' }, type: 'qs-allocation-status',
      title: `QS ${status}: ${projectLabel(project)} (${doc.stage})`, detail: `${access.me?.name || 'QS'}${note ? `: ${note}` : ''}`,
    }).catch(() => {});
    return respond(res, doc, req.user, access);
  } catch (err) { return next(err); }
}

// PUT /api/qs-allocations/:id/team — QS Head picks the QS team members.
export async function setTeam(req, res, next) {
  try {
    const parsed = teamSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const ctx = await loadVisible(req, res);
    if (!ctx) return undefined;
    const { doc, access } = ctx;
    if (doc.flow === 'works') return res.status(409).json({ message: WORKS_ONLY });
    if (!shape(doc.toObject(), req.user, access).can.team) return res.status(403).json({ message: 'Only the QS Head picks the QS team.' });
    const wanted = [...new Set(parsed.data.members)];
    const people = await Employee.find({ _id: { $in: wanted }, status: { $ne: 'Exited' } }).select('firstName middleName lastName empId department designation').lean();
    if (people.length !== wanted.length || people.some((p) => !isQsDept(p))) return res.status(400).json({ message: 'Pick QS department members only.' });
    const before = new Set((doc.qsTeam ?? []).map(id));
    const added = people.filter((p) => !before.has(id(p)));
    const removed = [...before].filter((e) => !wanted.includes(e));
    if (!added.length && !removed.length) return respond(res, doc, req.user, access);
    doc.qsTeam = wanted;
    const removedNames = removed.length
      ? (await Employee.find({ _id: { $in: removed } }).select('firstName middleName lastName empId').lean()).map(empName)
      : [];
    doc.log.push({
      by: req.user.id, byName: access.me?.name, action: 'QS team updated',
      note: [added.length ? `Added: ${added.map(empName).join(', ')}` : '', removedNames.length ? `Removed: ${removedNames.join(', ')}` : ''].filter(Boolean).join(' · '),
    });
    await doc.save();
    const users = await userIdsForEmployees(added.map((p) => p._id));
    if (users.length) {
      const project = await Project.findById(doc.project).select('name code jobNumber').lean();
      await notify({
        users, project: doc.project, link: { view: 'qs-allocation' }, type: 'qs-allocation',
        title: allocatedToYou(project), detail: `QS · ${doc.stage}: ${doc.scope.slice(0, 200)}`,
      }).catch(() => {});
    }
    return respond(res, doc, req.user, access);
  } catch (err) { return next(err); }
}

// POST /api/qs-allocations/:id/cancel — the allocator withdraws it (reason mandatory).
export async function cancel(req, res, next) {
  try {
    const parsed = noteSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: 'Enter the reason for cancelling.' });
    const ctx = await loadVisible(req, res);
    if (!ctx) return undefined;
    const { doc, access } = ctx;
    const works = doc.flow === 'works';
    if (works && (doc.qsTeam?.length || await QsWorkItem.exists({ request: doc._id, engineer: { $ne: null } }))) return res.status(409).json({ message: WORKS_ONLY });
    if (!shape(doc.toObject(), req.user, access).can.cancel) return res.status(403).json({ message: 'Only the person who allocated it can cancel it.' });
    const from = doc.status;
    doc.status = 'Cancelled';
    doc.openWorksProject = undefined;
    doc.log.push({ by: req.user.id, byName: access.me?.name, action: 'Cancelled', fromStatus: from, toStatus: 'Cancelled', note: parsed.data.note });
    await doc.save();
    const users = await userIdsForEmployees([doc.qsHead, ...(doc.qsTeam ?? [])]);
    if (users.length) {
      const project = await Project.findById(doc.project).select('name code jobNumber').lean();
      await notify({
        users, project: doc.project, link: { view: 'qs-allocation' }, type: 'qs-allocation-status',
        title: `QS allocation cancelled: ${projectLabel(project)} (${doc.stage})`, detail: parsed.data.note,
      }).catch(() => {});
    }
    return respond(res, doc, req.user, access);
  } catch (err) { return next(err); }
}

// POST /api/qs-allocations/:id/note — clarification / comment from either side.
export async function addNote(req, res, next) {
  try {
    const parsed = noteSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const ctx = await loadVisible(req, res);
    if (!ctx) return undefined;
    const { doc, access } = ctx;
    if (doc.flow === 'works') return res.status(409).json({ message: WORKS_ONLY });
    doc.log.push({ by: req.user.id, byName: access.me?.name, action: 'Comment', note: parsed.data.note });
    await doc.save();
    return respond(res, doc, req.user, access);
  } catch (err) { return next(err); }
}
