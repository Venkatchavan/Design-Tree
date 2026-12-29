// 29 Dec 2026: Green Building daily work. It is the SAME record as the DT-MIS daily work form: one WorkEntry per
// activity, so hours are entered once (spec section 9, point 1). Rows saved here carry a `gbs` sub-document.
// Saving a day replaces that person's rows of that date that have `gbs` (rule 8); rows logged through the other
// DT-MIS form stay and count in the 24 h total.
import mongoose from 'mongoose';
import { nextNumber } from '../../models/Counter.js';
import { Project } from '../../models/Project.js';
import { WorkEntry } from '../../models/WorkEntry.js';
import { MAX_DAY_HOURS, addDays, fmtDay, isDay, istDay } from '../../utils/gbsRules.js';
import { workSchema } from '../../validation/gbs.schema.js';
import { fail, getMaster, id, parse } from './core.js';
import { memberProjectIds } from './views.js';
import { loadWorld } from './world.js';

const startOf = (day) => new Date(`${day}T00:00:00.000Z`);
const within = (day) => ({ $gte: startOf(day), $lt: startOf(addDays(day, 1)) });
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const hoursOf = (e) => (e.hours ?? 0) + (e.otherHours ?? []).reduce((s, o) => s + (o.hours ?? 0), 0);
const dayKey = (e) => e.date.toISOString().slice(0, 10);

// One person-and-date is saved at a time, so two saves cannot both replace the same old rows.
const tails = new Map();
async function serial(key, fn) {
  const before = tails.get(key) ?? Promise.resolve();
  let release;
  const tail = before.then(() => new Promise((r) => { release = r; }));
  tails.set(key, tail);
  await before;
  try { return await fn(); } finally { release(); if (tails.get(key) === tail) tails.delete(key); }
}

async function viewRows(entries, master) {
  const titles = new Map(master.stages.flatMap((s) => s.tasks.map((t) => [t.key, t])));
  const stages = new Map(master.stages.map((s) => [s.no, s.name]));
  const projects = new Map((await Project.find({ _id: { $in: entries.map((e) => e.project) } }).select('name').lean()).map((p) => [id(p), p.name]));
  return entries.filter((e) => e.gbs).sort((a, b) => (a.gbs.order ?? 0) - (b.gbs.order ?? 0) || String(a._id).localeCompare(String(b._id))).map((e) => ({
    id: id(e), refNo: e.refNo, wuNo: e.wuNo ?? '', date: dayKey(e), projectId: id(e.project), projectName: projects.get(id(e.project)) ?? '',
    service: e.gbs.service ?? '', taskKey: e.gbs.taskKey ?? null, taskTitle: titles.get(e.gbs.taskKey)?.title ?? '', taskStage: e.gbs.taskStage ?? null, taskStageName: stages.get(e.gbs.taskStage) ?? '',
    progress: e.progressPct ?? null, activity: e.taskActivity ?? '', hours: e.hours, remarks: e.notes ?? '',
    revision: e.type === 'Revision' ? { no: e.gbs.revisionNo ?? '', requestedBy: e.gbs.requestedBy ?? '', reason: e.gbs.reason ?? '' } : null,
    status: e.status, locked: e.status === 'Approved',
  }));
}

// The day as the form shows it: the Green Building rows, and the whole day's hours from both DT-MIS forms.
export async function dayView(ctx, day) {
  const entries = await WorkEntry.find({ employee: ctx.employeeId, date: within(day) }).sort({ createdAt: 1, _id: 1 }).lean();
  const rows = await viewRows(entries, await getMaster());
  const gbsHours = round2(rows.reduce((s, r) => s + r.hours, 0));
  const totalHours = round2(entries.reduce((s, e) => s + hoursOf(e), 0));
  return { date: day, totalHours, gbsHours, otherHours: round2(totalHours - gbsHours), locked: rows.some((r) => r.locked), rows };
}

export async function recent(ctx, from, to) {
  const end = to ?? istDay();
  const start = from ?? addDays(end, -13);
  if (!isDay(start) || !isDay(end)) throw fail(400, 'Enter the dates as YYYY-MM-DD.');
  if (start > end) throw fail(400, 'The from date cannot be after the to date.');
  if ((Date.parse(end) - Date.parse(start)) / 86400000 > 92) throw fail(400, 'Choose a period of at most three months.');
  const entries = await WorkEntry.find({ employee: ctx.employeeId, date: { $gte: startOf(start), $lt: startOf(addDays(end, 1)) } }).sort({ date: -1, createdAt: 1, _id: 1 }).lean();
  const rows = await viewRows(entries, await getMaster());
  const days = new Map();
  for (const e of entries) {
    const d = days.get(dayKey(e)) ?? { date: dayKey(e), totalHours: 0, rows: [] };
    d.totalHours = round2(d.totalHours + hoursOf(e));
    days.set(d.date, d);
  }
  for (const r of rows) days.get(r.date).rows.push(r);
  // dayHours: the hours of every day in the period from both DT-MIS forms, for the week total on the Daily Work page.
  return { from: start, to: end, dayHours: Object.fromEntries([...days.values()].map((d) => [d.date, d.totalHours])), days: [...days.values()].filter((d) => d.rows.length).sort((a, b) => b.date.localeCompare(a.date)) };
}

