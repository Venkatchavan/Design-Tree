import { narrowByProject, projectScopeIds } from '../utils/projectScope.js';
import { isSuperRole } from '../config/roles.js';
import { Counter } from '../models/Counter.js';
import { notify, userIdsForEmployees } from '../models/Notification.js';
import { Employee } from '../models/Employee.js';
import {
  INVITE_RESPONSES,
  Meeting,
} from '../models/Meeting.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { uploadMany, sendDownload } from '../utils/storage.js';
import { canReadProject } from '../utils/projectScope.js';
import { applyMeetingAudience } from '../middlewares/meetingAccess.js';

export const meetingFilesUpload = uploadMany('files', 'meetings', 10);
export const meetingMomUpload = uploadMany('files', 'meetings', 2);

const POP_PROJ_FULL = 'name code jobNumber branch clientName scope services';

function invalidMessage(parsed) {
  const issues = parsed.error?.issues ?? [];
  const msgs = issues.map((i) => i.message).filter(Boolean);
  const uniq = [...new Set(msgs)];
  if (uniq.length === 0) return 'Invalid data.';
  return uniq.slice(0, 4).join(' ');
}

function fmtDayShort(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// Relevance-targeted live notifications (bell + socket push).
// Every call is fire-and-forget: a failed push must never fail the meeting write.
function meetingLink(doc) {
  return { view: 'meeting', id: String(doc._id) };
}

async function notifyInvitees(doc, title, detail) {
  try {
    const users = await userIdsForEmployees([...new Set([...(doc.invites ?? []).map(i => String(i.employee)), ...(doc.participants ?? []).map(i => String(i.employee))])]);
    if (users.length === 0) return;
    await notify({
      users,
      project: doc.project,
      link: meetingLink(doc),
      title,
      detail,
      type: 'meeting',
    });
  } catch {
    /* bell/push best-effort only */
  }
}

function spocUserOf(doc) {
  const id = doc.createdBy?._id ?? doc.createdBy;
  const s = String(id ?? '');
  return /^[0-9a-fA-F]{24}$/.test(s) ? [s] : [];
}

// Legacy 'Open' action status predates the spec (now 'Pending'). Normalise
// in memory before any save so old documents keep validating.
function normaliseActionStatuses(doc) {
  for (const a of doc.actions ?? []) {
    if (a.status === 'Open') a.status = 'Pending';
  }
}
import {
  actionSchema,
  actionStatusSchema,
  attendanceSchema,
  inviteResponseSchema,
  meetingSchema,
  meetingUpdateSchema,
  momSchema,
} from '../validation/phase4.schema.js';

const POP_PROJ = 'name code jobNumber branch';
const POP_EMP = 'firstName lastName empId designation branch department';

// 19 Dec 2026: S10 the Architect type also matches meetings saved with the old
// 'Arictech' spelling until rename-meeting-type-architect.js --apply has run.
function meetingTypeQuery(t) {
  return t === 'DesignTree / Architect' ? { $in: [t, 'DesignTree / Arictech'] } : t;
}

async function myEmployeeId(userId) {
  const me = await User.findById(userId);
  return me?.employee?.toString?.() ?? null;
}

export async function listMeetings(req, res, next) {
  try {
    const filter = {};
    if (req.query.project) filter.project = req.query.project;
    narrowByProject(filter, 'project', await projectScopeIds(req.user));
    if (req.query.status) filter.status = req.query.status;
    if (req.query.category) filter.category = req.query.category;
    if (req.query.type) filter.type = meetingTypeQuery(req.query.type);
    if (req.query.service) filter.services = req.query.service;
    if (req.query.responsible) filter.responsible = new RegExp(req.query.responsible, 'i');
    if (req.query.from || req.query.to) {
      filter.date = {};
      if (req.query.from) filter.date.$gte = new Date(req.query.from);
      if (req.query.to) filter.date.$lte = new Date(req.query.to);
    }
    await applyMeetingAudience(filter, req.user, req.query.mine === 'true');
    const items = await Meeting.find(filter)
      .populate('project', POP_PROJ_FULL)
      .populate('invites.employee', POP_EMP)
      .populate('attendance.employee', POP_EMP)
      // 19 Dec 2026: S41 include SPOC-recorded absent non-invitees.
      .populate('absentees.employee', POP_EMP)
      .populate('participants.employee', POP_EMP)
      .populate('actions.owner', POP_EMP)
      .sort({ date: -1 });
    for (const m of items) normaliseActionStatuses(m);
    return res.status(200).json({ items, total: items.length });
  } catch (err) {
    return next(err);
  }
}

// 3B: service-based responsibility with Team Lead mapping. The Team Lead
// of the relevant service team acts as Structural Design Lead /
// MEP Coordinator; the SPOC allocation is the fallback and the default
// for full-SMEPF or multi-service meetings (R1).
async function responsibleFor(projectId, services) {
  try {
    const { projectTeamBundle } = await import('../utils/meetingTeam.js');
    if (!projectId) throw new Error('no-project');
    const project = await Project.findById(projectId).lean();
    if (!project) throw new Error('no-project');
    const bundle = await projectTeamBundle(project);
    const committed = bundle.committed;
    const { resolveResponsible } = await import('../utils/meetingTeam.js');
    const r = resolveResponsible({
      project,
      teams: bundle.teams,
      allocations: bundle.allocations,
      committed,
    });
    return { name: r.name, role: r.role, label: r.label };
  } catch {
    const set = new Set((services ?? []).map((s) => String(s).toLowerCase()));
    const smepf = ['structural', 'mechanical', 'electrical', 'plumbing', 'fire'];
    const hasAll = smepf.every((s) => set.has(s));
    if (hasAll) return { name: '', role: 'SPOC', label: 'Project SPOC (SMEPF services)' };
    if (set.size === 1 && set.has('structural')) {
      return { name: '', role: 'Structural Design Lead', label: 'Structural Design Lead (Structural services only)' };
    }
    if (set.size > 0 && !set.has('structural')) {
      return { name: '', role: 'MEP Coordinator', label: 'MEP Coordinator' };
    }
    return { name: '', role: 'SPOC', label: 'Project SPOC with service leads' };
  }
}

export async function createMeeting(req, res, next) {
  const parsed = meetingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: invalidMessage(parsed) });
  }
  try {
    if (parsed.data.category === 'Sudden' && req.user.role !== 'coordinator' && !isSuperRole(req.user.role)) return res.status(403).json({ message: 'Only the SPOC records sudden meetings.' });
    if (!parsed.data.project || !await canReadProject(req.user, parsed.data.project)) return res.status(403).json({ message: 'Project is not assigned to you.' });
    const project = await Project.findById(parsed.data.project).lean();
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    const { projectTeamBundle } = await import('../utils/meetingTeam.js');
    const bundle = await projectTeamBundle(project);
    const members = new Set(bundle.members.map(m => String(m.employee._id)));
    if ((parsed.data.participants ?? []).some(p => !p.employee || !members.has(String(p.employee)))) return res.status(400).json({ message: 'Select members of the project team only.' });
    const category = parsed.data.category ?? 'Scheduled';
    const invites = (parsed.data.participants ?? [])
      .map((p) => p.employee)
      .filter(Boolean)
      .map((employee) => ({ employee, response: 'Pending' }));
    // MOM number: MOM-<project code>-<per-project sequence>.
    let momNo;
    if (parsed.data.project) {
      const project = await Project.findById(parsed.data.project)
        .select('code name jobNumber')
        .lean();
      const code = String(
        project?.code ?? project?.name ?? 'GEN',
      )
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 12) || 'GEN';
      const counter = await Counter.findOneAndUpdate(
        { name: `mom-${code}` },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' },
      );
      momNo = `MOM-${code}-${String(counter.seq).padStart(3, '0')}`;
    }
    const resolved = bundle.responsible;
    const responsible = resolved.name || resolved.label;
    const responsibleRole = resolved.role;
    const doc = await Meeting.create({
      ...parsed.data,
      momNo,
      category,
      status: category === 'Sudden' ? 'Held' : 'Scheduled',
      invites: category === 'Scheduled' ? invites : [],
      history: [{by:req.user.id,action:category === 'Sudden' ? 'Sudden meeting recorded' : 'Meeting scheduled'}],
      // Sudden meetings collect no availability responses (R4).
      attendance: [],
      responsible,
      responsibleRole,
      createdBy: req.user.id,
    });
    if (category === 'Scheduled') {
      notifyInvitees(
        doc,
        `Meeting invitation: ${doc.title}`,
        `${fmtDayShort(doc.date)}${doc.startTime ? `, ${doc.startTime}` : ''} · ${doc.type ?? ''}`,
      ).catch(() => {});
    }
    return res.status(201).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

