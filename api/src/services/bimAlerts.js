import { istDayKey } from '../config/attendance.js';
import { BimAllocation } from '../models/BimAllocation.js';
import { BimIssue, BIM_ISSUE_DONE } from '../models/BimIssue.js';
import { BimTask, BIM_DONE_STATUSES } from '../models/BimTask.js';
import { Employee } from '../models/Employee.js';
import { notify } from '../models/Notification.js';
import { User } from '../models/User.js';
import { sendMail } from './mailer.js';

// BIM alerts (15 Dec 2026): one place for the DT-MIS bell + email of the BIM TL and BIM Engineer
// dashboards. Event alerts (allocation, assignment, review ...) call notifyEmployees()/notifyUsers() from
// the controllers; run() is the hourly sweep (due soon, overdue, models submitted / resubmitted for
// review, coordination issues raised, overdue issues). Every sweep alert is claimed first and fires once
// per due date / submission / issue, like runFollowUpAlerts.
const DAY_MS = 24 * 3600 * 1000;
const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const id = (v) => String(v?._id ?? v ?? '');
const FINISHED = [...BIM_DONE_STATUSES, 'On Hold'];

async function send(emails, subject, text) {
  if (!emails.length) return;
  await sendMail({ to: emails, subject: `DT-MIS: ${subject}`, text }).catch(() => {});
}

// Bell + email for Employee ids (skips ids without a login / email). `view` is the screen the bell opens.
export async function notifyEmployees(employeeIds, { title, detail, project, view = 'bim-engineer', type = 'bim', mail = true }) {
  const ids = [...new Set((employeeIds ?? []).map(id).filter((v) => /^[0-9a-fA-F]{24}$/.test(v)))];
  if (!ids.length) return 0;
  const [users, employees] = await Promise.all([
    User.find({ employee: { $in: ids }, isActive: { $ne: false } }).select('_id').lean(),
    Employee.find({ _id: { $in: ids } }).select('email').lean(),
  ]);
  if (users.length) await notify({ users: users.map((u) => u._id), project, link: { view }, type, title, detail }).catch(() => {});
  if (mail) await send(employees.map((e) => e.email).filter(Boolean), title, [title, '', detail ?? '', '', 'Open DT-MIS to take action.'].join('\n'));
  return users.length;
}

// Bell + email for User ids (directors the TL escalates to).
export async function notifyUsers(userIds, { title, detail, project, view = 'bim-tl', type = 'bim', mail = true }) {
  const ids = [...new Set((userIds ?? []).map(id).filter(Boolean))];
  if (!ids.length) return 0;
  await notify({ users: ids, project, link: { view }, type, title, detail }).catch(() => {});
  if (mail) {
    const users = await User.find({ _id: { $in: ids } }).select('email').lean();
    await send(users.map((u) => u.email).filter(Boolean), title, [title, '', detail ?? '', '', 'Open DT-MIS to take action.'].join('\n'));
  }
  return ids.length;
}

const leadsOf = async (allocationIds) => {
  const rows = await BimAllocation.find({ _id: { $in: allocationIds } }).select('lead').lean();
  return new Map(rows.map((a) => [id(a._id), a.lead]));
};

async function taskDueAlerts(now) {
  const today = istDayKey(now);
  const tomorrow = istDayKey(new Date(now.getTime() + DAY_MS));
  // Only tasks due by tomorrow whose overdue notice has not gone out for this due date.
  const horizon = new Date(new Date(`${tomorrow}T00:00:00.000Z`).getTime() + DAY_MS);
  const tasks = await BimTask.find({ status: { $nin: FINISHED }, dueDate: { $ne: null, $lt: horizon }, $expr: { $ne: ['$overdueNotifiedFor', '$dueDate'] } })
    .populate('project', 'name code jobNumber').lean();
  const leads = await leadsOf([...new Set(tasks.map((t) => id(t.allocation)))]);
  let sent = 0;
  for (const t of tasks) {
    const due = dayOf(t.dueDate);
    const kind = due < today ? 'overdue' : due <= tomorrow ? 'soon' : null;
    if (!kind) continue;
    const field = kind === 'overdue' ? 'overdueNotifiedFor' : 'dueSoonNotifiedFor';
    if (dayOf(t[field]) === due) continue;
    const claimed = await BimTask.updateOne({ _id: t._id, [field]: t[field] ?? null }, { $set: { [field]: t.dueDate } });
    if (!claimed.modifiedCount) continue;
    const project = t.project?.name || t.project?.code || '';
    const label = `${t.activity}${project ? ` (${project})` : ''}`;
    if (kind === 'soon') {
      const when = due === today ? 'today' : 'tomorrow';
      await notifyEmployees([t.assignee], { title: `BIM task due ${when}: ${label}`, detail: `Due ${due}. Submit the model for review before the due date.`, project: t.project?._id, type: 'bim-task-due-soon' });
    } else {
      await notifyEmployees([t.assignee], { title: `BIM task overdue: ${label}`, detail: `Due ${due}; not yet approved.`, project: t.project?._id, type: 'bim-task-overdue' });
      await notifyEmployees([leads.get(id(t.allocation))], { title: `BIM task overdue: ${label}`, detail: `Assigned to ${t.assigneeName || 'the team'}; due ${due}.`, project: t.project?._id, view: 'bim-tl', type: 'bim-task-overdue' });
    }
    sent += 1;
  }
  return sent;
}

