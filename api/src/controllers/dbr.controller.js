// 13 Nov 2026: DBR (Design Basis Report) workflow — see models/Dbr.js.
import { z } from 'zod';
import { DBR_DOC_TYPES, DBR_PARTIES, Dbr } from '../models/Dbr.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { SpocAllocation } from '../models/SpocAllocation.js';
import { canReadProject } from '../utils/projectScope.js';
import { notify, userIdsForEmployees } from '../models/Notification.js';
import { sendMail, mailLogLine } from '../services/mailer.js';
import { isSuperRole } from '../config/roles.js';

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/);
export const DBR_LEAD_ROLES = ['team_lead', 'assoc_technical_director', 'technical_director', 'engineer_drafter'];
const REVIEW_ROLES = ['team_lead', 'assoc_technical_director', 'technical_director'];
const ACTOR = { coordinator: 'SPOC', team_lead: 'Team Lead', assoc_technical_director: 'ATD', technical_director: 'TD', engineer_drafter: 'Engineer' };
const actor = (role) => ACTOR[role] ?? 'Director';
const POP = [
  { path: 'project', select: 'name code jobNumber' },
  { path: 'engineer', select: 'firstName lastName empId designation' },
  { path: 'submittedBy reviewedBy forwardedBy sharedBy', select: 'name' },
  { path: 'log.by', select: 'name' },
];

const submitSchema = z.object({
  project: objectId,
  service: z.string().trim().max(40).optional(),
  docType: z.enum(DBR_DOC_TYPES).optional(),
  title: z.string().trim().max(200).optional(),
  details: z.string().trim().min(1).max(10000),
  reference: z.string().trim().max(500).optional(),
  engineer: objectId.optional(),
}).strict();
const reviewSchema = z.object({ decision: z.enum(['Reviewed', 'Changes Required', 'Revised', 'Approved']), remarks: z.string().trim().max(2000).optional(), details: z.string().trim().max(10000).optional() }).strict();
const email = z.string().trim().toLowerCase().email();
// 09 Dec 2026: one mail to every recipient (Client / Peer Review / PMC). The old
// single clientEmail field still works and means one Client recipient.
const shareSchema = z.object({
  recipients: z.array(z.object({ party: z.enum(DBR_PARTIES), email }).strict()).min(1).max(10).optional(),
  clientEmail: email.optional(),
  sharedAt: z.coerce.date().optional(),
  note: z.string().trim().max(2000).optional(),
}).strict().refine((b) => b.recipients?.length || b.clientEmail);
const feedbackSchema = z.object({ clientStatus: z.enum(['Approved', 'Revision Required', 'Awaiting Response']), comments: z.string().trim().max(5000).optional(), responseFrom: z.enum(DBR_PARTIES).optional() }).strict();

// "DBR" or "Soil Report", for messages and the activity log.
const lbl = (d) => (d?.docType === 'Soil Report' ? 'Soil Report' : 'DBR');
// Records saved before 09 Dec have no docType: they are DBRs.
const typeFilter = (docType) => (docType === 'Soil Report' ? 'Soil Report' : { $in: ['DBR', null] });

// 09 Dec 2026: the unique index was (project, service); it is now (project,
// service, docType) so a project can hold a DBR and a Soil Report per service.
// Drop the old index once, then build the new one. Never blocks a request.
let indexesReady;
export function ensureDbrIndexes() {
  indexesReady ??= (async () => {
    try {
      await Dbr.collection.dropIndex('project_1_service_1');
    } catch (err) {
      // 27 IndexNotFound, 26 NamespaceNotFound: nothing to drop.
      if (![26, 27].includes(err?.code) && !/index not found|ns not found/i.test(err?.message ?? '')) throw err;
    }
    await Dbr.createIndexes();
  })().catch((err) => {
    indexesReady = undefined;
    console.error('DBR index update failed:', err?.message ?? err);
  });
  return indexesReady;
}

async function load(id) {
  return Dbr.findById(id).populate(POP).lean();
}
function push(doc, req, action, note) {
  doc.log = [...(doc.log ?? []), { action, note: note || undefined, actor: actor(req.user.role), by: req.user.id, at: new Date() }];
}
async function spocUsers(project) {
  const alloc = await SpocAllocation.find({ project, status: 'Approved' }).select('coordinator').lean();
  const p = await Project.findById(project).select('activation').lean();
  return userIdsForEmployees([...alloc.map((a) => a.coordinator), p?.activation?.spoc].filter(Boolean));
}
async function readable(req, res, project) {
  if (!await canReadProject(req.user, project)) { res.status(403).json({ message: 'Project is not assigned to you.' }); return false; }
  return true;
}

