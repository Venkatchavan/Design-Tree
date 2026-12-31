import mongoose from 'mongoose';
import {
  DtPeerReview, DT_PR_STAGES, DT_PR_CHECKLIST, DT_PR_DELIVERABLES, DT_PR_ITEM_STATUS,
  DT_PR_APPROVAL_STATUS, DT_PR_RESPONSE_TARGET_DAYS, DT_PR_SEVERITY, DT_PR_CATEGORIES, DT_PR_ELEMENTS, DT_PR_RISK,
} from '../models/DtPeerReview.js';
import { DT_PR_ALLOTTER_EMAILS, DT_PR_VIEWER_EMAILS, DT_PR_REVIEWER_EMP_IDS } from '../config/dtPeerReviewAccess.js';
import { isFoundingDirector } from '../config/leadership.js';
import { isSuperRole } from '../config/roles.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { Employee } from '../models/Employee.js';
import { Team } from '../models/Team.js';
import { expandServices } from '../config/services.js';

const id = (v) => String(v?._id ?? v ?? '');
const DAY = 86400000;
const fail = (status, message) => Object.assign(new Error(message), { status });
const fullName = (e) => (e ? [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ') : '');
const isClosedItem = (s) => s === 'Verified' || s === 'N.A.';
const isDone = (s) => s === 'Approved' || s === 'N.A.';
const POP = [
  { path: 'reviewTeam', select: 'firstName middleName lastName empId designation' },
  { path: 'project', select: 'name code jobNumber services status branch' },
];

// Peer Review applies to Structural services; a project qualifies when its
// saved services include Structural (incl. SMEP/SMEPF) or Peer Review.
const eligible = (p) => expandServices(p.services ?? []).some((s) => s === 'Structural' || s === 'Peer Review');
// 01 Dec 2026: Peer Review jobs set up only as a Peer Review / Structural team (no services
// saved on the project, e.g. PRJ-00535, PRJ-00322) qualify too.
const teamEligibleIds = async () => new Set((await Team.distinct('projects', { service: { $in: ['Peer Review', 'Structural'] } })).map(String));

// Who may do what (07 Nov 2026): Admin allots the project and review team; the
// allotted review team (and the Peer Review Head) work the package; Srinivasa
// Rao and the founding / executive directors only read; every other login is refused.
export async function dtPrAccess(user) {
  const none = { employee: '', allot: false, head: false, viewer: false, reviewer: false, read: false };
  if (!user) return none;
  const me = await User.findById(user.id).select('email employee').lean();
  const email = String(me?.email ?? user.email ?? '').trim().toLowerCase();
  const employee = me?.employee ? id(me.employee) : '';
  const allot = DT_PR_ALLOTTER_EMAILS.includes(email);
  const head = user.role === 'peer_review_head';
  // 30 Dec 2026 (client PDF p6): DT Peer Review is the only peer review page the founding and executive directors keep.
  const viewer = isSuperRole(user.role) || DT_PR_VIEWER_EMAILS.includes(email);
  // 25 Nov 2026: the three designated reviewers always have the module (nav +
  // dashboard), even before Admin allots them a package.
  const designated = !!employee && !!(await Employee.exists({ _id: employee, empId: { $in: DT_PR_REVIEWER_EMP_IDS } }));
  const reviewer = designated || (!!employee && !!(await DtPeerReview.exists({ reviewTeam: employee })));
  return { employee, allot, head, viewer, reviewer, read: allot || head || viewer || reviewer };
}
const onTeam = (a, doc) => !!a.employee && (doc.reviewTeam ?? []).some((e) => id(e) === a.employee);
const canWritePkg = (a, doc) => a.head || onTeam(a, doc);
const canReadPkg = (a, doc) => a.allot || a.head || a.viewer || onTeam(a, doc);
// 25 Nov 2026: Sandeep N and Arpitha (Admin allotters) hold the approval
// authority — deliverable approvals and Released for Issue — based on the
// reviews the allotted team records.
const canApprovePkg = (a) => a.allot || a.head;
const pkgFlags = (a, doc) => ({ canWrite: canWritePkg(a, doc) && !doc.released?.at, canApprove: canApprovePkg(a) && !doc.released?.at });
const denied = () => fail(403, 'You do not have access to the DT Peer Review log.');

export function commentState(c, now = Date.now()) {
  const rounds = c.rounds ?? [];
  const last = rounds[rounds.length - 1];
  const closedAt = rounds.find((r) => r.verdict === 'Closed');
  if (last?.verdict === 'Closed') {
    const first = rounds[0]?.commentDate;
    const days = first && last.commentDate ? (new Date(last.commentDate) - new Date(first)) / DAY : null;
    return { open: false, label: 'Closed', closureDays: days, closedAt: closedAt?.commentDate ?? null, overdue: false };
  }
  const awaitingDt = !!last?.response?.trim();
  const since = awaitingDt ? last.responseDate : last?.commentDate;
  const overdue = !!since && (now - new Date(since)) / DAY > DT_PR_RESPONSE_TARGET_DAYS;
  return { open: true, label: awaitingDt ? 'Awaiting DesignTree review' : 'Awaiting consultant response', closureDays: null, overdue };
}

export function summarize(doc, now = Date.now()) {
  const checklist = doc.checklist ?? [];
  const comments = (doc.comments ?? []).map((c) => ({ ...c, state: commentState(c, now) }));
  const open = comments.filter((c) => c.state.open);
  const closed = comments.filter((c) => !c.state.open);
  const closureDays = closed.map((c) => c.state.closureDays).filter((d) => Number.isFinite(d));
  const stages = DT_PR_STAGES.map((s) => {
    const saved = (doc.stages ?? []).find((x) => x.code === s.code) ?? {};
    const items = checklist.filter((i) => i.stage === s.code);
    const itemsClosed = items.filter((i) => isClosedItem(i.status)).length;
    const openComments = open.filter((c) => c.stage === s.code).length;
    const signedOff = saved.signedOff?.at ? saved.signedOff : null;
    const started = items.some((i) => i.status !== 'Not Started') || comments.some((c) => c.stage === s.code);
    const status = signedOff ? 'Signed off' : openComments ? 'Open comments' : started ? 'In review' : 'Not started';
    const canSignOff = !signedOff && items.length > 0 && itemsClosed === items.length && openComments === 0;
    return { ...s, items: items.length, itemsClosed, openComments, signedOff, status, canSignOff };
  });
  const signed = stages.filter((s) => s.signedOff).length;
  const current = stages.find((s) => !s.signedOff) ?? null;
  const approvals = doc.approvals ?? [];
  const approvalsDone = approvals.filter((a) => isDone(a.status)).length;
  const itemsClosed = checklist.filter((i) => isClosedItem(i.status)).length;
  const blockers = [];
  if (open.length) blockers.push(`${open.length} review comment${open.length === 1 ? '' : 's'} not closed`);
  if (signed < stages.length) blockers.push(`${stages.length - signed} of ${stages.length} stages not signed off`);
  if (approvalsDone < approvals.length) blockers.push(`${approvals.length - approvalsDone} of ${approvals.length} approvals outstanding`);
  const released = doc.released?.at ? doc.released : null;
  return {
    status: released ? 'Released for issue' : blockers.length ? 'Blocked — not ready for issue' : 'Ready for issue',
    blocked: !released && blockers.length > 0,
    blockers,
    released,
    checklist: {
      total: checklist.length, closed: itemsClosed,
      pct: checklist.length ? Math.round((itemsClosed / checklist.length) * 100) : 0,
      verified: checklist.filter((i) => i.status === 'Verified').length,
      inProgress: checklist.filter((i) => i.status === 'In Progress').length,
      notStarted: checklist.filter((i) => i.status === 'Not Started').length,
      na: checklist.filter((i) => i.status === 'N.A.').length,
    },
    stages, signed, current: current ? `Stage ${current.code.slice(1)} · ${current.name}` : 'All stages signed off',
    comments: {
      total: comments.length, open: open.length, closed: closed.length,
      awaitingConsultant: open.filter((c) => c.state.label === 'Awaiting consultant response').length,
      awaitingDt: open.filter((c) => c.state.label === 'Awaiting DesignTree review').length,
      overdue: open.filter((c) => c.state.overdue).length,
      avgClosureDays: closureDays.length ? Math.round((closureDays.reduce((a, b) => a + b, 0) / closureDays.length) * 10) / 10 : null,
    },
    approvals: { total: approvals.length, done: approvalsDone },
    commentStates: Object.fromEntries(comments.map((c) => [id(c._id), c.state])),
  };
}

async function actor(req) {
  const me = await User.findById(req.user.id).select('employee name').populate('employee', 'firstName middleName lastName').lean();
  return { employee: me?.employee?._id ?? null, name: fullName(me?.employee) || me?.name || 'Unknown' };
}
const stampOf = (a) => ({ by: a.employee, byName: a.name, at: new Date() });

async function loadPackage(req, { write = false } = {}) {
  if (!mongoose.isValidObjectId(req.params.id)) throw fail(404, 'Peer review package not found.');
  const doc = await DtPeerReview.findById(req.params.id);
  const a = await dtPrAccess(req.user);
  if (!doc || !canReadPkg(a, doc)) throw fail(404, 'Peer review package not found.');
  if (write && !canWritePkg(a, doc)) throw fail(403, 'Only the review team allotted to this project can update the package.');
  if (write && doc.released?.at) throw fail(409, 'This package is Released for Issue and is now read-only.');
  return doc;
}
async function respond(req, res, doc, status = 200) {
  const full = await DtPeerReview.findById(doc._id).populate(POP).lean();
  const a = await dtPrAccess(req.user);
  return res.status(status).json({ item: full, summary: summarize(full), ...pkgFlags(a, full) });
}
// The review team can only be chosen from the people Admin may allot.
async function reviewTeamFrom(ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(id))];
  if (!list.length || list.some((v) => !mongoose.isValidObjectId(v))) throw fail(400, 'Allot at least one review team member.');
  const found = await Employee.find({ _id: { $in: list }, empId: { $in: DT_PR_REVIEWER_EMP_IDS } }).select('_id').lean();
  if (found.length !== list.length) throw fail(400, 'Choose review team members from the approved list.');
  return list;
}
const handle = (fn) => async (req, res, next) => {
  try { return await fn(req, res); } catch (err) { if (err.status) return res.status(err.status).json({ message: err.message }); return next(err); }
};
const text = (v, max = 4000) => String(v ?? '').trim().slice(0, max);
const date = (v) => { if (!v) return null; const d = new Date(v); if (Number.isNaN(d.getTime())) throw fail(400, 'Enter a valid date.'); return d; };
// One of the allowed values, or '' to clear it.
const oneOf = (v, allowed, label) => {
  const s = text(v, 100);
  if (s && !allowed.includes(s)) throw fail(400, `Choose a valid ${label}.`);
  return s;
};
// Severity, category, review item and element of a comment (all optional).
function classification(body = {}) {
  const out = {};
  if ('severity' in body) out.severity = oneOf(body.severity, DT_PR_SEVERITY, 'severity');
  if ('category' in body) out.category = oneOf(body.category, Object.keys(DT_PR_CATEGORIES), 'category');
  if ('reviewItem' in body) out.reviewItem = text(body.reviewItem, 200);
  if ('element' in body) out.element = oneOf(body.element, DT_PR_ELEMENTS, 'structural element');
  return out;
}

