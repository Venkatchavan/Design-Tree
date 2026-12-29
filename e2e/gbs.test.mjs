import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as rules from '../web/src/lib/gbsRules.js';
import { api2, startGbsFixture } from './gbs-fixture.mjs';

// 29 Dec 2026: Green Building dashboards (client spec v1.0, 28 Dec 2026): the eleven acceptance tests (section 8),
// the eleven business rules (section 6) and the permission table (section 2), checked on the server.
let g, f, call, pe;
const today = () => rules.istDay();
const day = (n) => rules.addDays(today(), n);
const is = (r, status, message) => {
  assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 500));
  if (message instanceof RegExp) assert.match(r.body.message, message);
  return r.body;
};
const gbs = (who, path, opts) => call(who, `/api/gbs${path}`, opts);
const td = async () => (await gbs('nupur', '/td')).body;
const row = async (id) => (await td()).projects.find((p) => p.id === id);
const details = async (id, who = 'nupur') => is(await gbs(who, `/projects/${id}`), 200);
const task = async (id, key, who = 'nupur') => (await details(id, who)).tasks.find((t) => t.key === key);
const write = async (id, path, body = {}, method = 'PUT', who = 'nupur') => gbs(who, `/projects/${id}${path}`, { method, body: { __v: (await row(id)).__v, ...body } });
const team = (extra = {}) => ({ leadRole: 'pm', pm: pe.annie, sm: pe.srmgr, ...extra });
const allocate = (id, body = team()) => write(id, '/allocation', body);
const complete = (id, body) => write(id, '/complete-stage', body, 'POST');
const tick = (who, id, stage, key, done = true) => gbs(who, `/projects/${id}/tasks/${stage}/${key}/done`, { method: 'PUT', body: { done } });
const entry = (project, extra = {}) => ({ project, service: 'Water', activity: 'Calculations', hours: 4, remarks: 'RWH sizing started', ...extra });
const save = (who, date, entries) => gbs(who, `/me/work/${date}`, { method: 'PUT', body: { entries } });
const fresh = async (name) => String((await g.makeProject(name))._id);
// A project in the given stage with the team named (annie is the lead).
async function atStage(name, stage = 2) {
  const id = await fresh(name);
  is(await allocate(id), 200);
  while ((await row(id)).stage < stage) is(await complete(id, { confirm: true }), 200);
  return id;
}
// Feasibility allocation: the lead and site tasks to Annie, the energy task to the Sr. Manager.
const feasibility = (due = day(10)) => team({ tasks: [
  { key: 'feas-lead', assignee: pe.annie, dueDate: due, instructions: 'Start with the owner call' },
  { key: 'feas-site', assignee: pe.annie, dueDate: due, instructions: '' },
  { key: 'feas-energy', assignee: pe.srmgr, dueDate: due, instructions: 'Use the latest envelope data' },
] });
const titles = (list) => list.map((t) => t.key).sort();
const views = (r) => r.body.nav.map((n) => n.view);

before(async () => {
  g = await startGbsFixture();
  ({ f, call } = g);
  pe = Object.fromEntries(Object.entries(f.cast).map(([k, v]) => [k, v.employee]));
});
after(async () => { await f?.stop(); });

test('rules: status, days text, month-end clamp, system status, progress, suggested people; the shared file is identical', () => {
  const t = '2026-12-28';
  assert.equal(rules.projectStatus({ targetDate: '2026-12-27' }, t), 'overdue');
  assert.equal(rules.projectStatus({ targetDate: t }, t), 'soon', '0 days away is within 14 days');
  assert.equal(rules.projectStatus({ targetDate: '2027-01-11' }, t), 'soon', '14 days away');
  assert.equal(rules.projectStatus({ targetDate: '2027-01-12' }, t), 'ontrack', '15 days away');
  assert.equal(rules.projectStatus({}, t), 'none');
  assert.equal(rules.projectStatus({ onHold: true, targetDate: '2026-01-01' }, t), 'hold');
  assert.equal(rules.projectStatus({ completedAt: t, onHold: true }, t), 'completed');
  assert.equal(rules.daysText({ targetDate: '2026-12-17' }, t), '11 days overdue');
  assert.equal(rules.daysText({ targetDate: '2027-01-01' }, t), 'Due in 4 days');
  assert.equal(rules.daysText({ targetDate: '2026-12-29' }, t), 'Due in 1 day');
  assert.equal(rules.daysText({ targetDate: t }, t), 'Due today');
  assert.equal(rules.nextReportDue('2026-12-28', 'monthly'), '2027-01-28', 'acceptance 10');
  assert.equal(rules.nextReportDue('2026-12-28', 'quarterly'), '2027-03-28');
  assert.equal(rules.nextReportDue('2027-01-31', 'monthly'), '2027-02-28', 'month-end clamp');
  assert.equal(rules.nextReportDue('2028-01-31', 'monthly'), '2028-02-29', 'leap year');
  assert.equal(rules.nextReportDue('2026-11-30', 'quarterly'), '2027-02-28');
  assert.equal(rules.nextReportDue('2026-12-31', 'monthly'), '2027-01-31');
  assert.equal(rules.addMonths('2026-10-31', 4), '2027-02-28');
  assert.equal(rules.isDay('2026-02-30'), false);
  const stages = [{ systemStatus: 'ONBOARDING' }, { systemStatus: 'FEASIBILITY_IN_PROGRESS' }, { systemStatus: 'COMPLETED' }];
  assert.equal(rules.systemStatus({ stage: 2 }, stages), 'FEASIBILITY_IN_PROGRESS');
  assert.equal(rules.systemStatus({ stage: 3 }, stages), 'CLOSEOUT PENDING');
  assert.equal(rules.systemStatus({ stage: 3, completedAt: t }, stages), 'COMPLETED');
  const team3 = { leadRole: 'sm', pm: 'p', sm: 's', tdEmployee: 'd' };
  assert.deepEqual(['lead', 'pm', 'sm', 'td', 'admin'].map((usualRole) => rules.suggestedAssignee({ usualRole }, team3)), ['s', 'p', 's', 'd', null]);
  assert.equal(rules.suggestedAssignee({ usualRole: 'lead' }, { pm: 'p' }), null, 'no lead chosen yet');
  const e = (date, savedAt, progress) => ({ date, savedAt, progress });
  assert.equal(rules.taskProgress([e('2026-12-24', 3, 40), e('2026-12-26', 1, 70), e('2026-12-25', 9, 90)]), 70, 'latest by work date');
  assert.equal(rules.taskProgress([e('2026-12-26', 1, 60), e('2026-12-26', 2, 65)]), 65, 'then the latest saved');
  assert.equal(rules.taskProgress([e('2026-12-26', 1, null)]), null);
  assert.equal(rules.isReadyToComplete({ tasks: [{ done: true }, { done: true }] }), true);
  assert.equal(rules.isReadyToComplete({ tasks: [{ done: true }, { done: false }] }), false);
  assert.equal(rules.isReadyToComplete({ tasks: [{ done: true }], onHold: true }), false);
  assert.equal(rules.isReadyToComplete({ tasks: [] }), false);
  const read = (p) => readFileSync(resolve(import.meta.dirname, '..', p));
  assert.ok(read('api/src/utils/gbsRules.js').equals(read('web/src/lib/gbsRules.js')), 'both copies are byte-identical');
});

