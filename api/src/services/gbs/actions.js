// 29 Dec 2026: the writes of the Green Building module: allocation, target date, details, completing a stage,
// going back, hold, task done, site reports and project updates. Every TD write sends __v (409 when stale)
// and is written to the project history (rule 11).
import { Employee } from '../../models/Employee.js';
import { GbsProject } from '../../models/gbs/GbsProject.js';
import { GbsSiteReport } from '../../models/gbs/GbsSiteReport.js';
import { GbsTask } from '../../models/gbs/GbsTask.js';
import { Project } from '../../models/Project.js';
import {
  allocationSchema, backSchema, completeSchema, detailsSchema, doneSchema, holdSchema, reportSchema, targetSchema, updateSchema,
} from '../../validation/gbs.schema.js';
import { LEAD_ROLES, fmtDay, leadOf, nextReportDue, plural, istDay } from '../../utils/gbsRules.js';
import { STALE, addHistory, empName, ensureGbsProjects, fail, getMaster, id, isOid, parse, today } from './core.js';
import { buildRow, loadWorld, mergeTasks } from './world.js';
import { memberProjectIds } from './views.js';

async function loadGp(projectId) {
  if (!isOid(projectId)) throw fail(404, 'Project not found.');
  await ensureGbsProjects();
  const [gp, project] = await Promise.all([GbsProject.findOne({ project: projectId }), Project.findById(projectId).select('name').lean()]);
  if (!gp || !project) throw fail(404, 'Project not found.');
  return { gp, name: project.name };
}
const checkVersion = (gp, v) => { if (v !== undefined && gp.__v !== v) throw fail(409, STALE); };
const notCompleted = (gp) => { if (gp.completedAt) throw fail(409, 'This project is completed.'); };
const notOnHold = (gp, what) => { if (gp.onHold) throw fail(409, `This project is on hold. Resume it before ${what}.`); };
const stamp = (gp, ctx) => { gp.lastActionAt = new Date(); gp.updatedBy = ctx.userId; };
const stageOf = (master, no) => master.stages.find((s) => s.no === no);
const stageText = (s) => `stage ${s.no}, ${s.name}`;
const taskDef = (master, key) => master.stages.flatMap((s) => s.tasks.map((t) => ({ ...t, stage: s.no }))).find((t) => t.key === key);
// A task row is created on first use; two requests at once may race on the unique index.
async function upsertTask(gp, stage, key, set) {
  const run = () => GbsTask.updateOne({ gbsProject: gp._id, stage, key }, { $set: set, $setOnInsert: { project: gp.project } }, { upsert: true });
  try { await run(); } catch (err) { if (err?.code !== 11000) throw err; await run(); }
}
export async function projectRow(projectId) {
  const world = await loadWorld({ projectIds: [projectId] });
  return world.items[0] ? buildRow(world, world.items[0]) : null;
}
// A member sees only the projects they are named on or hold a task in; anything else is "not found".
async function visibleTo(ctx, projectId) {
  if (!ctx.access.td && !(await memberProjectIds(ctx.employeeId)).includes(String(projectId))) throw fail(404, 'Project not found.');
}

