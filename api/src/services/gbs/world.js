// 29 Dec 2026: loads the Green Building records of a set of projects and works out everything a screen shows
// about them: merged tasks, the project row, counts. The pages only render what this gives.
import { Employee } from '../../models/Employee.js';
import { Project } from '../../models/Project.js';
import { User } from '../../models/User.js';
import { WorkEntry } from '../../models/WorkEntry.js';
import { GbsProject } from '../../models/gbs/GbsProject.js';
import { GbsTask } from '../../models/gbs/GbsTask.js';
import {
  daysInStage, daysLeft, isReadyToComplete, istDay, leadOf, needsAttention, projectStatus, statusText, suggestedAssignee, systemStatus, taskProgress,
} from '../../utils/gbsRules.js';
import { empName, ensureGbsProjects, getMaster, id, taskDefs } from './core.js';

export const clientOf = (p) => p?.clientName || p?.contacts?.client?.company || p?.contacts?.client?.name || '';
export const locationOf = (p) => {
  const l = p?.location ?? {};
  return l.label || [l.city, l.state].filter(Boolean).join(', ') || [l.address1, l.address2].filter(Boolean).join(', ') || '';
};
const dayOf = (at) => (at ? istDay(at) : null);
const ROW_FIELDS = 'name code jobNumber clientName contacts location status currentStage createdBy createdAt';

// projectIds: null = every Green Building project (TD); otherwise only these (a member's own).
export async function loadWorld({ projectIds = null } = {}) {
  const [master, serviceProjects] = await Promise.all([getMaster(), ensureGbsProjects()]);
  const withService = new Set(serviceProjects.map((p) => String(p._id)));
  const gps = await GbsProject.find(projectIds ? { project: { $in: projectIds } } : {}).lean();
  const projects = new Map((await Project.find({ _id: { $in: gps.map((g) => g.project) } }).select(ROW_FIELDS).lean()).map((p) => [id(p), p]));
  // A project that lost the GBS service is hidden only while it is still untouched at stage 1.
  const visible = gps.filter((g) => projects.has(id(g.project)) && (withService.has(id(g.project)) || g.stage > 1 || g.lastActionAt));
  const pids = visible.map((g) => g.project);
  const [rows, entries] = await Promise.all([
    GbsTask.find({ project: { $in: pids } }).lean(),
    WorkEntry.find({ project: { $in: pids }, 'gbs.taskKey': { $exists: true }, progressPct: { $ne: null } }).select('project employee date createdAt progressPct gbs.taskKey').lean(),
  ]);
  const progress = new Map();
  for (const e of entries) {
    const k = `${id(e.project)}|${e.gbs.taskKey}|${id(e.employee)}`;
    progress.set(k, [...(progress.get(k) ?? []), { date: e.date.toISOString().slice(0, 10), savedAt: e.createdAt, progress: e.progressPct }]);
  }
  const rowsOf = new Map();
  for (const r of rows) rowsOf.set(id(r.project), [...(rowsOf.get(id(r.project)) ?? []), r]);
  const items = visible.map((gp) => ({ gp, proj: projects.get(id(gp.project)), rows: new Map((rowsOf.get(id(gp.project)) ?? []).map((r) => [r.key, r])) }));
  const empIds = new Set(), userIds = new Set();
  for (const { gp, proj, rows: rs } of items) {
    for (const v of [gp.pm, gp.sm]) if (v) empIds.add(id(v));
    for (const v of [gp.td, proj.createdBy]) if (v) userIds.add(id(v));
    for (const r of rs.values()) { if (r.assignee) empIds.add(id(r.assignee)); for (const v of [r.doneBy, r.allocatedBy]) if (v) userIds.add(id(v)); }
  }
  const [emps, users] = await Promise.all([
    Employee.find({ _id: { $in: [...empIds] } }).select('firstName middleName lastName empId').lean(),
    User.find({ _id: { $in: [...userIds] } }).select('name employee').lean(),
  ]);
  return {
    today: istDay(), master, stages: master.stages, defs: taskDefs(master), items, progress,
    emp: new Map(emps.map((e) => [id(e), e])), usr: new Map(users.map((u) => [id(u), u])),
  };
}