test('menus and access: TD first, members first, everybody else unchanged; capabilities.gbs', async () => {
  const boot = async (who) => is(await call(who, '/api/meta/bootstrap'), 200);
  const nup = await boot('nupur');
  assert.deepEqual(nup.nav.slice(0, 5).map((n) => [n.label, n.path]), [
    ['GBS Dashboard', '/green-building'], ['Task Allocation', '/green-building/allocation'], ['Needs Attention', '/green-building/attention'],
    ['Team Workload', '/green-building/workload'], ['GBS Projects', '/green-building/projects']]);
  assert.ok(nup.nav.some((n) => n.view === 'dashboard' && n.label === 'Projects'), 'the existing TD items stay below');
  assert.equal(nup.home, 'gbs-dashboard');
  assert.deepEqual(nup.capabilities.gbs, { td: true, member: false, lead: false });
  const head = await boot('gbshead');
  assert.equal(head.home, 'gbs-dashboard');
  assert.ok(views({ body: head }).includes('gbs-head'), 'the GBS Head login keeps its own item');
  assert.deepEqual(head.capabilities.gbs, { td: true, member: false, lead: false });
  // A member: first, in order, without Pending from My Team until they lead a project.
  const ann = await boot('annie');
  assert.deepEqual(ann.nav.slice(0, 5).map((n) => n.label), ['GBS Dashboard', 'Daily Work', 'Upcoming Tasks', 'My Projects', 'Completed']);
  assert.equal(ann.home, 'gbs-my', 'GBS department employees land on the dashboard');
  assert.deepEqual(ann.capabilities.gbs, { td: false, member: true, lead: false });
  assert.ok(ann.nav.some((n) => n.view === 'my-work'), 'the existing engineer items stay below');
  // Not GBS people: nothing added, nothing changed.
  for (const who of ['admin', 'md', 'wd', 'ed', 'finance', 'engineer', 'tl', 'td', 'hvactd', 'site', 'deepak']) {
    const b = await boot(who);
    assert.ok(!views({ body: b }).some((v) => /^gbs-(?!head)/.test(v)), `${who} has no Green Building item`);
    assert.deepEqual(b.capabilities.gbs, { td: false, member: false, lead: false }, who);
  }
  const roles = await import('../api/src/config/roles.js');
  for (const r of roles.ROLES) {
    assert.deepEqual(roles.navFor(r.key), roles.navFor(r.key, { gbsTd: false, gbsMember: false, gbsLead: false }), `${r.key} menu is unchanged by default`);
    assert.ok(!roles.navFor(r.key).some((n) => /^gbs-(?!head)/.test(n.view)), r.key);
  }
  // Projects open with ?project= on the page that shows them, so there is no separate project view.
  for (const gone of ['gbs-project', 'gbs-my-project']) assert.ok(!roles.VIEWS[gone] && !roles.canAccess('technical_director', gone), `${gone} is gone`);
  const { gbsAccess } = await api2('utils/gbsAccess.js');
  assert.deepEqual(await gbsAccess({ id: f.cast.nupur.user, role: 'technical_director' }), { td: true, member: false, lead: false });
  assert.deepEqual(await gbsAccess({ id: f.cast.hvactd.user, role: 'technical_director' }), { td: false, member: false, lead: false });
  assert.deepEqual(await gbsAccess({ id: f.cast.admin.user, role: 'admin_billing' }), { td: false, member: false, lead: false });
});

test('acceptance 1: Admin creates a project; it appears to the TD at stage 1 as "Project Lead not chosen"', async () => {
  const created = await call('admin', '/api/projects', { method: 'POST', body: { name: 'Admin made green project', code: 'GBS-ADMIN-1', branch: 'Test HQ', services: ['GBS'], clientName: 'Blue Planet', location: { label: 'Hyderabad' } } });
  assert.ok([200, 201].includes(created.status), JSON.stringify(created.body).slice(0, 300));
  const id = String(created.body.project?._id ?? created.body.item?._id ?? created.body._id);
  const data = await td();
  const p = data.projects.find((x) => x.id === id);
  assert.ok(p, 'the new project is on the TD dashboard');
  assert.deepEqual([p.stage, p.stageName, p.systemStatus, p.needsLead, p.client, p.location], [1, 'Intake & role setup', 'ONBOARDING', true, 'Blue Planet', 'Hyderabad']);
  assert.ok(data.allocation.includes(id), 'under Task allocation');
  assert.equal(p.stageStart, today());
  assert.deepEqual([p.tasksDone, p.tasksTotal, p.openTasks, p.toAllocate], [1, 2, 1, 0], 'Log the project is done at creation; nothing to allocate before the lead is chosen');
  const d = await details(id);
  assert.equal(d.tasks.find((t) => t.key === 'log').done, true);
  assert.equal(d.tasks.find((t) => t.key === 'lead').done, false);
  is(await gbs('admin', '/td'), 403);
  // Reading again does not create it twice.
  await Promise.all([gbs('nupur', '/td'), gbs('nupur', '/td'), gbs('annie', '/me')]);
  assert.equal(await f.models.Project.db.collection('gbsprojects').countDocuments({ project: new f.models.Project.base.Types.ObjectId(id) }), 1);
  // A project without the GBS service is not a Green Building project.
  const other = await f.models.Project.create({ name: 'Structure only', code: 'GBS-STR-1', branch: 'Test HQ', services: ['STR'], status: 'Active' });
  assert.ok(!(await td()).projects.some((x) => x.id === String(other._id)));
  // The service can also come from the SPOC allocation of the project.
  const viaSpoc = await f.models.Project.create({ name: 'Green via SPOC allocation', code: 'GBS-SPOC-1', branch: 'Test HQ', services: ['STR'], status: 'Active' });
  await f.models.SpocAllocation.create({ project: viaSpoc._id, coordinator: f.cast.spoc.employee, status: 'Approved', services: ['STR', 'GBS'] });
  assert.ok((await td()).projects.some((x) => x.id === String(viaSpoc._id)));
});

test('acceptance 2: a PM opens the TD address directly and is refused (every TD route)', async () => {
  const id = await fresh('TD only');
  for (const who of ['annie', 'srmgr', 'pm3']) {
    is(await gbs(who, '/td'), 403, who);
    is(await gbs(who, '/people'), 403, who);
    is(await gbs(who, `/projects/${id}/allocation`, { method: 'PUT', body: { __v: 0, ...team() } }), 403, who);
  }
});

test('acceptance 3 and rules 2, 5: the TD allocates three tasks to two people; each sees only their own, with due date and instructions', async () => {
  const id = await fresh('Allocation project');
  is(await complete(id), 409, /Choose the Project Lead/);
  assert.equal((await row(id)).stage, 1, 'stage 1 cannot be completed without a Project Lead');
  is(await allocate(id, team({ pm: null })), 400, /Choose the Project Manager who is the Project Lead/);
  is(await allocate(id), 200);
  const next = await row(id);
  assert.deepEqual([next.leadRole, next.leadName, next.pmName, next.smName, next.needsLead], ['pm', 'Annie Usha', 'Annie Usha', 'Sri Manager', false]);
  assert.equal((await task(id, 'lead')).done, true, 'choosing the lead marks the intake task done');
  assert.equal((await task(id, 'lead')).doneByName, 'Nupur Risbood');
  // Stage 1 is complete now; the TD completes it and enters the target date of stage 2.
  const r = is(await complete(id, { targetDate: day(20) }), 200);
  assert.deepEqual([r.project.stage, r.project.targetDate, r.project.stageStart, r.project.systemStatus], [2, day(20), today(), 'FEASIBILITY_IN_PROGRESS']);
  is(await allocate(id, feasibility()), 200);
  const annie = (await gbs('annie', '/me')).body;
  const here = (list) => list.filter((t) => t.projectId === id);
  assert.deepEqual(titles(here(annie.tasks.current)), ['feas-lead', 'feas-site']);
  const lead = here(annie.tasks.current).find((t) => t.key === 'feas-lead');
  assert.deepEqual([lead.dueDate, lead.instructions, lead.projectName, lead.stage, lead.stageName], [day(10), 'Start with the owner call', 'Allocation project', 2, 'Feasibility']);
  const sri = (await gbs('srmgr', '/me')).body;
  assert.deepEqual(titles(here(sri.tasks.current)), ['feas-energy']);
  assert.equal(here(sri.tasks.current)[0].instructions, 'Use the latest envelope data');
  assert.deepEqual((await gbs('pm3', '/me')).body.tasks.current, [], 'a person with nothing allocated sees nothing');
  assert.equal((await gbs('pm3', '/me')).body.projects.length, 0);
  assert.equal((await row(id)).toAllocate, 0);
});

test('acceptance 4 and the table: a PM cannot mark another person\'s task done, on screen or at the server; the TD may', async () => {
  const id = await atStage('Done permissions');
  is(await allocate(id, feasibility()), 200);
  const view = await details(id, 'annie');
  const flag = (key) => view.tasks.find((t) => t.key === key).canDone;
  assert.deepEqual([flag('feas-lead'), flag('feas-site'), flag('feas-energy')], [true, true, false], 'the page offers only own tasks');
  is(await tick('annie', id, 2, 'feas-energy'), 403, /only your own/);
  assert.equal((await task(id, 'feas-energy')).done, false);
  is(await tick('annie', id, 2, 'feas-lead'), 200);
  is(await tick('srmgr', id, 2, 'feas-lead'), 403, 'not the owner');
  is(await tick('srmgr', id, 2, 'feas-energy'), 200);
  is(await tick('nupur', id, 2, 'feas-site'), 200, 'the TD ticks any task');
  is(await tick('annie', id, 2, 'feas-lead', false), 200, 'an undo');
  assert.equal((await task(id, 'feas-lead')).done, false);
  is(await tick('annie', id, 3, 'design-lead'), 409, 'only tasks of the current stage');
  is(await tick('nupur', id, 2, 'no-such-task'), 404);
  is(await tick('nupur', id, 1, 'lead'), 409, 'recorded by the system');
  is(await tick('pm3', id, 2, 'feas-lead'), 404, 'a member sees only own projects');
});