// ---- TD: allocation (Project Lead, PM, Sr. Manager and the tasks of one stage) -------------------
export async function allocate(ctx, projectId, body) {
  const input = parse(allocationSchema, body);
  const { gp } = await loadGp(projectId);
  checkVersion(gp, input.__v);
  notCompleted(gp);
  const master = await getMaster();
  const stageNo = input.stage ?? gp.stage;
  const stage = stageOf(master, stageNo);
  if (!stage) throw fail(400, 'Choose a stage from the list.');
  if (stageNo < gp.stage) throw fail(400, 'Tasks of an earlier stage cannot be allocated. Choose the current stage or a later one.');
  const pm = input.pm !== undefined ? input.pm : gp.pm ? id(gp.pm) : null;
  const sm = input.sm !== undefined ? input.sm : gp.sm ? id(gp.sm) : null;
  if (!(input.leadRole === 'pm' ? pm : sm)) throw fail(400, `Choose the ${LEAD_ROLES[input.leadRole]} who is the Project Lead.`);
  const keys = input.tasks.map((t) => t.key);
  if (new Set(keys).size !== keys.length) throw fail(400, 'A task is listed twice. Allocate each task once.');
  for (const t of input.tasks) {
    const def = stage.tasks.find((d) => d.key === t.key);
    if (!def) throw fail(400, `"${t.key}" is not a task of ${stageText(stage)}.`);
    if (def.kind !== 'normal') throw fail(400, `"${def.title}" is recorded by the system and is not allocated.`);
  }
  const wanted = [...new Set([pm, sm, ...input.tasks.map((t) => t.assignee)].filter(Boolean))];
  const people = await Employee.find({ _id: { $in: wanted }, status: { $ne: 'Exited' } }).select('firstName middleName lastName empId').lean();
  if (people.length !== wanted.length) throw fail(400, 'Pick the employee from the DT-MIS employee list. Someone chosen is no longer active.');
  const name = (v) => (v ? empName(people.find((p) => id(p) === String(v))) : '');
  const oldLead = leadOf(gp);
  const oldLeadRole = gp.leadRole;
  const lines = [];
  const leadNow = input.leadRole === 'pm' ? pm : sm;
  const said = (role) => LEAD_ROLES[role];
  if (id(oldLead) !== leadNow || oldLeadRole !== input.leadRole) {
    const before = oldLead ? `${name(oldLead) || empName(await Employee.findById(oldLead).select('firstName middleName lastName empId').lean())} (${said(oldLeadRole)})` : '';
    lines.push(before ? `Project Lead changed from ${before} to ${name(leadNow)} (${said(input.leadRole)})` : `Project Lead chosen: ${name(leadNow)} (${said(input.leadRole)})`);
  }
  for (const [field, label, next] of [['pm', 'Project Manager', pm], ['sm', 'Sr. Manager - Technical', sm]]) {
    if (id(gp[field]) === (next ?? '')) continue;
    const was = gp[field] ? empName(await Employee.findById(gp[field]).select('firstName middleName lastName empId').lean()) : '';
    lines.push(next ? (was ? `${label} changed from ${was} to ${name(next)}` : `${label} set to ${name(next)}`) : `${label} cleared`);
  }
  const existing = new Map((await GbsTask.find({ gbsProject: gp._id, stage: stageNo, key: { $in: keys } }).lean()).map((r) => [r.key, r]));
  const writes = [];
  for (const t of input.tasks) {
    const row = existing.get(t.key);
    const next = {
      assignee: t.assignee !== undefined ? t.assignee : row?.assignee ? id(row.assignee) : null,
      dueDate: t.dueDate !== undefined ? t.dueDate : row?.dueDate ?? null,
      instructions: t.instructions !== undefined ? t.instructions : row?.instructions ?? '',
    };
    const was = { assignee: row?.assignee ? id(row.assignee) : null, dueDate: row?.dueDate ?? null, instructions: row?.instructions ?? '' };
    const parts = [];
    if (next.assignee !== was.assignee) parts.push(next.assignee ? `allocated to ${name(next.assignee)}` : 'no longer allocated');
    if (next.dueDate !== was.dueDate) parts.push(next.dueDate ? `due ${fmtDay(next.dueDate)}` : 'due date cleared');
    if (next.instructions !== was.instructions) parts.push('instructions updated');
    if (!parts.length) continue;
    writes.push({ key: t.key, set: { ...next, allocatedBy: ctx.userId, allocatedOn: new Date() } });
    lines.push(`Task "${stage.tasks.find((d) => d.key === t.key).title}" (${stage.name}): ${parts.join(', ')}`);
  }
  gp.leadRole = input.leadRole;
  gp.pm = pm;
  gp.sm = sm;
  stamp(gp, ctx);
  await gp.save();
  for (const w of writes) await upsertTask(gp, stageNo, w.key, w.set);
  // Choosing the lead marks the intake task done (rule 2).
  const leadTask = master.stages.flatMap((s) => s.tasks.map((t) => ({ ...t, stage: s.no }))).find((t) => t.auto === 'lead');
  if (leadTask && !oldLead) await upsertTask(gp, leadTask.stage, leadTask.key, { done: true, doneBy: ctx.userId, doneOn: new Date() });
  await addHistory(ctx, gp.project, lines);
  return { project: await projectRow(projectId) };
}

// ---- TD: target date, project details, hold ---------------------------------------------------------
export async function setTarget(ctx, projectId, body) {
  const input = parse(targetSchema, body);
  const { gp } = await loadGp(projectId);
  checkVersion(gp, input.__v);
  notCompleted(gp);
  const stage = stageOf(await getMaster(), gp.stage);
  const was = gp.targetDate;
  gp.targetDate = input.targetDate;
  stamp(gp, ctx);
  await gp.save();
  if (was !== input.targetDate) await addHistory(ctx, gp.project, input.targetDate ? `Target date for ${stage.name} set to ${fmtDay(input.targetDate)}` : `Target date for ${stage.name} cleared`);
  return { project: await projectRow(projectId) };
}

