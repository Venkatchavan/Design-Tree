import { z } from 'zod';
import { expandServices } from '../config/services.js';
import { isSuperRole } from '../config/roles.js';
import { Employee } from '../models/Employee.js';
import { notify, userIdsForEmployees } from '../models/Notification.js';
import {
  PRC_ITEM_TYPES, PRC_ROLES, PRC_STATUSES, PRC_TEAM_STATUSES, PeerReviewComment, tabOfItemType,
} from '../models/PeerReviewComment.js';
import { Project } from '../models/Project.js';
import { Team } from '../models/Team.js';
import { User } from '../models/User.js';
import { overlapsService } from '../utils/stageTimeline.js';
import { canReadProject, projectScopeIds } from '../utils/projectScope.js';

// 09 Dec 2026: Peer Review Comments & Follow-up (SPOC Dashboard and project page).
// The SPOC enters the comments received from the peer reviewer and assigns them
// to the project's PTL / TL / Sr TL / ATD; the assignees respond with a status
// and a note. Every list is limited to the projects the login may read, plus
// the comments assigned to the login.
const oid = z.string().regex(/^[0-9a-fA-F]{24}$/);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = z.string().regex(DAY, 'Enter a valid date.');
const RESPOND_ROLES = ['team_lead', 'assoc_technical_director', 'technical_director', 'associate_director'];
const issue = (err) => err.issues?.[0]?.message ?? 'Invalid peer review comment.';
const asDate = (value) => new Date(`${value}T00:00:00.000Z`);
const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ').trim();
const idOf = (v) => String(v?._id ?? v ?? '');
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isCoordinator = (user) => user?.role === 'coordinator';
const canCreate = (user) => isCoordinator(user) || isSuperRole(user?.role);

const baseFields = {
  project: oid,
  service: z.string().trim().min(1, 'Select the service / discipline.').max(60),
  itemType: z.enum(PRC_ITEM_TYPES),
  ref: z.string().trim().min(1, 'Enter the drawing number / document reference.').max(200),
  title: z.string().trim().max(300).optional(),
  rev: z.string().trim().max(40).optional(),
  reviewerName: z.string().trim().max(200).optional(),
  commentDate: day.optional().or(z.literal('')),
  comment: z.string().trim().min(1, 'Enter the peer review comment.').max(5000),
  assignedRole: z.enum(PRC_ROLES).optional().or(z.literal('')),
  assignedTo: z.array(oid).max(30).optional(),
  target: day,
};
const createSchema = z.object(baseFields).strict();
const patchSchema = z.object({
  ...Object.fromEntries(Object.entries(baseFields).filter(([k]) => k !== 'project').map(([k, v]) => [k, v.optional()])),
  status: z.enum(PRC_STATUSES).optional(),
  note: z.string().trim().max(2000).optional(),
}).strict();
const respondSchema = z.object({
  status: z.enum(PRC_TEAM_STATUSES),
  note: z.string().trim().max(2000).optional(),
}).strict();

const POPULATE = [
  { path: 'project', select: 'name code jobNumber' },
  { path: 'assignedTo', select: 'firstName middleName lastName empId designation' },
  { path: 'createdBy', select: 'name' },
];

async function meOf(user) {
  const u = await User.findById(user.id).select('employee name').lean();
  return { employee: u?.employee ? String(u.employee) : '', name: u?.name || user.email || 'Unknown user' };
}

// Project-scope part of the list filter: coordinators their projects; other
// project-scoped roles their projects plus comments assigned to them; every
// other role everything.
async function scopeFilter(user, me) {
  const ids = await projectScopeIds(user);
  if (!ids) return {};
  if (isCoordinator(user)) return { project: { $in: ids } };
  const or = [{ project: { $in: ids } }];
  if (me.employee) or.push({ assignedTo: me.employee });
  return { $or: or };
}

const dto = (c, me, user) => {
  const isAssignee = !!me.employee && (c.assignedTo ?? []).some((e) => idOf(e) === me.employee);
  return { ...c, canRespond: isAssignee || RESPOND_ROLES.includes(user.role) || isSuperRole(user.role) };
};

