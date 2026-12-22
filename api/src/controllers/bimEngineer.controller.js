import multer from 'multer';
import { z } from 'zod';
import { istDayKey } from '../config/attendance.js';
import { isSuperRole } from '../config/roles.js';
import { nextNumber } from '../models/Counter.js';
import { BIM_PRIORITIES, BIM_STAGES, BimAllocation } from '../models/BimAllocation.js';
import { BIM_DISCIPLINES, BIM_ISSUE_DONE, BIM_ISSUE_STATUSES, BIM_ISSUE_TYPES, BimIssue } from '../models/BimIssue.js';
import { BIM_FILE_CATEGORIES, BimFile } from '../models/BimFile.js';
import { BIM_DONE_STATUSES, BIM_ENGINEER_STATUSES, BIM_TASK_CATEGORIES, BimTask } from '../models/BimTask.js';
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { notifyEmployees } from '../services/bimAlerts.js';
import { bucketCounts, DUE_BUCKETS, dueBucket } from '../utils/dueBuckets.js';
import { serviceLeads } from '../utils/serviceLeads.js';
import { documentStorage, removeFile, sendDownload } from '../utils/storage.js';
import { ACTIVITY_TEMPLATES, deriveStatus } from './bimTl.controller.js';

// BIM Engineer dashboard (15 Dec 2026): the engineer / modeller sees only the projects and tasks they
// are named on, updates daily progress, submits models for the Team Lead's review, raises and tracks
// coordination / clash issues, reads the latest approved drawings and follows their own performance.
// They cannot allocate projects or assign tasks. Access: a BIM login (flag bimMember) or a superuser.
const OID = /^[0-9a-fA-F]{24}$/;
const MODEL_FILE_BYTES = 200 * 1024 * 1024;
const REVIEW_QUEUE = ['Submitted for Review', 'Under Review', 'Resubmitted'];
const ENGINEER_STATUSES = ['In Progress', 'On Hold'];
const ISSUE_NEXT = ['Under Coordination', 'Awaiting Clarification', 'Resolution in Progress', 'Resolved'];

const id = (v) => String(v?._id ?? v ?? '');
const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const asDate = (day) => (day ? new Date(`${day}T00:00:00.000Z`) : undefined);
const issueText = (err) => err.issues?.[0]?.message ?? 'Invalid request.';
const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ').trim() || e?.empId || '';
const isDone = (t) => BIM_DONE_STATUSES.includes(t.status);
const isOverdueTask = (t, today) => !isDone(t) && t.status !== 'On Hold' && !!t.dueDate && dayOf(t.dueDate) < today;
const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const round1 = (n) => Math.round(n * 10) / 10;
const bad = (res, message, status = 400) => res.status(status).json({ message });

// ---- validation ---------------------------------------------------------------------------------------------
const text = (max = 2000) => z.string().trim().max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.').optional().or(z.literal(''));
const updateSchema = z.object({
  date: day,
  activity: text(300).optional(),
  element: text(200).optional(),
  workCompleted: text(2000).optional(),
  progressPct: z.coerce.number().min(0, 'Progress must be between 0 and 100.').max(100, 'Progress must be between 0 and 100.').optional(),
  pendingWork: text(2000).optional(),
  issuesFaced: text(2000).optional(),
  supportRequired: text(2000).optional(),
  expectedCompletion: day,
}).strict();
const submitSchema = z.object({ remarks: text().optional() }).strict();
const taskStatusSchema = z.object({ status: z.enum(ENGINEER_STATUSES, { message: 'Choose In Progress or On Hold.' }), note: text().optional() }).strict();
const issueCreateSchema = z.object({
  project: z.string().regex(OID, 'Select the project.'),
  task: z.string().regex(OID, 'Invalid task.').optional().or(z.literal('')),
  type: z.enum(BIM_ISSUE_TYPES, { message: 'Select the type.' }),
  title: text(200).optional(),
  element: text(200).optional(),
  discipline: text(60).optional(),
  description: z.string().trim().min(1, 'Describe the issue.').max(4000),
  priority: z.enum(BIM_PRIORITIES).default('Medium'),
  team: text(120).optional(),
  dueDate: day,
}).strict();
const issueStatusSchema = z.object({ status: z.enum(ISSUE_NEXT, { message: 'Choose the new status.' }), note: text().optional() }).strict();

// ---- access -------------------------------------------------------------------------------------------------
async function access(user) {
  const [flags, me] = await Promise.all([
    serviceLeads(user),
    User.findById(user.id).select('name email role employee')
      .populate('employee', 'firstName middleName lastName empId department designation branch email').lean(),
  ]);
  const sup = isSuperRole(user.role);
  return { me, user, emp: me?.employee ?? null, byName: me?.name || user.email || 'Unknown user', member: !!flags.bimMember || sup };
}

export const guard = () => async (req, res, next) => {
  try {
    const ctx = await access(req.user);
    return ctx.member ? next() : bad(res, 'This area is for the BIM team.', 403);
  } catch (err) { return next(err); }
};

const handle = (fn) => async (req, res, next) => {
  try {
    const ctx = await access(req.user);
    if (!ctx.member) return bad(res, 'This area is for the BIM team.', 403);
    if (!ctx.emp) return bad(res, 'Your login is not linked to an employee record.', 403);
    return await fn(req, res, ctx);
  } catch (err) { return next(err); }
};