test('acceptance 5 and rules 6, 7: 4 hours and 60% on a task; the task shows 60% and the TD sees the update and the hours', async () => {
  const id = await atStage('Progress project');
  is(await allocate(id, feasibility()), 200);
  const saved = is(await save('annie', today(), [entry(id, { task: 'feas-site', progress: 60 })]), 200);
  assert.deepEqual([saved.totalHours, saved.rows.length, saved.rows[0].progress, saved.rows[0].taskTitle], [4, 1, 60, 'Site, water, waste and materials feasibility']);
  const mine = (await gbs('annie', '/me')).body;
  assert.equal(mine.tasks.current.find((t) => t.projectId === id && t.key === 'feas-site').progress, 60);
  const d = await details(id);
  assert.equal(d.tasks.find((t) => t.key === 'feas-site').progress, 60);
  assert.equal(d.work.totalHours, 4);
  assert.deepEqual([d.work.rows[0].employeeName, d.work.rows[0].remarks, d.work.rows[0].activity, d.work.rows[0].service], ['Annie Usha', 'RWH sizing started', 'Calculations', 'Water']);
  // Rule 6: the latest entry by work date. An older day does not replace it; re-saving the day does.
  is(await save('annie', day(-1), [entry(id, { task: 'feas-site', progress: 80 })]), 200);
  assert.equal((await task(id, 'feas-site')).progress, 60);
  is(await save('annie', today(), [entry(id, { task: 'feas-site', progress: 70 })]), 200);
  assert.equal((await task(id, 'feas-site')).progress, 70);
  // Rule 7: 100% never closes the task.
  is(await save('annie', today(), [entry(id, { task: 'feas-site', progress: 100 })]), 200);
  const t = await task(id, 'feas-site');
  assert.deepEqual([t.progress, t.done], [100, false]);
  assert.equal((await row(id)).openTasks, 3);
  // The hours are in the existing DT-MIS work entries, for the person and for the directors.
  const own = (await call('annie', '/api/work-entries?mine=true')).body.items.filter((e) => e.project._id === id);
  assert.equal(own.length, 2);
  const todays = own.find((e) => e.date.slice(0, 10) === today());
  assert.deepEqual([todays.hours, todays.notes, todays.taskActivity, todays.progressPct, todays.type, todays.status, todays.gbs.service, todays.gbs.taskKey], [4, 'RWH sizing started', 'Calculations', 100, 'Regular', 'Pending', 'Water', 'feas-site']);
  assert.match(todays.wuNo, /^WU-\d{4}-\d{4}$/);
  const listed = (await call('md', `/api/work-entries?project=${id}`)).body.items;
  assert.equal(listed.length, 2);
});

test('acceptance 6 and the daily total: future date, 0 hours, more than 24 hours and the other checks are refused with what to correct', async () => {
  const id = await atStage('Validation project');
  is(await allocate(id, feasibility()), 200);
  const d0 = day(-10);
  const refused = async (date, entries, message) => {
    const r = await save('annie', date, entries);
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.match(r.body.message, message);
  };
  await refused(day(1), [entry(id)], /cannot be in the future.*today or an earlier/);
  await refused(d0, [entry(id, { hours: 0 })], /Activity 1: Enter the hours as more than 0/);
  await refused(d0, [entry(id, { hours: -2 })], /more than 0/);
  await refused(d0, [entry(id, { hours: 25 })], /cannot have more than 24 hours/);
  await refused(d0, [entry(id, { hours: 13 }), entry(id, { hours: 12, service: 'Energy' })], /total .* would be 25 hours.*reduce the hours by 1/);
  await refused(d0, [entry(id, { hours: 'x' })], /hours as a number/);
  await refused(d0, [entry(id, { remarks: '   ' })], /remarks/);
  await refused(d0, [entry(id, { remarks: 'x'.repeat(1001) })], /1,000 characters/);
  await refused(d0, [entry(id, { service: 'Tea break' })], /Choose the service/);
  await refused(d0, [entry(id, { activity: 'Napping' })], /Choose the activity/);
  await refused(d0, [entry(id, { progress: 101, task: 'feas-site' })], /above 100%/);
  await refused(d0, [entry(id, { progress: -1, task: 'feas-site' })], /below 0%/);
  await refused(d0, [entry(id, { progress: 50 })], /only when an allocated task is chosen/);
  await refused(d0, [entry(id, { task: 'feas-energy' })], /not allocated to you/);
  await refused(d0, [entry(id, { task: 'design-lead' })], /not allocated to you/);
  await refused(d0, [entry(id, { task: 'nonsense' })], /Choose the allocated task/);
  await refused(d0, [], /Add at least one activity/);
  await refused(d0, [entry(id, { extra: 1 })], /cannot be set/);
  await refused('2026-02-31', [entry(id)], /YYYY-MM-DD/);
  const other = await fresh('Not annie\'s project');
  await refused(d0, [entry(other)], /Choose one of your own Green Building projects/);
  await refused(d0, [entry('not-an-id')], /Pick the project/);
  is(await gbs('pm3', `/me/work/${d0}`, { method: 'PUT', body: { entries: [entry(id)] } }), 400, /own Green Building projects/);
  assert.equal((await gbs('annie', `/me/work/${d0}`)).body.rows.length, 0, 'nothing was saved');
  // A revision: filled details make the row a Revision.
  const ok = is(await save('annie', d0, [entry(id, { activity: 'Revision', revision: { no: 'R2', requestedBy: 'Owner', reason: 'Layout change' } }), entry(id, { service: 'Site', hours: 2 })]), 200);
  assert.deepEqual(ok.rows.map((r) => [r.activity, r.revision?.no ?? null, r.hours]), [['Revision', 'R2', 4], ['Calculations', null, 2]]);
  assert.equal((await call('annie', '/api/work-entries?mine=true')).body.items.find((e) => e.taskActivity === 'Revision').type, 'Revision');
});

test('rule 8 and the 24 h total: saving a day again replaces its Green Building rows, keeps the other DT-MIS form\'s rows and counts them', async () => {
  const id = await atStage('Replace project');
  is(await allocate(id, feasibility()), 200);
  const date = day(-2);
  const normal = await call('annie', '/api/work-entries', { method: 'POST', body: { project: f.project, date, hours: 10, notes: 'Other form', extraHoursReason: 'Deadline for the client submission' } });
  assert.equal(normal.status, 201, JSON.stringify(normal.body));
  const over = await save('annie', date, [entry(id, { hours: 15 })]);
  assert.equal(over.status, 400);
  assert.match(over.body.message, /total for .* would be 25 hours, including 10 hours already logged through the other DT-MIS form.*reduce the hours by 1/);
  const full = is(await save('annie', date, [entry(id, { hours: 14 })]), 200);
  assert.deepEqual([full.totalHours, full.gbsHours, full.otherHours], [24, 14, 10]);
  const again = is(await save('annie', date, [entry(id, { hours: 3, task: 'feas-site', progress: 20 }), entry(id, { hours: 2, service: 'Site' })]), 200);
  assert.deepEqual([again.rows.length, again.gbsHours, again.otherHours, again.totalHours], [2, 5, 10, 15]);
  const mine = (await call('annie', '/api/work-entries?mine=true')).body.items.filter((e) => e.date.slice(0, 10) === date);
  assert.equal(mine.length, 3, 'the other form\'s row stays, the Green Building rows were replaced');
  assert.ok(mine.some((e) => e.notes === 'Other form' && !e.gbs));
  const week = (await gbs('annie', `/me/work?from=${day(-3)}&to=${today()}`)).body;
  assert.deepEqual(week.days.filter((d) => d.date === date).map((d) => [d.totalHours, d.rows.length]), [[15, 2]]);
  assert.equal(week.dayHours[date], 15, 'dayHours carries the day\'s hours from both forms, for the week total on the Daily Work page');
  assert.equal((await gbs('srmgr', `/me/work/${date}`)).body.totalHours, 0, 'another person\'s day is not mixed in');
  // A day that has an approved row cannot be replaced.
  const { WorkEntry } = await api2('models/WorkEntry.js');
  await WorkEntry.updateOne({ employee: pe.annie, date: new Date(`${date}T00:00:00.000Z`), 'gbs.service': 'Site' }, { $set: { status: 'Approved' } });
  const refused = await save('annie', date, [entry(id, { hours: 1 })]);
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /approved.*cannot be changed/);
  const kept = (await gbs('annie', `/me/work/${date}`)).body;
  assert.deepEqual([kept.rows.length, kept.locked], [2, true], 'the approved day is untouched');
});

test('editing an old date keeps a project or task that was valid when saved; a new row needs a current one', async () => {
  const id = await atStage('Old date project');
  is(await allocate(id, feasibility()), 200);
  const date = day(-3);
  is(await save('annie', date, [entry(id, { task: 'feas-site', progress: 30 })]), 200);
  is(await tick('annie', id, 2, 'feas-site'), 200);
  is(await complete(id, { confirm: true }), 200);
  assert.equal((await row(id)).stage, 3);
  is(await save('annie', date, [entry(id, { task: 'feas-site', progress: 40, hours: 5 })]), 200, 'the task of the earlier stage stays for that row');
  is(await save('annie', day(-4), [entry(id, { task: 'feas-site' })]), 400, /current stage/);
  is(await write(id, '/hold', { onHold: true }, 'POST'), 200);
  is(await save('annie', date, [entry(id, { hours: 6 })]), 200, 'an old day of a project now on hold can still be edited');
  is(await save('annie', day(-4), [entry(id)]), 400, /is on hold/);
});

