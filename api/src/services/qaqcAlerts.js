import { istDayKey } from '../config/attendance.js';
import { QAQC_APPROVER_EMAILS } from '../config/qaqc.js';
import { Discrepancy } from '../models/Discrepancy.js';
import { Employee } from '../models/Employee.js';
import { notify, userIdsForEmployees } from '../models/Notification.js';
import { QaqcAllocation } from '../models/QaqcAllocation.js';
import { SiteVisit } from '../models/SiteVisit.js';
import { User } from '../models/User.js';
import { sendMail } from './mailer.js';
import { QAQC_DEPT } from '../utils/qaqcScope.js';

// 15 Dec 2026: QA/QC notifications (QA/QC TL doc section 9) and the hourly sweep
// for approaching / overdue follow-ups. Each reminder is claimed on the record
// first (soonNotifiedFor / overdueNotifiedFor hold the date it was sent for), so a
// second sweep, or a second API instance, never repeats it.
const DAY_MS = 86400000;
const sid = (v) => String(v?._id ?? v ?? '');
const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const OPEN_OBSERVATION = ['Open', 'In Progress', 'Under Review', 'Action Assigned', 'Rectification in Progress'];

// Logins of the QA/QC Team Leads (department QA/QC, "lead" designation).
export async function qaqcLeadUserIds() {
  const [leads, approvers] = await Promise.all([
    Employee.find({ status: { $ne: 'Exited' }, department: QAQC_DEPT, designation: /\blead\b/i }).select('_id').lean(),
    // 19 Dec 2026: also the approvers named by email on the allow-list.
    User.find({ email: { $in: QAQC_APPROVER_EMAILS }, isActive: { $ne: false } }).select('_id').lean(),
  ]);
  return [...new Set([...(await userIdsForEmployees(leads.map((e) => e._id))), ...approvers.map((u) => String(u._id))])];
}

// Logins with the QA/QC Specifications Head role (final approval of forwarded reports).
export async function qaqcHeadUserIds() {
  const heads = await User.find({ role: 'qaqc_head', isActive: { $ne: false } }).select('_id').lean();
  return heads.map((u) => String(u._id));
}

// Bell notification (+ optional email) to logins and / or employees; never to `except`.
export async function tell({ users = [], employees = [], project, title, detail, view = 'work-tracking', type, mail = false, except } = {}) {
  const ids = new Set([...users.map(sid), ...(await userIdsForEmployees(employees))].filter(Boolean));
  if (except) ids.delete(sid(except));
  if (!ids.size) return 0;
  await notify({ users: [...ids], project, link: { view }, type, title, detail }).catch(() => {});
  if (mail) {
    const people = await User.find({ _id: { $in: [...ids] } }).select('email').lean();
    await sendMail({ to: people.map((u) => u.email), subject: `DT-MIS: ${title}`, text: [title, '', detail ?? '', '', 'Open DT-MIS to take action.'].filter((l, i) => l || i).join('\n') }).catch(() => {});
  }
  return ids.size;
}

const projectLabel = (p) => p?.name || p?.code || '';
const when = (due, today, tomorrow) => (due === today ? 'today' : due === tomorrow ? 'tomorrow' : `on ${due}`);

// Claim a reminder on a record: succeeds once per date value.
async function claim(Model, doc, dateField, claimField) {
  const done = await Model.updateOne(
    { _id: doc._id, [dateField]: doc[dateField], [claimField]: doc[claimField] ?? null },
    { $set: { [claimField]: doc[dateField] } },
  );
  return !!done.modifiedCount;
}