// ---- upload plumbing -----------------------------------------------------------------------------------------
const guardUpload = (middleware) => (req, res, next) => middleware(req, res, (err) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return bad(res, `A file is larger than the ${MODEL_FILE_BYTES / 1024 / 1024} MB limit.`, 413);
  if (err.name === 'MulterError') return bad(res, 'The upload was not accepted. Check the number and size of the files.', 400);
  return next(err);
});
const storage = documentStorage('bim');
export const filesUpload = guardUpload(multer({ storage, limits: { fileSize: MODEL_FILE_BYTES } }).array('files', 10));
export const submitUpload = guardUpload(multer({ storage, limits: { fileSize: MODEL_FILE_BYTES } }).fields([
  { name: 'modelFile', maxCount: 1 }, { name: 'ifcFile', maxCount: 1 }, { name: 'supportingDrawings', maxCount: 10 },
]));
const refOf = (f) => ({ file: `bim/${f.filename}`, name: f.originalname, size: f.size, mime: f.mimetype });
const dropFiles = (files) => (files ?? []).forEach((f) => removeFile(`bim/${f.filename}`));

// ---- data loading --------------------------------------------------------------------------------------------
async function nameMap(ids) {
  const list = [...new Set(ids.flat().map(id).filter((v) => OID.test(v)))];
  const rows = list.length ? await Employee.find({ _id: { $in: list } }).select('firstName middleName lastName empId designation').lean() : [];
  return new Map(rows.map((e) => [id(e), { _id: e._id, name: empName(e), empId: e.empId }]));
}

// Everything this login may see: allocations they are named on plus tasks assigned to them, and the
// coordination issues they raised or were given. Nobody else's projects or tasks are loaded.
async function world(c, f = {}) {
  const today = istDayKey();
  const mine = await BimTask.find({ assignee: c.emp._id }).select('-updates -history -submissions.reviewComments').lean();
  const memberships = await BimAllocation.find({ $or: [{ engineers: c.emp._id }, { modellers: c.emp._id }], cancelled: { $ne: true } }).select('_id').lean();
  const allocIds = [...new Set([...mine.map((t) => id(t.allocation)), ...memberships.map(id)])].filter((v) => OID.test(v));
  let allocations = await BimAllocation.find({ _id: { $in: allocIds }, cancelled: { $ne: true } })
    .populate('project', 'name code branch location jobNumber').sort({ createdAt: -1 }).lean();
  if (OID.test(f.project ?? '')) allocations = allocations.filter((a) => id(a.project) === f.project);
  const allowed = new Set(allocations.map((a) => id(a._id)));
  const projectIds = [...new Set(allocations.map((a) => id(a.project)))];
  const [allTasks, rawIssues, projectDocs] = await Promise.all([
    BimTask.find({ allocation: { $in: [...allowed] } }).select('-history -updates -submissions.reviewComments').populate('project', 'name code jobNumber').lean(),
    BimIssue.find({ $or: [{ raisedByEmployee: c.emp._id }, { assignee: c.emp._id }] }).select('-history').populate('project', 'name code jobNumber').lean(),
    Project.find({ _id: { $in: projectIds } }).select('name code branch location jobNumber currentStage status scope').lean(),
  ]);
  const tasks = allTasks.filter((t) => id(t.assignee) === id(c.emp._id));
  const issues = rawIssues.filter((i) => !f.project || id(i.project) === f.project);
  const names = await nameMap([
    allocations.flatMap((a) => [a.lead, ...a.engineers, ...a.modellers]),
    allTasks.map((t) => t.assignee), issues.flatMap((i) => [i.assignee, i.raisedByEmployee]),
  ]);
  const byAlloc = new Map();
  for (const t of allTasks) byAlloc.set(id(t.allocation), [...(byAlloc.get(id(t.allocation)) ?? []), t]);
  return { today, allocations, tasks, allTasks, issues, names, byAlloc, projectDocs: new Map(projectDocs.map((p) => [id(p), p])) };
}

function shapeProject(a, w) {
  const tasks = w.byAlloc.get(id(a._id)) ?? [];
  const mine = tasks.filter((t) => id(t.assignee) === id(w.empId));
  const done = tasks.filter(isDone);
  const progress = tasks.length ? Math.round(avg(tasks.map((t) => (isDone(t) ? 100 : t.progressPct ?? 0)))) : 0;
  const project = w.projectDocs.get(id(a.project)) ?? a.project ?? {};
  return {
    _id: a._id, number: a.number, projectId: id(a.project),
    projectName: project.name || a.project?.name || a.project?.code || '',
    projectCode: project.code || a.project?.code || '', workOrderNo: a.workOrderNo || project.jobNumber || '',
    branch: a.branch || project.branch || '',
    location: [project.location?.city, project.location?.state].filter(Boolean).join(', '),
    stage: a.stage, scope: a.scope, leadName: a.leadName || w.names.get(id(a.lead))?.name || '',
    targetDate: a.targetDate, priority: a.priority, status: a.status, derivedStatus: deriveStatus(a, tasks),
    progressPct: progress, active: a.active, cancelled: a.cancelled,
    taskCounts: {
      total: tasks.length, mine: mine.length, done: done.length,
      overdue: mine.filter((t) => isOverdueTask(t, w.today)).length,
      inProgress: mine.filter((t) => t.status === 'In Progress').length,
    },
    openIssues: w.issues.filter((i) => id(i.project) === id(a.project) && !BIM_ISSUE_DONE.includes(i.status)).length,
    overdue: !a.cancelled && a.active && !!a.targetDate && dayOf(a.targetDate) < w.today,
  };
}

function shapeTask(t, w) {
  const latest = t.submissions?.at(-1) ?? null;
  const done = isDone(t);
  return {
    ...t,
    projectName: t.project?.name || t.project?.code || '',
    projectId: id(t.project),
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
    raisedByName: i.raisedByName || w.names.get(id(i.raisedByEmployee))?.name || '',
    assigneeName: i.assigneeName || w.names.get(id(i.assignee))?.name || '',
    done,
    bucket: dueBucket({ dueDate: i.dueDate, done }, w.today),
  };
}