// GET /api/spoc/peer-review-comments?project=&service=&tab=&status=
export async function listPeerReviewComments(req, res, next) {
  try {
    const me = await meOf(req.user);
    const { project = '', service = '', tab = '', status = '' } = req.query;
    if (project && !oid.safeParse(String(project)).success) return res.status(400).json({ message: 'Invalid project.' });
    const and = [await scopeFilter(req.user, me)];
    if (project) and.push({ project: String(project) });
    if (service) and.push({ service: new RegExp(`^${escapeRegex(String(service).trim())}$`, 'i') });
    if (tab) and.push({ tab: String(tab) });
    if (status) and.push({ status: String(status) });
    const items = await PeerReviewComment.find({ $and: and }).sort({ target: 1, _id: -1 }).limit(2000).populate(POPULATE).lean();
    let projects = [];
    if (canCreate(req.user)) {
      const ids = await projectScopeIds(req.user);
      const filter = { ...(ids ? { _id: { $in: ids } } : {}), ...(project ? { _id: String(project) } : {}) };
      if (project && ids && !ids.includes(String(project))) filter._id = { $in: [] };
      const rows = await Project.find(filter).select('name code jobNumber services').sort({ name: 1 }).lean();
      projects = rows.map((p) => ({
        _id: p._id,
        name: p.name || p.code,
        services: expandServices(p.services ?? []).filter((s) => s !== 'Peer Review'),
      }));
    }
    return res.json({
      items: items.map((c) => dto(c, me, req.user)),
      projects,
      canCreate: canCreate(req.user),
      me: me.employee,
    });
  } catch (err) { return next(err); }
}

function roleLabel({ userRole, designation, ptl }) {
  if (userRole === 'assoc_technical_director') return 'ATD';
  if (ptl) return 'PTL';
  if (/senior|sr\.?\s*t/i.test(designation ?? '')) return 'Sr TL';
  return 'TL';
}

// GET /api/spoc/peer-review-comments/assignees?project=&service=
// The approved project leads of the service plus the leads of its active teams.
export async function listPeerReviewAssignees(req, res, next) {
  try {
    const project = String(req.query.project ?? '');
    const service = String(req.query.service ?? '').trim();
    if (!oid.safeParse(project).success) return res.status(400).json({ message: 'Select a valid project.' });
    if (!(await canReadProject(req.user, project))) return res.status(404).json({ message: 'Project not found.' });
    const [doc, teams] = await Promise.all([
      Project.findById(project).select('principalTeamLeads').lean(),
      Team.find({ projects: project, active: { $ne: false } }).select('service lead').lean(),
    ]);
    if (!doc) return res.status(404).json({ message: 'Project not found.' });
    const matches = (s) => !service || overlapsService(s, service);
    const found = new Map(); // employee id -> { ptl }
    for (const r of doc.principalTeamLeads ?? []) {
      if (!r.employee || r.approvalStatus === 'Proposed' || !matches(r.service)) continue;
      found.set(idOf(r.employee), { ptl: true });
    }
    for (const t of teams) {
      if (!t.lead || !matches(t.service)) continue;
      if (!found.has(idOf(t.lead))) found.set(idOf(t.lead), { ptl: false });
    }
    const ids = [...found.keys()];
    const [employees, users] = await Promise.all([
      Employee.find({ _id: { $in: ids }, status: { $ne: 'Exited' } }).select('firstName middleName lastName empId designation').lean(),
      User.find({ employee: { $in: ids } }).select('role employee').lean(),
    ]);
    const roleByEmp = new Map(users.map((u) => [idOf(u.employee), u.role]));
    const items = employees.map((e) => ({
      employee: idOf(e),
      name: empName(e),
      empId: e.empId,
      designation: e.designation,
      role: roleLabel({ userRole: roleByEmp.get(idOf(e)), designation: e.designation, ptl: found.get(idOf(e))?.ptl }),
    })).sort((a, b) => a.name.localeCompare(b.name));
    return res.json({ items });
  } catch (err) { return next(err); }
}

async function notifyAssignees(doc, employeeIds, verb) {
  if (!employeeIds.length) return;
  try {
    const project = await Project.findById(doc.project).select('name code jobNumber').lean();
    const users = await userIdsForEmployees(employeeIds);
    await notify({
      users,
      project: doc.project,
      link: { view: 'project-detail', id: String(doc.project) },
      type: 'peer-review',
      title: `Peer review comment ${verb}: ${doc.ref}`,
      detail: `${project?.name || project?.code || ''} · ${doc.service} · target ${doc.target.toISOString().slice(0, 10)} · ${doc.comment.slice(0, 120)}`,
    });
  } catch { /* best-effort */ }
}

async function checkAssignees(ids) {
  if (!ids?.length) return true;
  return (await Employee.countDocuments({ _id: { $in: ids } })) === new Set(ids).size;
}

