import multer from 'multer';
import XLSX from 'xlsx';
import { istDayKey } from '../config/attendance.js';
import { isSuperRole } from '../config/roles.js';
import { Counter, nextNumber } from '../models/Counter.js';
import { Discrepancy } from '../models/Discrepancy.js';
import { Employee } from '../models/Employee.js';
import { allocatedToYou } from '../models/Notification.js';
import { OPEN_STATUSES, Project } from '../models/Project.js';
import { QaqcAllocation } from '../models/QaqcAllocation.js';
import { QAQC_ACTIVITY_TYPES, QAQC_APPROVAL_STATUSES, QAQC_INSPECTION_CATEGORIES, QAQC_INSPECTION_STATUSES, SiteVisit } from '../models/SiteVisit.js';
import { User } from '../models/User.js';
import { qaqcHeadUserIds, qaqcLeadUserIds, tell } from '../services/qaqcAlerts.js';
import { bucketCounts, DUE_BUCKETS, dueBucket } from '../utils/dueBuckets.js';
import { canReadProject, projectScopeIds } from '../utils/projectScope.js';
import { QAQC_DEPT, qaqcPoolIds } from '../utils/qaqcScope.js';
import { leadFlags } from '../utils/serviceLeads.js';
import { MAX_FILE_BYTES, documentStorage, removeFile, sendDownload, uploadMany } from '../utils/storage.js';
import { sendTablePdf } from '../utils/tablePdf.js';
import {
  allocationSchema, allocationUpdateSchema, followUpUpdateSchema, headReviewSchema, observationActionSchema,
  observationSchema, progressSchema, reviewSchema, SEVERITIES, visitSchema, visitUpdateSchema,
} from '../validation/qaqc.schema.js';

// 15 Dec 2026: QA/QC module (deck slides 5/6/8, "DT-MIS - QA/QC TEAM LEAD DASHBOARD" doc).
//  - QA/QC engineers log site visits (Log work), upload photographs / inspection
//    reports, submit them for approval, raise observations / NCRs and update them
//    after rectification.
//  - The QA/QC Team Lead (department QA/QC + "lead" designation) allocates projects,
//    monitors visits, approves / returns / forwards reports, runs the observation / NCR
//    flow, tracks follow-ups and performance and downloads the reports.
//  - The QA/QC Specifications Head gives the final approval of forwarded reports.
const OID = /^[0-9a-fA-F]{24}$/;
const DAY_MS = 86400000;
// A visit report is due two days after the visit (or its return); a submitted report
// is due for review two days after submission. Both only decide the follow-up bucket.
const REPORT_DUE_DAYS = 2;
const APPROVAL_DUE_DAYS = 2;
const EDITABLE = ['Draft', 'Returned', 'Info Requested'];
const OBS_OPEN = ['Open', 'In Progress', 'Under Review', 'Action Assigned', 'Rectification in Progress', 'Awaiting Re-inspection'];
const OBS_RECTIFYING = ['Action Assigned', 'Rectification in Progress', 'In Progress'];
const OBS_STATUSES = ['Open', 'Under Review', 'Action Assigned', 'Rectification in Progress', 'Awaiting Re-inspection', 'Closed'];

const sid = (v) => String(v?._id ?? v ?? '');
const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const asDate = (day) => new Date(`${day}T00:00:00.000Z`);
const addDays = (day, n) => (day ? new Date(asDate(day).getTime() + n * DAY_MS).toISOString().slice(0, 10) : '');
const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ').trim() || e?.empId || '';
const issue = (err) => err.issues?.[0]?.message ?? 'Invalid request.';
const projectLabel = (p) => p?.name || p?.code || '';
const fail = (res, status, message) => res.status(status).json({ message });
const clean = (v) => (v === '' ? undefined : v);

/* ------------------------------ access ------------------------------ */

async function accessOf(req) {
  if (req.qaqcAccess) return req.qaqcAccess;
  const me = await User.findById(req.user.id).select('name email role employee')
    .populate('employee', 'firstName middleName lastName empId department designation status branch').lean();
  const emp = me?.employee ?? null;
  const role = req.user.role;
  const sup = isSuperRole(role);
  const lead = sup || leadFlags({ role, employee: emp, email: me?.email }).qaqcLead;
  const head = sup || role === 'qaqc_head';
  const engineer = role === 'qaqc' || (!!emp && QAQC_DEPT.test(emp.department ?? ''));
  req.qaqcAccess = {
    me, emp, empId: emp ? sid(emp) : '', userId: String(req.user.id), role,
    name: me?.name || req.user.email || 'Unknown user', lead, head, engineer, canLog: lead || engineer,
  };
  return req.qaqcAccess;
}
const guard = (check, message) => async (req, res, next) => {
  try {
    return check(await accessOf(req)) ? next() : fail(res, 403, message);
  } catch (err) { return next(err); }
};
export const requireLead = guard((a) => a.lead, 'Only the QA/QC Team Lead can use this.');
export const requireHead = guard((a) => a.head, 'Only the QA/QC Specifications Head can use this.');
export const requireLogger = guard((a) => a.canLog, 'Only QA/QC engineers can log site visits.');

// Visits / observations / allocations each login may read.
async function leadVisitFilter() {
  const [people, allocs] = await Promise.all([
    Employee.find({ department: QAQC_DEPT }).select('_id').lean(),
    QaqcAllocation.find({ status: { $ne: 'Cancelled' } }).select('project').lean(),
  ]);
  return { $or: [{ employee: { $in: people.map((p) => p._id) } }, { project: { $in: allocs.map((x) => x.project) } }] };
}
const NOTHING = { _id: { $in: [] } };
async function visitScope(a) {
  if (a.lead) return leadVisitFilter();
  return a.empId ? { employee: a.empId } : NOTHING;
}
async function obsScope(a) {
  if (a.lead) {
    const ids = await SiteVisit.find(await leadVisitFilter()).distinct('_id');
    return { $or: [{ qaqc: true }, { siteVisit: { $in: ids } }] };
  }
  return a.empId ? { qaqc: true, $or: [{ assignee: a.empId }, { raisedByEmployee: a.empId }] } : NOTHING;
}

const VISIT_POP = [
  { path: 'project', select: 'name code jobNumber branch location clientName' },
  { path: 'employee', select: 'firstName middleName lastName empId branch' },
  { path: 'reviewedBy', select: 'name' },
  { path: 'approvedBy', select: 'name' },
];
const OBS_POP = [
  { path: 'project', select: 'name code jobNumber branch' },
  { path: 'assignee', select: 'firstName middleName lastName empId' },
  { path: 'raisedByEmployee', select: 'firstName middleName lastName empId' },
  { path: 'siteVisit', select: 'visitId date' },
  { path: 'ncrApprovedBy', select: 'name' },
];

function shapeVisit(v, a) {
  const mine = !!a.empId && sid(v.employee) === a.empId;
  const st = v.approvalStatus;
  return {
    ...v,
    projectName: projectLabel(v.project),
    employeeName: empName(v.employee),
    can: {
      edit: mine && EDITABLE.includes(st),
      submit: mine && EDITABLE.includes(st),
      review: a.lead && st === 'Submitted' && !mine,
      forward: a.lead && st === 'Submitted',
      headReview: a.head && st === 'Forwarded',
      followUp: (mine || a.lead) && !!v.nextFollowUpDate,
    },
  };
}
function shapeObs(o, a) {
  const mine = !!a.empId && (sid(o.assignee) === a.empId || sid(o.raisedByEmployee) === a.empId);
  const open = o.status !== 'Closed';
  return {
    ...o,
    projectName: projectLabel(o.project),
    assigneeName: empName(o.assignee),
    raisedByName: empName(o.raisedByEmployee),
    visitRef: o.siteVisit?.visitId || '',
    can: {
      review: a.lead && open,
      progress: (mine || a.lead) && ['Open', 'Under Review', 'Action Assigned', 'Rectification in Progress', 'In Progress'].includes(o.status),
      evidence: (mine || a.lead) && open,
    },
  };
}
const fileOf = (f) => `qaqc/${f.filename}`;

async function logVisit(visit, a, action, extra = {}) {
  visit.history.push({ by: a.userId, byName: a.name, action, revision: visit.revision, ...extra });
}

/* ------------------------------ meta ------------------------------ */

export const REPORT_TYPES = [
  { key: 'project-status', label: 'Project-wise QA/QC status' },
  { key: 'employee-visits', label: 'Employee-wise site visits' },
  { key: 'inspection-approval', label: 'Inspection reports and approval status' },
  { key: 'observations', label: 'Open and closed observations' },
  { key: 'ncr-tracking', label: 'NCR and corrective action tracking' },
  { key: 'follow-ups', label: 'Pending and overdue follow-ups' },
  { key: 'man-hours', label: 'Employee-wise man-hours' },
  { key: 'monthly-branch', label: 'Monthly and branch-wise QA/QC performance' },
];

async function qaqcEngineers() {
  const people = await Employee.find({ status: { $ne: 'Exited' }, department: QAQC_DEPT }).select('firstName middleName lastName empId designation branch').sort({ firstName: 1 }).lean();
  const counts = await QaqcAllocation.aggregate([
    { $match: { status: { $nin: ['Cancelled', 'Completed'] } } },
    { $unwind: '$engineers' },
    { $group: { _id: '$engineers.employee', n: { $sum: 1 } } },
  ]);
  const load = new Map(counts.map((c) => [sid(c._id), c.n]));
  return people.map((e) => ({ _id: e._id, name: empName(e), empId: e.empId, designation: e.designation, branch: e.branch, activeProjects: load.get(sid(e)) ?? 0 }));
}

async function strTeamLeads() {
  const people = await Employee.find({ status: { $ne: 'Exited' }, department: /struct/i, designation: /team lead/i })
    .select('firstName middleName lastName').sort({ firstName: 1 }).lean();
  return people.map((e) => ({ _id: e._id, name: empName(e) }));
}
// 19 Dec 2026: a visit is shared only with the STR team leads the picker offers.
async function onlyStrTeamLeads(ids) {
  const allowed = new Set((await strTeamLeads()).map((p) => sid(p._id)));
  return [...new Set(ids.map(String))].filter((id) => allowed.has(id));
}

// GET /api/qaqc/meta
export async function meta(req, res, next) {
  try {
    const a = await accessOf(req);
    if (!a.canLog && !a.lead && !a.head) return fail(res, 403, 'You do not have access to this area.');
    return res.json({
      isLead: a.lead, isHead: a.head, canLog: a.canLog, employeeId: a.empId, name: a.name,
      activityTypes: QAQC_ACTIVITY_TYPES, inspectionCategories: QAQC_INSPECTION_CATEGORIES,
      inspectionStatuses: QAQC_INSPECTION_STATUSES, approvalStatuses: QAQC_APPROVAL_STATUSES,
      observationStatuses: OBS_STATUSES, severities: SEVERITIES, dueBuckets: DUE_BUCKETS,
      followUpTypes: FOLLOW_UP_TYPES,
      reportTypes: a.lead ? REPORT_TYPES : [],
      engineers: a.lead ? await qaqcEngineers() : [],
      // 19 Dec 2026: STR team leads the visit can be shared with (deck slide 14).
      strTeamLeads: a.canLog ? await strTeamLeads() : [],
    });
  } catch (err) { return next(err); }
}