// ---- meta ----------------------------------------------------------------------------------------------------
export const meta = handle(async (req, res, c) => res.json({
  me: { _id: c.emp._id, name: empName(c.emp), empId: c.emp.empId, designation: c.emp.designation, branch: c.emp.branch },
  stages: BIM_STAGES, priorities: BIM_PRIORITIES, categories: BIM_TASK_CATEGORIES, activities: ACTIVITY_TEMPLATES,
  taskStatuses: BIM_ENGINEER_STATUSES, issueTypes: BIM_ISSUE_TYPES, issueStatuses: BIM_ISSUE_STATUSES, nextIssueStatuses: ISSUE_NEXT,
  disciplines: BIM_DISCIPLINES, fileCategories: BIM_FILE_CATEGORIES, buckets: DUE_BUCKETS,
  modelFileLimitMb: MODEL_FILE_BYTES / 1024 / 1024,
}));

// ---- dashboard cards (§1) ------------------------------------------------------------------------------------
export const CARD_DEFS = [
  ['projects', 'My Assigned Projects', 'projects'],
  ['assigned', 'Tasks Assigned', 'tasks'],
  ['inProgress', 'Tasks In Progress', 'tasks'],
  ['pending', 'Tasks Pending', 'tasks'],
  ['submitted', 'Models Submitted for Review', 'models'],
  ['revision', 'Revision Required', 'tasks'],
  ['issues', 'Coordination Issues', 'issues'],
  ['clashes', 'Clash Issues Pending', 'issues'],
  ['completed', 'Completed Tasks', 'tasks'],
  ['overdue', 'Overdue Tasks', 'tasks'],
];

function cardSets(w) {
  const sets = Object.fromEntries(CARD_DEFS.map(([k]) => [k, { allocs: new Map(), tasks: [], issues: [] }]));
  const allocById = new Map(w.allocations.map((a) => [id(a._id), a]));
  const addTask = (key, t) => {
    sets[key].tasks.push(t);
    const a = allocById.get(id(t.allocation));
    if (a) sets[key].allocs.set(id(a._id), a);
  };
  for (const a of w.allocations) sets.projects.allocs.set(id(a._id), a);
  for (const t of w.tasks) {
    if (t.status === 'In Progress') addTask('inProgress', t);
    if (!isDone(t) && t.status !== 'On Hold') addTask('pending', t);
    if (REVIEW_QUEUE.includes(t.status)) addTask('submitted', t);
    if (t.status === 'Revision Required') addTask('revision', t);
    if (isDone(t)) addTask('completed', t);
    if (isOverdueTask(t, w.today)) addTask('overdue', t);
  }
  for (const i of w.issues) {
    const open = !BIM_ISSUE_DONE.includes(i.status);
    if (open) sets.issues.issues.push(i);
    if (open && i.type === 'Clash') sets.clashes.issues.push(i);
    if (open) {
      const a = w.allocations.find((x) => id(x.project) === id(i.project));
      if (a) sets.issues.allocs.set(id(a._id), a);
    }
  }
  for (const t of w.tasks) {
    const a = allocById.get(id(t.allocation));
    if (a) for (const k of ['assigned', 'inProgress', 'pending', 'submitted', 'revision', 'completed', 'overdue']) sets[k].allocs.set(id(a._id), a);
  }
  sets.assigned.tasks = [...w.tasks];
  sets.assigned.allocs = new Map(w.allocations.map((a) => [id(a._id), a]));
  return sets;
}

const cardCount = (key, s) => {
  if (['projects'].includes(key)) return s.allocs.size;
  if (['issues', 'clashes'].includes(key)) return s.issues.length;
  return s.tasks.length;
};

// GET /api/bim-engineer/dashboard?project=
export const dashboard = handle(async (req, res, c) => {
  const w = { ...(await world(c, req.query)), empId: c.emp._id };
  const sets = cardSets(w);
  return res.json({
    today: w.today,
    cards: CARD_DEFS.map(([key, label, unit]) => ({ key, label, unit, count: cardCount(key, sets[key]) })),
    buckets: bucketCounts(w.tasks, (t) => ({ dueDate: t.dueDate, done: isDone(t) }), w.today),
    projects: w.allocations.length,
  });
});

// GET /api/bim-engineer/cards/:key — the projects, tasks and issues behind one card.
export const cardDetail = handle(async (req, res, c) => {
  const def = CARD_DEFS.find(([k]) => k === req.params.key);
  if (!def) return bad(res, 'Unknown card.', 404);
  const w = { ...(await world(c, req.query)), empId: c.emp._id };
  const sets = cardSets(w);
  const s = sets[def[0]];
  return res.json({
    key: def[0], label: def[1], unit: def[2], count: cardCount(def[0], s),
    projects: [...s.allocs.values()].map((a) => shapeProject(a, w)),
    tasks: s.tasks.map((t) => shapeTask(t, w)),
    issues: s.issues.map((i) => shapeIssue(i, w)),
  });
});

// ---- my projects (§2) ------------------------------------------------------------------------------------------
// GET /api/bim-engineer/projects?q=
export const listProjects = handle(async (req, res, c) => {
  const w = { ...(await world(c, req.query)), empId: c.emp._id };
  const needle = String(req.query.q ?? '').trim().toLowerCase();
  const rows = w.allocations.map((a) => shapeProject(a, w))
    .filter((a) => !needle || [a.projectName, a.projectCode, a.number, a.workOrderNo, a.scope].some((v) => String(v ?? '').toLowerCase().includes(needle)));
  return res.json({ items: rows });
});

