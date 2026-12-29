// 29 Dec 2026: the read models of the Green Building screens (TD pages, project details, member pages).
import { Employee } from '../../models/Employee.js';
import { WorkEntry } from '../../models/WorkEntry.js';
import { GbsHistory } from '../../models/gbs/GbsHistory.js';
import { GbsProject } from '../../models/gbs/GbsProject.js';
import { GbsSiteReport } from '../../models/gbs/GbsSiteReport.js';
import { GbsTask } from '../../models/gbs/GbsTask.js';
import { USUAL_ROLE_NAMES, byUrgency, dateStatus, daysLeft, statusText } from '../../utils/gbsRules.js';
import { fail, id, isOid } from './core.js';
import { buildRow, loadWorld } from './world.js';

const byName = (a, b) => a.name.localeCompare(b.name);
const stageDefs = (world) => world.stages.map((s) => ({ no: s.no, name: s.name, systemStatus: s.systemStatus, reports: !!s.reports }));
const master = (world) => ({ services: world.master.services, activities: world.master.activities });

// ---- TD ----------------------------------------------------------------------------------
export async function tdModel(ctx) {
  const world = await loadWorld();
  const rows = world.items.map((i) => buildRow(world, i)).sort(byName);
  const live = world.items.filter((i) => !i.gp.completedAt && !i.gp.onHold);
  const open = new Map();
  for (const item of live) {
    for (const t of item.tasks.filter((x) => x.stage === item.gp.stage && x.assigneeId && !x.done)) {
      open.set(t.assigneeId, { id: t.assigneeId, name: t.assigneeName, open: (open.get(t.assigneeId)?.open ?? 0) + 1 });
    }
  }
  const sum = (f) => rows.reduce((n, r) => n + f(r), 0);
  const count = (status) => rows.filter((r) => r.status === status).length;
  return {
    today: world.today, me: { name: ctx.name, employeeId: ctx.employeeId }, stages: stageDefs(world), master: master(world),
    projects: rows,
    kpis: { active: rows.filter((r) => !r.completedAt).length, overdue: count('overdue'), soon: count('soon'), openTasks: sum((r) => r.openTasks), toAllocate: sum((r) => r.toAllocate), completed: count('completed') },
    allocation: rows.filter((r) => r.needsAllocation).sort(byUrgency).map((r) => r.id),
    attention: rows.filter((r) => r.needsAttention).sort(byUrgency).map((r) => r.id),
    board: world.stages.map((s) => ({ no: s.no, name: s.name, ids: rows.filter((r) => !r.completedAt && r.stage === s.no).map((r) => r.id) })),
    workload: { people: [...open.values()].sort((a, b) => b.open - a.open || a.name.localeCompare(b.name)), unallocated: sum((r) => r.toAllocate) },
  };
}

// Active DT-MIS employees for the allocation pickers; the GBS department first.
export async function peopleModel() {
  const list = await Employee.find({ status: { $ne: 'Exited' } }).select('firstName middleName lastName empId department designation').lean();
  const items = list.map((e) => ({ id: id(e), name: [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' '), empId: e.empId ?? '', department: e.department ?? '', designation: e.designation ?? '', gbs: /^\s*gbs\s*$/i.test(e.department ?? '') }));
  return { items: items.sort((a, b) => Number(b.gbs) - Number(a.gbs) || a.name.localeCompare(b.name)) };
}

// ---- project details (TD, and a member for an own project) -------------------------------------
export async function memberProjectIds(employeeId) {
  const [named, tasked] = await Promise.all([GbsProject.distinct('project', { $or: [{ pm: employeeId }, { sm: employeeId }] }), GbsTask.distinct('project', { assignee: employeeId })]);
  return [...new Set([...named, ...tasked].map(String))];
}