// POST /api/spoc/peer-review-comments
export async function createPeerReviewComment(req, res, next) {
  try {
    const parsed = createSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const b = parsed.data;
    if (!(await canReadProject(req.user, b.project))) return res.status(404).json({ message: 'Project not found.' });
    if (!(await checkAssignees(b.assignedTo))) return res.status(400).json({ message: 'Select the assignees from the list.' });
    const doc = await PeerReviewComment.create({
      project: b.project,
      service: b.service,
      tab: tabOfItemType(b.itemType),
      itemType: b.itemType,
      ref: b.ref,
      title: b.title || undefined,
      rev: b.rev || undefined,
      reviewerName: b.reviewerName || undefined,
      commentDate: b.commentDate ? asDate(b.commentDate) : undefined,
      comment: b.comment,
      assignedRole: b.assignedRole || undefined,
      assignedTo: [...new Set(b.assignedTo ?? [])],
      target: asDate(b.target),
      status: 'New',
      createdBy: req.user.id,
    });
    await notifyAssignees(doc, (doc.assignedTo ?? []).map(String), 'assigned to you');
    return res.status(201).json({ item: await PeerReviewComment.findById(doc._id).populate(POPULATE).lean() });
  } catch (err) { return next(err); }
}

// PATCH /api/spoc/peer-review-comments/:id — the SPOC edits the entry or sets any status.
export async function updatePeerReviewComment(req, res, next) {
  try {
    if (!oid.safeParse(req.params.id).success) return res.status(404).json({ message: 'Comment not found.' });
    const parsed = patchSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const doc = await PeerReviewComment.findById(req.params.id);
    if (!doc || !(await canReadProject(req.user, doc.project))) return res.status(404).json({ message: 'Comment not found.' });
    const { status, note, assignedTo, target, commentDate, assignedRole, ...rest } = parsed.data;
    if (!(await checkAssignees(assignedTo))) return res.status(400).json({ message: 'Select the assignees from the list.' });
    for (const [k, v] of Object.entries(rest)) if (v !== undefined) doc[k] = v || undefined;
    if (rest.itemType) doc.tab = tabOfItemType(rest.itemType);
    if (target) doc.target = asDate(target);
    if (commentDate !== undefined) doc.commentDate = commentDate ? asDate(commentDate) : undefined;
    if (assignedRole !== undefined) doc.assignedRole = assignedRole || undefined;
    let added = [];
    if (assignedTo) {
      const before = new Set((doc.assignedTo ?? []).map(String));
      added = [...new Set(assignedTo)].filter((e) => !before.has(e));
      doc.assignedTo = [...new Set(assignedTo)];
    }
    if (status && status !== doc.status) {
      const me = await meOf(req.user);
      doc.status = status;
      doc.responses.push({ by: req.user.id, byName: me.name, status, note: note || 'Status set by the SPOC', at: new Date() });
    }
    await doc.save();
    await notifyAssignees(doc, added, 'assigned to you');
    return res.json({ item: await PeerReviewComment.findById(doc._id).populate(POPULATE).lean() });
  } catch (err) { return next(err); }
}

// POST /api/spoc/peer-review-comments/:id/respond
export async function respondPeerReviewComment(req, res, next) {
  try {
    if (!oid.safeParse(req.params.id).success) return res.status(404).json({ message: 'Comment not found.' });
    const parsed = respondSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: 'Select a response status.' });
    const doc = await PeerReviewComment.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Comment not found.' });
    const me = await meOf(req.user);
    const assignee = !!me.employee && (doc.assignedTo ?? []).some((e) => String(e) === me.employee);
    const lead = (RESPOND_ROLES.includes(req.user.role) || isSuperRole(req.user.role)) && (await canReadProject(req.user, doc.project));
    if (!assignee && !lead) return res.status(403).json({ message: 'This comment is not assigned to you.' });
    if (doc.status === 'Closed') return res.status(409).json({ message: 'This comment is closed.' });
    const { status, note } = parsed.data;
    doc.status = status;
    doc.responses.push({ by: req.user.id, byName: me.name, status, note: note || undefined, at: new Date() });
    await doc.save();
    if (doc.createdBy) {
      try {
        await notify({
          users: [doc.createdBy],
          project: doc.project,
          link: { view: 'project-detail', id: String(doc.project) },
          type: 'peer-review',
          title: `Peer review comment ${doc.ref}: ${status}`,
          detail: `${me.name}${note ? ` · ${note.slice(0, 120)}` : ''}`,
        });
      } catch { /* best-effort */ }
    }
    return res.json({ item: await PeerReviewComment.findById(doc._id).populate(POPULATE).lean() });
  } catch (err) { return next(err); }
}
