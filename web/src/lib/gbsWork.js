// 29 Dec 2026: the pure parts of the Green Building daily work form: blocks, the checks with their messages, the week total.
import { MAX_DAY_HOURS, addDays, isDay } from './gbsRules.js';

export const REMARKS_MAX = 1000;
export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const hoursText = (n) => `${round2(n)} ${round2(n) === 1 ? 'hour' : 'hours'}`;
let counter = 0;
const uid = () => `k${++counter}`;
export const emptyRevision = () => ({ no: '', requestedBy: '', reason: '' });
export const newActivity = (activities) => ({ key: uid(), activity: activities[0] ?? '', hours: '', remarks: '' });
export const newBlock = (activities) => ({ key: uid(), project: '', service: '', task: '', taskTitle: '', progress: '', revision: emptyRevision(), activities: [newActivity(activities)] });
export const isUntouched = (b) => !b.project && !b.service && !b.task && b.activities.every((a) => !a.hours && !a.remarks);

// The saved rows of one day become blocks: following rows with the same project, service, task and revision share one.
export function blocksFromRows(rows, activities) {
  const blocks = [];
  for (const r of rows) {
    const revision = r.revision ?? emptyRevision();
    const sig = JSON.stringify([r.projectId, r.service, r.taskKey ?? '', r.progress ?? '', revision.no, revision.requestedBy, revision.reason]);
    const activity = { key: uid(), activity: r.activity, hours: String(r.hours), remarks: r.remarks };
    const last = blocks[blocks.length - 1];
    if (last && last.sig === sig) last.activities.push(activity);
    else blocks.push({ key: uid(), sig, project: r.projectId, projectName: r.projectName, service: r.service, task: r.taskKey ?? '', taskTitle: r.taskTitle ?? '', progress: r.progress === null || r.progress === undefined ? '' : String(r.progress), revision: { no: revision.no, requestedBy: revision.requestedBy, reason: revision.reason }, activities: [activity] });
  }
  return blocks.length ? blocks : [newBlock(activities)];
}

// What to correct, next to the field. `at` names the field the message belongs to; the list is in screen order.
export function check(date, blocks, today, other) {
  const errors = [];
  const add = (at, message) => errors.push({ at, message });
  if (!date) add('date', 'Choose the work date.');
  else if (!isDay(date)) add('date', 'Enter the work date as a valid date.');
  else if (date > today) add('date', 'The work date cannot be in the future. Choose today or an earlier date.');
  let total = 0;
  for (const b of blocks) {
    if (!b.project) add(`${b.key}:project`, 'Choose the project.');
    if (!b.service) add(`${b.key}:service`, 'Choose the service.');
    if (b.task && String(b.progress).trim() !== '') {
      const n = Number(b.progress);
      if (!Number.isInteger(n) || n < 0 || n > 100) add(`${b.key}:progress`, 'Enter the task progress as a whole number from 0 to 100.');
    }
    for (const a of b.activities) {
      const text = String(a.hours).trim();
      const n = Number(text);
      if (text === '') add(`${a.key}:hours`, 'Enter the hours worked.');
      else if (!Number.isFinite(n)) add(`${a.key}:hours`, 'Enter the hours as a number, for example 2.5.');
      else if (n <= 0) add(`${a.key}:hours`, 'Enter the hours as more than 0.');
      else if (n > MAX_DAY_HOURS) add(`${a.key}:hours`, `A day cannot have more than ${MAX_DAY_HOURS} hours. Reduce these hours.`);
      else total += n;
      const remarks = a.remarks.trim();
      if (!remarks) add(`${a.key}:remarks`, 'Enter the daily update / remarks.');
      else if (remarks.length > REMARKS_MAX) add(`${a.key}:remarks`, `Keep the daily update / remarks within 1,000 characters. It is ${remarks.length} now: remove ${remarks.length - REMARKS_MAX}.`);
    }
  }
  if (round2(total + other) > MAX_DAY_HOURS && !errors.some((e) => e.at.endsWith(':hours'))) {
    add('total', `The total would be ${hoursText(total + other)}${other ? `, including ${hoursText(other)} already logged through the other DT-MIS form` : ''}. A day cannot have more than ${MAX_DAY_HOURS} hours: reduce the hours by ${round2(total + other - MAX_DAY_HOURS)}.`);
  }
  return errors;
}


// Monday to today of the same week, from the hours of each day.
export function weekHours(dayHours = {}, today) {
  const back = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(today, -back);
  return Object.entries(dayHours).filter(([d]) => d >= start && d <= today).reduce((n, [, h]) => n + h, 0);
}