export async function listDbr(req, res, next) {
  try {
    const project = String(req.query.project ?? '');
    if (!/^[0-9a-fA-F]{24}$/.test(project)) return res.status(400).json({ message: 'Select a valid project.' });
    if (!await readable(req, res, project)) return undefined;
    await ensureDbrIndexes();
    const filter = { project };
    const docType = String(req.query.docType ?? '');
    if (DBR_DOC_TYPES.includes(docType)) filter.docType = typeFilter(docType);
    const service = String(req.query.service ?? '').trim();
    if (service) filter.service = service;
    const items = await Dbr.find(filter).sort({ service: 1, docType: 1 }).populate(POP).lean();
    return res.json({ items });
  } catch (err) { return next(err); }
}

// Engineer / TL enters (or re-enters) the DBR details: goes to TL review.
export async function submitDbr(req, res, next) {
  const parsed = submitSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter the DBR details.' });
  try {
    const data = parsed.data;
    if (!await readable(req, res, data.project)) return undefined;
    await ensureDbrIndexes();
    const service = data.service || 'STR';
    const docType = data.docType ?? 'DBR';
    let doc = await Dbr.findOne({ project: data.project, service, docType: typeFilter(docType) });
    const resubmit = !!doc;
    if (doc && doc.status === 'Approved') return res.status(409).json({ message: `This ${docType} is already approved.` });
    if (!doc) doc = new Dbr({ project: data.project, service, docType, ...(docType === 'Soil Report' ? { title: 'Soil Report' } : {}) });
    const engineer = data.engineer ?? (req.user.role === 'engineer_drafter' ? (await User.findById(req.user.id).select('employee').lean())?.employee : undefined);
    Object.assign(doc, {
      docType,
      title: data.title || doc.title,
      details: data.details,
      reference: data.reference ?? doc.reference,
      engineer: engineer ?? doc.engineer,
      submittedBy: req.user.id,
      submittedAt: new Date(),
      status: resubmit && ['Changes Required', 'Revision Required'].includes(doc.status) ? 'Revised' : 'Under TL Review',
    });
    push(doc, req, resubmit ? `${docType} details updated` : `${docType} details submitted`);
    await doc.save();
    return res.status(resubmit ? 200 : 201).json({ item: await load(doc._id) });
  } catch (err) { return next(err); }
}

// TL review: Reviewed / Changes Required / Revised / Approved (internal).
export async function reviewDbr(req, res, next) {
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid review.' });
  try {
    if (!REVIEW_ROLES.includes(req.user.role) && !isSuperRole(req.user.role)) return res.status(403).json({ message: 'Only the team lead reviews the details.' });
    const doc = await Dbr.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'DBR not found.' });
    if (!await readable(req, res, doc.project)) return undefined;
    if (doc.status === 'Approved') return res.status(409).json({ message: `This ${lbl(doc)} is already approved.` });
    const { decision, remarks, details } = parsed.data;
    if (decision === 'Changes Required' && !remarks) return res.status(400).json({ message: 'Add remarks on the changes required.' });
    if (details) doc.details = details;
    doc.status = decision === 'Approved' ? 'Reviewed' : decision;
    doc.reviewRemarks = remarks || doc.reviewRemarks;
    doc.reviewedBy = req.user.id;
    doc.reviewedAt = new Date();
    if (decision === 'Revised') doc.revisionCount = (doc.revisionCount ?? 0) + 1;
    push(doc, req, decision === 'Approved' ? 'Approved by TL' : decision === 'Reviewed' ? 'Reviewed by TL — no changes' : decision === 'Revised' ? `${lbl(doc)} revised` : 'Changes required by TL', remarks);
    await doc.save();
    return res.json({ item: await load(doc._id) });
  } catch (err) { return next(err); }
}

export async function forwardDbr(req, res, next) {
  try {
    if (!REVIEW_ROLES.includes(req.user.role) && !isSuperRole(req.user.role)) return res.status(403).json({ message: 'Only the team lead forwards it to the SPOC.' });
    const doc = await Dbr.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'DBR not found.' });
    if (!await readable(req, res, doc.project)) return undefined;
    if (!['Reviewed', 'Revised'].includes(doc.status)) return res.status(409).json({ message: 'Review it (Reviewed / Revised) before forwarding it to the SPOC.' });
    doc.status = 'Forwarded to SPOC';
    doc.forwardedAt = new Date();
    doc.forwardedBy = req.user.id;
    push(doc, req, 'Forwarded to SPOC');
    await doc.save();
    try {
      await notify({ users: await spocUsers(doc.project), project: doc.project, link: { view: 'project-detail', id: String(doc.project) }, title: `${lbl(doc)} (${doc.service}) received from the Team Lead`, detail: 'Share the details with the client, peer review and PMC.', type: 'dbr' });
    } catch { /* best-effort */ }
    return res.json({ item: await load(doc._id) });
  } catch (err) { return next(err); }
}