// GET /api/bim-engineer/projects/:id — one project with my tasks, the documents and the open issues.
export const getProject = handle(async (req, res, c) => {
  if (!OID.test(req.params.id)) return bad(res, 'Project not found.', 404);
  const w = { ...(await world(c, { project: req.params.id })), empId: c.emp._id };
  const alloc = w.allocations.find((a) => id(a.project) === req.params.id || id(a._id) === req.params.id);
  if (!alloc) return bad(res, 'Project not found.', 404);
  const mine = w.tasks.filter((t) => id(t.project) === id(alloc.project)).map((t) => shapeTask(t, w));
  const files = await BimFile.find({ project: alloc.project }).sort({ category: 1, name: 1, version: -1 }).lean();
  return res.json({
    item: shapeProject(alloc, w), tasks: mine,
    issues: w.issues.filter((i) => id(i.project) === id(alloc.project)).map((i) => shapeIssue(i, w)),
    files: groupFiles(files),
  });
});

// ---- my tasks (§3) ---------------------------------------------------------------------------------------------
// GET /api/bim-engineer/tasks?category=&bucket=&status=&project=&q=
export const listTasks = handle(async (req, res, c) => {
  const w = { ...(await world(c, req.query)), empId: c.emp._id };
  const needle = String(req.query.q ?? '').trim().toLowerCase();
  let rows = w.tasks.map((t) => shapeTask(t, w));
  if (BIM_TASK_CATEGORIES.includes(req.query.category)) rows = rows.filter((t) => t.category === req.query.category);
  if (BIM_ENGINEER_STATUSES.includes(req.query.status)) rows = rows.filter((t) => t.status === req.query.status);
  if (DUE_BUCKETS.includes(req.query.bucket)) rows = rows.filter((t) => t.bucket === req.query.bucket);
  if (needle) rows = rows.filter((t) => [t.number, t.activity, t.element, t.projectName].some((v) => String(v ?? '').toLowerCase().includes(needle)));
  rows.sort((a, b) => String(dayOf(a.dueDate) || '9999').localeCompare(dayOf(b.dueDate) || '9999'));
  const byCategory = Object.fromEntries(BIM_TASK_CATEGORIES.map((k) => [k, {
    total: rows.filter((t) => t.category === k).length,
    done: rows.filter((t) => t.category === k && t.done).length,
    overdue: rows.filter((t) => t.category === k && t.overdue).length,
  }]));
  return res.json({ items: rows, byCategory });
});

async function loadTask(req, res, c) {
  if (!OID.test(req.params.id)) { bad(res, 'Task not found.', 404); return null; }
  const task = await BimTask.findOne({ _id: req.params.id, assignee: c.emp._id }).populate('project', 'name code jobNumber');
  if (!task) { bad(res, 'Task not found.', 404); return null; }
  return task;
}

async function taskResponse(task, c, res, status = 200) {
  const fresh = await BimTask.findById(task._id).populate('project', 'name code jobNumber').lean();
  return res.status(status).json({ item: shapeTask(fresh, { today: istDayKey() }) });
}

// GET /api/bim-engineer/tasks/:id — with daily updates, submissions, review comments and history.
export const getTask = handle(async (req, res, c) => {
  if (!OID.test(req.params.id)) return bad(res, 'Task not found.', 404);
  const task = await BimTask.findOne({ _id: req.params.id, assignee: c.emp._id }).populate('project', 'name code jobNumber').lean();
  if (!task) return bad(res, 'Task not found.', 404);
  return res.json({ item: shapeTask(task, { today: istDayKey() }) });
});

// POST /api/bim-engineer/tasks/:id/updates (multipart files[]) — daily work progress.
export const addUpdate = handle(async (req, res, c) => {
  const task = await loadTask(req, res, c);
  if (!task) { dropFiles(req.files); return undefined; }
  const parsed = updateSchema.safeParse(req.body ?? {});
  if (!parsed.success) { dropFiles(req.files); return bad(res, issueText(parsed.error)); }
  const b = parsed.data;
  if (!b.activity?.trim() && !b.workCompleted?.trim()) { dropFiles(req.files); return bad(res, 'Enter the activity performed or the work completed.'); }
  if (isDone(task)) { dropFiles(req.files); return bad(res, 'This task is closed. Ask the Team Lead to reopen it.', 409); }
  if (REVIEW_QUEUE.includes(task.status)) { dropFiles(req.files); return bad(res, 'The model is with the Team Lead for review.', 409); }
  const update = {
    date: asDate(b.date) ?? new Date(), activity: b.activity, element: b.element, workCompleted: b.workCompleted,
    progressPct: b.progressPct, pendingWork: b.pendingWork, issuesFaced: b.issuesFaced, supportRequired: b.supportRequired,
    expectedCompletion: asDate(b.expectedCompletion), screenshots: (req.files ?? []).map(refOf),
    by: c.me._id, byEmployee: c.emp._id,
  };
  task.updates.push(update);
  if (b.progressPct !== undefined) task.progressPct = b.progressPct;
  const from = task.status;
  if (task.status === 'Not Started') task.status = 'In Progress';
  task.history.push({ by: c.me._id, byName: c.byName, action: 'Daily progress update', fromStatus: from, toStatus: task.status, note: [b.activity, b.element, b.progressPct !== undefined ? `${b.progressPct}%` : '', b.workCompleted].filter(Boolean).join(' · ') });
  await task.save();
  return taskResponse(task, c, res, 201);
});