export const meta = handle(async (req, res) => {
  const a = await dtPrAccess(req.user);
  if (!a.read) throw denied();
  // Only Admin allots, so only Admin needs the project list and the reviewer list.
  const teamIds = a.allot ? await teamEligibleIds() : new Set();
  const projects = a.allot ? (await Project.find({}).select('name code jobNumber services status').sort({ name: 1 }).lean()).filter((p) => eligible(p) || teamIds.has(String(p._id))) : [];
  const employees = a.allot ? await Employee.find({ empId: { $in: DT_PR_REVIEWER_EMP_IDS }, status: { $ne: 'Exited' } }).select('firstName middleName lastName empId designation').sort({ firstName: 1 }).lean() : [];
  res.json({
    stages: DT_PR_STAGES, deliverables: DT_PR_DELIVERABLES, itemStatus: DT_PR_ITEM_STATUS,
    approvalStatus: DT_PR_APPROVAL_STATUS, responseTargetDays: DT_PR_RESPONSE_TARGET_DAYS,
    severity: DT_PR_SEVERITY, categories: DT_PR_CATEGORIES, elements: DT_PR_ELEMENTS, risk: DT_PR_RISK,
    projects, employees, access: { allot: a.allot, head: a.head, viewer: a.viewer, reviewer: a.reviewer, brief: isFoundingDirector(req.user) || DT_PR_VIEWER_EMAILS.includes(String(req.user.email ?? '').trim().toLowerCase()) },
  });
});