// SPOC shares the DBR details with the client by email.
export async function shareDbr(req, res, next) {
  const parsed = shareSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Enter a valid email for each party you share with.' });
  try {
    if (req.user.role !== 'coordinator' && !isSuperRole(req.user.role)) return res.status(403).json({ message: 'Only the SPOC shares it with the client.' });
    const doc = await Dbr.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'DBR not found.' });
    if (!await readable(req, res, doc.project)) return undefined;
    if (!['Forwarded to SPOC', 'Under Client Review'].includes(doc.status)) return res.status(409).json({ message: 'The Team Lead has not forwarded this yet.' });
    const project = await Project.findById(doc.project).select('name code jobNumber').lean();
    const me = await User.findById(req.user.id).select('name email').lean();
    const recipients = parsed.data.recipients?.length ? parsed.data.recipients : [{ party: 'Client', email: parsed.data.clientEmail }];
    const parties = [...new Set(recipients.map((r) => r.party))];
    const kind = lbl(doc);
    const projText = [project?.jobNumber || project?.code, project?.name].filter(Boolean).join(' · ');
    const result = await sendMail({
      to: [...new Set(recipients.map((r) => r.email))],
      cc: [me?.email],
      subject: `${kind} — ${doc.service} — ${projText}${doc.revisionCount ? ` (Revision ${doc.revisionCount})` : ''}`,
      text: [`Dear Sir / Madam,`, '', `Please find the ${kind === 'DBR' ? 'Design Basis Report' : 'Soil Report'} details for ${projText} (${doc.service}).`, '', doc.details ?? '', doc.reference ? `\nReference: ${doc.reference}` : '', parsed.data.note ? `\n${parsed.data.note}` : '', '', 'Kindly review and share your approval or comments.', '', `${me?.name ?? 'SPOC'}`, 'Design Tree Service Consultants'].join('\n'),
    });
    const clientRow = recipients.find((r) => r.party === 'Client');
    if (clientRow) doc.clientEmail = clientRow.email;
    const at = parsed.data.sharedAt ?? new Date();
    doc.sharedWith = recipients.map((r) => ({ party: r.party, email: r.email, at, by: req.user.id }));
    doc.responseFrom = undefined;
    doc.sharedAt = at;
    doc.sharedBy = req.user.id;
    doc.status = 'Under Client Review';
    doc.clientStatus = 'Awaiting Response';
    doc.emailLog = [...(doc.emailLog ?? []), mailLogLine(result, `${kind} shared with ${parties.join(', ')}`)];
    push(doc, req, `${kind} shared with ${parties.join(', ')}`, parsed.data.note);
    await doc.save();
    return res.json({ item: await load(doc._id), email: result });
  } catch (err) { return next(err); }
}

// SPOC records the client feedback.
export async function dbrFeedback(req, res, next) {
  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid response.' });
  try {
    if (req.user.role !== 'coordinator' && !isSuperRole(req.user.role)) return res.status(403).json({ message: 'Only the SPOC records the response.' });
    const doc = await Dbr.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'DBR not found.' });
    if (!await readable(req, res, doc.project)) return undefined;
    if (!doc.sharedAt) return res.status(409).json({ message: 'Share it first.' });
    const { clientStatus, comments, responseFrom } = parsed.data;
    if (clientStatus === 'Revision Required' && !comments) return res.status(400).json({ message: 'Add the comments for the revision.' });
    const who = responseFrom ?? doc.responseFrom ?? 'Client';
    if (responseFrom) doc.responseFrom = responseFrom;
    doc.clientStatus = clientStatus;
    doc.clientComments = comments || doc.clientComments;
    doc.clientRespondedAt = new Date();
    if (clientStatus === 'Approved') { doc.status = 'Approved'; doc.approvedAt = new Date(); }
    else if (clientStatus === 'Revision Required') doc.status = 'Revision Required';
    else doc.status = 'Under Client Review';
    push(doc, req, clientStatus === 'Approved' ? `${who} approved the ${lbl(doc)}` : clientStatus === 'Revision Required' ? `${who} requires revision` : `Awaiting ${who} response`, comments);
    await doc.save();
    if (clientStatus === 'Revision Required') {
      try {
        const leads = [doc.reviewedBy, doc.forwardedBy, doc.submittedBy].filter(Boolean).map(String);
        await notify({ users: [...new Set(leads)], project: doc.project, link: { view: 'project-detail', id: String(doc.project) }, title: `${lbl(doc)} (${doc.service}): ${who} requires revision`, detail: (comments ?? '').slice(0, 120), type: 'dbr' });
      } catch { /* best-effort */ }
    }
    return res.json({ item: await load(doc._id) });
  } catch (err) { return next(err); }
}