test('acceptance 7, 8 and rules 3, 4: the last task done shows ready to complete; completing with an open task asks twice', async () => {
  const id = await atStage('Ready project');
  is(await allocate(id, feasibility()), 200);
  for (const key of ['feas-lead', 'feas-site']) is(await tick('annie', id, 2, key), 200);
  assert.equal((await td()).attention.includes(id), false);
  assert.equal((await row(id)).readyToComplete, false);
  is(await tick('srmgr', id, 2, 'feas-energy'), 200);
  const data = await td();
  const ready = data.projects.find((p) => p.id === id);
  assert.deepEqual([ready.readyToComplete, ready.openTasks, ready.tasksDone, ready.tasksTotal, data.attention.includes(id)], [true, 0, 3, 3, true]);
  // One task open: a warning with the count and the task, then a second confirmation.
  is(await tick('srmgr', id, 2, 'feas-energy', false), 200);
  assert.equal((await row(id)).readyToComplete, false);
  const warn = await complete(id);
  assert.equal(warn.status, 409);
  assert.deepEqual([warn.body.code, warn.body.open, warn.body.tasks.map((t) => [t.key, t.assigneeName])], ['OPEN_TASKS', 1, [['feas-energy', 'Sri Manager']]]);
  assert.match(warn.body.message, /1 task still open in Feasibility/);
  assert.equal((await row(id)).stage, 2, 'nothing moved yet');
  is(await gbs('nupur', `/projects/${id}/complete-stage`, { method: 'POST', body: { __v: 0, confirm: true } }), 409, /changed by someone else/);
  const moved = is(await complete(id, { confirm: true, targetDate: day(30) }), 200);
  assert.deepEqual([moved.project.stage, moved.open, moved.project.stageStart, moved.project.targetDate, moved.project.daysInStage], [3, 1, today(), day(30), 0]);
  assert.deepEqual([moved.project.tasksDone, moved.project.tasksTotal], [0, 3]);
  const d = await details(id);
  assert.deepEqual(d.stages.slice(0, 3).map((s) => s.state), ['done', 'done', 'current']);
  assert.deepEqual([d.stages[1].completed, d.stages[1].completedByName], [today(), 'Nupur Risbood']);
  // Only the TD completes a stage.
  for (const who of ['annie', 'md']) is(await gbs(who, `/projects/${id}/complete-stage`, { method: 'POST', body: { __v: moved.project.__v, confirm: true } }), 403);
});

test('acceptance 9 and rule 5: a stage 6 task allocated in stage 5 shows under Upcoming tasks and moves to My tasks when stage 6 starts', async () => {
  const id = await atStage('Upcoming project', 5);
  is(await allocate(id, team({ stage: 6, tasks: [{ key: 'rev-energy', assignee: pe.srmgr, dueDate: day(40), instructions: 'Queries expected in March' }] })), 200);
  const mine = (list) => list.filter((t) => t.projectId === id);
  let sri = (await gbs('srmgr', '/me')).body;
  assert.deepEqual(titles(mine(sri.tasks.upcoming)), ['rev-energy']);
  assert.deepEqual(mine(sri.tasks.current), []);
  assert.equal(mine(sri.tasks.upcoming)[0].stageName, 'Review clarifications');
  is(await allocate(id, team({ stage: 4 })), 400, /earlier stage/);
  is(await complete(id, { confirm: true }), 200);
  assert.equal((await row(id)).stage, 6);
  sri = (await gbs('srmgr', '/me')).body;
  assert.deepEqual(titles(mine(sri.tasks.current)), ['rev-energy']);
  assert.deepEqual(mine(sri.tasks.upcoming), []);
});

test('acceptance 10 and rule 9: the Project Lead logs a monthly site report dated 28 December 2026; the next due date is 28 January 2027', async () => {
  const id = await atStage('Monitoring project', 7);
  is(await gbs('annie', `/projects/${id}/reports`, { method: 'POST', body: { date: '2026-12-28', remarks: 'Walk-through done' } }), 201);
  const d = await details(id);
  assert.deepEqual([d.project.targetDate, d.reports.nextDue, d.reports.frequency, d.reports.items.length], ['2027-01-28', '2027-01-28', 'monthly', 1]);
  assert.equal(d.reports.items[0].loggedByName, 'Annie Usha');
  assert.deepEqual([d.can.report, (await details(id, 'annie')).can.report, (await details(id, 'srmgr')).can.report], [true, true, false], 'the TD and the Project Lead, not the Sr. Manager');
  // Quarterly reports: three months; an older report does not move the date back.
  is(await write(id, '/details', { reportFrequency: 'quarterly' }), 200);
  is(await gbs('nupur', `/projects/${id}/reports`, { method: 'POST', body: { date: '2026-11-30' } }), 201, 'the TD logs reports too');
  assert.equal((await row(id)).targetDate, '2027-03-28', 'the latest report (28 Dec) decides');
  const q = await atStage('Quarterly project', 7);
  is(await write(q, '/details', { reportFrequency: 'quarterly' }), 200);
  is(await gbs('annie', `/projects/${q}/reports`, { method: 'POST', body: { date: '2026-11-30' } }), 201);
  assert.equal((await row(q)).targetDate, '2027-02-28', 'month-end clamp');
  is(await gbs('annie', `/projects/${q}/reports`, { method: 'POST', body: { date: day(1) } }), 400, /future/);
  is(await gbs('srmgr', `/projects/${q}/reports`, { method: 'POST', body: { date: day(-1) } }), 403, /Project Lead or the Technical Director/);
  const early = await atStage('Not monitoring yet', 3);
  is(await gbs('nupur', `/projects/${early}/reports`, { method: 'POST', body: { date: day(-1) } }), 409, /stage 7/);
});