// POST /api/bim-engineer/tasks/:id/submit (multipart modelFile, ifcFile, supportingDrawings[], remarks)
export const submitTask = handle(async (req, res, c) => {
  const files = req.files ?? {};
  const all = [...(files.modelFile ?? []), ...(files.ifcFile ?? []), ...(files.supportingDrawings ?? [])];
  const fail = (message, status = 400) => { dropFiles(all); return bad(res, message, status); };
  const task = await loadTask(req, res, c);
  if (!task) { dropFiles(all); return undefined; }
  const parsed = submitSchema.safeParse(req.body ?? {});
  if (!parsed.success) return fail(issueText(parsed.error));
  const model = files.modelFile?.[0];
  if (!model) return fail('Choose the model file (Revit / IFC) to submit.');
  if (isDone(task)) return fail('This task is already approved and completed.', 409);
  if (REVIEW_QUEUE.includes(task.status)) return fail('This model is already with the Team Lead for review.', 409);
  if (task.status === 'On Hold') return fail('Resume the task before submitting the model.', 409);
  const version = (task.submissions?.at(-1)?.version ?? 0) + 1;
  const resubmission = task.status === 'Revision Required' || version > 1;
  const submission = {
    version, activity: task.activity,
    modelFile: refOf(model), ifcFile: files.ifcFile?.[0] ? refOf(files.ifcFile[0]) : undefined,
    supportingDrawings: (files.supportingDrawings ?? []).map(refOf),
    remarks: parsed.data.remarks, status: resubmission ? 'Resubmitted' : 'Submitted for Review',
    submittedBy: c.me._id, submittedByEmployee: c.emp._id, notifiedAt: new Date(),
  };
  task.submissions.push(submission);
  task.firstSubmittedAt ??= new Date();
  const from = task.status;
  task.status = submission.status;
  task.progressPct = 100;
  task.history.push({ by: c.me._id, byName: c.byName, action: resubmission ? 'Model resubmitted' : 'Model submitted for review', fromStatus: from, toStatus: submission.status, note: [task.activity, `version ${version}`, parsed.data.remarks].filter(Boolean).join(' · ') });
  await task.save();
  await notifyEmployees([task.allocation ? (await BimAllocation.findById(task.allocation).select('lead').lean())?.lead : null], {
    title: `Model ${resubmission ? 'resubmitted' : 'submitted'} for review: ${task.activity}${task.project?.name ? ` (${task.project.name})` : ''}`,
    detail: `${empName(c.emp)} · version ${version}${parsed.data.remarks ? ` · ${parsed.data.remarks}` : ''}`,
    project: task.project?._id ?? task.project, view: 'bim-tl', type: resubmission ? 'bim-model-resubmitted' : 'bim-model-submitted',
  });
  return taskResponse(task, c, res, 201);
});

// POST /api/bim-engineer/tasks/:id/status {status: In Progress | On Hold, note}
export const setTaskStatus = handle(async (req, res, c) => {
  const task = await loadTask(req, res, c);
  if (!task) return undefined;
  const parsed = taskStatusSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  if (isDone(task)) return bad(res, 'This task is closed.', 409);
  if (REVIEW_QUEUE.includes(task.status)) return bad(res, 'The model is with the Team Lead for review.', 409);
  const from = task.status;
  task.status = parsed.data.status;
  task.history.push({ by: c.me._id, byName: c.byName, action: `Marked ${parsed.data.status}`, fromStatus: from, toStatus: parsed.data.status, note: parsed.data.note });
  await task.save();
  return taskResponse(task, c, res);
});

// ---- coordination & clash issues (§6) --------------------------------------------------------------------------
async function myProjectIds(c) {
  const [allocs, tasks] = await Promise.all([
    BimAllocation.find({ $or: [{ engineers: c.emp._id }, { modellers: c.emp._id }], cancelled: { $ne: true } }).select('project').lean(),
    BimTask.find({ assignee: c.emp._id }).select('project').lean(),
  ]);
  return [...new Set([...allocs, ...tasks].map((r) => id(r.project)))];
}

// GET /api/bim-engineer/issues?type=&status=&bucket=&project=&unresolved=1&q=
export const listIssues = handle(async (req, res, c) => {
  const w = { ...(await world(c, req.query)), empId: c.emp._id };
  const needle = String(req.query.q ?? '').trim().toLowerCase();
  let rows = w.issues.map((i) => shapeIssue(i, w));
  if (BIM_ISSUE_TYPES.includes(req.query.type)) rows = rows.filter((i) => i.type === req.query.type);
  if (BIM_ISSUE_STATUSES.includes(req.query.status)) rows = rows.filter((i) => i.status === req.query.status);
  if (req.query.unresolved) rows = rows.filter((i) => !i.done);
  if (DUE_BUCKETS.includes(req.query.bucket)) rows = rows.filter((i) => i.bucket === req.query.bucket);
  if (needle) rows = rows.filter((i) => [i.number, i.element, i.description, i.projectName, i.team].some((v) => String(v ?? '').toLowerCase().includes(needle)));
  rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return res.json({ items: rows });
});

async function loadIssue(req, res, c) {
  if (!OID.test(req.params.id)) { bad(res, 'Issue not found.', 404); return null; }
  const issue = await BimIssue.findOne({ _id: req.params.id, $or: [{ raisedByEmployee: c.emp._id }, { assignee: c.emp._id }] }).populate('project', 'name code jobNumber');
  if (!issue) { bad(res, 'Issue not found.', 404); return null; }
  return issue;
}

async function issueResponse(issue, res, status = 200) {
  const fresh = await BimIssue.findById(issue._id).populate('project', 'name code jobNumber').lean();
  return res.status(status).json({ item: shapeIssue(fresh, { today: istDayKey(), names: new Map() }) });
}