export async function detailsModel(ctx, projectId) {
  if (!isOid(projectId)) throw fail(404, 'Project not found.');
  if (!ctx.access.td && !(await memberProjectIds(ctx.employeeId)).includes(String(projectId))) throw fail(404, 'Project not found.');
  const world = await loadWorld({ projectIds: [projectId] });
  const item = world.items[0];
  if (!item) throw fail(404, 'Project not found.');
  const { gp } = item;
  const row = buildRow(world, item);
  const td = !!ctx.access.td;
  const active = !gp.completedAt && !gp.onHold;
  const reportsStage = world.stages.find((s) => s.reports)?.no ?? null;
  const isLead = !td && !!row.leadId && row.leadId === ctx.employeeId;
  const defs = new Map(world.defs.map((d) => [d.key, d]));
  const tasks = item.tasks.map((t) => ({ ...t, canDone: active && t.stage === gp.stage && t.kind === 'normal' && (td || t.assigneeId === ctx.employeeId) }));
  const [history, reports, entries, total] = await Promise.all([
    GbsHistory.find({ project: projectId }).sort({ at: -1, _id: -1 }).limit(200).lean(),
    GbsSiteReport.find({ project: projectId }).sort({ date: -1, createdAt: -1 }).limit(100).lean(),
    WorkEntry.find({ project: projectId, 'gbs.service': { $exists: true } }).sort({ date: -1, createdAt: -1 }).limit(300).lean(),
    WorkEntry.aggregate([{ $match: { project: gp.project, 'gbs.service': { $exists: true } } }, { $group: { _id: null, hours: { $sum: '$hours' } } }]),
  ]);
  const people = new Map((await Employee.find({ _id: { $in: entries.map((e) => e.employee) } }).select('firstName middleName lastName').lean()).map((e) => [id(e), [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ')]));
  const latest = (no) => [...gp.stageHistory].reverse().find((h) => h.stage === no);
  return {
    today: world.today, me: { role: td ? 'td' : 'member', lead: isLead, employeeId: ctx.employeeId },
    project: { ...row, notes: gp.notes ?? '', reportFrequency: gp.reportFrequency ?? 'monthly', tdName: world.usr.get(id(gp.td))?.name ?? '' },
    stages: world.stages.map((s) => {
      const h = latest(s.no);
      const state = gp.completedAt || s.no < gp.stage ? 'done' : s.no === gp.stage ? 'current' : 'upcoming';
      return { no: s.no, name: s.name, systemStatus: s.systemStatus, reports: !!s.reports, state, start: state === 'current' ? gp.stageStart : h?.start ?? null, completed: h?.completed ?? (state === 'done' && s.no === gp.stage ? gp.completedAt : null), completedByName: h?.completedByName ?? '' };
    }),
    tasks, roleNames: USUAL_ROLE_NAMES,
    work: { totalHours: total[0]?.hours ?? 0, rows: entries.map((e) => ({
      id: id(e), date: e.date.toISOString().slice(0, 10), employeeId: id(e.employee), employeeName: people.get(id(e.employee)) ?? '', service: e.gbs.service, activity: e.taskActivity ?? '', hours: e.hours, remarks: e.notes ?? '',
      taskKey: e.gbs.taskKey ?? null, taskTitle: defs.get(e.gbs.taskKey)?.title ?? '', taskStage: e.gbs.taskStage ?? null, progress: e.progressPct ?? null, status: e.status,
      revision: e.type === 'Revision' ? { no: e.gbs.revisionNo ?? '', requestedBy: e.gbs.requestedBy ?? '', reason: e.gbs.reason ?? '' } : null,
    })) },
    reports: {
      frequency: gp.reportFrequency ?? 'monthly', stage: reportsStage, nextDue: gp.stage === reportsStage && !gp.completedAt ? gp.targetDate ?? null : null,
      items: reports.map((r) => ({ id: id(r), date: r.date, remarks: r.remarks ?? '', loggedByName: r.loggedByName ?? '' })),
    },
    history: history.map((h) => ({ at: h.at, byName: h.byName ?? '', action: h.action })),
    can: {
      allocate: td && !gp.completedAt, target: td && !gp.completedAt, complete: td && active, back: td && active && gp.stage > 1, hold: td && !gp.completedAt, details: td,
      report: active && gp.stage === reportsStage && (td || isLead), update: !td,
    },
  };
}

// ---- member (PM / Sr. Manager / site coordinator) -----------------------------------------------
export async function memberModel(ctx) {
  const me = ctx.employeeId;
  const world = await loadWorld({ projectIds: await memberProjectIds(me) });
  const mine = [], upcoming = [], completed = [], pending = [], projects = [], workProjects = [];
  for (const item of world.items) {
    const { gp } = item;
    const row = buildRow(world, item);
    const active = !gp.completedAt && !gp.onHold;
    const asLead = !!row.leadId && row.leadId === me;
    const taskRow = (t, extra = {}) => {
      const status = t.done ? 'none' : dateStatus(t.dueDate, world.today);
      const left = daysLeft(t.dueDate, world.today);
      return { id: `${row.id}:${t.key}`, projectId: row.id, projectName: row.name, stage: t.stage, stageName: t.stageName, key: t.key, title: t.title, dueDate: t.dueDate, status, daysLeft: left, statusText: t.done ? 'Done' : statusText(status, left), instructions: t.instructions, progress: t.progress, done: t.done, doneOn: t.doneOn, onHold: row.onHold, allocatedByName: t.allocatedByName, ...extra };
    };
    const own = item.tasks.filter((t) => t.assigneeId === me);
    for (const t of own) {
      const canAct = active && t.stage === gp.stage;
      if (t.done) completed.push(taskRow(t, { canReopen: canAct }));
      else if (t.stage === gp.stage && active) mine.push(taskRow(t, { canDone: true }));
      else if (t.stage > gp.stage && !gp.completedAt) upcoming.push(taskRow(t));
    }
    const current = item.tasks.filter((t) => t.stage === gp.stage);
    const myRole = asLead ? 'lead' : row.pmId === me ? 'pm' : row.smId === me ? 'sm' : 'member';
    projects.push({
      id: row.id, name: row.name, client: row.client, location: row.location, ratingTarget: row.ratingTarget, myRole,
      myRoleText: asLead ? 'Project Lead' : { pm: USUAL_ROLE_NAMES.pm, sm: USUAL_ROLE_NAMES.sm, member: 'Team member' }[myRole],
      stage: row.stage, stageName: row.stageName, myOpenTasks: active ? own.filter((t) => !t.done && t.stage === gp.stage).length : 0,
      stageDone: row.tasksDone, stageTotal: row.tasksTotal, targetDate: row.targetDate, status: row.status, daysLeft: row.daysLeft, statusText: row.statusText, onHold: row.onHold, completedAt: row.completedAt,
    });
    if (active) workProjects.push({ id: row.id, name: row.name, tasks: own.filter((t) => t.stage === gp.stage).map((t) => ({ key: t.key, title: t.title, done: t.done, progress: t.progress })) });
    if (asLead && active) {
      for (const t of current.filter((x) => !x.done && x.assigneeId !== me && x.kind === 'normal')) {
        pending.push({ kind: t.assigneeId ? 'task' : 'allocate', ...taskRow(t), assigneeId: t.assigneeId, assigneeName: t.assigneeName });
      }
      if (row.readyToComplete) pending.push({ kind: 'complete', id: `${row.id}:complete`, projectId: row.id, projectName: row.name, stage: row.stage, stageName: row.stageName, title: `${row.stageName} is ready for the Technical Director to complete` });
    }
  }
  const byDue = (a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || a.projectName.localeCompare(b.projectName);
  mine.sort(byDue);
  upcoming.sort((a, b) => a.stage - b.stage || byDue(a, b));
  completed.sort((a, b) => String(b.doneOn).localeCompare(String(a.doneOn)));
  return {
    today: world.today, me: { name: ctx.name, employeeId: me, lead: ctx.access.lead, department: ctx.dept }, master: master(world), maxDayHours: 24,
    kpis: {
      open: mine.length, overdue: mine.filter((t) => t.status === 'overdue').length, soon: mine.filter((t) => t.status === 'soon').length,
      projectsILead: projects.filter((p) => p.myRole === 'lead' && !p.completedAt).length, completed: completed.length,
    },
    tasks: { current: mine, upcoming, completed }, projects: projects.sort(byName), pending: ctx.access.lead ? pending.sort(byDue) : [], workProjects: workProjects.sort(byName),
  };
}