export const list = handle(async (req, res) => {
  const a = await dtPrAccess(req.user);
  if (!a.read) throw denied();
  const all = await DtPeerReview.find({}).populate(POP).sort({ updatedAt: -1 }).lean();
  const items = all.filter((item) => canReadPkg(a, item));
  res.json({ items: items.map((item) => ({ item, summary: summarize(item), ...pkgFlags(a, item) })) });
});

export const get = handle(async (req, res) => respond(req, res, await loadPackage(req)));

// Admin allots a Structural project to the review team; this creates the package.
export const create = handle(async (req, res) => {
  const a = await dtPrAccess(req.user);
  if (!a.allot) throw fail(403, 'Only Admin can allot a project to the review team.');
  const project = req.body?.project;
  if (!mongoose.isValidObjectId(project)) throw fail(400, 'Choose a project.');
  const reviewTeam = await reviewTeamFrom(req.body?.reviewTeam);
  const p = await Project.findById(project).select('services').lean();
  if (!p) throw fail(404, 'Project not found.');
  if (!eligible(p) && !(await teamEligibleIds()).has(String(project))) throw fail(400, 'Peer Review applies to Structural (STR) services only.');
  if (await DtPeerReview.exists({ project })) throw fail(409, 'This project already has a DT Peer Review package.');
  const doc = await DtPeerReview.create({
    project, reviewTeam, allottedBy: stampOf(await actor(req)),
    location: text(req.body.location, 200), client: text(req.body.client, 200),
    principalConsultant: text(req.body.principalConsultant, 200), deliverableStage: text(req.body.deliverableStage, 60) || 'GFC',
    stages: DT_PR_STAGES.map((s) => ({ ...s })),
    checklist: DT_PR_CHECKLIST.map(([stage, item]) => ({ stage, item })),
    approvals: DT_PR_DELIVERABLES.map((deliverable) => ({ deliverable })),
    createdBy: req.user.id,
  });
  return respond(req, res, doc, 201);
});