export async function saveDay(ctx, day, body) {
  if (!isDay(day)) throw fail(400, 'Enter the work date as YYYY-MM-DD.');
  if (day > istDay()) throw fail(400, 'The work date cannot be in the future. Choose today or an earlier date.');
  const { entries } = parse(workSchema, body);
  return serial(`${ctx.employeeId}:${day}`, async () => {
    const master = await getMaster();
    const existing = await WorkEntry.find({ employee: ctx.employeeId, date: within(day) }).lean();
    const old = existing.filter((e) => e.gbs);
    const others = existing.filter((e) => !e.gbs);
    const approved = old.find((e) => e.status === 'Approved');
    if (approved) throw fail(409, `The entry of ${fmtDay(day)} has been approved by your Team Lead and cannot be changed or replaced. Ask your Team Lead if it needs to change.`);
    // A project or task that was valid when the day was first saved stays allowed for that row.
    const oldProjects = new Set(old.map((e) => id(e.project)));
    const oldTasks = new Set(old.filter((e) => e.gbs.taskKey).map((e) => `${id(e.project)}|${e.gbs.taskKey}`));
    const mine = new Set(await memberProjectIds(ctx.employeeId));
    const world = await loadWorld({ projectIds: [...new Set(entries.map((e) => e.project))].filter((p) => mine.has(p) || oldProjects.has(p)) });
    const items = new Map(world.items.map((i) => [id(i.gp.project), i]));
    const docs = entries.map((e, index) => {
      const at = (msg) => fail(400, `Activity ${index + 1}: ${msg}`);
      const item = items.get(e.project);
      if (!item || !(mine.has(e.project) || oldProjects.has(e.project))) throw at('Choose one of your own Green Building projects.');
      if (!oldProjects.has(e.project) && (item.gp.onHold || item.gp.completedAt)) throw at(`${item.proj.name} is ${item.gp.completedAt ? 'completed' : 'on hold'}. Choose an active project.`);
      if (!master.services.includes(e.service)) throw at('Choose the service from the list.');
      if (!master.activities.includes(e.activity)) throw at('Choose the activity from the list.');
      if (!(e.hours > 0)) throw at('Enter the hours as more than 0.');
      if (e.hours > MAX_DAY_HOURS) throw at(`A day cannot have more than ${MAX_DAY_HOURS} hours.`);
      const def = e.task ? world.defs.find((d) => d.key === e.task) : null;
      if (e.task) {
        if (!def || def.kind !== 'normal') throw at('Choose the allocated task from the list.');
        const row = item.rows.get(e.task);
        if (String(row?.assignee ?? '') !== ctx.employeeId) throw at(`That task is not allocated to you in ${item.proj.name}.`);
        if (def.stage !== item.gp.stage && !oldTasks.has(`${e.project}|${e.task}`)) throw at(`Choose a task of the current stage of ${item.proj.name}.`);
      } else if (e.progress !== undefined && e.progress !== null) {
        throw at('Task progress can be entered only when an allocated task is chosen.');
      }
      const rev = e.revision && [e.revision.no, e.revision.requestedBy, e.revision.reason].some((v) => String(v ?? '').trim()) ? e.revision : null;
      return { e, def, item, rev, index };
    });
    const entered = round2(entries.reduce((s, e) => s + e.hours, 0));
    const elsewhere = round2(others.reduce((s, e) => s + hoursOf(e), 0));
    if (entered + elsewhere > MAX_DAY_HOURS) {
      throw fail(400, `The total for ${fmtDay(day)} would be ${round2(entered + elsewhere)} hours${elsewhere ? `, including ${elsewhere} hours already logged through the other DT-MIS form` : ''}. A day cannot have more than ${MAX_DAY_HOURS} hours: reduce the hours by ${round2(entered + elsewhere - MAX_DAY_HOURS)}.`);
    }
    const stamp = Date.now().toString(36).toUpperCase();
    const projects = new Map((await Project.find({ _id: { $in: [...items.keys()] } }).select('currentStage').lean()).map((p) => [id(p), p.currentStage]));
    const created = [];
    for (const { e, def, rev, index } of docs) {
      created.push({
        _id: new mongoose.Types.ObjectId(), refNo: `WE-${stamp}-${index + 1}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        wuNo: await nextNumber('wu', 'WU'), createdBy: ctx.userId, employee: ctx.employeeId, project: e.project, stage: projects.get(e.project),
        date: startOf(day), hours: round2(e.hours), type: rev ? 'Revision' : 'Regular', notes: e.remarks,
        category: def ? 'Assigned Daily Work' : 'Hourly', deliverable: def?.title, taskActivity: e.activity,
        progressPct: def && e.progress !== undefined && e.progress !== null ? e.progress : undefined,
        gbs: { service: e.service, taskKey: def?.key, taskStage: def?.stage, revisionNo: rev?.no, requestedBy: rev?.requestedBy, reason: rev?.reason, order: index },
      });
    }
    // Everything is checked. Insert the new rows, then remove the old ones; a failure leaves the old rows as they were.
    try {
      await WorkEntry.insertMany(created);
    } catch (err) {
      await WorkEntry.deleteMany({ _id: { $in: created.map((c) => c._id) } });
      throw err;
    }
    if (old.length) await WorkEntry.deleteMany({ _id: { $in: old.map((o) => o._id) }, status: { $ne: 'Approved' } });
    return dayView(ctx, day);
  });
}