export async function setDetails(ctx, projectId, body) {
  const { __v, ...input } = parse(detailsSchema, body);
  const { gp } = await loadGp(projectId);
  checkVersion(gp, __v);
  const master = await getMaster();
  const milestone = master.stages.flatMap((s) => s.tasks.map((t) => ({ ...t, stage: s.no, stageName: s.name }))).find((t) => t.kind === 'milestone');
  const lines = [];
  const change = (field, label, show = (v) => v || 'cleared') => {
    if (input[field] === undefined || input[field] === (gp[field] ?? '')) return false;
    lines.push(`${label} ${show(input[field])}`);
    gp[field] = input[field];
    return true;
  };
  if (input.finalRating !== undefined && input.finalRating !== (gp.finalRating ?? '') && input.finalRating && milestone && gp.stage < milestone.stage && !gp.completedAt) {
    throw fail(400, `The final rating is entered in stage ${milestone.stage}, ${milestone.stageName}.`);
  }
  change('ratingTarget', 'Rating target:', (v) => v || 'cleared');
  const rated = change('finalRating', 'Final rating:', (v) => v || 'cleared');
  change('notes', 'Notes', () => 'updated');
  change('reportFrequency', 'Site reports are', (v) => v);
  stamp(gp, ctx);
  await gp.save();
  // The final rating milestone is done by the rating and undone if it is cleared.
  if (rated && milestone) {
    await upsertTask(gp, milestone.stage, milestone.key, gp.finalRating ? { done: true, doneBy: ctx.userId, doneOn: new Date() } : { done: false, doneBy: null, doneOn: null });
  }
  await addHistory(ctx, gp.project, lines);
  return { project: await projectRow(projectId) };
}

export async function setHold(ctx, projectId, body) {
  const input = parse(holdSchema, body);
  const { gp } = await loadGp(projectId);
  checkVersion(gp, input.__v);
  notCompleted(gp);
  if (gp.onHold === input.onHold) throw fail(409, input.onHold ? 'This project is already on hold.' : 'This project is not on hold.');
  gp.onHold = input.onHold;
  stamp(gp, ctx);
  await gp.save();
  await addHistory(ctx, gp.project, input.onHold ? `Put on hold${input.reason ? `: ${input.reason}` : ''}` : 'Resumed from hold');
  return { project: await projectRow(projectId) };
}

// ---- TD: complete a stage (rules 2, 3, 4) and go back ------------------------------------------------
export async function completeStage(ctx, projectId, body) {
  const input = parse(completeSchema, body);
  const { gp } = await loadGp(projectId);
  checkVersion(gp, input.__v);
  notCompleted(gp);
  notOnHold(gp, 'completing the stage');
  const master = await getMaster();
  const stage = stageOf(master, gp.stage);
  const last = gp.stage === master.stages.length;
  const world = await loadWorld({ projectIds: [projectId] });
  const item = world.items[0];
  const open = (item.tasks ?? mergeTasks(world, item)).filter((t) => t.stage === gp.stage && !t.done);
  // Rule 2: a project cannot leave the intake stage until a Project Lead is chosen.
  if (stage.tasks.some((t) => t.auto === 'lead') && !leadOf(gp)) throw fail(409, `Choose the Project Lead before completing ${stageText(stage)}.`, { code: 'LEAD_REQUIRED' });
  if (open.length && !input.confirm) {
    throw fail(409, `${plural(open.length, 'task')} still open in ${stage.name}. Confirm to complete the stage anyway.`, { code: 'OPEN_TASKS', open: open.length, tasks: open.map((t) => ({ key: t.key, title: t.title, assigneeName: t.assigneeName })) });
  }
  const day = today();
  const milestoneStage = master.stages.find((s) => s.tasks.some((t) => t.kind === 'milestone'))?.no;
  gp.stageHistory.push({ stage: gp.stage, start: gp.stageStart, completed: day, completedBy: ctx.userId, completedByName: ctx.name });
  const lines = [`Completed ${stageText(stage)}${open.length ? `, with ${plural(open.length, 'task')} still open` : ''}`];
  const next = last ? null : stageOf(master, gp.stage + 1);
  if (last) {
    gp.completedAt = day;
    lines.push('Closed the project');
  } else {
    gp.stage += 1;
    gp.stageStart = day;
    gp.targetDate = input.targetDate ?? null;
    lines.push(`Started ${stageText(next)}${gp.targetDate ? `, target ${fmtDay(gp.targetDate)}` : ''}`);
  }
  const closing = gp.stage - (last ? 0 : 1) === milestoneStage;
  if (closing) gp.td = ctx.userId;
  stamp(gp, ctx);
  await gp.save();
  // The Technical Director who completes the final certification owns the closure tasks (they can change that).
  if (closing && next && ctx.employeeId) {
    const rows = new Map((await GbsTask.find({ gbsProject: gp._id, stage: next.no }).lean()).map((r) => [r.key, r]));
    for (const t of next.tasks.filter((x) => x.kind === 'normal' && x.usualRole === 'td' && !rows.get(x.key)?.assignee)) {
      await upsertTask(gp, next.no, t.key, { assignee: ctx.employeeId, allocatedBy: ctx.userId, allocatedOn: new Date() });
      lines.push(`Task "${t.title}" (${next.name}): allocated to ${ctx.name}`);
    }
  }
  await addHistory(ctx, gp.project, lines);
  return { project: await projectRow(projectId), open: open.length };
}