// 07 Dec 2026: a project assigned for Peer Review (Activate project / team
// allocation with the "Peer Review" service) is listed under DT Peer Review and
// opened to the Peer Review team, instead of becoming a regular project team
// under the chosen lead. Creates the package once (idempotent) with the
// designated reviewers; Admin (Sandeep N / Arpitha) can re-allot it later.
export async function ensurePeerReviewPackage(projectId, actorUserId) {
  if (!mongoose.isValidObjectId(projectId)) return null;
  const existing = await DtPeerReview.findOne({ project: projectId }).select('_id').lean();
  if (existing) return { created: false, id: String(existing._id) };
  const reviewers = await Employee.find({ empId: { $in: DT_PR_REVIEWER_EMP_IDS }, status: { $ne: 'Exited' } }).select('_id').lean();
  const by = actorUserId ? await actor({ user: { id: actorUserId } }) : { employee: null, name: 'System' };
  try {
    const doc = await DtPeerReview.create({
      project: projectId,
      reviewTeam: reviewers.map((e) => e._id),
      allottedBy: stampOf(by),
      deliverableStage: 'GFC',
      stages: DT_PR_STAGES.map((s) => ({ ...s })),
      checklist: DT_PR_CHECKLIST.map(([stage, item]) => ({ stage, item })),
      approvals: DT_PR_DELIVERABLES.map((deliverable) => ({ deliverable })),
      createdBy: actorUserId || undefined,
    });
    try {
      const { notify, userIdsForEmployees } = await import('../models/Notification.js');
      const project = await Project.findById(projectId).select('name code jobNumber').lean();
      const allotters = await User.find({ email: { $in: DT_PR_ALLOTTER_EMAILS } }).select('_id').lean();
      await notify({
        users: [...await userIdsForEmployees(reviewers.map((e) => e._id)), ...allotters.map((u) => u._id)],
        roles: ['peer_review_head'],
        project: projectId,
        link: { view: 'dt-peer-review', id: String(doc._id) },
        title: `Project assigned for DT Peer Review: ${project?.name ?? ''}`.trim(),
        detail: `${project?.jobNumber || project?.code || ''} is listed under DT Peer Review for the Peer Review team.`.trim(),
        type: 'project-allocated',
      });
    } catch {
      /* best-effort */
    }
    return { created: true, id: String(doc._id) };
  } catch (err) {
    // Two saves racing on the unique project index: the package already exists.
    if (err?.code === 11000) return { created: false };
    throw err;
  }
}