/* ------------------------------ engineer: projects, visits ------------------------------ */

const locationOf = (p) => p?.location?.label || [p?.location?.city, p?.location?.state].filter(Boolean).join(', ') || '';

async function loggableProjectIds(req) {
  const ids = await projectScopeIds(req.user);
  return ids; // null = every project
}

// GET /api/qaqc/my/projects — projects this login may log QA/QC work against.
export async function myProjects(req, res, next) {
  try {
    const a = await accessOf(req);
    const ids = await loggableProjectIds(req);
    const projects = await Project.find({ ...(ids ? { _id: { $in: ids } } : {}), status: { $in: OPEN_STATUSES } })
      .select('name code jobNumber branch location clientName').sort({ name: 1 }).lean();
    const mine = a.empId ? await QaqcAllocation.find({ status: { $ne: 'Cancelled' }, 'engineers.employee': a.empId }).lean() : [];
    const byProject = new Map(mine.map((x) => [sid(x.project), x]));
    return res.json({
      items: projects.map((p) => {
        const alloc = byProject.get(sid(p));
        const me = alloc?.engineers?.find((e) => sid(e.employee) === a.empId);
        return {
          _id: p._id, name: projectLabel(p), code: p.jobNumber || p.code, branch: p.branch, location: locationOf(p), clientName: p.clientName,
          allocated: !!alloc, targetInspectionDate: alloc?.targetInspectionDate ?? null, responsibilities: me?.responsibilities ?? '',
        };
      }),
    });
  } catch (err) { return next(err); }
}

async function nextVisitId() {
  const year = new Date().getFullYear();
  const counter = await Counter.findOneAndUpdate({ name: `site-visit-${year}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return `SV-${year}-${String(counter.seq).padStart(3, '0')}`;
}
async function nextDiscId(ncr) {
  const year = new Date().getFullYear();
  const counter = await Counter.findOneAndUpdate({ name: ncr ? `qaqc-ncr-${year}` : `discrepancy-${year}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return `${ncr ? 'NCR' : 'DA'}-${year}-${String(counter.seq).padStart(ncr ? 3 : 2, '0')}`;
}

function applyFields(doc, b) {
  if (b.activityType) { doc.activityType = b.activityType; doc.visitType = b.activityType; }
  if (b.date) doc.date = asDate(b.date);
  for (const k of ['siteArea', 'inspectionCategory', 'hoursSpent', 'inspectionStatus', 'observations', 'correctiveActions']) {
    if (b[k] !== undefined) doc[k] = clean(b[k]);
  }
  if (b.nextFollowUpDate !== undefined) {
    doc.nextFollowUpDate = b.nextFollowUpDate ? asDate(b.nextFollowUpDate) : undefined;
    if (b.nextFollowUpDate) { doc.followUpDone = false; doc.followUpDoneAt = undefined; }
  }
  // 19 Dec 2026: additionalVisit and discrepancyFound checkboxes (deck slides 14, 15).
  if (b.additionalVisit !== undefined) doc.additionalVisit = b.additionalVisit;
  if (b.discrepancyFound !== undefined) doc.discrepancyFound = b.discrepancyFound;
}

// One observation per raise; the Team Leads are told.
async function raiseObservation(visit, b, a) {
  const ncr = !!b.isNcr;
  const doc = await Discrepancy.create({
    project: visit.project?._id ?? visit.project,
    discId: await nextDiscId(ncr),
    kind: 'Construction',
    qaqc: true,
    isNcr: ncr,
    siteVisit: visit._id,
    issue: b.issue,
    severity: b.severity,
    discipline: b.discipline || visit.inspectionCategory,
    raised: visit.date ?? new Date(),
    raisedByEmployee: a.empId || undefined,
    createdBy: a.userId,
    status: 'Open',
    targetDate: b.targetDate ? asDate(b.targetDate) : undefined,
    history: [{ by: a.userId, byName: a.name, action: ncr ? 'NCR raised' : 'Observation raised', toStatus: 'Open', note: b.issue.slice(0, 500) }],
  });
  const project = await Project.findById(doc.project).select('name code jobNumber').lean();
  await tell({
    users: await qaqcLeadUserIds(), project: doc.project, except: a.userId, view: 'qaqc-tl', type: 'qaqc-observation',
    title: `New ${ncr ? 'NCR' : 'quality observation'} raised: ${doc.discId} (${projectLabel(project)})`,
    detail: `${a.name}${b.severity ? ` · ${b.severity}` : ''}: ${String(b.issue).slice(0, 200)}`,
  });
  return doc;
}

// 19 Dec 2026: the discrepancy ticked on the visit form (deck slides 14, 15). Updates the row the
// SiteVisit save hook already raised, so a visit never gets two.
async function upsertDiscrepancyFromVisit(visit, d, a) {
  const fields = {
    kind: 'Drawing', qaqc: true, category: d.category, issue: d.issue,
    severity: d.severity, discipline: d.discipline || visit.inspectionCategory || undefined,
    raised: d.raised ? asDate(d.raised) : (visit.date ?? new Date()),
    targetDate: d.due ? asDate(d.due) : undefined,
    raisedByEmployee: a.empId || undefined,
  };
  let doc = await Discrepancy.findOne({ siteVisit: visit._id });
  if (!doc) {
    doc = new Discrepancy({
      project: visit.project?._id ?? visit.project, siteVisit: visit._id, discId: await nextDiscId(false),
      status: 'Open', createdBy: a.userId,
      history: [{ by: a.userId, byName: a.name, action: 'Discrepancy raised', toStatus: 'Open', note: d.issue.slice(0, 500) }],
    });
  }
  doc.set(fields);
  await doc.save();
  return doc;
}

// POST /api/qaqc/my/visits
export async function createVisit(req, res, next) {
  try {
    const parsed = visitSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, issue(parsed.error));
    const a = await accessOf(req);
    if (!a.empId) return fail(res, 400, 'Your login is not linked to an employee record, so site visits cannot be logged.');
    const b = parsed.data;
    const ids = await loggableProjectIds(req);
    if (ids && !ids.includes(b.project)) return fail(res, 403, 'This project is not allocated to you.');
    const project = await Project.findById(b.project).select('name code jobNumber').lean();
    if (!project) return fail(res, 404, 'Project not found.');
    let discrepancy = null;
    const visit = new SiteVisit({
      project: b.project, visitId: await nextVisitId(), employee: a.empId, createdBy: a.userId,
      approvalStatus: 'Draft', status: 'Logged', revision: 0,
    });
    applyFields(visit, b);
    // 19 Dec 2026: sharedWith STR team leads when discrepancy is found (deck slide 14).
    if (b.sharedWith?.length) visit.sharedWith = await onlyStrTeamLeads(b.sharedWith);
    await logVisit(visit, a, 'Logged', { toStatus: 'Draft' });
    await visit.save();
    await QaqcAllocation.updateOne(
      { project: b.project, status: 'Allocated' },
      { $set: { status: 'Under Inspection' }, $push: { history: { by: a.userId, byName: a.name, action: 'Status → Under Inspection', fromStatus: 'Allocated', toStatus: 'Under Inspection', note: `First visit ${visit.visitId} logged by ${a.name}` } } },
    );
    // 19 Dec 2026: create/update linked Discrepancy when discrepancyFound is ticked with details (deck slides 14, 15).
    if (b.discrepancyFound && b.discrepancy) {
      discrepancy = await upsertDiscrepancyFromVisit(visit, b.discrepancy, a);
    } else if (b.raiseObservation && b.observations) {
      await raiseObservation(visit, { ...b.raiseObservation, issue: b.observations }, a);
    }
    const fresh = await SiteVisit.findById(visit._id).populate(VISIT_POP).lean();
    return res.status(201).json({ item: shapeVisit(fresh, a), discrepancyId: discrepancy ? String(discrepancy._id) : undefined });
  } catch (err) { return next(err); }
}

async function loadOwnVisit(req, res, { editable = true } = {}) {
  if (!OID.test(req.params.id)) { fail(res, 404, 'Site visit not found.'); return null; }
  const a = await accessOf(req);
  const visit = await SiteVisit.findById(req.params.id);
  if (!visit || !a.empId || sid(visit.employee) !== a.empId) { fail(res, 404, 'Site visit not found.'); return null; }
  if (editable && !EDITABLE.includes(visit.approvalStatus)) { fail(res, 409, `This visit is ${visit.approvalStatus ?? 'locked'} and can no longer be edited.`); return null; }
  return { visit, a };
}

// PATCH /api/qaqc/my/visits/:id
export async function updateVisit(req, res, next) {
  try {
    const parsed = visitUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, issue(parsed.error));
    const ctx = await loadOwnVisit(req, res);
    if (!ctx) return undefined;
    const { visit, a } = ctx;
    const b = parsed.data;
    if (b.project && b.project !== sid(visit.project)) return fail(res, 400, 'A visit cannot be moved to another project.');
    applyFields(visit, b);
    // 19 Dec 2026: STR team leads the visit is shared with (deck slide 14).
    if (b.sharedWith) visit.sharedWith = await onlyStrTeamLeads(b.sharedWith);
    if (visit.approvalStatus !== 'Draft') await logVisit(visit, a, 'Edited', { note: 'Corrected after review' });
    await visit.save();
    let discrepancy = null;
    if (visit.discrepancyFound && b.discrepancy) discrepancy = await upsertDiscrepancyFromVisit(visit, b.discrepancy, a);
    if (b.raiseObservation && (b.observations ?? visit.observations) && !(await Discrepancy.exists({ siteVisit: visit._id, qaqc: true }))) {
      await raiseObservation(visit, { ...b.raiseObservation, issue: b.observations ?? visit.observations }, a);
    }
    const fresh = await SiteVisit.findById(visit._id).populate(VISIT_POP).lean();
    return res.json({ item: shapeVisit(fresh, a), discrepancyId: discrepancy ? String(discrepancy._id) : undefined });
  } catch (err) { return next(err); }
}

// Photographs and inspection reports: field "photos" and field "reports".
const visitUpload = multer({ storage: documentStorage('qaqc'), limits: { fileSize: MAX_FILE_BYTES } })
  .fields([{ name: 'photos', maxCount: 20 }, { name: 'reports', maxCount: 10 }]);