// The master tasks of every stage merged with the saved rows of this project.
export function mergeTasks(world, item) {
  const { gp, proj } = item;
  const nameOf = (v) => empName(world.emp.get(id(v)));
  const userName = (v) => world.usr.get(id(v))?.name ?? '';
  const tdEmployee = gp.td ? id(world.usr.get(id(gp.td))?.employee) || null : null;
  const team = { leadRole: gp.leadRole, pm: id(gp.pm) || null, sm: id(gp.sm) || null, tdEmployee };
  return world.defs.map((d) => {
    const r = item.rows.get(d.key);
    const assignee = r?.assignee ? id(r.assignee) : null;
    let done = !!r?.done;
    let doneBy = r?.doneBy;
    let doneOn = r?.doneOn;
    // Log the project: done at creation. Choose the Project Lead: done when the lead is chosen. Final rating: done by the rating.
    if (d.auto === 'created') { done = true; doneBy ??= proj.createdBy; doneOn ??= proj.createdAt; }
    if (d.auto === 'lead') done = done || !!leadOf(team);
    if (d.kind === 'milestone') done = !!String(gp.finalRating ?? '').trim();
    const suggested = d.kind === 'normal' ? suggestedAssignee(d, team) : null;
    return {
      stage: d.stage, stageName: d.stageName, key: d.key, title: d.title, usualRole: d.usualRole, kind: d.kind,
      assigneeId: assignee, assigneeName: assignee ? nameOf(assignee) : '', suggestedId: suggested, suggestedName: suggested ? nameOf(suggested) : '',
      dueDate: r?.dueDate ?? null, instructions: r?.instructions ?? '',
      allocatedByName: userName(r?.allocatedBy), allocatedOn: dayOf(r?.allocatedOn),
      done, doneByName: done ? userName(doneBy) : '', doneOn: done ? dayOf(doneOn) : null,
      progress: assignee ? taskProgress(world.progress.get(`${id(gp.project)}|${d.key}|${assignee}`)) : null,
    };
  });
}

// One project as the TD lists show it, with its merged tasks.
export function buildRow(world, item) {
  const { gp, proj } = item;
  const nameOf = (v) => (v ? empName(world.emp.get(id(v))) : '');
  const tasks = item.tasks ??= mergeTasks(world, item);
  const current = tasks.filter((t) => t.stage === gp.stage);
  const active = !gp.completedAt && !gp.onHold;
  const lead = leadOf({ leadRole: gp.leadRole, pm: gp.pm, sm: gp.sm });
  const status = projectStatus({ completedAt: gp.completedAt, onHold: gp.onHold, targetDate: gp.targetDate }, world.today);
  const left = daysLeft(gp.targetDate, world.today);
  const stage = world.stages[gp.stage - 1];
  const row = {
    id: id(gp.project), name: proj.name, jobNumber: proj.jobNumber ?? '', client: clientOf(proj), location: locationOf(proj),
    ratingTarget: gp.ratingTarget ?? '', finalRating: gp.finalRating ?? '',
    stage: gp.stage, stageName: stage?.name ?? '', systemStatus: systemStatus(gp, world.stages),
    stageStart: gp.stageStart, daysInStage: daysInStage(gp.stageStart, world.today, gp.completedAt), targetDate: gp.targetDate ?? null,
    status, daysLeft: left, statusText: statusText(status, left),
    leadRole: gp.leadRole ?? null, leadId: lead ? id(lead) : null, leadName: nameOf(lead),
    pmId: gp.pm ? id(gp.pm) : null, pmName: nameOf(gp.pm), smId: gp.sm ? id(gp.sm) : null, smName: nameOf(gp.sm),
    onHold: !!gp.onHold, completedAt: gp.completedAt ?? null,
    openTasks: active ? current.filter((t) => !t.done).length : 0,
    toAllocate: active ? current.filter((t) => t.kind === 'normal' && !t.done && !t.assigneeId).length : 0,
    needsLead: active && !lead,
    readyToComplete: isReadyToComplete({ tasks: current, onHold: gp.onHold, completedAt: gp.completedAt }),
    tasksDone: current.filter((t) => t.done).length, tasksTotal: current.length,
    __v: gp.__v,
  };
  row.needsAllocation = active && (row.needsLead || row.toAllocate > 0);
  row.needsAttention = needsAttention(row);
  return row;
}