// POST /api/bim-engineer/issues — raise a clash / coordination issue on one of my projects.
export const createIssue = handle(async (req, res, c) => {
  const parsed = issueCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  const b = parsed.data;
  const alloc = await BimAllocation.findOne({ project: b.project, $or: [{ engineers: c.emp._id }, { modellers: c.emp._id }], cancelled: { $ne: true } }).sort({ createdAt: -1 });
  if (!alloc) return bad(res, 'You can raise an issue only on a project you are working on.', 404);
  if (b.task) {
    const task = await BimTask.findOne({ _id: b.task, assignee: c.emp._id }).select('_id').lean();
    if (!task) return bad(res, 'Task not found.', 404);
  }
  const project = await Project.findById(b.project).select('name code jobNumber').lean();
  const issue = await BimIssue.create({
    number: await nextNumber('bim-issue', 'BIMI'), project: b.project, allocation: alloc._id, task: b.task || undefined,
    type: b.type, title: b.title, element: b.element, discipline: b.discipline, description: b.description, priority: b.priority,
    status: b.team ? 'Reported' : 'Open', raisedBy: c.me._id, raisedByEmployee: c.emp._id, raisedByName: c.byName,
    team: b.team, dueDate: asDate(b.dueDate), raisedNotifiedAt: new Date(),
    history: [{ by: c.me._id, byName: c.byName, action: `${b.type} raised`, toStatus: b.team ? 'Reported' : 'Open', note: `${b.element || 'Element not given'}${b.team ? ` · to ${b.team}` : ''}` }],
  });
  await notifyEmployees([alloc.lead], {
    title: `Coordination issue raised: ${issue.number}${project?.name ? ` (${project.name})` : ''}`,
    detail: `${b.type} · ${b.element || 'element not given'} · by ${c.byName}${b.team ? ` · to ${b.team}` : ''}`,
    project: b.project, view: 'bim-tl', type: 'bim-issue-raised',
  });
  return issueResponse(issue, res, 201);
});

// GET /api/bim-engineer/issues/:id
export const getIssue = handle(async (req, res, c) => {
  if (!OID.test(req.params.id)) return bad(res, 'Issue not found.', 404);
  const issue = await BimIssue.findOne({ _id: req.params.id, $or: [{ raisedByEmployee: c.emp._id }, { assignee: c.emp._id }] }).populate('project', 'name code jobNumber').lean();
  if (!issue) return bad(res, 'Issue not found.', 404);
  return res.json({ item: shapeIssue(issue, { today: istDayKey(), names: new Map() }) });
});

// POST /api/bim-engineer/issues/:id/status {status, note} — coordination progress on my issue.
export const setIssueStatus = handle(async (req, res, c) => {
  const issue = await loadIssue(req, res, c);
  if (!issue) return undefined;
  const parsed = issueStatusSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, issueText(parsed.error));
  if (BIM_ISSUE_DONE.includes(issue.status)) return bad(res, 'This issue is already resolved.', 409);
  const from = issue.status;
  issue.status = parsed.data.status;
  if (parsed.data.status === 'Resolved') issue.resolvedAt = new Date();
  issue.history.push({ by: c.me._id, byName: c.byName, action: `Status changed to ${parsed.data.status}`, fromStatus: from, toStatus: parsed.data.status, note: parsed.data.note });
  await issue.save();
  const alloc = issue.allocation ? await BimAllocation.findById(issue.allocation).select('lead').lean() : null;
  await notifyEmployees([alloc?.lead], {
    title: `Coordination response: ${issue.number}${issue.project?.name ? ` (${issue.project.name})` : ''}`,
    detail: `${parsed.data.status}${parsed.data.note ? ` · ${parsed.data.note}` : ''}`, project: issue.project?._id ?? issue.project,
    view: 'bim-tl', type: 'bim-coordination-response',
  });
  return issueResponse(issue, res);
});

// POST /api/bim-engineer/issues/:id/files?kind=screenshots|corrected (multipart files[])
export const addIssueFiles = handle(async (req, res, c) => {
  const issue = await loadIssue(req, res, c);
  if (!issue) { dropFiles(req.files); return undefined; }
  if (!req.files?.length) return bad(res, 'Choose at least one file.');
  const refs = req.files.map(refOf);
  const kind = req.query.kind === 'corrected' ? 'corrected' : 'screenshots';
  if (kind === 'corrected') issue.correctedScreenshots.push(...refs);
  else issue.screenshots.push(...refs);
  issue.history.push({ by: c.me._id, byName: c.byName, action: kind === 'corrected' ? 'Corrected model screenshots added' : 'Screenshots added', note: req.files.map((f) => f.originalname).join(', ') });
  await issue.save();
  return issueResponse(issue, res);
});

// ---- documents (§7) --------------------------------------------------------------------------------------------
// Latest revision of each document plus the latest APPROVED revision to model from.
function groupFiles(rows) {
  const docs = new Map();
  for (const f of rows) {
    const key = `${id(f.project)}|${f.category}|${f.name}`;
    const d = docs.get(key) ?? { key, projectId: id(f.project), category: f.category, name: f.name, latest: null, approved: null, versions: 0 };
    d.versions += 1;
    if (!d.latest || f.version > d.latest.version) d.latest = f;
    if (f.approved && (!d.approved || f.version > d.approved.version)) d.approved = f;
    docs.set(key, d);
  }
  return [...docs.values()].map((d) => ({
    _id: d.latest._id, projectId: d.projectId, category: d.category, name: d.name, revision: d.latest.revision,
    version: d.latest.version, file: d.latest.file, originalName: d.latest.originalName, size: d.latest.size, mime: d.latest.mime,
    remarks: d.latest.remarks, isLatest: true, approved: d.latest.approved, updatedAt: d.latest.updatedAt,
    versions: d.versions, latestApproved: d.approved ? { _id: d.approved._id, version: d.approved.version, revision: d.approved.revision, approvedAt: d.approved.approvedAt } : null,
  })).sort((a, b) => String(a.category).localeCompare(String(b.category)) || String(a.name).localeCompare(String(b.name)));
}