export const uploadVisitFiles = (req, res, next) => visitUpload(req, res, (err) => (err ? next(err) : next()));
export const uploadEvidenceFiles = uploadMany('files', 'qaqc', 10);

// POST /api/qaqc/my/visits/:id/files
export async function addVisitFiles(req, res, next) {
  try {
    const ctx = await loadOwnVisit(req, res);
    if (!ctx) { [...(req.files?.photos ?? []), ...(req.files?.reports ?? [])].forEach((f) => removeFile(fileOf(f))); return undefined; }
    const { visit, a } = ctx;
    const photos = req.files?.photos ?? [];
    const reports = req.files?.reports ?? [];
    if (!photos.length && !reports.length) return fail(res, 400, 'No files uploaded.');
    visit.photos.push(...photos.map(fileOf));
    visit.reports.push(...reports.map((f) => ({ name: f.originalname, file: fileOf(f) })));
    if (visit.approvalStatus !== 'Draft') await logVisit(visit, a, 'Files added', { note: `${photos.length} photograph(s), ${reports.length} report(s)` });
    await visit.save();
    const fresh = await SiteVisit.findById(visit._id).populate(VISIT_POP).lean();
    return res.json({ item: shapeVisit(fresh, a) });
  } catch (err) { return next(err); }
}

// POST /api/qaqc/my/visits/:id/discrepancy-photos — photos of the discrepancy ticked on the visit (field "files").
export async function addDiscrepancyPhotos(req, res, next) {
  const drop = () => (req.files ?? []).forEach((f) => removeFile(fileOf(f)));
  try {
    const ctx = await loadOwnVisit(req, res);
    if (!ctx) { drop(); return undefined; }
    const { visit, a } = ctx;
    const doc = await Discrepancy.findOne({ siteVisit: visit._id });
    if (!visit.discrepancyFound || !doc) { drop(); return fail(res, 400, 'Tick "Discrepancy found" and save the details first.'); }
    if (!req.files?.length) return fail(res, 400, 'No files uploaded.');
    doc.evidence.push(...req.files.map((f) => ({ name: f.originalname, file: fileOf(f), note: doc.category, by: a.userId })));
    await doc.save();
    return res.json({ discrepancyId: String(doc._id), count: doc.evidence.length });
  } catch (err) { drop(); return next(err); }
}

// DELETE /api/qaqc/my/visits/:id/files?file=qaqc/…
export async function removeVisitFile(req, res, next) {
  try {
    const ctx = await loadOwnVisit(req, res);
    if (!ctx) return undefined;
    const { visit, a } = ctx;
    const file = String(req.query.file ?? '');
    if (!visit.photos.includes(file) && !visit.reports.some((r) => r.file === file)) return fail(res, 404, 'File not found.');
    visit.photos = visit.photos.filter((p) => p !== file);
    visit.reports = visit.reports.filter((r) => r.file !== file);
    await visit.save();
    removeFile(file);
    const fresh = await SiteVisit.findById(visit._id).populate(VISIT_POP).lean();
    return res.json({ item: shapeVisit(fresh, a) });
  } catch (err) { return next(err); }
}

// POST /api/qaqc/my/visits/:id/submit — submit, or resubmit after a return.
export async function submitVisit(req, res, next) {
  try {
    const ctx = await loadOwnVisit(req, res);
    if (!ctx) return undefined;
    const { visit, a } = ctx;
    const missing = [];
    if (visit.hoursSpent == null) missing.push('Hours spent');
    if (!visit.inspectionStatus) missing.push('Inspection status');
    if (!visit.observations && !visit.photos.length && !visit.reports.length) missing.push('Observations / findings, or an uploaded photograph / inspection report');
    if (missing.length) return fail(res, 400, `Fill in before submitting: ${missing.join(', ')}.`);
    const from = visit.approvalStatus;
    const resubmit = from !== 'Draft';
    if (resubmit) visit.revision = (visit.revision ?? 0) + 1;
    visit.approvalStatus = 'Submitted';
    visit.status = 'Reported';
    visit.submittedAt = new Date();
    await logVisit(visit, a, resubmit ? 'Resubmitted' : 'Submitted', { fromStatus: from, toStatus: 'Submitted', note: resubmit ? `Revision ${visit.revision}` : undefined });
    await visit.save();
    const project = await Project.findById(visit.project).select('name code jobNumber').lean();
    await tell({
      users: await qaqcLeadUserIds(), project: visit.project, except: a.userId, view: 'qaqc-tl', type: 'qaqc-approval-pending', mail: true,
      title: `Site visit completed - inspection report pending approval: ${projectLabel(project)}`,
      detail: `${visit.visitId} · ${visit.activityType || visit.visitType} by ${a.name}${resubmit ? ` (revision ${visit.revision})` : ''}`,
    });
    // 19 Dec 2026: "Share with team" also tells the STR team leads picked on the form (deck slide 14).
    if (visit.discrepancyFound && visit.sharedWith?.length) {
      await tell({
        employees: visit.sharedWith, project: visit.project, except: a.userId, view: 'my-team', type: 'qaqc-shared', mail: true,
        title: `QA/QC site visit shared: ${projectLabel(project)}`,
        detail: `${visit.visitId} · discrepancy found · shared by ${a.name}`,
      });
    }
    const fresh = await SiteVisit.findById(visit._id).populate(VISIT_POP).lean();
    return res.json({ item: shapeVisit(fresh, a) });
  } catch (err) { return next(err); }
}

// GET /api/qaqc/my/visits
export async function myVisits(req, res, next) {
  try {
    const a = await accessOf(req);
    if (!a.empId) return res.json({ items: [], total: 0 });
    const filter = { employee: a.empId };
    if (OID.test(String(req.query.project ?? ''))) filter.project = req.query.project;
    if (req.query.approval) filter.approvalStatus = String(req.query.approval);
    const items = await SiteVisit.find(filter).populate(VISIT_POP).sort({ date: -1, createdAt: -1 }).limit(400).lean();
    // 19 Dec 2026: the linked discrepancy, so editing a visit prefills its discrepancy fields (deck slide 15).
    const found = items.filter((v) => v.discrepancyFound).map((v) => v._id);
    const discs = found.length
      ? await Discrepancy.find({ siteVisit: { $in: found } }).select('siteVisit category discipline severity raised targetDate issue').lean()
      : [];
    const discOf = new Map(discs.map((d) => [sid(d.siteVisit), d]));
    return res.json({ items: items.map((v) => ({ ...shapeVisit(v, a), discrepancy: discOf.get(sid(v._id)) })), total: items.length });
  } catch (err) { return next(err); }
}

// POST /api/qaqc/visits/:id/follow-up — engineer (own visit) or Team Lead: mark done / set the next date.
export async function updateFollowUp(req, res, next) {
  try {
    const parsed = followUpUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, issue(parsed.error));
    const a = await accessOf(req);
    if (!OID.test(req.params.id)) return fail(res, 404, 'Site visit not found.');
    const visit = await SiteVisit.findById(req.params.id);
    const mine = !!visit && !!a.empId && sid(visit.employee) === a.empId;
    if (!visit || (!mine && !a.lead)) return fail(res, 404, 'Site visit not found.');
    const { done, nextFollowUpDate } = parsed.data;
    if (done === undefined && nextFollowUpDate === undefined) return fail(res, 400, 'Nothing to update.');
    if (done && !visit.nextFollowUpDate) return fail(res, 400, 'This visit has no follow-up date.');
    if (nextFollowUpDate) {
      const from = dayOf(visit.nextFollowUpDate);
      visit.nextFollowUpDate = asDate(nextFollowUpDate);
      visit.followUpDone = false;
      visit.followUpDoneAt = undefined;
      await logVisit(visit, a, 'Follow-up date set', { note: from ? `${from} → ${nextFollowUpDate}` : nextFollowUpDate });
    }
    if (done === true && !nextFollowUpDate) {
      visit.followUpDone = true;
      visit.followUpDoneAt = new Date();
      await logVisit(visit, a, 'Follow-up completed');
    } else if (done === false && !nextFollowUpDate) {
      visit.followUpDone = false;
      visit.followUpDoneAt = undefined;
      await logVisit(visit, a, 'Follow-up reopened');
    }
    await visit.save();
    const fresh = await SiteVisit.findById(visit._id).populate(VISIT_POP).lean();
    return res.json({ item: shapeVisit(fresh, a) });
  } catch (err) { return next(err); }
}

// GET /api/qaqc/visits/:id — the Team Lead, the Head (forwarded / approved) or the owner.
export async function visitDetail(req, res, next) {
  try {
    const a = await accessOf(req);
    if (!OID.test(req.params.id)) return fail(res, 404, 'Site visit not found.');
    const visit = await SiteVisit.findById(req.params.id).populate(VISIT_POP).lean();
    const mine = !!visit && !!a.empId && sid(visit.employee) === a.empId;
    const headSees = !!visit && a.head && ['Forwarded', 'Approved'].includes(visit.approvalStatus);
    if (!visit || (!mine && !headSees && !(a.lead && await SiteVisit.exists({ _id: visit._id, ...(await leadVisitFilter()) })))) return fail(res, 404, 'Site visit not found.');
    const observations = await Discrepancy.find({ siteVisit: visit._id, qaqc: true }).populate(OBS_POP).lean();
    return res.json({ item: shapeVisit(visit, a), observations: observations.map((o) => shapeObs(o, a)) });
  } catch (err) { return next(err); }
}

/* ------------------------------ observations (engineer side) ------------------------------ */

// GET /api/qaqc/my/observations
export async function myObservations(req, res, next) {
  try {
    const a = await accessOf(req);
    const filter = await obsScope({ ...a, lead: false });
    const items = await Discrepancy.find(filter).populate(OBS_POP).sort({ createdAt: -1 }).limit(400).lean();
    return res.json({ items: items.map((o) => shapeObs(o, a)) });
  } catch (err) { return next(err); }
}

// POST /api/qaqc/observations — raise an observation / NCR on a visit (own visit, or any for the Team Lead).
export async function createObservation(req, res, next) {
  try {
    const parsed = observationSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, issue(parsed.error));
    const a = await accessOf(req);
    const visit = await SiteVisit.findById(parsed.data.visit).lean();
    const mine = !!visit && !!a.empId && sid(visit.employee) === a.empId;
    if (!visit || (!mine && !a.lead)) return fail(res, 404, 'Site visit not found.');
    const doc = await raiseObservation(visit, parsed.data, a);
    const fresh = await Discrepancy.findById(doc._id).populate(OBS_POP).lean();
    return res.status(201).json({ item: shapeObs(fresh, a) });
  } catch (err) { return next(err); }
}