test('acceptance 11: the CSV holds every project with stage, system status, team, task counts and dates', async () => {
  const id = await atStage('Csv project, "quoted"', 3);
  is(await allocate(id, team({ tasks: [{ key: 'design-water', assignee: pe.annie }] })), 200);
  is(await write(id, '/target', { targetDate: '2027-01-09' }), 200);
  const data = await td();
  const lines = rules.projectsCsv(data.projects).split('\r\n');
  assert.equal(lines.length, data.projects.length + 1);
  assert.equal(lines[0], 'Project,Job number,Client,Location,Rating target,Final rating,Stage,System status,Project Lead,Project Manager,Sr. Manager,Tasks done,Tasks in stage,Open tasks,Stage start,Days in stage,Target date,Status,On hold,Completed on');
  const mine = lines.find((l) => l.startsWith('"Csv project, ""quoted"""'));
  assert.match(mine, /,3\. Design interventions,DESIGN_INTEGRATION,Annie Usha,Annie Usha,Sri Manager,0,3,3,/);
  assert.match(mine, new RegExp(`,${today()},0,2027-01-09,`));
  for (const p of data.projects) assert.ok(lines.some((l) => l.includes(p.name.replace(/"/g, '""'))), p.name);
  assert.equal(rules.projectsCsv([{ name: '=SUM(A1)', stage: 1, stageName: 'x', status: 'none' }]).split('\r\n')[1].split(',')[0], "'=SUM(A1)");
});

test('rule 1: the status comes from the target date; rule 10: a project on hold is out of open tasks, workload, allocation lists and My tasks', async () => {
  const id = await atStage('Hold project');
  is(await allocate(id, feasibility()), 200);
  const set = async (targetDate) => (await write(id, '/target', { targetDate })).body.project;
  const overdue = await set(day(-3));
  assert.deepEqual([overdue.status, overdue.statusText, overdue.daysLeft], ['overdue', '3 days overdue', -3]);
  assert.equal((await set(day(0))).status, 'soon');
  assert.equal((await set(day(14))).status, 'soon');
  assert.equal((await set(day(15))).status, 'ontrack');
  assert.equal((await set(null)).status, 'none');
  await set(day(-3));
  const before = await td();
  const workload = (data, who) => data.workload.people.find((p) => p.id === who)?.open ?? 0;
  assert.ok(before.attention.includes(id));
  is(await write(id, '/hold', { onHold: true, reason: 'Waiting for the owner' }, 'POST'), 200);
  const after = await td();
  const p = after.projects.find((x) => x.id === id);
  assert.deepEqual([p.status, p.onHold, p.openTasks, p.toAllocate, p.statusText], ['hold', true, 0, 0, 'On hold']);
  assert.equal(after.kpis.openTasks, before.kpis.openTasks - 3);
  assert.equal(after.kpis.overdue, before.kpis.overdue - 1);
  assert.equal(after.kpis.active, before.kpis.active, 'a project on hold is still active');
  assert.equal(workload(after, pe.annie), workload(before, pe.annie) - 2);
  assert.equal(workload(after, pe.srmgr), workload(before, pe.srmgr) - 1);
  assert.ok(!after.attention.includes(id) && !after.allocation.includes(id));
  assert.ok(after.board.find((s) => s.no === 2).ids.includes(id), 'still on the stage board');
  const mine = (await gbs('annie', '/me')).body;
  assert.equal(mine.tasks.current.some((t) => t.projectId === id), false, 'not in My tasks');
  assert.equal(mine.projects.find((x) => x.id === id).onHold, true, 'still under My projects');
  assert.equal(mine.workProjects.some((x) => x.id === id), false);
  is(await tick('annie', id, 2, 'feas-lead'), 409, /on hold/);
  is(await tick('nupur', id, 2, 'feas-lead'), 409, /on hold/);
  is(await complete(id), 409, /on hold/);
  is(await write(id, '/back', {}, 'POST'), 409, /on hold/);
  is(await write(id, '/hold', { onHold: true }, 'POST'), 409, /already on hold/);
  is(await save('annie', today(), [entry(id)]), 400, /on hold/);
  is(await write(id, '/hold', { onHold: false }, 'POST'), 200);
  assert.equal((await row(id)).openTasks, 3);
  assert.equal((await gbs('annie', '/me')).body.tasks.current.filter((t) => t.projectId === id).length, 2);
  // An unallocated task counts in the allocation list until it is allocated.
  const bare = await atStage('Unallocated project', 2);
  const b = await row(bare);
  assert.deepEqual([b.toAllocate, b.needsAllocation], [3, true]);
  assert.ok((await td()).allocation.includes(bare));
  assert.equal((await td()).workload.unallocated >= 3, true);
});

test('going back a stage: the earlier stage is current again from today, task marks stay and the history keeps both moves', async () => {
  const id = await atStage('Back project', 3);
  is(await write(id, '/back', { targetDate: day(12) }, 'POST'), 200);
  is(await allocate(id, feasibility()), 200);
  const p = await row(id);
  assert.deepEqual([p.stage, p.stageStart, p.targetDate, p.systemStatus], [2, today(), day(12), 'FEASIBILITY_IN_PROGRESS']);
  is(await tick('annie', id, 2, 'feas-lead'), 200);
  is(await complete(id, { confirm: true }), 200);
  is(await write(id, '/back', {}, 'POST'), 200);
  assert.equal((await row(id)).targetDate, null, 'blank when none is entered');
  assert.equal((await task(id, 'feas-lead')).done, true, 'the done mark stayed');
  const d = await details(id);
  assert.ok(d.history.some((h) => /Moved back from stage 3, Design interventions to stage 2, Feasibility/.test(h.action)));
  assert.ok(d.history.some((h) => /Completed stage 2, Feasibility, with 2 tasks still open/.test(h.action)));
  const first = await fresh('First stage');
  is(await write(first, '/back', {}, 'POST'), 409, /first stage/);
});

test('rule 11: allocations, stage changes, holds, site reports, updates and task completion are recorded with the person and the time', async () => {
  const id = await atStage('History project', 2);
  is(await allocate(id, feasibility()), 200);
  is(await tick('annie', id, 2, 'feas-site'), 200);
  is(await gbs('annie', `/projects/${id}/updates`, { method: 'POST', body: { text: 'Owner has approved the site plan' } }), 201);
  is(await write(id, '/hold', { onHold: true, reason: 'Funding' }, 'POST'), 200);
  is(await write(id, '/hold', { onHold: false }, 'POST'), 200);
  is(await write(id, '/allocation', team({ sm: pe.pm3, tasks: [{ key: 'feas-energy', assignee: pe.pm3, dueDate: day(5) }] })), 200);
  const history = (await details(id)).history;
  const text = history.map((h) => h.action);
  for (const re of [/^Project Lead chosen: Annie Usha \(Project Manager\)/, /^Completed stage 1, Intake & role setup/, /^Started stage 2, Feasibility/,
    /^Task "Site, water, waste and materials feasibility" \(Feasibility\): allocated to Annie Usha, due /, /^Marked done: "Site, water, waste and materials feasibility"/,
    /^Posted an update: Owner has approved the site plan/, /^Put on hold: Funding/, /^Resumed from hold/, /^Sr\. Manager - Technical changed from Sri Manager to Pia Third/]) {
    assert.ok(text.some((a) => re.test(a)), `history has ${re}`);
  }
  const posted = history.find((h) => /Posted an update/.test(h.action));
  assert.equal(posted.byName, 'Annie Usha');
  assert.ok(Math.abs(Date.now() - new Date(posted.at).getTime()) < 120000);
  assert.ok(history.every((h) => h.byName && h.at));
  assert.equal(new Date(history[0].at) >= new Date(history.at(-1).at), true, 'newest first');
  // Reports are recorded as well.
  const mon = await atStage('History reports', 7);
  is(await gbs('annie', `/projects/${mon}/reports`, { method: 'POST', body: { date: '2026-12-28' } }), 201);
  assert.ok((await details(mon)).history.some((h) => /^Logged a site report dated 28 Dec 2026; next report due 28 Jan 2027/.test(h.action)));
});

test('permission table (spec section 2) on every route: Admin, FD, PM, SM, an unrelated engineer, a TD of another department', async () => {
  const P = await atStage('Matrix project');
  is(await allocate(P, feasibility()), 200);
  const Q = await atStage('Deepak and Sam project');
  is(await allocate(Q, team({ tasks: [{ key: 'feas-lead', assignee: pe.site }, { key: 'feas-site', assignee: pe.deepak }] })), 200);
  const everyone = ['admin', 'md', 'wd', 'ed', 'finance', 'engineer', 'tl', 'td', 'hvactd', 'gbshead', 'nupur', 'annie', 'srmgr', 'pm3', 'deepak', 'site'];
  const members = ['annie', 'srmgr', 'pm3', 'deepak', 'site'];
  const tds = ['nupur', 'gbshead'];
  const expectFor = (map, fallback = 403) => Object.fromEntries(everyone.map((who) => [who, map[who] ?? fallback]));
  const group = (list, status) => Object.fromEntries(list.map((who) => [who, status]));
  const stale = { __v: 9999 };
  const routes = [
    ['GET /td', 'GET', '/td', undefined, group(tds, 200)],
    ['GET /people', 'GET', '/people', undefined, group(tds, 200)],
    ['PUT allocation', 'PUT', `/projects/${P}/allocation`, { ...stale, ...team() }, group(tds, 409)],
    ['PUT target', 'PUT', `/projects/${P}/target`, { ...stale, targetDate: null }, group(tds, 409)],
    ['PUT details', 'PUT', `/projects/${P}/details`, { ...stale, notes: 'x' }, group(tds, 409)],
    ['POST complete-stage', 'POST', `/projects/${P}/complete-stage`, stale, group(tds, 409)],
    ['POST back', 'POST', `/projects/${P}/back`, stale, group(tds, 409)],
    ['POST hold', 'POST', `/projects/${P}/hold`, { ...stale, onHold: true }, group(tds, 409)],
    ['GET project', 'GET', `/projects/${P}`, undefined, { ...group(tds, 200), annie: 200, srmgr: 200, ...group(['pm3', 'deepak', 'site'], 404) }],
    ['PUT done', 'PUT', `/projects/${P}/tasks/2/feas-energy/done`, { done: false }, { ...group(tds, 200), srmgr: 200, annie: 403, ...group(['pm3', 'deepak', 'site'], 404) }],
    ['POST updates', 'POST', `/projects/${P}/updates`, { text: 'Site visit planned' }, { annie: 201, srmgr: 201, ...group(['pm3', 'deepak', 'site'], 404) }],
    ['POST reports', 'POST', `/projects/${P}/reports`, { date: day(-1) }, { ...group(tds, 409), annie: 409, srmgr: 403, ...group(['pm3', 'deepak', 'site'], 404) }],
    ['GET me', 'GET', '/me', undefined, group(members, 200)],
    ['GET me/work', 'GET', '/me/work', undefined, group(members, 200)],
    ['GET me/work/:date', 'GET', `/me/work/${today()}`, undefined, group(members, 200)],
    ['PUT me/work/:date', 'PUT', `/me/work/${day(-30)}`, { entries: [] }, group(members, 400)],
  ];
  for (const [name, method, path, body, map] of routes) {
    for (const [who, status] of Object.entries(expectFor(map))) {
      const r = await gbs(who, path, { method, body });
      assert.equal(r.status, status, `${name} as ${who}: ${JSON.stringify(r.body).slice(0, 200)}`);
    }
  }
  // Deepak and Sam hold a task allocated to them, so they are team members of their project.
  assert.equal((await gbs('deepak', `/projects/${Q}`)).status, 200);
  assert.equal((await gbs('site', `/projects/${Q}`)).status, 200);
  assert.deepEqual(titles((await gbs('site', '/me')).body.tasks.current.filter((t) => t.projectId === Q)), ['feas-lead']);
  const boot = (await call('site', '/api/meta/bootstrap')).body;
  assert.deepEqual([boot.capabilities.gbs.member, boot.nav[0].label, boot.home === 'gbs-my'], [true, 'GBS Dashboard', false], 'a coordinator outside the GBS department keeps their own home');
  assert.equal((await details(Q, 'deepak')).me.role, 'member');
  assert.equal((await call('nupur', '/api/gbs/td', {})).status, 200);
  assert.equal((await fetch(f.base + '/api/gbs/td')).status, 401, 'not signed in');
  assert.equal((await gbs('nupur', '/projects/not-an-id')).status, 404);
  assert.equal((await gbs('nupur', `/projects/${'a'.repeat(24)}`)).status, 404);
});

test('a stale __v is refused with 409 on every TD write, and nothing is saved', async () => {
  const id = await atStage('Stale project');
  is(await write(id, '/target', { targetDate: day(9) }), 200);
  const current = (await row(id)).__v;
  assert.ok(current >= 2);
  const before = JSON.stringify(await row(id));
  const bodies = [
    ['PUT', '/allocation', team({ tasks: [{ key: 'feas-site', assignee: pe.annie }] })], ['PUT', '/target', { targetDate: day(40) }], ['PUT', '/details', { notes: 'stale note' }],
    ['POST', '/complete-stage', { confirm: true }], ['POST', '/back', {}], ['POST', '/hold', { onHold: true }],
  ];
  for (const [method, path, body] of bodies) {
    const r = await gbs('nupur', `/projects/${id}${path}`, { method, body: { __v: current - 1, ...body } });
    assert.equal(r.status, 409, `${method} ${path}`);
    assert.equal(r.body.message, 'This project was changed by someone else. Refresh and try again.');
  }
  assert.equal(JSON.stringify(await row(id)), before);
  assert.equal((await task(id, 'feas-site')).assigneeId, null);
  const missing = await gbs('nupur', `/projects/${id}/target`, { method: 'PUT', body: { targetDate: day(2) } });
  assert.equal(missing.status, 400, 'the version is required');
  // Two TDs save from the same version: the second is refused.
  const v = (await row(id)).__v;
  const [a, b] = await Promise.all([gbs('nupur', `/projects/${id}/target`, { method: 'PUT', body: { __v: v, targetDate: day(3) } }), gbs('gbshead', `/projects/${id}/target`, { method: 'PUT', body: { __v: v, targetDate: day(4) } })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
});

test('allocation checks: lead required, people from the active list, 300 characters, system tasks, later stages allowed', async () => {
  const id = await atStage('Allocation checks');
  const { Employee } = f.models;
  const gone = await Employee.create({ empId: 'GBS-gone', firstName: 'Gone', lastName: 'Away', department: 'GBS', branch: 'Test HQ', status: 'Exited' });
  const bad = async (body, message) => is(await allocate(id, body), 400, message);
  await bad({ pm: pe.annie }, /Project Manager or the Sr\. Manager is the Project Lead/);
  await bad(team({ leadRole: 'td' }), /Project Manager or the Sr\. Manager is the Project Lead/);
  await bad(team({ leadRole: 'sm', sm: null }), /Choose the Sr\. Manager - Technical who is the Project Lead/);
  await bad(team({ extra: 1 }), /cannot be set/);
  await bad(team({ pm: 'nope' }), /Pick the Project Manager/);
  await bad(team({ pm: String(gone._id) }), /employee list/);
  await bad(team({ tasks: [{ key: 'feas-site', assignee: String(gone._id) }] }), /employee list/);
  await bad(team({ tasks: [{ key: 'feas-site', instructions: 'x'.repeat(301) }] }), /300 characters/);
  await bad(team({ tasks: [{ key: 'feas-site', dueDate: '2027-02-30' }] }), /valid due date/);
  await bad(team({ tasks: [{ key: 'feas-site' }, { key: 'feas-site' }] }), /listed twice/);
  await bad(team({ tasks: [{ key: 'design-lead' }] }), /not a task of stage 2/);
  await bad(team({ stage: 8, tasks: [{ key: 'final-rating' }] }), /recorded by the system/);
  await bad(team({ stage: 1, tasks: [{ key: 'lead' }] }), /earlier stage/);
  await bad(team({ stage: 12 }), /Choose a stage/);
  await bad(team({ tasks: [{ key: 'feas-site', ownerless: true }] }), /cannot be set/);
  // Unchanged fields stay: a later save that names only the person keeps due date and instructions.
  is(await allocate(id, team({ tasks: [{ key: 'feas-site', assignee: pe.annie, dueDate: day(8), instructions: 'Water first' }] })), 200);
  is(await allocate(id, team({ tasks: [{ key: 'feas-site', assignee: pe.pm3 }] })), 200);
  const t = await task(id, 'feas-site');
  assert.deepEqual([t.assigneeName, t.dueDate, t.instructions, t.suggestedName], ['Pia Third', day(8), 'Water first', 'Annie Usha']);
  is(await allocate(id, team({ tasks: [{ key: 'feas-site', assignee: null }] })), 200);
  assert.deepEqual([(await row(id)).toAllocate, (await task(id, 'feas-site')).assigneeId], [3, null]);
  // The Project Lead can change to the Sr. Manager; the change is recorded.
  is(await allocate(id, team({ leadRole: 'sm' })), 200);
  const r = await row(id);
  assert.deepEqual([r.leadRole, r.leadName], ['sm', 'Sri Manager']);
  assert.equal((await task(id, 'feas-lead')).suggestedName, 'Sri Manager', 'the usual lead is now the Sr. Manager');
  assert.ok((await details(id)).history.some((h) => /^Project Lead changed from Annie Usha \(Project Manager\) to Sri Manager \(Sr\. Manager - Technical\)/.test(h.action)));
  const people = is(await gbs('nupur', '/people'), 200).items;
  assert.equal(people[0].gbs, true, 'the GBS department comes first');
  assert.ok(people.some((x) => x.id === pe.annie) && !people.some((x) => x.id === String(gone._id)), 'only active employees');
  assert.deepEqual(Object.keys(people[0]).sort(), ['department', 'designation', 'empId', 'gbs', 'id', 'name']);
});

test('final certification and closure: the rating does the milestone, the closure tasks go to the TD, closing makes the project completed', async () => {
  const id = await atStage('Final project', 8);
  const early = await atStage('Too early for a rating', 3);
  is(await write(early, '/details', { finalRating: 'IGBC Gold' }), 400, /entered in stage 8, Final certification/);
  const rating = await task(id, 'final-rating');
  assert.deepEqual([rating.kind, rating.done], ['milestone', false]);
  assert.equal((await row(id)).toAllocate, 3, 'the milestone is not to be allocated; the three others are');
  assert.equal((await row(id)).openTasks, 4, 'but it counts as open');
  is(await tick('nupur', id, 8, 'final-rating'), 409, /final rating/);
  is(await write(id, '/details', { ratingTarget: 'IGBC Platinum', finalRating: 'IGBC Gold', notes: 'Plaque ordered', reportFrequency: 'quarterly' }), 200);
  const done = await task(id, 'final-rating');
  assert.deepEqual([done.done, done.doneByName], [true, 'Nupur Risbood']);
  const d = await details(id);
  assert.deepEqual([d.project.ratingTarget, d.project.finalRating, d.project.notes, d.project.reportFrequency, (await row(id)).openTasks], ['IGBC Platinum', 'IGBC Gold', 'Plaque ordered', 'quarterly', 3]);
  is(await write(id, '/details', { finalRating: '' }), 200);
  assert.equal((await task(id, 'final-rating')).done, false, 'undone if cleared');
  is(await write(id, '/details', { finalRating: 'IGBC Gold' }), 200);
  const moved = is(await complete(id, { confirm: true, targetDate: day(60) }), 200);
  assert.deepEqual([moved.project.stage, moved.project.systemStatus, moved.project.stageName], [9, 'CLOSEOUT PENDING', 'Project closure']);
  const tasks = (await details(id)).tasks.filter((t) => t.stage === 9);
  assert.deepEqual(tasks.map((t) => [t.key, t.assigneeName]), [['close-fin', 'Nupur Risbood'], ['close-tech', 'Nupur Risbood']], 'allocated to the TD who completed stage 8');
  assert.equal((await details(id)).project.tdName, 'Nupur Risbood');
  is(await allocate(id, team({ tasks: [{ key: 'close-tech', assignee: pe.annie }] })), 200, 'the TD can change that');
  for (const key of ['close-fin', 'close-tech']) is(await tick('nupur', id, 9, key), 200);
  assert.equal((await row(id)).readyToComplete, true);
  const closed = is(await complete(id), 200);
  assert.deepEqual([closed.project.completedAt, closed.project.systemStatus, closed.project.status, closed.project.openTasks], [today(), 'COMPLETED', 'completed', 0]);
  const data = await td();
  assert.ok(!data.board.some((s) => s.ids.includes(id)), 'a completed project leaves the stage board');
  assert.ok(data.kpis.completed >= 1);
  assert.ok(data.projects.some((p) => p.id === id), 'but stays in the project list');
  for (const [path, body, method] of [['/complete-stage', {}, 'POST'], ['/back', {}, 'POST'], ['/hold', { onHold: true }, 'POST'], ['/target', { targetDate: null }, 'PUT'], ['/allocation', team(), 'PUT']]) {
    is(await write(id, path, body, method), 409, /completed/);
  }
  is(await tick('nupur', id, 9, 'close-fin', false), 409, /completed/);
  const all = (await gbs('annie', '/me')).body.tasks.completed.filter((t) => t.projectId === id);
  assert.deepEqual(all.map((t) => [t.key, t.canReopen]), [['close-tech', false]], 'the task the TD ticked is in the assignee Completed list, and cannot be reopened');
});

test('member pages: pending from my team, completed with undo, my projects, project view without TD actions', async () => {
  const id = await atStage('Member pages');
  is(await allocate(id, team({ tasks: [{ key: 'feas-lead', assignee: pe.annie, dueDate: day(-2) }, { key: 'feas-energy', assignee: pe.srmgr, dueDate: day(3) }] })), 200);
  const boot = (await call('annie', '/api/meta/bootstrap')).body;
  assert.deepEqual(boot.nav.slice(0, 6).map((n) => n.label), ['GBS Dashboard', 'Daily Work', 'Pending from My Team', 'Upcoming Tasks', 'My Projects', 'Completed'], 'a lead also gets Pending from My Team');
  assert.deepEqual(boot.capabilities.gbs, { td: false, member: true, lead: true });
  assert.ok(!(await call('deepak', '/api/meta/bootstrap')).body.nav.some((n) => n.view === 'gbs-my-pending'), 'not for a member who leads nothing');
  const mine = (list) => list.filter((t) => t.projectId === id);
  const annie = (await gbs('annie', '/me')).body;
  assert.deepEqual(mine(annie.pending).map((p) => [p.kind, p.key, p.assigneeName]).sort(), [['allocate', 'feas-site', ''], ['task', 'feas-energy', 'Sri Manager']]);
  const overdue = mine(annie.tasks.current).find((t) => t.key === 'feas-lead');
  assert.deepEqual([overdue.status, overdue.statusText, overdue.daysLeft], ['overdue', '2 days overdue', -2]);
  assert.ok(annie.kpis.overdue >= 1 && annie.kpis.projectsILead >= 1);
  const mineP = annie.projects.find((p) => p.id === id);
  assert.deepEqual([mineP.myRole, mineP.myRoleText, mineP.stage, mineP.stageDone, mineP.stageTotal, mineP.myOpenTasks], ['lead', 'Project Lead', 2, 0, 3, 1]);
  assert.equal((await gbs('srmgr', '/me')).body.projects.find((p) => p.id === id).myRole, 'sm');
  assert.deepEqual((await gbs('deepak', '/me')).body.pending, [], 'only a Project Lead has Pending from My Team');
  is(await tick('srmgr', id, 2, 'feas-energy'), 200);
  is(await tick('nupur', id, 2, 'feas-site'), 200);
  is(await tick('annie', id, 2, 'feas-lead'), 200);
  const ready = (await gbs('annie', '/me')).body;
  assert.deepEqual(mine(ready.pending).map((p) => p.kind), ['complete'], 'waiting for the TD to complete the stage');
  const completed = mine(ready.tasks.completed);
  assert.deepEqual(completed.map((t) => [t.key, t.canReopen]), [['feas-lead', true]]);
  is(await tick('annie', id, 2, 'feas-lead', false), 200, 'reopened while the stage is current');
  is(await tick('annie', id, 2, 'feas-lead'), 200);
  is(await complete(id), 200);
  assert.equal(mine((await gbs('annie', '/me')).body.tasks.completed)[0].canReopen, false, 'not once the stage is complete');
  is(await tick('annie', id, 2, 'feas-lead', false), 409, /current stage/);
  // The project view of a member: own tasks only to tick, an update to post, no TD actions.
  const view = await details(id, 'annie');
  assert.deepEqual(view.can, { allocate: false, target: false, complete: false, back: false, hold: false, details: false, report: false, update: true });
  assert.equal((await details(id)).can.update, false, 'the TD does not post updates');
  assert.equal(view.me.lead, true);
  is(await gbs('annie', `/projects/${id}/updates`, { method: 'POST', body: { text: '' } }), 400, /Enter the update/);
  is(await gbs('annie', `/projects/${id}/updates`, { method: 'POST', body: { text: 'x'.repeat(1001) } }), 400, /1000 characters/);
});

test('read models carry everything the pages render', async () => {
  const id = await atStage('Shape project', 2);
  is(await allocate(id, feasibility()), 200);
  is(await write(id, '/details', { ratingTarget: 'LEED Gold', notes: 'Owner keen' }), 200);
  is(await save('annie', today(), [entry(id, { task: 'feas-site', progress: 10 })]), 200);
  const data = await td();
  assert.deepEqual(Object.keys(data).sort(), ['allocation', 'attention', 'board', 'kpis', 'master', 'me', 'projects', 'stages', 'today', 'workload']);
  assert.deepEqual(Object.keys(data.kpis).sort(), ['active', 'completed', 'openTasks', 'overdue', 'soon', 'toAllocate']);
  assert.deepEqual(Object.keys(data.workload), ['people', 'unallocated']);
  assert.deepEqual(data.stages.map((s) => s.no), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(Object.keys(await row(id)).sort(), ['__v', 'client', 'completedAt', 'daysInStage', 'daysLeft', 'finalRating', 'id', 'jobNumber', 'leadId', 'leadName', 'leadRole', 'location', 'name', 'needsAllocation', 'needsAttention', 'needsLead',
    'onHold', 'openTasks', 'pmId', 'pmName', 'ratingTarget', 'readyToComplete', 'smId', 'smName', 'stage', 'stageName', 'stageStart', 'status', 'statusText', 'systemStatus', 'targetDate', 'tasksDone', 'tasksTotal', 'toAllocate']);
  const d = await details(id);
  assert.deepEqual(Object.keys(d).sort(), ['can', 'history', 'me', 'project', 'reports', 'roleNames', 'stages', 'tasks', 'today', 'work']);
  assert.deepEqual(Object.keys(d.tasks.find((t) => t.key === 'feas-site')).sort(), ['allocatedByName', 'allocatedOn', 'assigneeId', 'assigneeName', 'canDone', 'done', 'doneByName', 'doneOn', 'dueDate', 'instructions', 'key', 'kind', 'progress', 'stage', 'stageName', 'suggestedId', 'suggestedName', 'title', 'usualRole']);
  assert.deepEqual(Object.keys(d.stages[1]).sort(), ['completed', 'completedByName', 'name', 'no', 'reports', 'start', 'state', 'systemStatus']);
  assert.deepEqual(Object.keys(d.work).sort(), ['rows', 'totalHours']);
  assert.deepEqual(Object.keys(d.work.rows[0]).sort(), ['activity', 'date', 'employeeId', 'employeeName', 'hours', 'id', 'progress', 'remarks', 'revision', 'service', 'status', 'taskKey', 'taskStage', 'taskTitle']);
  assert.deepEqual(Object.keys(d.reports).sort(), ['frequency', 'items', 'nextDue', 'stage']);
  assert.deepEqual([d.project.notes, d.project.ratingTarget, d.stages[1].state, d.stages[0].completed, d.stages[0].completedByName, d.tasks.length], ['Owner keen', 'LEED Gold', 'current', today(), 'Nupur Risbood', 22]);
  const sug = d.tasks.find((t) => t.key === 'feas-energy');
  assert.deepEqual([sug.suggestedId, sug.suggestedName, sug.assigneeName, sug.usualRole], [pe.srmgr, 'Sri Manager', 'Sri Manager', 'sm']);
  const m = (await gbs('annie', '/me')).body;
  assert.deepEqual(Object.keys(m).sort(), ['kpis', 'master', 'maxDayHours', 'me', 'pending', 'projects', 'tasks', 'today', 'workProjects']);
  assert.deepEqual(Object.keys(m.kpis).sort(), ['completed', 'open', 'overdue', 'projectsILead', 'soon']);
  assert.deepEqual(Object.keys(m.tasks.current.find((t) => t.projectId === id)).sort(), ['allocatedByName', 'canDone', 'daysLeft', 'done', 'doneOn', 'dueDate', 'id', 'instructions', 'key', 'onHold', 'progress', 'projectId', 'projectName', 'stage', 'stageName', 'status', 'statusText', 'title']);
  assert.deepEqual(m.workProjects.find((p) => p.id === id).tasks.map((t) => [t.key, t.progress]), [['feas-lead', null], ['feas-site', 10]]);
  const day1 = (await gbs('annie', `/me/work/${today()}`)).body;
  assert.deepEqual(Object.keys(day1).sort(), ['date', 'gbsHours', 'locked', 'otherHours', 'rows', 'totalHours']);
  assert.deepEqual(Object.keys(day1.rows[0]).sort(), ['activity', 'date', 'hours', 'id', 'locked', 'progress', 'projectId', 'projectName', 'refNo', 'remarks', 'revision', 'service', 'status', 'taskKey', 'taskStage', 'taskStageName', 'taskTitle', 'wuNo']);
});

test('projects: hidden only while untouched at stage 1 once the service is lost; a completed DT-MIS project is not created', async () => {
  const { Project } = f.models;
  const gone = await g.makeProject('Lost the service, untouched');
  const kept = await g.makeProject('Lost the service, touched');
  const finished = await g.makeProject('Already completed in DT-MIS', { status: 'Completed' });
  assert.ok((await td()).projects.some((p) => p.id === String(gone._id)));
  is(await allocate(String(kept._id)), 200);
  assert.ok(!(await td()).projects.some((p) => p.id === String(finished._id)));
  await Project.updateMany({ _id: { $in: [gone._id, kept._id] } }, { $set: { services: ['STR'] } });
  const after = await td();
  assert.ok(!after.projects.some((p) => p.id === String(gone._id)), 'untouched: hidden');
  assert.ok(after.projects.some((p) => p.id === String(kept._id)), 'touched: kept');
  is(await gbs('nupur', `/projects/${gone._id}`), 404);
});

test('the master lists are seeded in code and the saved document wins; the last stage is stages.length, not 9', async () => {
  const { GbsMaster } = await api2('models/gbs/GbsMaster.js');
  const saved = await GbsMaster.findById('gbs').lean();
  assert.equal(saved.stages.length, 9);
  assert.deepEqual(saved.services, ['Site', 'Water', 'Waste', 'Materials', 'Landscape', 'Energy', 'Daylight', 'LCA', 'IEQ', 'Overall coordination']);
  assert.equal(saved.stages[7].tasks.find((t) => t.kind === 'milestone').key, 'final-rating');
  const mid = await atStage('Master activities');
  is(await allocate(mid, feasibility()), 200);
  await GbsMaster.updateOne({ _id: 'gbs' }, { $set: { 'stages.0.name': 'Intake and roles', activities: ['Documents', 'Site audit'] } });
  const data = await td();
  assert.equal(data.stages[0].name, 'Intake and roles');
  assert.deepEqual(data.master.activities, ['Documents', 'Site audit']);
  is(await save('annie', day(-20), [entry(mid, { activity: 'Calculations' })]), 400, /Choose the activity/);
  is(await save('annie', day(-20), [entry(mid, { activity: 'Site audit' })]), 200);
  await GbsMaster.updateOne({ _id: 'gbs' }, { $set: { 'stages.0.name': saved.stages[0].name, activities: saved.activities } });
  // A shorter master: the project closes at its last stage.
  await GbsMaster.updateOne({ _id: 'gbs' }, { $set: { stages: saved.stages.slice(0, 3) } });
  try {
    const id = await fresh('Short process');
    is(await allocate(id), 200);
    is(await complete(id, { confirm: true }), 200);
    const last = is(await complete(id, { confirm: true }), 200);
    assert.deepEqual([last.project.stage, last.project.systemStatus], [3, 'CLOSEOUT PENDING']);
    const closed = is(await complete(id, { confirm: true }), 200);
    assert.deepEqual([closed.project.completedAt, closed.project.systemStatus], [today(), 'COMPLETED']);
  } finally {
    await GbsMaster.updateOne({ _id: 'gbs' }, { $set: { stages: saved.stages } });
  }
  assert.equal((await td()).stages.length, 9);
});

test('script add-gbs-service: dry run lists, --apply adds the service once, other projects are left alone', async () => {
  const { Project } = f.models;
  const { addGbsService, findCandidates } = await api2('scripts/add-gbs-service.js');
  const make = (name, services) => Project.create({ name, code: `SCRIPT-${name.replace(/\W+/g, '').slice(0, 12).toUpperCase()}`, branch: 'Test HQ', services, status: 'Active' });
  const [igbc, leed, green, griha, plain, other] = await Promise.all([
    make('IGBC Gold Tower', ['STR']), make('LEED Platinum Park', []), make('Green Building Study', ['SMEPF']),
    make('GRIHA 4 Star School', ['GBS']), make('Plain Hospital', ['STR']), make('Ileed Not A Word Clinic', ['ELE']),
  ]);
  const names = async () => (await findCandidates()).map((p) => p.name).sort();
  assert.deepEqual(await names(), ['Green Building Study', 'IGBC Gold Tower', 'LEED Platinum Park']);
  const lines = [];
  const dry = await addGbsService({ log: (l) => lines.push(l) });
  assert.deepEqual(dry, { found: 3, changed: 0 });
  assert.ok(lines.some((l) => /IGBC Gold Tower .*\[STR\] -> add GBS/.test(l)) && /^Dry run only: 3 project\(s\) would change/.test(lines.at(-1)));
  assert.deepEqual((await Project.find({ _id: { $in: [igbc._id, leed._id, green._id] } }).lean()).map((p) => p.services.includes('GBS')), [false, false, false], 'a dry run writes nothing');
  const applied = await addGbsService({ apply: true, log: () => {} });
  assert.deepEqual(applied, { found: 3, changed: 3 });
  const services = Object.fromEntries((await Project.find({ _id: { $in: [igbc._id, leed._id, green._id, griha._id, plain._id, other._id] } }).lean()).map((p) => [p.name, p.services]));
  assert.deepEqual(services, { 'IGBC Gold Tower': ['STR', 'GBS'], 'LEED Platinum Park': ['GBS'], 'Green Building Study': ['SMEPF', 'GBS'], 'GRIHA 4 Star School': ['GBS'], 'Plain Hospital': ['STR'], 'Ileed Not A Word Clinic': ['ELE'] });
  assert.deepEqual(await addGbsService({ apply: true, log: () => {} }), { found: 0, changed: 0 }, 'safe to run again');
  const listed = (await td()).projects.map((p) => p.name);
  for (const name of ['IGBC Gold Tower', 'LEED Platinum Park', 'Green Building Study']) assert.ok(listed.includes(name), `${name} is now on the TD dashboard`);
  assert.ok(!listed.includes('Plain Hospital'));
});

test('the existing sign-out gate counts Green Building hours; ids may be sent in capitals', async () => {
  const id = await atStage('Gate project');
  is(await allocate(id, feasibility()), 200);
  const date = rules.istDay();
  is(await save('pm3', date, [entry(id)]), 400, 'pm3 is not on this project');
  is(await save('annie', date, [entry(id.toUpperCase(), { hours: 1.5 })]), 200);
  const gate = (await call('annie', '/api/spoc/man-hours/status')).body;
  assert.equal(gate.required, true);
  // The gate reads today's rows by the server clock; that matches the IST day except between midnight and 05:30 IST.
  if (date === new Date().toISOString().slice(0, 10)) assert.deepEqual([gate.logged, gate.hours >= 1.5], [true, true]);
  assert.equal((await gbs('annie', `/projects/${id.toUpperCase()}`)).status, 200);
  is(await write(id, '/target', { targetDate: day(5) }), 200);
  is(await gbs('nupur', `/projects/${id.toUpperCase()}/target`, { method: 'PUT', body: { __v: (await row(id)).__v, targetDate: day(6) } }), 200);
});

test('where Admin chooses the GBS service, and the add-gbs-service command line', async () => {
  const web = (p) => readFileSync(resolve(import.meta.dirname, '..', p), 'utf8');
  assert.match(web('web/src/pages/NewProjectPage.jsx'), /const BASE_SERVICES = \[[^\]]*'GBS'/);
  assert.match(web('web/src/components/SpocServicesPanel.jsx'), /const SPOC_SERVICES = \[[^\]]*'GBS'/);
  assert.match(web('api/src/config/services.js'), /PROJECT_SERVICES = \[[^\]]*'GBS'/);
  const { execFileSync } = await import('node:child_process');
  const script = resolve(import.meta.dirname, '../api/src/scripts/add-gbs-service.js');
  const run = (args, env) => { try { execFileSync(process.execPath, [script, ...args], { env, stdio: 'pipe' }); return ''; } catch (e) { return String(e.stderr); } };
  const clean = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };
  assert.match(run([], clean), /Set MONGO_URI explicitly/);
  assert.match(run(['--wrong'], clean), /Usage: add-gbs-service\.js \[--apply\]/);
  assert.match(run(['--apply', 'x'], clean), /Usage: add-gbs-service\.js \[--apply\]/);
});