// Admin changes who the project is allotted to.
export const setTeam = handle(async (req, res) => {
  const a = await dtPrAccess(req.user);
  if (!a.allot) throw fail(403, 'Only Admin can allot a project to the review team.');
  const doc = await loadPackage(req, { write: false });
  if (doc.released?.at) throw fail(409, 'This package is Released for Issue and is now read-only.');
  doc.reviewTeam = await reviewTeamFrom(req.body?.reviewTeam);
  doc.allottedBy = stampOf(await actor(req));
  await doc.save();
  return respond(req, res, doc);
});

// Package details are kept by the review team; the risk rating (likelihood x
// impact) is a management call, set by Admin or the Peer Review Head.
export const updateHeader = handle(async (req, res) => {
  const body = req.body ?? {};
  const details = ['location', 'client', 'principalConsultant', 'deliverableStage', 'projectType'].filter((k) => k in body);
  const risk = ['likelihood', 'impact'].filter((k) => k in body);
  const doc = await loadPackage(req, { write: details.length > 0 });
  if (risk.length) {
    const a = await dtPrAccess(req.user);
    if (!(a.head || a.allot)) throw fail(403, 'Only Admin or the Peer Review Head can set the risk rating.');
    if (doc.released?.at) throw fail(409, 'This package is Released for Issue and is now read-only.');
  }
  for (const k of details) doc[k] = text(body[k], 200);
  for (const k of risk) doc[k] = oneOf(body[k], DT_PR_RISK, k);
  await doc.save();
  return respond(req, res, doc);
});

export const addChecklistItem = handle(async (req, res) => {
  const doc = await loadPackage(req, { write: true });
  const stage = text(req.body?.stage, 4), item = text(req.body?.item, 300);
  if (!DT_PR_STAGES.some((s) => s.code === stage) || !item) throw fail(400, 'Choose a stage and enter the checklist item.');
  if (doc.stages.find((s) => s.code === stage)?.signedOff?.at) throw fail(409, 'That stage is signed off.');
  doc.checklist.push({ stage, item });
  await doc.save();
  return respond(req, res, doc, 201);
});

export const updateChecklistItem = handle(async (req, res) => {
  const doc = await loadPackage(req, { write: true });
  const row = doc.checklist.id(req.params.itemId);
  if (!row) throw fail(404, 'Checklist item not found.');
  if (doc.stages.find((s) => s.code === row.stage)?.signedOff?.at) throw fail(409, 'That stage is signed off.');
  if ('status' in (req.body ?? {})) {
    if (!DT_PR_ITEM_STATUS.includes(req.body.status)) throw fail(400, 'Choose a valid status.');
    if (req.body.status !== row.status) {
      row.status = req.body.status;
      row.stamped = req.body.status === 'Not Started' ? { by: null, byName: '', at: null } : stampOf(await actor(req));
    }
  }
  if ('remarks' in (req.body ?? {})) row.remarks = text(req.body.remarks, 1000);
  await doc.save();
  return respond(req, res, doc);
});

async function loadForApproval(req) {
  const doc = await loadPackage(req);
  if (!canApprovePkg(await dtPrAccess(req.user))) throw fail(403, 'Only Sandeep N or Arpitha (approval authority) can approve or release the package.');
  if (doc.released?.at) throw fail(409, 'This package is Released for Issue and is now read-only.');
  return doc;
}

export const updateApproval = handle(async (req, res) => {
  const doc = await loadForApproval(req);
  const row = doc.approvals.id(req.params.itemId);
  if (!row) throw fail(404, 'Deliverable not found.');
  if (!DT_PR_APPROVAL_STATUS.includes(req.body?.status)) throw fail(400, 'Choose a valid status.');
  const a = await actor(req);
  row.status = req.body.status;
  row.stamped = req.body.status === 'Pending' ? { by: null, byName: '', at: null } : stampOf(a);
  await doc.save();
  return respond(req, res, doc);
});