async function loadObservation(req, res, a) {
  if (!OID.test(req.params.id)) { fail(res, 404, 'Observation not found.'); return null; }
  const o = await Discrepancy.findOne({ _id: req.params.id, ...(await obsScope(a)) });
  if (!o) { fail(res, 404, 'Observation not found.'); return null; }
  return o;
}
const obsLog = (o, a, action, extra = {}) => o.history.push({ by: a.userId, byName: a.name, action, ...extra });
const freshObs = async (o, a, res, status = 200) => {
  const fresh = await Discrepancy.findById(o._id).populate(OBS_POP).lean();
  return res.status(status).json({ item: shapeObs(fresh, a) });
};

// POST /api/qaqc/observations/:id/progress — assignee / raiser updates the status after rectification.
export async function observationProgress(req, res, next) {
  try {
    const parsed = progressSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, issue(parsed.error));
    const a = await accessOf(req);
    const o = await loadObservation(req, res, a);
    if (!o) return undefined;
    if (!shapeObs(o.toObject(), a).can.progress) return fail(res, 409, `This observation is ${o.status} and cannot be updated.`);
    const { status, note } = parsed.data;
    if (status === 'Awaiting Re-inspection' && !o.evidence.length && !note) return fail(res, 400, 'Upload the rectification evidence or write a note before sending it for re-inspection.');
    const from = o.status;
    o.status = status;
    obsLog(o, a, `Status → ${status}`, { fromStatus: from, toStatus: status, note });
    await o.save();
    if (status === 'Awaiting Re-inspection') {
      const project = await Project.findById(o.project).select('name code jobNumber').lean();
      await tell({
        users: await qaqcLeadUserIds(), project: o.project, except: a.userId, view: 'qaqc-tl', type: 'qaqc-reinspection',
        title: `Rectification done, awaiting re-inspection: ${o.discId} (${projectLabel(project)})`, detail: `${a.name}${note ? `: ${note}` : ''}`,
      });
    }
    return freshObs(o, a, res);
  } catch (err) { return next(err); }
}

// POST /api/qaqc/observations/:id/evidence — rectification evidence / photographs (field "files", text "note").
export async function addEvidence(req, res, next) {
  try {
    const a = await accessOf(req);
    const drop = () => (req.files ?? []).forEach((f) => removeFile(fileOf(f)));
    const o = await loadObservation(req, res, a);
    if (!o) { drop(); return undefined; }
    if (!shapeObs(o.toObject(), a).can.evidence) { drop(); return fail(res, 409, 'This observation is closed.'); }
    if (!req.files?.length) return fail(res, 400, 'No files uploaded.');
    const note = String(req.body?.note ?? '').trim().slice(0, 1000) || undefined;
    o.evidence.push(...req.files.map((f) => ({ name: f.originalname, file: fileOf(f), note, by: a.userId })));
    obsLog(o, a, 'Rectification evidence uploaded', { note: `${req.files.length} file(s)${note ? ` · ${note}` : ''}` });
    if (o.status === 'Action Assigned') {
      o.status = 'Rectification in Progress';
      obsLog(o, a, 'Status → Rectification in Progress', { fromStatus: 'Action Assigned', toStatus: 'Rectification in Progress' });
    }
    await o.save();
    return freshObs(o, a, res);
  } catch (err) { return next(err); }
}

/* ------------------------------ Team Lead: allocation ------------------------------ */

const ALLOC_POP = [
  { path: 'project', select: 'name code jobNumber branch location clientName services' },
  { path: 'engineers.employee', select: 'firstName middleName lastName empId branch designation' },
];
function shapeAlloc(x) {
  return {
    ...x,
    projectName: projectLabel(x.project),
    projectCode: x.project?.jobNumber || x.project?.code,
    engineers: (x.engineers ?? []).map((e) => ({ employee: e.employee?._id ?? e.employee, name: empName(e.employee), empId: e.employee?.empId, responsibilities: e.responsibilities ?? '' })),
  };
}

// GET /api/qaqc/allocations?status=&branch=&employee=&q=
export async function listAllocations(req, res, next) {
  try {
    const filter = {};
    if (req.query.status) filter.status = String(req.query.status);
    if (req.query.branch) filter.branch = String(req.query.branch);
    if (OID.test(String(req.query.employee ?? ''))) filter['engineers.employee'] = req.query.employee;
    let rows = await QaqcAllocation.find(filter).populate(ALLOC_POP).sort({ createdAt: -1 }).limit(1000).lean();
    const q = String(req.query.q ?? '').trim().toLowerCase();
    if (q) rows = rows.filter((x) => [x.project?.name, x.project?.jobNumber, x.project?.code, x.number, x.location, x.client].some((v) => String(v ?? '').toLowerCase().includes(q)));
    return res.json({ items: rows.map(shapeAlloc) });
  } catch (err) { return next(err); }
}

// GET /api/qaqc/allocations/unallocated?all=1&branch=&service=&q=
export async function unallocated(req, res, next) {
  try {
    const taken = await QaqcAllocation.find({ status: { $ne: 'Cancelled' } }).distinct('project');
    const pool = req.query.all === '1' ? null : await qaqcPoolIds();
    const filter = { status: { $in: OPEN_STATUSES }, _id: { $nin: taken } };
    if (pool) filter._id = { $nin: taken, $in: pool };
    if (req.query.branch) filter.branch = String(req.query.branch);
    const q = String(req.query.q ?? '').trim();
    if (q) filter.$or = [{ name: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }, { code: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }];
    let items = await Project.find(filter).select('name code jobNumber branch location clientName services').sort({ name: 1 }).limit(500).lean();
    const service = String(req.query.service ?? '').trim().toLowerCase();
    if (service) items = items.filter((p) => (p.services ?? []).some((s) => String(s).toLowerCase().includes(service)));
    return res.json({ items: items.map((p) => ({ _id: p._id, name: projectLabel(p), code: p.jobNumber || p.code, branch: p.branch, location: locationOf(p), clientName: p.clientName, services: p.services ?? [] })), poolOnly: !!pool });
  } catch (err) { return next(err); }
}

async function checkEngineers(engineers) {
  const ids = [...new Set(engineers.map((e) => e.employee))];
  const people = await Employee.find({ _id: { $in: ids }, status: { $ne: 'Exited' } }).select('firstName middleName lastName empId department').lean();
  if (people.length !== ids.length || people.some((p) => !QAQC_DEPT.test(p.department ?? ''))) return null;
  const seen = new Set();
  return { people, rows: engineers.filter((e) => (seen.has(e.employee) ? false : seen.add(e.employee))).map((e) => ({ employee: e.employee, responsibilities: e.responsibilities })) };
}

// POST /api/qaqc/allocations
export async function createAllocation(req, res, next) {
  try {
    const parsed = allocationSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, issue(parsed.error));
    const a = await accessOf(req);
    const b = parsed.data;
    const project = await Project.findById(b.project).select('name code jobNumber branch location clientName').lean();
    if (!project) return fail(res, 404, 'Project not found.');
    const dup = await QaqcAllocation.findOne({ project: b.project, status: { $ne: 'Cancelled' } }).select('number').lean();
    if (dup) return fail(res, 409, `${projectLabel(project)} is already allocated to QA/QC (${dup.number}).`);
    const picked = await checkEngineers(b.engineers);
    if (!picked) return fail(res, 400, 'Pick active QA/QC department engineers only.');
    let doc;
    try {
      doc = await QaqcAllocation.create({
        number: await nextNumber('qaqc-allocation', 'QQA'),
        project: b.project, activeProject: b.project,
        branch: clean(b.branch) ?? project.branch, location: clean(b.location) ?? locationOf(project), client: clean(b.client) ?? project.clientName,
        engineers: picked.rows,
        allocationDate: b.allocationDate ? asDate(b.allocationDate) : new Date(),
        targetInspectionDate: b.targetInspectionDate ? asDate(b.targetInspectionDate) : undefined,
        remarks: b.remarks, status: 'Allocated', allocatedBy: a.userId,
        history: [{ by: a.userId, byName: a.name, action: 'Allocated', toStatus: 'Allocated', note: `Engineers: ${picked.people.map(empName).join(', ')}` }],
      });
    } catch (err) {
      if (err?.code === 11000) return fail(res, 409, `${projectLabel(project)} is already allocated to QA/QC.`);
      throw err;
    }
    await tell({
      employees: picked.rows.map((r) => r.employee), project: b.project, except: a.userId, view: 'work-tracking', type: 'qaqc-allocation', mail: true,
      title: allocatedToYou(project), detail: `QA/QC inspection${b.targetInspectionDate ? ` · target ${b.targetInspectionDate}` : ''} · allocated by ${a.name}`,
    });
    const fresh = await QaqcAllocation.findById(doc._id).populate(ALLOC_POP).lean();
    return res.status(201).json({ item: shapeAlloc(fresh) });
  } catch (err) { return next(err); }
}

// PUT /api/qaqc/allocations/:id — reassign engineers, change target date / location / status.
export async function updateAllocation(req, res, next) {
  try {
    const parsed = allocationUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, issue(parsed.error));
    const a = await accessOf(req);
    if (!OID.test(req.params.id)) return fail(res, 404, 'Allocation not found.');
    const doc = await QaqcAllocation.findById(req.params.id);
    if (!doc) return fail(res, 404, 'Allocation not found.');
    if (doc.status === 'Cancelled') return fail(res, 409, 'This allocation was cancelled. Allocate the project again.');
    const b = parsed.data;
    const notes = [];
    let added = [];
    if (b.engineers) {
      const picked = await checkEngineers(b.engineers);
      if (!picked) return fail(res, 400, 'Pick active QA/QC department engineers only.');
      const before = new Set(doc.engineers.map((e) => sid(e.employee)));
      const now = new Set(picked.rows.map((r) => r.employee));
      added = picked.people.filter((p) => !before.has(sid(p)));
      const removed = [...before].filter((e) => !now.has(e));
      const removedNames = removed.length ? (await Employee.find({ _id: { $in: removed } }).select('firstName middleName lastName empId').lean()).map(empName) : [];
      const prev = new Map(doc.engineers.map((e) => [sid(e.employee), e.responsibilities ?? '']));
      const respChanged = picked.rows.some((r) => prev.has(r.employee) && prev.get(r.employee) !== (r.responsibilities ?? ''));
      doc.engineers = picked.rows;
      if (added.length || removed.length || respChanged) {
        doc.history.push({ by: a.userId, byName: a.name, action: added.length || removed.length ? 'Reassigned' : 'Responsibilities updated', note: [added.length ? `Added: ${added.map(empName).join(', ')}` : '', removedNames.length ? `Removed: ${removedNames.join(', ')}` : '', b.note ?? ''].filter(Boolean).join(' · ') });
      }
      notes.push('engineers');
      if (removed.length) await tell({ employees: removed, project: doc.project, except: a.userId, view: 'work-tracking', type: 'qaqc-allocation', title: `You were removed from the QA/QC inspection of a project`, detail: b.note ?? `Reassigned by ${a.name}` });
    }
    for (const k of ['location', 'client']) if (b[k] !== undefined) doc[k] = clean(b[k]);
    if (b.targetInspectionDate !== undefined) {
      const from = dayOf(doc.targetInspectionDate);
      doc.targetInspectionDate = b.targetInspectionDate ? asDate(b.targetInspectionDate) : undefined;
      if (from !== (b.targetInspectionDate ?? '')) doc.history.push({ by: a.userId, byName: a.name, action: 'Target inspection date changed', note: `${from || '—'} → ${b.targetInspectionDate || '—'}` });
    }
    if (b.status && b.status !== doc.status) {
      if (b.status === 'Cancelled' && !b.note) return fail(res, 400, 'Enter the reason for cancelling.');
      doc.history.push({ by: a.userId, byName: a.name, action: `Status → ${b.status}`, fromStatus: doc.status, toStatus: b.status, note: b.note });
      doc.status = b.status;
      if (b.status === 'Cancelled') doc.activeProject = undefined;
    }
    await doc.save();
    if (added.length) {
      const project = await Project.findById(doc.project).select('name code jobNumber').lean();
      await tell({ employees: added.map((p) => p._id), project: doc.project, except: a.userId, view: 'work-tracking', type: 'qaqc-allocation', mail: true, title: allocatedToYou(project), detail: `QA/QC inspection · allocated by ${a.name}` });
    }
    const fresh = await QaqcAllocation.findById(doc._id).populate(ALLOC_POP).lean();
    return res.json({ item: shapeAlloc(fresh) });
  } catch (err) { return next(err); }
}