export async function updateMeeting(req, res, next) {
  const parsed = meetingUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: invalidMessage(parsed) });
  }
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    if (doc.status === 'Held' && parsed.data.status && parsed.data.status !== 'Held') {
      return res
        .status(422)
        .json({ message: 'Held meetings cannot be reopened.' });
    }
    if (parsed.data.project && String(parsed.data.project)!==String(doc.project)) return res.status(400).json({message:'A meeting cannot move to another project.'});
    if (parsed.data.status || parsed.data.date) return res.status(400).json({message:'Use the meeting reschedule, held or cancel action.'});
    delete parsed.data.responsible; delete parsed.data.responsibleRole;
    Object.assign(doc, parsed.data);
    normaliseActionStatuses(doc);
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

// Reschedule keeps the original date (R11); only before held.
// Sets status to Rescheduled so the derived display status survives.
export async function rescheduleMeeting(req, res, next) {
  try {
    const { date, startTime, endTime } = req.body ?? {};
    if (!date || Number.isNaN(new Date(date).getTime())) return res.status(400).json({ message: 'A valid new date is required.' });
    if (startTime && endTime && endTime <= startTime) return res.status(400).json({ message: 'End time must be after start time.' });
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    if (doc.status === 'Held' || doc.status === 'Cancelled') {
      return res
        .status(422)
        .json({ message: 'Only open meetings can be rescheduled.' });
    }
    if (!doc.originalDate) doc.originalDate = doc.date;
    doc.date = new Date(date);
    if (startTime !== undefined) doc.startTime = startTime;
    if (endTime !== undefined) doc.endTime = endTime;
    doc.status = 'Rescheduled';
    normaliseActionStatuses(doc);
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    notifyInvitees(
      doc,
      `Meeting rescheduled: ${doc.title}`,
      `New date ${fmtDayShort(doc.date)}${doc.startTime ? `, ${doc.startTime}` : ''}`,
    ).catch(() => {});
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

export async function markHeld(req, res, next) {
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    if (doc.status === 'Cancelled') {
      return res.status(422).json({ message: 'Cancelled meetings cannot be marked held.' });
    }
    doc.status = 'Held';
    normaliseActionStatuses(doc);
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    notifyInvitees(doc, `Meeting held: ${doc.title}`, 'Attendance and MOM follow.').catch(() => {});
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

export async function cancelMeeting(req, res, next) {
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    if (doc.status === 'Held') {
      return res
        .status(422)
        .json({ message: 'Held meetings cannot be cancelled.' });
    }
    if (!req.body?.reason?.trim()) return res.status(400).json({ message: 'Cancellation reason is required.' });
    doc.status = 'Cancelled';
    if (typeof req.body?.reason === 'string' && req.body.reason.trim()) {
      doc.cancelReason = req.body.reason.trim();
    }
    normaliseActionStatuses(doc);
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    notifyInvitees(
      doc,
      `Meeting cancelled: ${doc.title}`,
      doc.cancelReason ? `Reason: ${doc.cancelReason}` : '',
    ).catch(() => {});
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

async function requireHeld(doc, res) {
  if (doc.status !== 'Held') {
    res.status(422).json({
      message: 'Attendance, MOM and action items need a held meeting (R7).',
    });
    return false;
  }
  return true;
}

export async function saveAttendance(req, res, next) {
  const parsed = attendanceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: invalidMessage(parsed) });
  }
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    if (!(await requireHeld(doc, res))) return undefined;
    const roster = new Set([...(doc.participants ?? []).map(p=>String(p.employee)), ...(doc.invites ?? []).map(p=>String(p.employee))]);
    if ((parsed.data.attendance ?? []).some(row=>!roster.has(String(row.employee)))) return res.status(400).json({message:'Mark attendance for meeting participants only.'});
    if (parsed.data.attendance !== undefined) doc.attendance = parsed.data.attendance;
    if (parsed.data.additionalParticipants !== undefined) {
      doc.additionalParticipants = parsed.data.additionalParticipants.filter(
        (p) => p?.name?.trim() || p?.organisation?.trim(),
      );
    }
    // 19 Dec 2026: S41 only the SPOC/superuser records absent non-invitees.
    if (parsed.data.absentees !== undefined) {
      if (req.user.role !== 'coordinator' && !isSuperRole(req.user.role)) {
        return res.status(403).json({ message: 'Only the SPOC can record absent non-invitees.' });
      }
      const seen = new Set();
      const clean = [];
      for (const row of parsed.data.absentees ?? []) {
        const emp = row.employee ? String(row.employee) : '';
        const name = row.name?.trim() ?? '';
        if (!emp && !name) continue;
        const key = emp ? `id:${emp}` : `name:${name.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        clean.push({ ...(emp ? { employee: emp } : {}), ...(name ? { name } : {}), ...(row.reason?.trim() ? { reason: row.reason.trim() } : {}) });
      }
      doc.absentees = clean;
    }
    normaliseActionStatuses(doc);
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

export async function saveMom(req, res, next) {
  const parsed = momSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: invalidMessage(parsed) });
  }
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    if (!(await requireHeld(doc, res))) return undefined;
    const mom = doc.mom?.toObject?.() ?? {};
    for (const key of ['discussion', 'decisions', 'followUp']) {
      if (parsed.data[key] !== undefined) mom[key] = parsed.data[key];
    }
    if (parsed.data.nextMeeting !== undefined) {
      mom.nextMeeting = parsed.data.nextMeeting || undefined;
    }
    doc.mom = mom;
    if (parsed.data.momDoc !== undefined) doc.momDoc = parsed.data.momDoc;
    normaliseActionStatuses(doc);
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    notifyInvitees(doc, `MOM published: ${doc.title}`, doc.momNo ? `${doc.momNo}` : '').catch(() => {});
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

export async function addAction(req, res, next) {
  const parsed = actionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: invalidMessage(parsed) });
  }
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    if (!(await requireHeld(doc, res))) return undefined;
    const {projectTeamBundle} = await import('../utils/meetingTeam.js');
    const project = await Project.findById(doc.project).lean();
    const team = await projectTeamBundle(project);
    if (!team.members.some(m=>String(m.employee._id)===String(parsed.data.owner))) return res.status(400).json({message:'Assign actions to project team members only.'});
    // Auto-fill service from the owner's team membership when omitted.
    let service = parsed.data.service;
    if (!service && parsed.data.owner) {
      try {
        const { Team } = await import('../models/Team.js');
        const t = await Team.findOne({
          projects: doc.project,
          'members.employee': parsed.data.owner,
        })
          .select('service')
          .lean();
        if (t?.service) service = t.service;
      } catch {
        /* best effort only */
      }
    }
    doc.actions.push({ ...parsed.data, service, status: parsed.data.status ?? 'Pending' });
    normaliseActionStatuses(doc);
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    try {
      const added = doc.actions[doc.actions.length - 1];
      const ownerUsers = added.owner ? await userIdsForEmployees([added.owner]) : [];
      const recipients = [...new Set([...ownerUsers, ...spocUserOf(doc)])].filter(
        (u) => u !== String(req.user.id),
      );
      if (recipients.length > 0) {
        await notify({
          users: recipients,
          project: doc.project,
          link: meetingLink(doc),
          title: `Action assigned: ${added.text?.slice(0, 80) ?? 'new task'}`,
          detail: `${doc.title ?? ''}${added.due ? ` · due ${fmtDayShort(added.due)}` : ''}`,
          type: 'action',
        });
      }
    } catch {
      /* bell/push best-effort only */
    }
    return res.status(201).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

// E9: only the owner (or superuser) changes an action's status.
// SPOCs/coordinators/superusers can also move SPOC-managed items.
export async function setActionStatus(req, res, next) {
  const parsed = actionStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: invalidMessage(parsed) });
  }
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    const action = doc.actions.id(req.params.actionId);
    if (!action) return res.status(404).json({ message: 'Action not found.' });
    const empId = await myEmployeeId(req.user.id);
    const mine =
      empId != null && action.owner?.toString?.() === empId.toString();
    const manager = req.user.role === 'coordinator' || String(doc.createdBy) === String(req.user.id);
    if (!mine && !manager) {
      return res.status(403).json({
        message: 'Only the assigned owner can change this action item.',
      });
    }
    action.status = parsed.data.status;
    // R10/E10: completion date set automatically, cleared on reopen.
    action.completedAt =
      parsed.data.status === 'Completed' ? new Date() : undefined;
    normaliseActionStatuses(doc);
    action.status = parsed.data.status;
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    try {
      const ownerUsers = action.owner ? await userIdsForEmployees([action.owner]) : [];
      const recipients = [...new Set([...ownerUsers, ...spocUserOf(doc)])].filter(
        (u) => u !== String(req.user.id),
      );
      if (recipients.length > 0) {
        await notify({
          users: recipients,
          project: doc.project,
          link: meetingLink(doc),
          title: `Action ${parsed.data.status === 'Completed' ? 'completed' : 'reopened'}: ${action.text?.slice(0, 80) ?? ''}`,
          detail: doc.title ?? '',
          type: 'action',
        });
      }
    } catch {
      /* bell/push best-effort only */
    }
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

// Progress note on an action item (visible to the SPOC immediately).
// Same ownership rule as status changes (E9).
export async function setActionNote(req, res, next) {
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    const action = doc.actions.id(req.params.actionId);
    if (!action) return res.status(404).json({ message: 'Action not found.' });
    const empId = await myEmployeeId(req.user.id);
    const mine =
      empId != null && action.owner?.toString?.() === empId.toString();
    const manager = req.user.role === 'coordinator' || String(doc.createdBy) === String(req.user.id);
    if (!mine && !manager) {
      return res.status(403).json({
        message: 'Only the assigned owner can update this action item.',
      });
    }
    action.note = note || undefined;
    normaliseActionStatuses(doc);
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    try {
      const ownerUsers = action.owner ? await userIdsForEmployees([action.owner]) : [];
      const recipients = [...new Set([...ownerUsers, ...spocUserOf(doc)])].filter(
        (u) => u !== String(req.user.id),
      );
      if (recipients.length > 0 && note) {
        await notify({
          users: recipients,
          project: doc.project,
          link: meetingLink(doc),
          title: `Progress update: ${action.text?.slice(0, 80) ?? ''}`,
          detail: note.slice(0, 140),
          type: 'action',
        });
      }
    } catch {
      /* bell/push best-effort only */
    }
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

// Reference documents shared with the invitation (SPOC-side upload).
export async function uploadRefDocs(req, res, next) {
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    if (!req.files?.length) {
      return res.status(400).json({ message: 'No files uploaded.' });
    }
    doc.refDocs.push(...req.files.map((f) => `meetings/${f.filename}`));
    normaliseActionStatuses(doc);
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

// MOM document upload (PDF / Word / Excel). Records the file by name and
// path; counts as a recorded MOM together with discussion points (R8).
export async function uploadMomDoc(req, res, next) {
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    if (doc.status !== 'Held') {
      return res.status(422).json({
        message: 'Attendance, MOM and action items need a held meeting (R7).',
      });
    }
    if (!req.files?.length) {
      return res.status(400).json({ message: 'No files uploaded.' });
    }
    const f = req.files[0];
    doc.momDocPath = `meetings/${f.filename}`;
    doc.momDoc = f.originalname ?? f.filename;
    normaliseActionStatuses(doc);
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    notifyInvitees(doc, `MOM document uploaded: ${doc.title}`, doc.momDoc ?? '').catch(() => {});
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

function fmtDay(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function empLabel(e) {
  if (!e) return '—';
  if (typeof e === 'string') return e;
  return (
    [e.firstName, e.lastName].filter(Boolean).join(' ') ||
    e.empId ||
    e.email ||
    '—'
  );
}

// MOM download as <MOM number>_MOM.txt per Appendix A (E8).
export async function downloadMom(req, res, next) {
  try {
    const doc = await Meeting.findById(req.params.id)
      .populate('project', 'code name jobNumber')
      .populate('invites.employee', 'firstName lastName empId')
      .populate('actions.owner', 'firstName lastName');
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    const mom = doc.mom ?? {};
    const hasMom =
      mom.discussion?.trim() || doc.momDoc;
    if (!hasMom) {
      return res.status(404).json({ message: 'MOM not yet shared.' });
    }
    const att = (inv) => {
      const a = (doc.attendance ?? []).find(
        (x) => String(x.employee?._id ?? x.employee) === String(inv.employee?._id ?? inv.employee),
      );
      if (!a) return 'Not marked';
      if (!a.present) return `Not attended${a.reason ? ` (${a.reason})` : ''}`;
      return 'Attended';
    };
    const lines = [
      'MINUTES OF MEETING',
      '',
      `MOM no.: ${doc.momNo ?? '—'}`,
      `Project: ${doc.project?.jobNumber || doc.project?.code || ''} – ${doc.project?.name ?? ''}`,
      `Meeting: ${doc.title ?? ''}`,
      `Date: ${fmtDay(doc.date)}`,
      `Time: ${[doc.startTime, doc.endTime].filter(Boolean).join('–') || '—'}`,
      `Meeting type: ${doc.type ?? ''} (${doc.category ?? ''})`,
      `Mode: ${doc.mode ?? ''}${doc.mode === 'Online' && doc.link ? ` – ${doc.link}` : ''}${doc.mode !== 'Online' && doc.location ? ` – ${doc.location}` : ''}`,
      `Conducted by: ${doc.conductedBy ?? '—'}`,
      `Organised by (SPOC): ${doc.responsible ?? ''}${doc.responsibleRole ? ` (${doc.responsibleRole})` : ''}`,
      `External participants: ${doc.externalParticipants ?? '—'}`,
      `Services: ${(doc.services ?? []).join(', ')}`,
      ...(doc.reason ? [`Reason (sudden): ${doc.reason}`] : []),
      ...(doc.agenda ? [`Agenda: ${doc.agenda}`] : []),
      '',
      'ATTENDANCE',
      ...doc.invites.map(
        (i) => `- ${empLabel(i.employee)}: ${att(i)}`,
      ),
      ...((doc.participants ?? [])
        .filter((p) => !p.employee)
        .map((p) => `- ${p.name ?? '—'}: Attended`)),
      ...((doc.additionalParticipants ?? [])
        .map((p) => `- ${p.name ?? '—'}${p.organisation ? ` (${p.organisation})` : ''}: Attended`)),
      '',
      'KEY DISCUSSION POINTS',
      mom.discussion?.trim() || '—',
      '',
      'DECISIONS TAKEN',
      mom.decisions?.trim() || '—',
      '',
      'FOLLOW-UP',
      mom.followUp?.trim() || '—',
      ...(mom.nextMeeting
        ? ['', `Next meeting: ${fmtDay(mom.nextMeeting)}`]
        : []),
      '',
      'ACTION ITEMS',
      ...(doc.actions.length === 0
        ? ['—']
        : doc.actions.map(
          (a, i) =>
            `${i + 1}. ${a.text} | ${empLabel(a.owner)} | ${a.priority ?? 'Medium'} | Due ${fmtDay(a.due)} | ${a.status}`,
        )),
      '',
      `MOM document on file: ${doc.momDoc ?? '—'}`,
      '',
    ];
    const filename = `${doc.momNo ?? 'MOM'}_MOM.txt`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    return res.status(200).send(lines.join('\n'));
  } catch (err) {
    return next(err);
  }
}

// Employee availability response (E4–E6).
export async function respondInvite(req, res, next) {
  const parsed = inviteResponseSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: invalidMessage(parsed) });
  }
  try {
    const doc = await Meeting.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    if (!['Scheduled', 'Rescheduled'].includes(doc.status) || doc.category !== 'Scheduled' || new Date(doc.date).toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10)) {
      return res.status(422).json({
        message: 'Availability is asked only for upcoming scheduled meetings.',
      });
    }
    const empId = await myEmployeeId(req.user.id);
    const invite = doc.invites.find(
      (i) => i.employee.toString() === String(empId),
    );
    if (!invite) {
      return res.status(403).json({ message: 'You are not invited.' });
    }
    const target = invite ?? doc.invites[0];
    if (!target) return res.status(404).json({ message: 'No invite found.' });
    if (!INVITE_RESPONSES.includes(parsed.data.response)) {
      return res.status(400).json({ message: 'Invalid response.' });
    }
    target.response = parsed.data.response;
    target.reason = parsed.data.reason;
    target.note = parsed.data.note;
    target.respondedAt = new Date();
    doc.history.push({ by: req.user.id, action: `${req.method} ${req.path}` });
    await doc.save();
    try {
      const responders = await Employee.findById(empId).select('firstName lastName').lean();
      const name = responders
        ? [responders.firstName, responders.lastName].filter(Boolean).join(' ')
        : 'A team member';
      const recipients = spocUserOf(doc).filter((u) => u !== String(req.user.id));
      if (recipients.length > 0) {
        await notify({
          users: recipients,
          project: doc.project,
          link: meetingLink(doc),
          title: `${name} is ${parsed.data.response === 'Available' ? 'available' : 'not available'}: ${doc.title}`,
          detail: parsed.data.response === 'Not Available' && parsed.data.reason
            ? `${parsed.data.reason}${parsed.data.note ? ` — ${parsed.data.note}` : ''}`
            : '',
          type: 'meeting-response',
        });
      }
    } catch {
      /* bell/push best-effort only */
    }
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

export async function getMeeting(req, res, next) {
  try {
    const doc = await Meeting.findById(req.params.id)
      .populate('project', POP_PROJ_FULL)
      .populate('invites.employee', POP_EMP)
      .populate('attendance.employee', POP_EMP)
      // 19 Dec 2026: S41 include SPOC-recorded absent non-invitees.
      .populate('absentees.employee', POP_EMP)
      .populate('participants.employee', POP_EMP)
      .populate('actions.owner', POP_EMP);
    if (!doc) return res.status(404).json({ message: 'Not found.' });
    normaliseActionStatuses(doc);
    return res.status(200).json({ item: doc });
  } catch (err) {
    return next(err);
  }
}

// Absence log (§16.3): built from attendance marked Not attended on held
// meetings — not from availability responses. Blank reasons surface as
// "Not given" on the client so the SPOC can follow up.
export async function absenceLog(req, res, next) {
  try {
    const filter = { status: 'Held' };
    if (req.query.project) filter.project = req.query.project;
    if (req.query.type) filter.type = meetingTypeQuery(req.query.type);
    if (req.query.from || req.query.to) {
      filter.date = {};
      if (req.query.from) filter.date.$gte = new Date(req.query.from);
      if (req.query.to) filter.date.$lte = new Date(req.query.to);
    }
    // mine=true → only the caller's own absences (employee dashboards).
    const mine = req.query.mine === 'true';
    await applyMeetingAudience(filter, req.user, mine);
    const myEmp = mine ? await myEmployeeId(req.user.id) : null;
    if (mine && !myEmp) return res.status(200).json({ items: [], total: 0 });
    const meetings = await Meeting.find(filter)
      .populate('attendance.employee', 'firstName lastName empId designation department')
      // 19 Dec 2026: S41 include SPOC-recorded absent non-invitees.
      .populate('absentees.employee', 'firstName lastName empId designation department')
      .populate('project', 'name code jobNumber')
      .sort({ date: -1 });
    const memberFilter = String(req.query.member ?? '').toLowerCase();
    const serviceFilter = String(req.query.service ?? '').toLowerCase();
    const rows = [];
    for (const m of meetings) {
      for (const a of m.attendance ?? []) {
        if (a.present !== false) continue;
        const emp = a.employee && typeof a.employee === 'object' ? a.employee : null;
        if (mine && String(emp?._id ?? a.employee ?? '') !== myEmp) continue;
        // Directors usually carry no department; group them under "Directors".
        const service = emp?.department || (/director/i.test(emp?.designation ?? '') ? 'Directors' : '');
        if (serviceFilter && String(service).toLowerCase() !== serviceFilter) continue;
        const empId = emp?._id ? String(emp._id) : '';
        if (memberFilter && empId !== memberFilter) continue;
        rows.push({
          meeting: {
            _id: m._id, title: m.title, momNo: m.momNo, date: m.date, startTime: m.startTime, endTime: m.endTime,
            category: m.category, type: m.type, mode: m.mode, link: m.link, location: m.location,
            conductedBy: m.conductedBy, responsible: m.responsible, responsibleRole: m.responsibleRole, services: m.services ?? [], agenda: m.agenda,
          },
          project: m.project,
          date: m.date,
          employee: a.employee,
          service,
          reason: a.reason ?? '',
        });
      }
      // 19 Dec 2026: S41 absentees recorded by SPOC who were not on the invite roster.
      for (const a of m.absentees ?? []) {
        const emp = a.employee && typeof a.employee === 'object' ? a.employee : null;
        if (mine && String(emp?._id ?? a.employee ?? '') !== myEmp) continue;
        const service = emp?.department || (/director/i.test(emp?.designation ?? '') ? 'Directors' : '');
        if (serviceFilter && String(service).toLowerCase() !== serviceFilter) continue;
        const empId = emp?._id ? String(emp._id) : '';
        if (memberFilter && empId !== memberFilter) continue;
        rows.push({
          meeting: {
            _id: m._id, title: m.title, momNo: m.momNo, date: m.date, startTime: m.startTime, endTime: m.endTime,
            category: m.category, type: m.type, mode: m.mode, link: m.link, location: m.location,
            conductedBy: m.conductedBy, responsible: m.responsible, responsibleRole: m.responsibleRole, services: m.services ?? [], agenda: m.agenda,
          },
          project: m.project,
          date: m.date,
          // 19 Dec 2026: S41 typed absentee → { name } (empName falls back to it).
          employee: a.employee ?? { name: a.name ?? '—' },
          service,
          reason: a.reason ?? '',
          recordedBySpoc: true,
        });
      }
    }
    return res.status(200).json({ items: rows, total: rows.length });
  } catch (err) {
    return next(err);
  }
}

export async function downloadMeetingFile(req, res, next) {
  try {
    const doc = await Meeting.findById(req.params.id);
    const stored = req.query.mom === 'true' ? doc?.momDocPath : doc?.refDocs?.[Number(req.query.index)];
    if (!stored) return res.status(404).json({ message: 'File not found.' });
    return sendDownload(res, stored, next);
  } catch (err) { return next(err); }
}