export const addComment = handle(async (req, res) => {
  const doc = await loadPackage(req, { write: true });
  const stage = text(req.body?.stage, 4), comment = text(req.body?.comment);
  if (!DT_PR_STAGES.some((s) => s.code === stage) || !comment) throw fail(400, 'Choose a stage and enter the comment.');
  if (doc.stages.find((s) => s.code === stage)?.signedOff?.at) throw fail(409, 'That stage is signed off.');
  doc.comments.push({
    stage, document: text(req.body.document, 200), topic: text(req.body.topic, 200), detail: text(req.body.detail, 200),
    ...classification(req.body),
    rounds: [{ commentDate: date(req.body.commentDate) ?? new Date(), comment }],
  });
  await doc.save();
  return respond(req, res, doc, 201);
});

// Severity / category / review item / element of an existing comment.
export const classifyComment = handle(async (req, res) => {
  const doc = await loadPackage(req, { write: true });
  const c = doc.comments.id(req.params.commentId);
  if (!c) throw fail(404, 'Comment not found.');
  Object.assign(c, classification(req.body));
  await doc.save();
  return respond(req, res, doc);
});

// Daily review log: hours spent and documents checked by a review team member.
export const addActivity = handle(async (req, res) => {
  const doc = await loadPackage(req, { write: true });
  const hours = Number(req.body?.hours ?? 0), docsChecked = Number(req.body?.docsChecked ?? 0);
  if (!Number.isFinite(hours) || hours < 0 || hours > 24) throw fail(400, 'Hours must be between 0 and 24.');
  if (!Number.isInteger(docsChecked) || docsChecked < 0) throw fail(400, 'Documents checked must be a whole number.');
  if (!hours && !docsChecked) throw fail(400, 'Enter the hours spent or documents checked.');
  const a = await actor(req);
  doc.activity.push({ date: date(req.body?.date) ?? new Date(), hours, docsChecked, note: text(req.body?.note, 500), by: a.employee, byName: a.name });
  await doc.save();
  return respond(req, res, doc, 201);
});

// One action per call: record the consultant's response to the latest round,
// or add DesignTree's next round (COMMENT IS OPEN / CLOSED) after a response.
export const addRound = handle(async (req, res) => {
  const doc = await loadPackage(req, { write: true });
  const c = doc.comments.id(req.params.commentId);
  if (!c) throw fail(404, 'Comment not found.');
  const last = c.rounds[c.rounds.length - 1];
  if (last?.verdict === 'Closed') throw fail(409, 'This comment is closed.');
  if (req.body?.kind === 'response') {
    const response = text(req.body.response);
    if (!response) throw fail(400, 'Enter the consultant response.');
    if (last.response) throw fail(409, 'This round already has a response. Add the DesignTree review first.');
    last.response = response; last.responseDate = date(req.body.responseDate) ?? new Date();
  } else if (req.body?.kind === 'review') {
    if (!['Open', 'Closed'].includes(req.body.verdict)) throw fail(400, 'Mark the comment Open or Closed.');
    if (!last.response) throw fail(409, 'Record the consultant response before the next DesignTree round.');
    c.rounds.push({ commentDate: date(req.body.commentDate) ?? new Date(), verdict: req.body.verdict, comment: text(req.body.comment) });
  } else throw fail(400, 'Choose response or review.');
  await doc.save();
  return respond(req, res, doc, 201);
});

export const signOffStage = handle(async (req, res) => {
  const doc = await loadPackage(req, { write: true });
  const a = await actor(req);
  const s = summarize(doc.toObject()).stages.find((x) => x.code === req.params.code);
  if (!s) throw fail(404, 'Stage not found.');
  if (s.signedOff) throw fail(409, 'Stage already signed off.');
  if (!s.canSignOff) throw fail(409, 'A stage can be signed off only when all its checklist items are Verified or N.A. and it has no open comments.');
  doc.stages.find((x) => x.code === s.code).signedOff = stampOf(a);
  doc.markModified('stages');
  await doc.save();
  return respond(req, res, doc);
});

export const release = handle(async (req, res) => {
  const doc = await loadForApproval(req);
  const a = await actor(req);
  const sum = summarize(doc.toObject());
  if (sum.blockers.length) throw fail(409, `Package is blocked: ${sum.blockers.join('; ')}.`);
  doc.released = stampOf(a);
  await doc.save();
  return respond(req, res, doc);
});
