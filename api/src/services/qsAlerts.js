import { istDayKey } from '../config/attendance.js';
import { notify, userIdsForEmployees } from '../models/Notification.js';
import { QsAllocation } from '../models/QsAllocation.js';
import { sendMail } from './mailer.js';
import { User } from '../models/User.js';

// 15 Dec 2026: QS Head dashboard alerts, called hourly from taskAlerts.js.
//  - upcoming deadline: target submission date is today or within 2 days and the BOQ is not submitted
//  - overdue submission: target date has passed and the BOQ is still not submitted
//  - overdue follow-up: an open follow-up's (revised) due date has passed
// Each alert fires once per target / due date (claimed with the date it was sent for,
// like runFollowUpAlerts), so two API instances never double-send.
const DAY_MS = 86400000;
const PRE_SUBMIT = ['Allocated', 'Accepted', 'Not Started', 'In Progress', 'Revision Required'];
const asDate = (day) => new Date(`${day}T00:00:00.000Z`);
const dayOf = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const nameOf = (p) => p?.name || p?.code || '';

async function emailsOf(employeeIds) {
  const users = await User.find({ employee: { $in: employeeIds.filter(Boolean) }, isActive: { $ne: false } }).select('email').lean();
  return users.map((u) => u.email);
}

// Returns how many alerts were sent (the e2e test reads it).
export async function sweep(now = new Date()) {
  const today = istDayKey(now);
  const soon = istDayKey(new Date(now.getTime() + 2 * DAY_MS));
  let sent = 0;

  // Deadlines: one pass over open allocations that still have a target date.
  const allocations = await QsAllocation.find({
    status: { $in: PRE_SUBMIT }, targetSubmissionDate: { $ne: null, $lte: asDate(soon) }, qsTeamLead: { $ne: null },
    $expr: { $ne: ['$overdueNotifiedFor', '$targetSubmissionDate'] },
  }).populate('project', 'name code jobNumber').lean();
  for (const a of allocations) {
    const target = dayOf(a.targetSubmissionDate);
    const overdue = target < today;
    const upcoming = !overdue && target <= soon;
    if (!overdue && !upcoming) continue;
    const field = overdue ? 'overdueNotifiedFor' : 'upcomingNotifiedFor';
    if (dayOf(a[field]) === target) continue;
    const claimed = await QsAllocation.updateOne({ _id: a._id, status: { $in: PRE_SUBMIT }, targetSubmissionDate: a.targetSubmissionDate, [field]: a[field] ?? null }, { $set: { [field]: a.targetSubmissionDate } });
    if (!claimed.modifiedCount) continue;
    const employees = [a.qsTeamLead, ...(a.qsTeam ?? []), ...(overdue ? [a.qsHead] : [])];
    const users = await userIdsForEmployees(employees);
    const project = nameOf(a.project);
    const when = target === today ? 'today' : `on ${target}`;
    const title = overdue ? `BOQ submission overdue: ${project} (${a.stage})` : `BOQ submission due ${when}: ${project} (${a.stage})`;
    const detail = overdue ? `Target submission date ${target} has passed and the BOQ is not submitted.` : 'Submit the BOQ before the target date.';
    if (users.length) {
      await notify({ users, project: a.project?._id, link: { view: 'qs-head-dashboard', id: a._id }, type: overdue ? 'qs-head-overdue' : 'qs-head-deadline', title, detail });
    }
    await QsAllocation.updateOne({ _id: a._id }, { $push: { log: { action: overdue ? 'Became overdue - team notified' : 'Deadline reminder sent', note: `Target: ${target}`, byName: 'System' } } });
    if (overdue) {
      const to = await emailsOf([a.qsTeamLead, a.qsHead]);
      if (to.length) await sendMail({ to, subject: title, text: `${title}\n${detail}` }).catch(() => {});
    }
    sent += 1;
  }

  // Follow-ups: overdue once per (revised) due date.
  const withFollowUps = await QsAllocation.find({
    status: { $nin: ['Completed', 'Cancelled'] },
    followUps: { $elemMatch: { status: 'Open', $or: [{ revisedDue: { $lt: asDate(today) } }, { revisedDue: null, due: { $lt: asDate(today) } }] } },
  }).populate('project', 'name code jobNumber').lean();
  for (const a of withFollowUps) {
    for (const f of a.followUps) {
      const eff = f.revisedDue ?? f.due;
      if (f.status !== 'Open' || dayOf(eff) >= today || dayOf(f.overdueNotifiedFor) === dayOf(eff)) continue;
      const claimed = await QsAllocation.updateOne(
        { _id: a._id, followUps: { $elemMatch: { _id: f._id, status: 'Open', overdueNotifiedFor: f.overdueNotifiedFor ?? null } } },
        { $set: { 'followUps.$.overdueNotifiedFor': eff } },
      );
      if (!claimed.modifiedCount) continue;
      const users = await userIdsForEmployees([f.owner, a.qsTeamLead, a.qsHead]);
      const title = `QS follow-up overdue: ${nameOf(a.project)} (${a.stage})`;
      const detail = `${f.remarks || 'Follow-up'} - due ${dayOf(eff)}.`;
      if (users.length) await notify({ users, project: a.project?._id, link: { view: 'qs-head-dashboard', id: a._id }, type: 'qs-head-overdue', title, detail });
      await QsAllocation.updateOne({ _id: a._id }, { $push: { log: { action: 'Follow-up became overdue - notified', note: detail, byName: 'System' } } });
      sent += 1;
    }
  }
  return sent;
}

// Called hourly from taskAlerts.js.
export async function run(now = new Date()) {
  await sweep(now);
}