/* ------------------------------ Team Lead: visit monitor, review ------------------------------ */

async function visitFilterFrom(a, q) {
  const parts = [await visitScope(a)];
  if (OID.test(String(q.project ?? ''))) parts.push({ project: q.project });
  if (OID.test(String(q.employee ?? ''))) parts.push({ employee: q.employee });
  if (q.branch) parts.push({ project: { $in: await Project.find({ branch: String(q.branch) }).distinct('_id') } });
  if (q.from || q.to) parts.push({ date: { ...(q.from ? { $gte: asDate(String(q.from).slice(0, 10)) } : {}), ...(q.to ? { $lt: new Date(asDate(String(q.to).slice(0, 10)).getTime() + DAY_MS) } : {}) } });
  if (q.category) parts.push({ inspectionCategory: String(q.category) });
  if (q.status) parts.push({ inspectionStatus: String(q.status) });
  if (q.approval) parts.push({ approvalStatus: String(q.approval) });
  return { $and: parts };
}

// GET /api/qaqc/visits — Site visit & log work monitoring (filters: project, employee, branch, from, to, category, status).
export async function listVisits(req, res, next) {
  try {
    const a = await accessOf(req);
    const filter = await visitFilterFrom(a, req.query);
    const items = await SiteVisit.find(filter).populate(VISIT_POP).sort({ date: -1, createdAt: -1 }).limit(500).lean();
    return res.json({ items: items.map((v) => shapeVisit(v, a)), total: items.length });
  } catch (err) { return next(err); }
}

// GET /api/qaqc/approvals?status=Submitted
export async function listApprovals(req, res, next) {
  try {
    const a = await accessOf(req);
    const status = QAQC_APPROVAL_STATUSES.includes(String(req.query.status)) ? String(req.query.status) : 'Submitted';
    const items = await SiteVisit.find({ $and: [await visitScope(a), { approvalStatus: status }] }).populate(VISIT_POP).sort({ submittedAt: 1 }).limit(500).lean();
    return res.json({ items: items.map((v) => shapeVisit(v, a)), status });
  } catch (err) { return next(err); }
}

async function loadVisitForReview(req, res, status) {
  if (!OID.test(req.params.id)) { fail(res, 404, 'Site visit not found.'); return null; }
  const a = await accessOf(req);
  const visit = await SiteVisit.findById(req.params.id);
  if (!visit) { fail(res, 404, 'Site visit not found.'); return null; }
  if (visit.approvalStatus !== status) { fail(res, 409, `Only ${status} reports can be reviewed here; this one is ${visit.approvalStatus ?? 'not submitted'}.`); return null; }
  return { visit, a };
}
const sendVisit = async (res, visit, a) => res.json({ item: shapeVisit(await SiteVisit.findById(visit._id).populate(VISIT_POP).lean(), a) });

// POST /api/qaqc/visits/:id/review — approve / return / request information / forward.
export async function reviewVisit(req, res, next) {
  try {
    const parsed = reviewSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, issue(parsed.error));
    const ctx = await loadVisitForReview(req, res, 'Submitted');
    if (!ctx) return undefined;
    const { visit, a } = ctx;
    const { action, remarks } = parsed.data;
    if (['return', 'request-info'].includes(action) && !remarks?.trim()) return fail(res, 400, action === 'return' ? 'Enter the remarks explaining the required corrections.' : 'Enter the additional information required.');
    if (action !== 'forward' && a.empId && sid(visit.employee) === a.empId) return fail(res, 403, 'You cannot review your own report. Forward it for higher-level approval.');
    const project = await Project.findById(visit.project).select('name code jobNumber').lean();
    const from = visit.approvalStatus;
    const now = new Date();
    visit.reviewedAt = now;
    visit.reviewedBy = a.userId;
    visit.reviewRemarks = remarks || undefined;
    if (action === 'approve') {
      visit.approvalStatus = 'Approved'; visit.status = 'Approved'; visit.approvedBy = a.userId; visit.approvedAt = now;
    } else if (action === 'return') {
      visit.approvalStatus = 'Returned';
    } else if (action === 'request-info') {
      visit.approvalStatus = 'Info Requested';
    } else {
      const heads = await qaqcHeadUserIds();
      if (!heads.length) return fail(res, 409, 'No QA/QC Specifications Head login is set up for higher-level approval.');
      visit.approvalStatus = 'Forwarded'; visit.forwardedTo = heads; visit.forwardedAt = now;
    }
    const label = { approve: 'Approved', return: 'Returned for revision', 'request-info': 'Additional information requested', forward: 'Forwarded for higher-level approval' }[action];
    await logVisit(visit, a, label, { fromStatus: from, toStatus: visit.approvalStatus, note: remarks });
    await visit.save();
    if (action === 'forward') {
      await tell({ users: visit.forwardedTo.map(String), project: visit.project, except: a.userId, view: 'qaqc-specs', type: 'qaqc-forwarded', mail: true, title: `Inspection report forwarded for approval: ${projectLabel(project)}`, detail: `${visit.visitId} · forwarded by ${a.name}${remarks ? `: ${remarks}` : ''}` });
    } else {
      const returned = action !== 'approve';
      await tell({
        employees: [visit.employee], project: visit.project, except: a.userId, view: 'work-tracking', type: returned ? 'qaqc-returned' : 'qaqc-approved', mail: returned,
        title: action === 'approve' ? `Inspection report approved: ${projectLabel(project)}` : `Inspection report ${action === 'return' ? 'returned for revision' : 'needs more information'}: ${projectLabel(project)}`,
        detail: `${visit.visitId}${remarks ? ` · ${remarks}` : ''}`,
      });
    }
    return sendVisit(res, visit, a);
  } catch (err) { return next(err); }
}

// GET /api/qaqc/forwarded — reports forwarded for higher-level approval (QA/QC Specifications Head).
export async function listForwarded(req, res, next) {
  try {
    const a = await accessOf(req);
    const status = req.query.status === 'Approved' ? 'Approved' : 'Forwarded';
    const filter = status === 'Approved' ? { approvalStatus: 'Approved', forwardedAt: { $ne: null } } : { approvalStatus: 'Forwarded' };
    const items = await SiteVisit.find(filter).populate(VISIT_POP).sort({ forwardedAt: 1 }).limit(300).lean();
    return res.json({ items: items.map((v) => shapeVisit(v, a)) });
  } catch (err) { return next(err); }
}

// POST /api/qaqc/visits/:id/head-review — final approval (or return) of a forwarded report.
export async function headReviewVisit(req, res, next) {
  try {
    const parsed = headReviewSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, issue(parsed.error));
    const ctx = await loadVisitForReview(req, res, 'Forwarded');
    if (!ctx) return undefined;
    const { visit, a } = ctx;
    const { action, remarks } = parsed.data;
    if (action === 'return' && !remarks?.trim()) return fail(res, 400, 'Enter the remarks explaining the required corrections.');
    const now = new Date();
    visit.reviewedAt = now; visit.reviewedBy = a.userId; visit.reviewRemarks = remarks || undefined;
    if (action === 'approve') { visit.approvalStatus = 'Approved'; visit.status = 'Approved'; visit.approvedBy = a.userId; visit.approvedAt = now; } else visit.approvalStatus = 'Returned';
    await logVisit(visit, a, action === 'approve' ? 'Final approval' : 'Returned for revision (higher level)', { fromStatus: 'Forwarded', toStatus: visit.approvalStatus, note: remarks });
    await visit.save();
    const project = await Project.findById(visit.project).select('name code jobNumber').lean();
    await tell({
      employees: [visit.employee], users: await qaqcLeadUserIds(), project: visit.project, except: a.userId, view: 'work-tracking', type: action === 'approve' ? 'qaqc-approved' : 'qaqc-returned', mail: action !== 'approve',
      title: action === 'approve' ? `Inspection report finally approved: ${projectLabel(project)}` : `Inspection report returned for revision: ${projectLabel(project)}`, detail: `${visit.visitId}${remarks ? ` · ${remarks}` : ''}`,
    });
    return sendVisit(res, visit, a);
  } catch (err) { return next(err); }
}

/* ------------------------------ Team Lead: observation / NCR management ------------------------------ */

// GET /api/qaqc/observations?status=&project=&ncr=1&assignee=&q=
export async function listObservations(req, res, next) {
  try {
    const a = await accessOf(req);
    const parts = [await obsScope(a)];
    if (req.query.status === 'open') parts.push({ status: { $ne: 'Closed' } });
    else if (req.query.status) parts.push({ status: String(req.query.status) });
    if (OID.test(String(req.query.project ?? ''))) parts.push({ project: req.query.project });
    if (OID.test(String(req.query.assignee ?? ''))) parts.push({ assignee: req.query.assignee });
    if (req.query.ncr === '1') parts.push({ isNcr: true });
    let items = await Discrepancy.find({ $and: parts }).populate(OBS_POP).sort({ createdAt: -1 }).limit(500).lean();
    const q = String(req.query.q ?? '').trim().toLowerCase();
    if (q) items = items.filter((o) => [o.discId, o.issue, o.project?.name].some((v) => String(v ?? '').toLowerCase().includes(q)));
    return res.json({ items: items.map((o) => shapeObs(o, a)) });
  } catch (err) { return next(err); }
}

