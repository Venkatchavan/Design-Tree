import { z } from 'zod';
import { istDayKey } from '../config/attendance.js';
import { FOLLOW_UP_KINDS, FOLLOW_UP_STATUSES, SpocFollowUp } from '../models/SpocFollowUp.js';
import { notify } from '../models/Notification.js';
import { projectScopeIds } from '../utils/projectScope.js';

// 03 Dec 2026: SPOC due dates (meeting commitments, revision follow-ups,
// submission follow-ups) under a project's Pending & follow-up tab.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const id = z.string().regex(/^[0-9a-fA-F]{24}$/);
const createSchema = z.object({
  project: id,
  kind: z.enum(FOLLOW_UP_KINDS),
  item: z.string().trim().min(1, 'Describe the commitment or follow-up.').max(1000),
  party: z.string().trim().max(120).optional(),
  service: z.string().trim().max(60).optional(),
  meetingDate: z.string().regex(DAY).optional().or(z.literal('')),
  dueDate: z.string().regex(DAY, 'Enter the due date.'),
}).strict();
const updateSchema = z.object({
  dueDate: z.string().regex(DAY).optional(),
  status: z.enum(FOLLOW_UP_STATUSES).optional(),
  note: z.string().trim().max(500).optional(),
}).strict();

async function visible(user, project) {
  const ids = await projectScopeIds(user);
  return !ids || ids.includes(String(project));
}
const asDate = (day) => new Date(`${day}T00:00:00.000Z`);
const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const issue = (err) => err.issues?.[0]?.message ?? 'Invalid follow-up.';

export async function listFollowUps(req, res, next) {
  try {
    const project = String(req.query.project ?? '');
    if (!/^[0-9a-fA-F]{24}$/.test(project)) return res.status(400).json({ message: 'Project is required.' });
    if (!(await visible(req.user, project))) return res.status(404).json({ message: 'Project not found.' });
    const items = await SpocFollowUp.find({ project })
      .sort({ status: -1, dueDate: 1, _id: 1 })
      .populate('createdBy', 'name')
      .populate('log.by', 'name')
      .lean();
    return res.json({ items, total: items.length, today: istDayKey() });
  } catch (err) { return next(err); }
}

export async function createFollowUp(req, res, next) {
  try {
    const parsed = createSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const b = parsed.data;
    if (!(await visible(req.user, b.project))) return res.status(404).json({ message: 'Project not found.' });
    const doc = await SpocFollowUp.create({
      project: b.project,
      kind: b.kind,
      item: b.item,
      party: b.party || undefined,
      service: b.service || undefined,
      meetingDate: b.meetingDate ? asDate(b.meetingDate) : undefined,
      dueDate: asDate(b.dueDate),
      createdBy: req.user.id,
      log: [{ by: req.user.id, text: `${b.kind} recorded · due ${b.dueDate}` }],
    });
    return res.status(201).json({ item: doc });
  } catch (err) { return next(err); }
}

export async function updateFollowUp(req, res, next) {
  try {
    const parsed = updateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ message: issue(parsed.error) });
    const doc = await SpocFollowUp.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: 'Follow-up not found.' });
    if (!(await visible(req.user, doc.project))) return res.status(404).json({ message: 'Follow-up not found.' });
    const { dueDate, status, note } = parsed.data;
    const lines = [];
    if (dueDate && dueDate !== dayOf(doc.dueDate)) {
      if (!note) return res.status(400).json({ message: 'Give a reason for moving the due date.' });
      lines.push(`Due date moved ${dayOf(doc.dueDate)} → ${dueDate}`);
      doc.dueDate = asDate(dueDate);
      doc.dueSoonLoggedAt = null;
      doc.overdueLoggedAt = null;
    }
    if (status && status !== doc.status) {
      lines.push(status === 'Done' ? 'Marked done' : 'Reopened');
      doc.status = status;
      doc.doneAt = status === 'Done' ? new Date() : undefined;
    }
    if (!lines.length && !note) return res.status(400).json({ message: 'Nothing to update.' });
    doc.log.push({ by: req.user.id, text: [lines.join(' · '), note].filter(Boolean).join(' — ') });
    await doc.save();
    return res.json({ item: doc });
  } catch (err) { return next(err); }
}

// Hourly sweep (services/taskAlerts.js): log + bell the SPOC once when an open
// item is due tomorrow or today, and once when its due date has passed.
export async function runFollowUpAlerts(now = new Date()) {
  const today = istDayKey(now);
  const tomorrow = istDayKey(new Date(now.getTime() + DAY_MS));
  const items = await SpocFollowUp.find({
    status: 'Open',
    dueDate: { $lte: asDate(tomorrow) },
    $or: [{ dueSoonLoggedAt: null }, { overdueLoggedAt: null }],
  }).populate('project', 'name code').lean();
  let sent = 0;
  for (const f of items) {
    const due = dayOf(f.dueDate);
    const kind = due < today ? 'overdue' : 'soon';
    const field = kind === 'overdue' ? 'overdueLoggedAt' : 'dueSoonLoggedAt';
    if (f[field]) continue;
    const text = kind === 'overdue' ? `Overdue — due date ${due} has passed` : due === today ? 'Due today' : 'Due tomorrow';
    // Claim first so two API instances never double-log.
    const claimed = await SpocFollowUp.updateOne(
      { _id: f._id, [field]: null, status: 'Open' },
      { $set: { [field]: now, ...(kind === 'overdue' && !f.dueSoonLoggedAt ? { dueSoonLoggedAt: now } : {}) }, $push: { log: { at: now, text, auto: true } } },
    );
    if (!claimed.modifiedCount) continue;
    if (f.createdBy) {
      await notify({
        users: [f.createdBy],
        project: f.project?._id,
        link: { view: 'project-detail', id: String(f.project?._id ?? f.project) },
        type: kind === 'overdue' ? 'follow-up-overdue' : 'follow-up-due',
        title: `${text}: ${f.kind}${f.project?.name ? ` (${f.project.name})` : ''}`,
        detail: f.item,
      }).catch(() => {});
    }
    sent += 1;
  }
  return sent;
}