export async function goBack(ctx, projectId, body) {
  const input = parse(backSchema, body);
  const { gp } = await loadGp(projectId);
  checkVersion(gp, input.__v);
  notCompleted(gp);
  notOnHold(gp, 'going back a stage');
  if (gp.stage <= 1) throw fail(409, 'The project is at the first stage.');
  const master = await getMaster();
  const [from, to] = [stageOf(master, gp.stage), stageOf(master, gp.stage - 1)];
  gp.stage -= 1;
  gp.stageStart = today();
  gp.targetDate = input.targetDate ?? null;
  stamp(gp, ctx);
  await gp.save();
  await addHistory(ctx, gp.project, `Moved back from ${stageText(from)} to ${stageText(to)}${gp.targetDate ? `, target ${fmtDay(gp.targetDate)}` : ''}`);
  return { project: await projectRow(projectId) };
}

// ---- tick or reopen a task: the TD any task of the current stage, a member only their own ----------------
export async function setDone(ctx, projectId, stageParam, key, body) {
  const input = parse(doneSchema, body);
  const { gp } = await loadGp(projectId);
  await visibleTo(ctx, projectId);
  checkVersion(gp, input.__v);
  const master = await getMaster();
  const def = taskDef(master, key);
  if (!def || String(def.stage) !== String(stageParam)) throw fail(404, 'Task not found.');
  notCompleted(gp);
  notOnHold(gp, 'changing its tasks');
  if (def.stage !== gp.stage) throw fail(409, `Only tasks of the current stage (${stageOf(master, gp.stage).name}) can be marked done or reopened.`);
  if (def.kind === 'auto') throw fail(409, `"${def.title}" is recorded by the system.`);
  if (def.kind === 'milestone') throw fail(409, 'The final rating milestone is done when the final rating is saved in the project details.');
  const row = await GbsTask.findOne({ gbsProject: gp._id, stage: def.stage, key }).lean();
  if (!ctx.access.td && String(row?.assignee ?? '') !== ctx.employeeId) throw fail(403, 'You can mark only your own tasks done.');
  const was = !!row?.done;
  if (was !== input.done) {
    await upsertTask(gp, def.stage, key, input.done ? { done: true, doneBy: ctx.userId, doneOn: new Date() } : { done: false, doneBy: null, doneOn: null });
    await addHistory(ctx, gp.project, `${input.done ? 'Marked done' : 'Reopened'}: "${def.title}" (${stageOf(master, def.stage).name})`);
  }
  return { done: input.done, project: await projectRow(projectId) };
}

// ---- site reports (stage 7) and project updates --------------------------------------------------------
export async function logReport(ctx, projectId, body) {
  const input = parse(reportSchema, body);
  const { gp } = await loadGp(projectId);
  await visibleTo(ctx, projectId);
  const lead = leadOf(gp);
  if (!ctx.access.td && !(lead && id(lead) === ctx.employeeId)) throw fail(403, 'Only the Project Lead or the Technical Director can log a site report.');
  notCompleted(gp);
  notOnHold(gp, 'logging a site report');
  const reportsStage = (await getMaster()).stages.find((s) => s.reports);
  if (!reportsStage || gp.stage !== reportsStage.no) throw fail(409, `Site reports are logged in stage ${reportsStage?.no}, ${reportsStage?.name}.`);
  if (input.date > istDay()) throw fail(400, 'The report date cannot be in the future.');
  const report = await GbsSiteReport.create({ project: gp.project, date: input.date, remarks: input.remarks ?? '', loggedBy: ctx.userId, loggedByName: ctx.name });
  // Rule 9, from the latest report, so a late entry of an older report does not move the date back.
  const latest = await GbsSiteReport.findOne({ project: gp.project }).sort({ date: -1, createdAt: -1 }).lean();
  gp.targetDate = nextReportDue(latest.date, gp.reportFrequency);
  stamp(gp, ctx);
  await gp.save();
  await addHistory(ctx, gp.project, `Logged a site report dated ${fmtDay(input.date)}; next report due ${fmtDay(gp.targetDate)}`);
  return { report: { id: id(report), date: report.date, remarks: report.remarks }, nextDue: gp.targetDate, project: await projectRow(projectId) };
}

export async function postUpdate(ctx, projectId, body) {
  const input = parse(updateSchema, body);
  if (!ctx.access.member) throw fail(403, 'Updates are posted by the Project Manager, Sr. Manager or site coordinator of the project.');
  const { gp } = await loadGp(projectId);
  await visibleTo(ctx, projectId);
  await addHistory(ctx, gp.project, `Posted an update: ${input.text}`);
  return { ok: true };
}