// GET /api/bim-engineer/files?project=&category=&q=
export const listFiles = handle(async (req, res, c) => {
  const ids = await myProjectIds(c);
  const filter = { project: { $in: ids } };
  if (OID.test(req.query.project ?? '')) filter.project = ids.includes(req.query.project) ? req.query.project : { $in: [] };
  if (BIM_FILE_CATEGORIES.includes(req.query.category)) filter.category = req.query.category;
  const needle = String(req.query.q ?? '').trim();
  if (needle) filter.name = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const rows = await BimFile.find(filter).populate('project', 'name code jobNumber').sort({ version: -1 }).lean();
  const projects = new Map(rows.map((f) => [id(f.project), f.project?.name || f.project?.code || '']));
  return res.json({
    items: groupFiles(rows).map((f) => ({ ...f, projectName: projects.get(f.projectId) || '' })),
    projects: [...projects].map(([value, label]) => ({ value, label })),
  });
});

// GET /api/bim-engineer/files/:id/versions — every revision of one document, newest first.
export const fileVersions = handle(async (req, res, c) => {
  if (!OID.test(req.params.id)) return bad(res, 'File not found.', 404);
  const f = await BimFile.findById(req.params.id).lean();
  const ids = await myProjectIds(c);
  if (!f || !ids.includes(id(f.project))) return bad(res, 'File not found.', 404);
  const rows = await BimFile.find({ project: f.project, category: f.category, name: f.name }).sort({ version: -1 }).lean();
  return res.json({ items: rows });
});

// GET /api/bim-engineer/files/:id/download
export const downloadFile = handle(async (req, res, c) => {
  if (!OID.test(req.params.id)) return bad(res, 'File not found.', 404);
  const f = await BimFile.findById(req.params.id).lean();
  const ids = await myProjectIds(c);
  if (!f || !ids.includes(id(f.project))) return bad(res, 'File not found.', 404);
  return sendDownload(res, f.file);
});

// GET /api/bim-engineer/download/*splat — task attachments / screenshots on my own records.
export const downloadStored = handle(async (req, res, c) => {
  const stored = (req.params.splat ?? []).join('/');
  if (!stored.startsWith('bim/')) return bad(res, 'File not found.', 404);
  const ids = await myProjectIds(c);
  const [files, tasks, issues] = await Promise.all([
    BimFile.find({ file: stored, project: { $in: ids } }).select('_id').lean(),
    BimTask.find({ assignee: c.emp._id, $or: [{ 'attachments.file': stored }, { 'updates.screenshots.file': stored }, { 'submissions.modelFile.file': stored }, { 'submissions.ifcFile.file': stored }, { 'submissions.supportingDrawings.file': stored }] }).select('_id').lean(),
    BimIssue.find({
      $and: [
        { $or: [{ raisedByEmployee: c.emp._id }, { assignee: c.emp._id }] },
        { $or: [{ 'screenshots.file': stored }, { 'correctedScreenshots.file': stored }, { 'comments.files.file': stored }] },
      ],
    }).select('_id').lean(),
  ]);
  if (files.length || tasks.length || issues.length) return sendDownload(res, stored);
  return bad(res, 'File not found.', 404);
});

// ---- pending & follow-ups (§8) ----------------------------------------------------------------------------------
export const FOLLOW_UP_KINDS = [
  'Task awaiting completion', 'Task approaching due date', 'Overdue task', 'Model pending Team Lead review',
  'Revision request pending', 'Coordination issue awaiting clarification', 'Clash awaiting resolution',
  'Awaiting revised drawings or design inputs', 'Completed',
];
const soonKey = () => istDayKey(new Date(Date.now() + 3 * 86400000));

function followRows(w) {
  const soon = soonKey();
  const rows = [];
  for (const t of w.tasks) {
    const done = isDone(t);
    const bucket = dueBucket({ dueDate: t.dueDate, done }, w.today);
    let kind;
    if (done) kind = 'Completed';
    else if (REVIEW_QUEUE.includes(t.status)) kind = 'Model pending Team Lead review';
    else if (t.status === 'Revision Required') kind = 'Revision request pending';
    else if (bucket === 'Overdue') kind = 'Overdue task';
    else if (t.dueDate && dayOf(t.dueDate) <= soon) kind = 'Task approaching due date';
    else kind = 'Task awaiting completion';
    rows.push({
      key: `task:${id(t._id)}`, refType: 'task', refId: id(t._id), kind, flags: bucket === 'Upcoming' ? [] : [bucket],
      project: t.project?.name || t.project?.code || '', projectId: id(t.project), number: t.number, activity: t.activity,
      category: t.category, dueDate: t.dueDate, origDue: t.origDue, revisedDue: t.dueRevisions?.length ? t.dueDate : null,
      status: t.status, done, bucket, priority: t.priority, remarks: t.tlRemarks || '', actionTaken: '',
    });
  }
  for (const i of w.issues) {
    const done = BIM_ISSUE_DONE.includes(i.status);
    const kind = done ? 'Completed'
      : i.type === 'Drawing request' ? 'Awaiting revised drawings or design inputs'
        : i.type === 'Clash' ? 'Clash awaiting resolution'
          : i.status === 'Awaiting Clarification' ? 'Coordination issue awaiting clarification' : 'Coordination issue awaiting clarification';
    rows.push({
      key: `issue:${id(i._id)}`, refType: 'issue', refId: id(i._id), kind, flags: [],
      project: i.project?.name || i.project?.code || '', projectId: id(i.project), number: i.number,
      activity: `${i.type}: ${i.element || i.title || i.description.slice(0, 60)}`, category: 'Coordination',
      dueDate: i.dueDate, origDue: null, revisedDue: null, status: i.status, done,
      bucket: dueBucket({ dueDate: i.dueDate, done }, w.today), priority: i.priority, remarks: i.description, actionTaken: '',
    });
  }
  return rows;
}