async function submissionAlerts(now) {
  const tasks = await BimTask.find({ submissions: { $elemMatch: { notifiedAt: null } } })
    .populate('project', 'name code jobNumber').lean();
  const leads = await leadsOf([...new Set(tasks.map((t) => id(t.allocation)))]);
  let sent = 0;
  for (const t of tasks) {
    for (const s of t.submissions.filter((x) => !x.notifiedAt)) {
      const claimed = await BimTask.updateOne({ _id: t._id, submissions: { $elemMatch: { _id: s._id, notifiedAt: null } } }, { $set: { 'submissions.$.notifiedAt': now } });
      // Already reviewed by the TL (e.g. within the hour): nothing to announce.
      if (!claimed.modifiedCount || s.reviewedAt) continue;
      const resub = s.version > 1;
      const project = t.project?.name || t.project?.code || '';
      await notifyEmployees([leads.get(id(t.allocation))], {
        title: `Model ${resub ? 'resubmitted' : 'submitted'} for review: ${t.activity}${project ? ` (${project})` : ''}`,
        detail: `${t.assigneeName || 'BIM team member'} · version ${s.version}${s.remarks ? ` · ${s.remarks}` : ''}`,
        project: t.project?._id, view: 'bim-tl', type: resub ? 'bim-model-resubmitted' : 'bim-model-submitted',
      });
      sent += 1;
    }
  }
  return sent;
}

async function issueAlerts(now) {
  const today = istDayKey(now);
  let sent = 0;
  const raised = await BimIssue.find({ raisedNotifiedAt: null }).populate('project', 'name code jobNumber').lean();
  const leads = await leadsOf([...new Set(raised.map((i) => id(i.allocation)).filter(Boolean))]);
  for (const i of raised) {
    const claimed = await BimIssue.updateOne({ _id: i._id, raisedNotifiedAt: null }, { $set: { raisedNotifiedAt: now } });
    if (!claimed.modifiedCount) continue;
    const project = i.project?.name || i.project?.code || '';
    await notifyEmployees([leads.get(id(i.allocation))], { title: `Coordination issue raised: ${i.number}${project ? ` (${project})` : ''}`, detail: `${i.type} · ${i.element || 'element not given'} · by ${i.raisedByName || 'BIM team'}`, project: i.project?._id, view: 'bim-tl', type: 'bim-issue-raised' });
    if (i.assignee) await notifyEmployees([i.assignee], { title: `Coordination issue assigned to you: ${i.number}`, detail: i.description.slice(0, 200), project: i.project?._id, type: 'bim-issue-assigned' });
    sent += 1;
  }
  const late = await BimIssue.find({ status: { $nin: BIM_ISSUE_DONE }, dueDate: { $lt: new Date(`${today}T00:00:00.000Z`) }, $expr: { $ne: ['$overdueNotifiedFor', '$dueDate'] } }).populate('project', 'name code jobNumber').lean();
  const lateLeads = await leadsOf([...new Set(late.map((i) => id(i.allocation)).filter(Boolean))]);
  for (const i of late) {
    if (dayOf(i.overdueNotifiedFor) === dayOf(i.dueDate)) continue;
    const claimed = await BimIssue.updateOne({ _id: i._id, overdueNotifiedFor: i.overdueNotifiedFor ?? null }, { $set: { overdueNotifiedFor: i.dueDate } });
    if (!claimed.modifiedCount) continue;
    const project = i.project?.name || i.project?.code || '';
    const detail = `${i.type} · ${i.element || ''} · due ${dayOf(i.dueDate)} · ${i.status}`;
    const title = `Unresolved coordination issue overdue: ${i.number}${project ? ` (${project})` : ''}`;
    await notifyEmployees([i.assignee], { title, detail, project: i.project?._id, type: 'bim-issue-overdue' });
    await notifyEmployees([lateLeads.get(id(i.allocation))], { title, detail, project: i.project?._id, view: 'bim-tl', type: 'bim-issue-overdue' });
    sent += 1;
  }
  return sent;
}

// The sweep; returns how many alerts it sent. Never throws.
export async function runSweep(now = new Date()) {
  let sent = 0;
  for (const part of [taskDueAlerts, submissionAlerts, issueAlerts]) {
    try { sent += await part(now); } catch { /* one failing sweep must not stop the others */ }
  }
  return sent;
}

// Hourly entry point called from taskAlerts.js (contract: async run(), no return value).
export async function run() {
  await runSweep();
}