// POST /api/qaqc/observations/:id/action — Team Lead: review, approve NCR, assign, schedule re-inspection, close, return.
export async function observationAction(req, res, next) {
  try {
    const parsed = observationActionSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, issue(parsed.error));
    const a = await accessOf(req);
    const o = await loadObservation(req, res, a);
    if (!o) return undefined;
    const b = parsed.data;
    if (o.status === 'Closed') return fail(res, 409, 'This observation is already closed.');
    const project = await Project.findById(o.project).select('name code jobNumber').lean();
    const from = o.status;
    const move = (to, action, note) => { o.status = to; obsLog(o, a, action, { fromStatus: from, toStatus: to, note }); };
    let toNotify = null;
    if (b.action === 'review') {
      if (!['Open', 'In Progress'].includes(o.status)) return fail(res, 409, `This observation is already ${o.status}.`);
      move('Under Review', 'Reviewed - under review', b.remarks);
    } else if (b.action === 'approve-ncr') {
      o.isNcr = true; o.ncrApprovedBy = a.userId; o.ncrApprovedAt = new Date();
      obsLog(o, a, 'NCR verified and approved', { note: b.remarks });
      if (o.status === 'Open') move('Under Review', 'Status → Under Review');
    } else if (b.action === 'assign') {
      if (!b.assignee && !b.assigneeTeam) return fail(res, 400, 'Select the responsible person or team.');
      if (!b.correctiveAction?.trim()) return fail(res, 400, 'Enter the corrective action.');
      if (!b.targetDate) return fail(res, 400, 'Enter the target rectification date.');
      if (o.isNcr && !o.ncrApprovedBy) return fail(res, 409, 'Verify and approve the NCR before assigning a corrective action.');
      if (b.assignee && !(await Employee.exists({ _id: b.assignee, status: { $ne: 'Exited' } }))) return fail(res, 400, 'Select an active employee.');
      o.assignee = b.assignee || undefined; o.assigneeTeam = b.assigneeTeam || undefined;
      o.correctiveAction = b.correctiveAction; o.targetDate = asDate(b.targetDate);
      move('Action Assigned', 'Corrective action assigned', `${b.correctiveAction.slice(0, 300)} · target ${b.targetDate}`);
      toNotify = { type: 'qaqc-action-assigned', mail: true, title: `Corrective action assigned: ${o.discId} (${projectLabel(project)})`, detail: `${b.correctiveAction.slice(0, 200)} · target ${b.targetDate}`, employees: [o.assignee, o.raisedByEmployee].filter(Boolean), view: 'work-tracking' };
    } else if (b.action === 'reinspect') {
      if (!b.reinspectionDate) return fail(res, 400, 'Enter the re-inspection date.');
      o.reinspectionDate = asDate(b.reinspectionDate);
      obsLog(o, a, 'Re-inspection scheduled', { note: `${b.reinspectionDate}${b.remarks ? ` · ${b.remarks}` : ''}` });
      toNotify = { type: 'qaqc-reinspection', mail: false, title: `Re-inspection scheduled for ${b.reinspectionDate}: ${o.discId} (${projectLabel(project)})`, detail: String(o.issue).slice(0, 200), employees: [o.assignee, o.raisedByEmployee].filter(Boolean), view: 'work-tracking' };
    } else if (b.action === 'close') {
      if (o.status !== 'Awaiting Re-inspection' && !b.remarks?.trim()) return fail(res, 400, 'Enter the remarks for closing this observation without a re-inspection.');
      o.closedAt = new Date(); o.closedBy = a.userId;
      move('Closed', 'Closure approved', b.remarks);
      toNotify = { type: 'qaqc-closed', mail: false, title: `Observation closure approved: ${o.discId} (${projectLabel(project)})`, detail: b.remarks ?? String(o.issue).slice(0, 200), employees: [o.assignee, o.raisedByEmployee].filter(Boolean), view: 'work-tracking' };
    } else {
      if (!b.remarks?.trim()) return fail(res, 400, 'Enter the remarks explaining the further action required.');
      if (o.status !== 'Awaiting Re-inspection') return fail(res, 409, 'Only rectifications awaiting re-inspection can be returned.');
      move('Rectification in Progress', 'Returned for further action', b.remarks);
      toNotify = { type: 'qaqc-action-assigned', mail: true, title: `Rectification returned for further action: ${o.discId} (${projectLabel(project)})`, detail: b.remarks, employees: [o.assignee, o.raisedByEmployee].filter(Boolean), view: 'work-tracking' };
    }
    await o.save();
    if (toNotify) await tell({ ...toNotify, project: o.project, except: a.userId });
    return freshObs(o, a, res);
  } catch (err) { return next(err); }
}

/* ------------------------------ follow-ups ------------------------------ */

export const FOLLOW_UP_TYPES = ['Site follow-up', 'Upcoming site visit', 'Pending inspection report', 'Pending approval', 'Open observation', 'Pending corrective action', 'Re-inspection'];

// Follow-up entries are generated from the dates engineers and Team Leads enter:
// follow-up dates on visits, target inspection dates, report / approval due dates,
// rectification target dates and re-inspection dates.
async function collectFollowUps(a, { mine = false } = {}) {
  const today = istDayKey();
  const self = a.empId;
  const visitFilter = mine ? (self ? { employee: self } : NOTHING) : await visitScope(a);
  const obsFilter = mine ? await obsScope({ ...a, lead: false }) : await obsScope(a);
  const allocFilter = mine ? (self ? { 'engineers.employee': self, status: { $ne: 'Cancelled' } } : NOTHING) : { status: { $ne: 'Cancelled' } };
  const recent = new Date(Date.now() - 90 * DAY_MS);
  const [visits, observations, allocations] = await Promise.all([
    SiteVisit.find({ ...visitFilter, approvalStatus: { $ne: null } }).populate('project', 'name code jobNumber branch').populate('employee', 'firstName middleName lastName empId').lean(),
    Discrepancy.find(obsFilter).populate('project', 'name code jobNumber branch').populate('assignee', 'firstName middleName lastName empId').populate('raisedByEmployee', 'firstName middleName lastName empId').lean(),
    QaqcAllocation.find(allocFilter).populate('project', 'name code jobNumber branch').populate('engineers.employee', 'firstName middleName lastName empId').lean(),
  ]);
  const items = [];
  const push = (it) => items.push({ ...it, dueDate: it.dueDate || '', bucket: dueBucket({ dueDate: it.dueDate, done: it.done }, today) });
  for (const v of visits) {
    const base = { kind: 'visit', id: String(v._id), projectId: sid(v.project), projectName: projectLabel(v.project), branch: v.project?.branch, employeeIds: [sid(v.employee)], employeeName: empName(v.employee), ref: v.visitId };
    const st = v.approvalStatus;
    if (v.nextFollowUpDate) push({ ...base, key: `visit:${v._id}:follow`, type: 'Site follow-up', title: `${v.activityType || v.visitType}${v.siteArea ? ` · ${v.siteArea}` : ''}`, dueDate: dayOf(v.nextFollowUpDate), done: !!v.followUpDone, status: v.followUpDone ? 'Done' : 'Open' });
    if (EDITABLE.includes(st)) push({ ...base, key: `visit:${v._id}:report`, type: 'Pending inspection report', title: `${v.activityType || v.visitType} on ${dayOf(v.date)}${st === 'Draft' ? '' : ` (${st})`}`, dueDate: addDays(st === 'Draft' ? dayOf(v.date) : dayOf(v.reviewedAt || v.date), REPORT_DUE_DAYS), done: false, status: st });
    else if (st === 'Submitted' || st === 'Forwarded') push({ ...base, key: `visit:${v._id}:approval`, type: 'Pending approval', title: `${v.activityType || v.visitType} report${st === 'Forwarded' ? ' (with the Head)' : ''}`, dueDate: addDays(dayOf(st === 'Forwarded' ? v.forwardedAt : v.submittedAt), APPROVAL_DUE_DAYS), done: false, status: st });
    else if (st === 'Approved' && v.approvedAt && v.approvedAt > recent) push({ ...base, key: `visit:${v._id}:approval`, type: 'Pending approval', title: `${v.activityType || v.visitType} report`, dueDate: dayOf(v.approvedAt), done: true, status: 'Approved' });
  }
  for (const o of observations) {
    const responsible = [o.assignee, o.raisedByEmployee].filter(Boolean);
    const base = { kind: 'observation', id: String(o._id), projectId: sid(o.project), projectName: projectLabel(o.project), branch: o.project?.branch, employeeIds: responsible.map(sid), employeeName: empName(o.assignee) || empName(o.raisedByEmployee), ref: o.discId, title: String(o.issue).slice(0, 120), status: o.status };
    if (o.status === 'Closed') { if (o.closedAt && o.closedAt > recent) push({ ...base, key: `obs:${o._id}`, type: 'Open observation', dueDate: dayOf(o.closedAt), done: true }); continue; }
    if (o.reinspectionDate || o.status === 'Awaiting Re-inspection') push({ ...base, key: `obs:${o._id}`, type: 'Re-inspection', dueDate: dayOf(o.reinspectionDate), done: false });
    else if (OBS_RECTIFYING.includes(o.status)) push({ ...base, key: `obs:${o._id}`, type: 'Pending corrective action', dueDate: dayOf(o.targetDate), done: false });
    else push({ ...base, key: `obs:${o._id}`, type: 'Open observation', dueDate: dayOf(o.targetDate), done: false });
  }
  for (const x of allocations) {
    if (!x.targetInspectionDate) continue;
    push({ kind: 'allocation', id: String(x._id), key: `alloc:${x._id}`, projectId: sid(x.project), projectName: projectLabel(x.project), branch: x.project?.branch, employeeIds: (x.engineers ?? []).map((e) => sid(e.employee)), employeeName: (x.engineers ?? []).map((e) => empName(e.employee)).join(', '), ref: x.number, type: 'Upcoming site visit', title: 'Target inspection date', dueDate: dayOf(x.targetInspectionDate), done: x.status === 'Completed', status: x.status });
  }
  return items;
}

function filterFollowUps(items, q) {
  return items.filter((i) => (!q.type || i.type === q.type) && (!OID.test(String(q.employee ?? '')) || i.employeeIds.includes(String(q.employee)))
    && (!OID.test(String(q.project ?? '')) || i.projectId === String(q.project)) && (!q.branch || i.branch === q.branch));
}
const byDue = (a, b) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1;

function followUpPayload(items, view) {
  const counts = bucketCounts(items, (i) => ({ dueDate: i.dueDate, done: i.done }));
  const shown = DUE_BUCKETS.includes(view) ? items.filter((i) => i.bucket === view) : items;
  return { counts, view: view || null, items: shown.sort(byDue).slice(0, 1000) };
}

