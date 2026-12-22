import { istDayKey } from '../config/attendance.js';
import { notify, userIdsForEmployees } from '../models/Notification.js';
import { QsAllocation } from '../models/QsAllocation.js';
import { QsWorkItem } from '../models/QsWorkItem.js';
import { ACTION_STATUSES } from '../utils/qsWorkRules.js';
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
    // 22 Dec 2026: QS works requests are reminded per work (runWorks).
    flow: { $ne: 'works' },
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
    if (a.flow === 'works' && ACTION_STATUSES.includes(a.status)) continue;
    for (const f of a.followUps) {
      const eff = f.revisedDue ?? f.due;
      if (f.status !== 'Open' || dayOf(eff) >= today || dayOf(f.overdueNotifiedFor) === dayOf(eff)) continue;
      const claimed = await QsAllocation.updateOne(
        { _id: a._id, followUps: { $elemMatch: { _id: f._id, status: 'Open', overdueNotifiedFor: f.overdueNotifiedFor ?? null } } },
        { $set: { 'followUps.$.overdueNotifiedFor': eff } },
      );
      if (!claimed.modifiedCount) continue;
      // 22 Dec 2026: on a QS works request only the QS Head has this link; the engineer is reminded per work.
      const works = a.flow === 'works';
      const users = await userIdsForEmployees(works ? [a.qsHead] : [f.owner, a.qsTeamLead, a.qsHead]);
      const title = `QS follow-up overdue: ${nameOf(a.project)} (${a.stage})`;
      const detail = `${f.subject || f.remarks || 'Follow-up'} - due ${dayOf(eff)}.`;
      if (users.length) await notify({ users, project: a.project?._id, link: { view: 'qs-head-dashboard', id: a._id }, type: works ? 'qs-works-followup' : 'qs-head-overdue', title, detail });
      await QsAllocation.updateOne({ _id: a._id }, { $push: { log: { action: 'Follow-up became overdue - notified', note: detail, byName: 'System' } } });
      sent += 1;
    }
  }
  return sent;
}

// 22 Dec 2026: QS works. A work due within 2 days reminds its engineer; an overdue one the engineer and
// the QS Head. Once per target date; nothing on held, returned, completed or deleted requests.
const WITH_ENGINEER = ['Not started', 'In progress', 'Revise'];
export async function runWorks(now = new Date()) {
  const today = istDayKey(now);
  const soon = istDayKey(new Date(now.getTime() + 2 * DAY_MS));
  const items = await QsWorkItem.find({ status: { $in: WITH_ENGINEER }, engineer: { $ne: null }, targetDate: { $ne: null, $lte: asDate(soon) } }).lean();
  const due = items.filter((i) => dayOf(dayOf(i.targetDate) < today ? i.overdueNotifiedFor : i.targetNotifiedFor) !== dayOf(i.targetDate));
  if (!due.length) return 0;
  const requests = await QsAllocation.find({ _id: { $in: due.map((i) => i.request) }, flow: 'works', status: { $nin: [...ACTION_STATUSES, 'Cancelled'] } })
    .select('project qsHead number').populate('project', 'name code jobNumber').lean();
  const byId = new Map(requests.map((r) => [String(r._id), r]));
  let sent = 0;
  for (const i of due) {
    const r = byId.get(String(i.request));
    if (!r) continue;
    const target = dayOf(i.targetDate);
    const overdue = target < today;
    const field = overdue ? 'overdueNotifiedFor' : 'targetNotifiedFor';
    const claimed = await QsWorkItem.updateOne(
      { _id: i._id, status: { $in: WITH_ENGINEER }, engineer: i.engineer, targetDate: i.targetDate, [field]: i[field] ?? null },
      { $set: { [field]: i.targetDate } },
    );
    if (!claimed.modifiedCount) continue;
    const when = target === today ? 'today' : `on ${target}`;
    const title = overdue ? `QS work overdue: ${i.workNo} ${i.name}` : `QS work due ${when}: ${i.workNo} ${i.name}`;
    const detail = overdue ? `${nameOf(r.project)} · target ${target} has passed. Explain the delay.` : `${nameOf(r.project)} · submit it before the target date.`;
    const audiences = [{ employee: i.engineer, view: 'my-qs-works', id: i._id }];
    if (overdue) audiences.push({ employee: r.qsHead, view: 'qs-head-dashboard', id: r._id });
    for (const to of audiences) {
      const users = await userIdsForEmployees([to.employee]);
      if (users.length) await notify({ users, project: r.project?._id, link: { view: to.view, id: to.id }, type: overdue ? 'qs-works-overdue' : 'qs-works-due', title, detail });
    }
    await QsAllocation.updateOne({ _id: r._id }, { $push: { log: { action: overdue ? 'Work overdue - notified' : 'Work due reminder sent', workNo: i.workNo, note: `Target: ${target}`, byName: 'System' } } });
    const to = await emailsOf(audiences.map((a) => a.employee));
    if (to.length) await sendMail({ to, subject: title, text: `${title}\n${detail}` }).catch(() => {});
    sent += 1;
  }
  return sent;
}

// Called hourly from taskAlerts.js.
export async function run(now = new Date()) {
  await sweep(now);
  await runWorks(now);
}