// GET /api/bim-engineer/follow-ups?bucket=&kind=&q=&project=
export const followUps = handle(async (req, res, c) => {
  const w = { ...(await world(c, req.query)), empId: c.emp._id };
  const rows = followRows(w);
  const needle = String(req.query.q ?? '').trim().toLowerCase();
  const shown = rows.filter((r) => (!req.query.kind || r.kind === req.query.kind)
    && (!req.query.bucket || r.bucket === req.query.bucket)
    && (!needle || [r.project, r.activity, r.status].some((v) => String(v ?? '').toLowerCase().includes(needle))))
    .sort((a, b) => (dayOf(a.dueDate) || '9999').localeCompare(dayOf(b.dueDate) || '9999'));
  return res.json({
    items: shown, today: w.today, kinds: FOLLOW_UP_KINDS,
    counts: bucketCounts(rows, (r) => ({ dueDate: r.dueDate, done: r.done }), w.today),
    byKind: Object.fromEntries(FOLLOW_UP_KINDS.map((k) => [k, rows.filter((r) => r.kind === k).length])),
  });
});

// ---- individual performance (§9) --------------------------------------------------------------------------------
function submittedAt(t) {
  return t.firstSubmittedAt ?? t.submissions?.[0]?.date ?? null;
}

export const performance = handle(async (req, res, c) => {
  const w = { ...(await world(c, {})), empId: c.emp._id };
  const tasks = w.tasks;
  const done = tasks.filter(isDone);
  const withSub = tasks.filter((t) => submittedAt(t));
  const onTime = withSub.filter((t) => !t.dueDate || dayOf(submittedAt(t)) <= dayOf(t.dueDate)).length;
  const lateOpen = tasks.filter((t) => !submittedAt(t) && isOverdueTask(t, w.today)).length;
  const submissions = tasks.flatMap((t) => t.submissions ?? []);
  const raised = w.issues.filter((i) => id(i.raisedByEmployee) === id(c.emp._id));
  const updates = await BimTask.find({ assignee: c.emp._id }).select('project updates.date updates.progressPct').populate('project', 'name code jobNumber').lean();
  const days = new Map();
  const weeks = new Map();
  const dayKey = (d) => dayOf(d);
  const weekKey = (d) => {
    const x = new Date(`${dayOf(d)}T00:00:00.000Z`);
    x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
    return dayOf(x);
  };
  for (const t of updates) {
    for (const u of t.updates ?? []) {
      if (!u.date) continue;
      const d = dayKey(u.date);
      const dRow = days.get(d) ?? { date: d, updates: 0, tasks: new Set(), progressPct: [] };
      dRow.updates += 1; dRow.tasks.add(id(t._id)); if (u.progressPct !== undefined) dRow.progressPct.push(u.progressPct);
      days.set(d, dRow);
      const wk = weekKey(u.date);
      const wRow = weeks.get(wk) ?? { week: wk, updates: 0, tasks: new Set() };
      wRow.updates += 1; wRow.tasks.add(id(t._id));
      weeks.set(wk, wRow);
    }
  }
  const cut = dayOf(new Date(Date.now() - 13 * 86400000));
  return res.json({
    totals: {
      assigned: tasks.length, completed: done.length, pending: tasks.length - done.length,
      overdue: tasks.filter((t) => isOverdueTask(t, w.today)).length,
      inProgress: tasks.filter((t) => t.status === 'In Progress').length,
      onTimePct: withSub.length ? Math.round((onTime / withSub.length) * 100) : 0,
      delayed: withSub.length - onTime + lateOpen,
      modelsSubmitted: submissions.length,
      modelsApproved: done.length,
      revisions: tasks.reduce((n, t) => n + (t.revisions ?? 0), 0),
      clashesRaised: raised.length,
      clashesResolved: raised.filter((i) => BIM_ISSUE_DONE.includes(i.status)).length,
      progressPct: tasks.length ? Math.round(avg(tasks.map((t) => (isDone(t) ? 100 : t.progressPct ?? 0)))) : 0,
      projects: w.allocations.length,
    },
    daily: [...days.values()].filter((r) => r.date >= cut).sort((a, b) => a.date.localeCompare(b.date))
      .map((r) => ({ date: r.date, updates: r.updates, tasks: r.tasks.size, progressPct: r.progressPct.length ? Math.round(avg(r.progressPct)) : null })),
    weekly: [...weeks.values()].sort((a, b) => a.week.localeCompare(b.week)).slice(-8)
      .map((r) => ({ week: r.week, updates: r.updates, tasks: r.tasks.size })),
  });
});

// ---- daily work log (§4) ----------------------------------------------------------------------------------------
// GET /api/bim-engineer/daily-log?project=&from=&to=
export const dailyLog = handle(async (req, res, c) => {
  const filter = { assignee: c.emp._id };
  if (OID.test(req.query.project ?? '')) filter.project = req.query.project;
  const tasks = await BimTask.find(filter).select('number activity project updates').populate('project', 'name code jobNumber').lean();
  const from = String(req.query.from ?? '');
  const to = String(req.query.to ?? '');
  const rows = [];
  for (const t of tasks) {
    for (const u of t.updates ?? []) {
      const date = dayOf(u.date);
      if ((from && date < from) || (to && date > to)) continue;
      rows.push({
        _id: u._id, date, projectName: t.project?.name || t.project?.code || '', projectId: id(t.project),
        number: t.number, task: t.activity, activity: u.activity, element: u.element, workCompleted: u.workCompleted,
        progressPct: u.progressPct, pendingWork: u.pendingWork, issuesFaced: u.issuesFaced, supportRequired: u.supportRequired,
        expectedCompletion: u.expectedCompletion, screenshots: u.screenshots ?? [],
      });
    }
  }
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return res.json({ items: rows });
});