// One sweep; returns how many reminders were sent (0 on a repeat).
export async function sweep(now = new Date()) {
  const today = istDayKey(now);
  const tomorrow = istDayKey(new Date(now.getTime() + DAY_MS));
  const leadUsers = await qaqcLeadUserIds();
  // Only dates up to tomorrow are ever announced; overdue ones once per date.
  const horizon = new Date(new Date(`${tomorrow}T00:00:00.000Z`).getTime() + DAY_MS);
  let sent = 0;

  // Visit follow-up dates (engineer and Team Lead).
  const visits = await SiteVisit.find({ nextFollowUpDate: { $ne: null, $lt: horizon }, followUpDone: { $ne: true }, employee: { $ne: null }, $expr: { $ne: ['$overdueNotifiedFor', '$nextFollowUpDate'] } }).populate('project', 'name code jobNumber').lean();
  for (const v of visits) {
    const due = dayOf(v.nextFollowUpDate);
    const overdue = due < today;
    if (!overdue && due > tomorrow) continue;
    const field = overdue ? 'overdueNotifiedFor' : 'soonNotifiedFor';
    if (dayOf(v[field]) === due || !(await claim(SiteVisit, v, 'nextFollowUpDate', field))) continue;
    const title = overdue ? `Overdue follow-up: ${projectLabel(v.project)}` : `Follow-up due ${when(due, today, tomorrow)}: ${projectLabel(v.project)}`;
    await tell({ employees: [v.employee], users: leadUsers, project: v.project?._id, title, detail: `${v.activityType || v.visitType}${v.siteArea ? ` · ${v.siteArea}` : ''} · follow-up date ${due}`, view: 'qaqc-tl', type: overdue ? 'qaqc-follow-up-overdue' : 'qaqc-follow-up-soon', mail: overdue });
    sent += 1;
  }

  // Rectification target dates and re-inspection dates of open observations.
  const observations = await Discrepancy.find({ qaqc: true, status: { $in: [...OPEN_OBSERVATION, 'Awaiting Re-inspection'] }, $or: [{ targetDate: { $ne: null, $lt: horizon } }, { reinspectionDate: { $ne: null, $lt: horizon } }] }).populate('project', 'name code jobNumber').lean();
  for (const o of observations) {
    const people = [o.assignee, o.raisedByEmployee].filter(Boolean);
    const due = dayOf(o.targetDate);
    if (due && OPEN_OBSERVATION.includes(o.status) && due <= tomorrow) {
      const overdue = due < today;
      const field = overdue ? 'overdueNotifiedFor' : 'soonNotifiedFor';
      if (dayOf(o[field]) !== due && await claim(Discrepancy, o, 'targetDate', field)) {
        const title = overdue ? `Overdue follow-up: rectification of ${o.discId || 'observation'} (${projectLabel(o.project)})` : `Rectification due ${when(due, today, tomorrow)}: ${o.discId || 'observation'} (${projectLabel(o.project)})`;
        await tell({ employees: people, users: leadUsers, project: o.project?._id, title, detail: `${String(o.issue).slice(0, 200)} · target date ${due}`, view: 'qaqc-tl', type: overdue ? 'qaqc-follow-up-overdue' : 'qaqc-rectification-due', mail: overdue });
        sent += 1;
      }
    }
    const reinspect = dayOf(o.reinspectionDate);
    if (reinspect && reinspect <= tomorrow && dayOf(o.reinspectionNotifiedFor) !== reinspect && await claim(Discrepancy, o, 'reinspectionDate', 'reinspectionNotifiedFor')) {
      await tell({ employees: people, users: leadUsers, project: o.project?._id, title: `Re-inspection ${reinspect < today ? 'overdue' : `due ${when(reinspect, today, tomorrow)}`}: ${o.discId || 'observation'} (${projectLabel(o.project)})`, detail: String(o.issue).slice(0, 200), view: 'qaqc-tl', type: reinspect < today ? 'qaqc-follow-up-overdue' : 'qaqc-reinspection', mail: reinspect < today });
      sent += 1;
    }
  }

  // Target inspection dates of allocated projects.
  const allocations = await QaqcAllocation.find({ status: { $in: ['Allocated', 'Under Inspection'] }, targetInspectionDate: { $ne: null, $lt: horizon }, $expr: { $ne: ['$overdueNotifiedFor', '$targetInspectionDate'] } }).populate('project', 'name code jobNumber').lean();
  for (const a of allocations) {
    const due = dayOf(a.targetInspectionDate);
    const overdue = due < today;
    if (!overdue && due > tomorrow) continue;
    const field = overdue ? 'overdueNotifiedFor' : 'soonNotifiedFor';
    if (dayOf(a[field]) === due || !(await claim(QaqcAllocation, a, 'targetInspectionDate', field))) continue;
    await tell({ employees: (a.engineers ?? []).map((e) => e.employee), users: leadUsers, project: a.project?._id, title: overdue ? `Overdue follow-up: inspection of ${projectLabel(a.project)}` : `Site inspection due ${when(due, today, tomorrow)}: ${projectLabel(a.project)}`, detail: `Target inspection date ${due}`, view: 'qaqc-tl', type: overdue ? 'qaqc-follow-up-overdue' : 'qaqc-follow-up-soon', mail: overdue });
    sent += 1;
  }

  // Reports still waiting for the Team Lead a day after submission: one reminder per submission.
  const waiting = await SiteVisit.find({ approvalStatus: 'Submitted', submittedAt: { $lte: new Date(now.getTime() - DAY_MS) } }).populate('project', 'name code jobNumber').lean();
  for (const v of waiting) {
    const revision = v.revision ?? 0;
    const claimed = await SiteVisit.updateOne({ _id: v._id, approvalStatus: 'Submitted', revision: v.revision, approvalNotifiedFor: { $ne: revision } }, { $set: { approvalNotifiedFor: revision } });
    if (!claimed.modifiedCount) continue;
    await tell({ users: leadUsers, project: v.project?._id, title: `Inspection report pending approval: ${projectLabel(v.project)}`, detail: `${v.visitId || ''} submitted ${dayOf(v.submittedAt)}; awaiting your review.`, view: 'qaqc-tl', type: 'qaqc-approval-pending' });
    sent += 1;
  }
  return sent;
}

// Called hourly from taskAlerts.js.
export async function run() {
  await sweep();
}