// GET /api/qaqc/follow-ups?view=Upcoming|Due Today|Overdue|Completed&type=&employee=&project=&branch=
export async function listFollowUps(req, res, next) {
  try {
    const a = await accessOf(req);
    return res.json(followUpPayload(filterFollowUps(await collectFollowUps(a), req.query), String(req.query.view ?? '')));
  } catch (err) { return next(err); }
}

// GET /api/qaqc/my/follow-ups
export async function myFollowUps(req, res, next) {
  try {
    const a = await accessOf(req);
    return res.json(followUpPayload(filterFollowUps(await collectFollowUps(a, { mine: true }), req.query), String(req.query.view ?? '')));
  } catch (err) { return next(err); }
}

/* ------------------------------ dashboard ------------------------------ */

const CARDS = [
  ['allotted', 'Total Projects Allotted', 'projects'],
  ['active', 'Active Projects', 'projects'],
  ['inspection', 'Projects Under Inspection', 'projects'],
  ['visits-completed', 'Site Visits Completed', 'visits'],
  ['pending-reports', 'Pending Inspection Reports', 'visits'],
  ['pending-approvals', 'Pending Approvals', 'visits'],
  ['open-observations', 'Open Quality Observations', 'observations'],
  ['pending-rectifications', 'Pending Rectifications', 'observations'],
  ['overdue-followups', 'Overdue Follow-ups', 'follow-ups'],
  ['approved', 'Completed / Approved Inspections', 'visits'],
];

async function cardData(a, key) {
  const live = { status: { $ne: 'Cancelled' } };
  const visitBase = await visitScope(a);
  const obsBase = await obsScope(a);
  switch (key) {
    case 'allotted': return { kind: 'projects', filter: live };
    case 'active': return { kind: 'projects', filter: { status: { $in: ['Allocated', 'Under Inspection', 'On Hold'] } } };
    case 'inspection': return { kind: 'projects', filter: { status: 'Under Inspection' } };
    case 'visits-completed': return { kind: 'visits', filter: { $and: [visitBase, { inspectionStatus: 'Completed', approvalStatus: { $ne: 'Draft' } }] } };
    case 'pending-reports': return { kind: 'visits', filter: { $and: [visitBase, { approvalStatus: { $in: EDITABLE } }] } };
    case 'pending-approvals': return { kind: 'visits', filter: { $and: [visitBase, { approvalStatus: 'Submitted' }] } };
    case 'open-observations': return { kind: 'observations', filter: { $and: [obsBase, { status: { $ne: 'Closed' } }] } };
    case 'pending-rectifications': return { kind: 'observations', filter: { $and: [obsBase, { status: { $in: ['Action Assigned', 'Rectification in Progress', 'Awaiting Re-inspection', 'In Progress'] } }] } };
    case 'overdue-followups': return { kind: 'follow-ups' };
    case 'approved': return { kind: 'visits', filter: { $and: [visitBase, { approvalStatus: 'Approved' }] } };
    default: return null;
  }
}

// GET /api/qaqc/dashboard — the ten summary cards.
export async function dashboard(req, res, next) {
  try {
    const a = await accessOf(req);
    const [followUps, ...counts] = await Promise.all([
      collectFollowUps(a),
      ...CARDS.filter(([k]) => k !== 'overdue-followups').map(async ([key]) => {
        const c = await cardData(a, key);
        const Model = c.kind === 'projects' ? QaqcAllocation : c.kind === 'visits' ? SiteVisit : Discrepancy;
        return [key, await Model.countDocuments(c.filter)];
      }),
    ]);
    const value = Object.fromEntries(counts);
    value['overdue-followups'] = followUps.filter((i) => i.bucket === 'Overdue').length;
    const pool = await qaqcPoolIds();
    const taken = await QaqcAllocation.find({ status: { $ne: 'Cancelled' } }).distinct('project');
    return res.json({
      cards: CARDS.map(([key, label, kind]) => ({ key, label, kind, value: value[key] ?? 0 })),
      unallocated: pool.filter((p) => !taken.some((t) => sid(t) === p)).length,
      followUpCounts: bucketCounts(followUps, (i) => ({ dueDate: i.dueDate, done: i.done })),
    });
  } catch (err) { return next(err); }
}

// GET /api/qaqc/dashboard/:card — the list behind a card.
export async function cardList(req, res, next) {
  try {
    const a = await accessOf(req);
    const c = await cardData(a, req.params.card);
    if (!c) return fail(res, 404, 'Unknown card.');
    if (c.kind === 'projects') {
      const rows = await QaqcAllocation.find(c.filter).populate(ALLOC_POP).sort({ createdAt: -1 }).limit(500).lean();
      return res.json({ kind: c.kind, items: rows.map(shapeAlloc) });
    }
    if (c.kind === 'visits') {
      const rows = await SiteVisit.find(c.filter).populate(VISIT_POP).sort({ date: -1 }).limit(500).lean();
      return res.json({ kind: c.kind, items: rows.map((v) => shapeVisit(v, a)) });
    }
    if (c.kind === 'observations') {
      const rows = await Discrepancy.find(c.filter).populate(OBS_POP).sort({ createdAt: -1 }).limit(500).lean();
      return res.json({ kind: c.kind, items: rows.map((o) => shapeObs(o, a)) });
    }
    const items = (await collectFollowUps(a)).filter((i) => i.bucket === 'Overdue').sort(byDue);
    return res.json({ kind: c.kind, items });
  } catch (err) { return next(err); }
}

/* ------------------------------ performance ------------------------------ */

async function performanceData(a, q) {
  const visitFilter = await visitFilterFrom(a, { from: q.from, to: q.to, branch: q.branch, project: q.project, employee: q.employee });
  const [people, allocs, visits, obs, followUps] = await Promise.all([
    Employee.find({ department: QAQC_DEPT }).select('firstName middleName lastName empId branch status').lean(),
    QaqcAllocation.find({ status: { $ne: 'Cancelled' } }).populate('project', 'name code jobNumber branch').lean(),
    SiteVisit.find(visitFilter).populate('project', 'name code jobNumber branch').lean(),
    Discrepancy.find(await obsScope(a)).populate('project', 'name code jobNumber branch').lean(),
    collectFollowUps(a),
  ]);
  const inRange = (d) => { const k = dayOf(d); return k && (!q.from || k >= String(q.from).slice(0, 10)) && (!q.to || k <= String(q.to).slice(0, 10)); };
  const returns = (v) => (v.history ?? []).filter((h) => /^Returned/.test(h.action)).length;
  const hours = (list) => Math.round(list.reduce((n, v) => n + (v.hoursSpent ?? 0), 0) * 100) / 100;
  const employees = people.filter((p) => p.status !== 'Exited' || visits.some((v) => sid(v.employee) === sid(p)))
    .filter((p) => !OID.test(String(q.employee ?? '')) || sid(p) === String(q.employee))
    .map((p) => {
      const id = sid(p);
      const mine = visits.filter((v) => sid(v.employee) === id);
      const myObs = obs.filter((o) => sid(o.assignee) === id || sid(o.raisedByEmployee) === id);
      return {
        employee: p._id, name: empName(p), empId: p.empId, branch: p.branch,
        projectsAssigned: allocs.filter((x) => (x.engineers ?? []).some((e) => sid(e.employee) === id)).length,
        siteVisitsCompleted: mine.filter((v) => v.inspectionStatus === 'Completed' && v.approvalStatus !== 'Draft').length,
        reportsSubmitted: mine.filter((v) => v.submittedAt).length,
        reportsApproved: mine.filter((v) => v.approvalStatus === 'Approved').length,
        reportsReturned: mine.reduce((n, v) => n + returns(v), 0),
        openObservations: myObs.filter((o) => o.status !== 'Closed').length,
        rectificationsCompleted: myObs.filter((o) => o.status === 'Closed' && (!q.from && !q.to || inRange(o.closedAt))).length,
        pendingFollowUps: followUps.filter((f) => f.employeeIds.includes(id) && !f.done).length,
        manHours: hours(mine),
      };
    });
  const projectIds = new Set([...visits.map((v) => sid(v.project)), ...allocs.map((x) => sid(x.project))]);
  const projects = [...projectIds].map((id) => {
    const pv = visits.filter((v) => sid(v.project) === id);
    const po = obs.filter((o) => sid(o.project) === id);
    const alloc = allocs.find((x) => sid(x.project) === id);
    const proj = alloc?.project ?? pv[0]?.project ?? po[0]?.project;
    return {
      project: id, name: projectLabel(proj), code: proj?.jobNumber || proj?.code, branch: proj?.branch,
      engineers: alloc?.engineers?.length ?? 0,
      siteVisits: pv.length, siteVisitsCompleted: pv.filter((v) => v.inspectionStatus === 'Completed' && v.approvalStatus !== 'Draft').length,
      reportsApproved: pv.filter((v) => v.approvalStatus === 'Approved').length,
      reportsReturned: pv.reduce((n, v) => n + returns(v), 0),
      openObservations: po.filter((o) => o.status !== 'Closed').length, closedObservations: po.filter((o) => o.status === 'Closed').length,
      pendingFollowUps: followUps.filter((f) => f.projectId === id && !f.done).length,
      manHours: hours(pv),
    };
  }).filter((p) => !OID.test(String(q.project ?? '')) || p.project === String(q.project)).sort((x, y) => x.name.localeCompare(y.name));
  return { employees, projects, visits, obs, allocs, followUps };
}

// GET /api/qaqc/performance?from=&to=&branch=&project=&employee=
export async function performance(req, res, next) {
  try {
    const { employees, projects } = await performanceData(await accessOf(req), req.query);
    return res.json({ employees, projects });
  } catch (err) { return next(err); }
}

/* ------------------------------ reports ------------------------------ */

const col = (key, label) => ({ key, label });
const fmtDay = (d) => dayOf(d) || '';
async function buildReport(type, a, q) {
  const perf = await performanceData(a, q);
  const { visits, obs, allocs, followUps } = perf;
  const range = (d) => { const k = dayOf(d); return !q.from && !q.to ? true : !!k && (!q.from || k >= String(q.from).slice(0, 10)) && (!q.to || k <= String(q.to).slice(0, 10)); };
  const branchOk = (p) => !q.branch || p?.branch === q.branch;
  const obsRows = obs.filter((o) => branchOk(o.project) && (!OID.test(String(q.project ?? '')) || sid(o.project) === String(q.project)) && range(o.raised));
  switch (type) {
    case 'project-status': {
      const stats = new Map(perf.projects.map((p) => [p.project, p]));
      return {
        title: 'Project-wise QA/QC status',
        columns: [col('project', 'Project'), col('code', 'Code'), col('branch', 'Branch'), col('location', 'Location'), col('client', 'Client'), col('engineers', 'QA/QC Engineers'), col('allocationDate', 'Allocation date'), col('target', 'Target inspection'), col('status', 'Status'), col('visits', 'Site visits'), col('approved', 'Reports approved'), col('open', 'Open observations'), col('followUps', 'Pending follow-ups')],
        rows: allocs.filter((x) => branchOk(x.project) && (!OID.test(String(q.project ?? '')) || sid(x.project) === String(q.project))).map((x) => {
          const s = stats.get(sid(x.project)) ?? {};
          return { project: projectLabel(x.project), code: x.project?.jobNumber || x.project?.code, branch: x.branch || x.project?.branch, location: x.location, client: x.client, engineers: (x.engineers ?? []).length, allocationDate: fmtDay(x.allocationDate), target: fmtDay(x.targetInspectionDate), status: x.status, visits: s.siteVisits ?? 0, approved: s.reportsApproved ?? 0, open: s.openObservations ?? 0, followUps: s.pendingFollowUps ?? 0 };
        }),
      };
    }
    case 'employee-visits': {
      const names = new Map((await Employee.find({ _id: { $in: visits.map((v) => v.employee).filter(Boolean) } }).select('firstName middleName lastName empId').lean()).map((e) => [sid(e), empName(e)]));
      return {
        title: 'Employee-wise site visits',
        columns: [col('employee', 'Employee'), col('date', 'Visit date'), col('visitId', 'Visit'), col('project', 'Project'), col('branch', 'Branch'), col('activity', 'Activity type'), col('area', 'Site location / area'), col('category', 'Inspection category'), col('hours', 'Hours'), col('status', 'Inspection status'), col('approval', 'Approval status'), col('nextFollowUp', 'Next follow-up')],
        rows: visits.sort((x, y) => (x.date < y.date ? 1 : -1)).map((v) => ({ employee: names.get(sid(v.employee)) || '', date: fmtDay(v.date), visitId: v.visitId, project: projectLabel(v.project), branch: v.project?.branch, activity: v.activityType || v.visitType, area: v.siteArea, category: v.inspectionCategory, hours: v.hoursSpent ?? '', status: v.inspectionStatus, approval: v.approvalStatus, nextFollowUp: fmtDay(v.nextFollowUpDate) })).sort((x, y) => x.employee.localeCompare(y.employee)),
      };
    }
    case 'inspection-approval': {
      const users = new Map((await User.find({ _id: { $in: visits.flatMap((v) => [v.reviewedBy, v.approvedBy]).filter(Boolean) } }).select('name').lean()).map((u) => [sid(u), u.name]));
      return {
        title: 'Inspection reports and approval status',
        columns: [col('visitId', 'Visit'), col('project', 'Project'), col('date', 'Visit date'), col('submitted', 'Submitted'), col('reviewed', 'Reviewed'), col('approvedBy', 'Approved by'), col('status', 'Approval status'), col('remarks', 'Review remarks'), col('revision', 'Revision')],
        rows: visits.filter((v) => v.approvalStatus).sort((x, y) => (x.date < y.date ? 1 : -1)).map((v) => ({ visitId: v.visitId, project: projectLabel(v.project), date: fmtDay(v.date), submitted: fmtDay(v.submittedAt), reviewed: fmtDay(v.reviewedAt), approvedBy: users.get(sid(v.approvedBy)) || '', status: v.approvalStatus, remarks: v.reviewRemarks, revision: v.revision ?? 0 })),
      };
    }
    case 'observations': {
      return {
        title: 'Open and closed observations',
        columns: [col('discId', 'Ref'), col('project', 'Project'), col('issue', 'Observation'), col('severity', 'Severity'), col('ncr', 'NCR'), col('raised', 'Raised'), col('status', 'Status'), col('closed', 'Closed on'), col('assignee', 'Responsible')],
        rows: obsRows.map((o) => ({ discId: o.discId, project: projectLabel(o.project), issue: o.issue, severity: o.severity, ncr: o.isNcr ? 'Yes' : 'No', raised: fmtDay(o.raised), status: o.status, closed: fmtDay(o.closedAt), assignee: o.assigneeTeam || '' })),
      };
    }
    case 'ncr-tracking': {
      const names = new Map((await Employee.find({ _id: { $in: obsRows.map((o) => o.assignee).filter(Boolean) } }).select('firstName middleName lastName empId').lean()).map((e) => [sid(e), empName(e)]));
      return {
        title: 'NCR and corrective action tracking',
        columns: [col('discId', 'NCR / Ref'), col('project', 'Project'), col('issue', 'Non-conformance'), col('severity', 'Severity'), col('ncrApproved', 'NCR approved'), col('action', 'Corrective action'), col('assignee', 'Assigned to'), col('target', 'Target date'), col('reinspection', 'Re-inspection'), col('evidence', 'Evidence files'), col('status', 'Status'), col('closed', 'Closed on')],
        rows: obsRows.filter((o) => o.isNcr || o.correctiveAction).map((o) => ({ discId: o.discId, project: projectLabel(o.project), issue: o.issue, severity: o.severity, ncrApproved: o.ncrApprovedAt ? fmtDay(o.ncrApprovedAt) : 'Pending', action: o.correctiveAction, assignee: [names.get(sid(o.assignee)), o.assigneeTeam].filter(Boolean).join(' / '), target: fmtDay(o.targetDate), reinspection: fmtDay(o.reinspectionDate), evidence: (o.evidence ?? []).length, status: o.status, closed: fmtDay(o.closedAt) })),
      };
    }
    case 'follow-ups': {
      const rows = filterFollowUps(followUps, q).filter((f) => ['Overdue', 'Due Today', 'Upcoming'].includes(f.bucket));
      return {
        title: 'Pending and overdue follow-ups',
        columns: [col('bucket', 'View'), col('type', 'Type'), col('ref', 'Ref'), col('project', 'Project'), col('title', 'Item'), col('employee', 'Responsible'), col('due', 'Due date'), col('status', 'Status')],
        rows: rows.sort(byDue).map((f) => ({ bucket: f.bucket, type: f.type, ref: f.ref, project: f.projectName, title: f.title, employee: f.employeeName, due: f.dueDate, status: f.status })),
      };
    }
    case 'man-hours': {
      return {
        title: 'Employee-wise man-hours',
        columns: [col('name', 'Employee'), col('empId', 'Emp ID'), col('branch', 'Branch'), col('siteVisits', 'Site visits'), col('manHours', 'Man-hours logged')],
        rows: perf.employees.map((e) => ({ name: e.name, empId: e.empId, branch: e.branch, siteVisits: visits.filter((v) => sid(v.employee) === sid(e.employee)).length, manHours: e.manHours })).filter((r) => r.siteVisits || r.manHours),
      };
    }
    default: {
      const map = new Map();
      const row = (month, branch) => {
        const key = `${month}|${branch}`;
        if (!map.has(key)) map.set(key, { month, branch, visits: 0, hours: 0, submitted: 0, approved: 0, returned: 0, raised: 0, closed: 0 });
        return map.get(key);
      };
      for (const v of visits) {
        const r = row(dayOf(v.date).slice(0, 7), v.project?.branch || '—');
        r.visits += 1; r.hours += v.hoursSpent ?? 0;
        if (v.submittedAt) r.submitted += 1;
        if (v.approvalStatus === 'Approved') r.approved += 1;
        r.returned += (v.history ?? []).filter((h) => /^Returned/.test(h.action)).length;
      }
      for (const o of obsRows) row(dayOf(o.raised).slice(0, 7), o.project?.branch || '—').raised += 1;
      for (const o of obsRows.filter((x) => x.closedAt)) row(dayOf(o.closedAt).slice(0, 7), o.project?.branch || '—').closed += 1;
      return {
        title: 'Monthly and branch-wise QA/QC performance',
        columns: [col('month', 'Month'), col('branch', 'Branch'), col('visits', 'Site visits'), col('hours', 'Man-hours'), col('submitted', 'Reports submitted'), col('approved', 'Reports approved'), col('returned', 'Returned for revision'), col('raised', 'Observations raised'), col('closed', 'Observations closed')],
        rows: [...map.values()].map((r) => ({ ...r, hours: Math.round(r.hours * 100) / 100 })).sort((x, y) => (x.month === y.month ? x.branch.localeCompare(y.branch) : x.month < y.month ? 1 : -1)),
      };
    }
  }
}

// GET /api/qaqc/reports/:type?format=json|xlsx|pdf&from=&to=&branch=&project=&employee=
export async function report(req, res, next) {
  try {
    const type = req.params.type;
    if (!REPORT_TYPES.some((r) => r.key === type)) return fail(res, 404, 'Unknown report.');
    const a = await accessOf(req);
    const data = await buildReport(type, a, req.query);
    const format = String(req.query.format ?? 'json');
    const filename = `qaqc-${type}-${istDayKey()}`;
    const subtitle = [req.query.from && `From ${req.query.from}`, req.query.to && `To ${req.query.to}`, req.query.branch && `Branch ${req.query.branch}`].filter(Boolean).join(' · ');
    if (format === 'pdf') return sendTablePdf(res, { title: `QA/QC - ${data.title}`, subtitle, filename: `${filename}.pdf`, columns: data.columns, rows: data.rows });
    if (format === 'xlsx') {
      const aoa = [data.columns.map((c) => c.label), ...data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ''))];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), data.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
      res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
      return res.send(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
    }
    return res.json(data);
  } catch (err) { return next(err); }
}

/* ------------------------------ file download ------------------------------ */

// GET /api/qaqc/files/<stored name> — visit photographs / reports and rectification evidence.
export async function downloadFile(req, res, next) {
  try {
    const stored = (req.params.splat ?? []).join('/');
    if (!stored.startsWith('qaqc/')) return fail(res, 404, 'File not found.');
    const a = await accessOf(req);
    const [visits, observations] = await Promise.all([
      SiteVisit.find({ $or: [{ photos: stored }, { 'reports.file': stored }] }).select('project employee approvalStatus').lean(),
      Discrepancy.find({ 'evidence.file': stored }).select('project assignee raisedByEmployee').lean(),
    ]);
    let permitted = false;
    for (const v of visits) {
      if (a.lead || (a.head && ['Forwarded', 'Approved'].includes(v.approvalStatus)) || (a.empId && sid(v.employee) === a.empId) || await canReadProject(req.user, v.project)) permitted = true;
    }
    for (const o of observations) {
      if (a.lead || a.head || (a.empId && [sid(o.assignee), sid(o.raisedByEmployee)].includes(a.empId))) permitted = true;
    }
    if (!permitted) return fail(res, 404, 'File not found.');
    return sendDownload(res, stored, next);
  } catch (err) { return next(err); }
}
