import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { startLocalFixture } from './local-fixture.mjs';

// 15 Dec 2026: BIM Engineer dashboard (Stream 6). The engineer sees only their own projects, tasks and
// issues, logs daily progress, submits / resubmits models for the Team Lead, raises clash issues, reads
// the latest approved drawing and tracks their own performance. No allocation or task assignment.
let f;
let M;
const cookies = {};
const api = (path) => import(pathToFileURL(resolve(import.meta.dirname, '../api', path)).href);
const istDay = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offsetDays * 86400000));
const call = async (who, path, { method = 'GET', body } = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const uploadFields = async (who, path, fields, files = {}) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields ?? {})) if (v !== undefined) form.append(k, v);
  for (const [field, list] of Object.entries(files)) for (const [name, content] of list) form.append(field, new Blob([content]), name);
  const r = await fetch(f.base + path, { method: 'POST', headers: { Cookie: cookies[who] }, body: form });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const login = async (key) => {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
  assert.equal(r.status, 200, `Login ${key}`);
  cookies[key] = r.headers.get('set-cookie').split(';')[0];
};
const notes = (userKey, type) => M.Notification.countDocuments({ users: f.cast[userKey].user, ...(type ? { type } : {}) });
const card = (dash, key) => dash.body.cards.find((c) => c.key === key)?.count;
const state = {};

before(async () => {
  f = await startLocalFixture();
  const { User, Employee, Project } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  const extra = [
    ['bimtl', 'team_lead', { firstName: 'Sanath', lastName: 'Joshi', designation: 'Team Lead - BIM', department: 'BIM' }],
    ['bimeng', 'bim', { firstName: 'Bim', lastName: 'Engineer', designation: 'BIM Engineer', department: 'BIM' }],
    ['bimmod', 'bim', { firstName: 'Bim', lastName: 'Modeller', designation: 'BIM Modeller', department: 'BIM' }],
  ];
  for (const [key, role, emp] of extra) {
    const e = await Employee.create({ empId: `TEST-${key}`, branch: 'Test HQ', email: `${key}@datum-test.example`, ...emp });
    const u = await User.create({ name: `${emp.firstName} ${emp.lastName}`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  await Project.updateOne({ _id: f.project }, { $set: { services: ['SMEPF', 'BIM'], location: { city: 'Bengaluru', state: 'Karnataka' } } });
  M = {
    ...(await api('src/models/BimAllocation.js')), ...(await api('src/models/BimTask.js')), ...(await api('src/models/BimIssue.js')),
    ...(await api('src/models/BimFile.js')), ...(await api('src/models/Notification.js')),
  };
  for (const key of ['bimtl', 'bimeng', 'bimmod', 'tl', 'engineer', 'dmh']) await login(key);
  const alloc = await call('bimtl', '/api/bim-tl/allocations', {
    method: 'POST',
    body: { project: f.project, stage: 'GFC', scope: 'Structural BIM model, GFC stage', engineers: [f.cast.bimeng.employee], modellers: [f.cast.bimmod.employee], priority: 'High', targetDate: istDay(10) },
  });
  assert.equal(alloc.status, 201, JSON.stringify(alloc.body));
  state.alloc = alloc.body.item._id;
  const task = async (category, activity, assignee, dueDate, priority = 'Medium', extra = {}) => {
    const r = await call('bimtl', '/api/bim-tl/tasks', { method: 'POST', body: { allocation: state.alloc, category, activity, assignee, dueDate, priority, ...extra } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.item._id;
  };
  state.t1 = await task('Modelling', 'Column and beam modelling', f.cast.bimeng.employee, istDay(5), 'High', { element: 'Columns C1-C12', tlRemarks: 'Use the latest GFC drawings', description: 'Model columns and beams' });
  state.t2 = await task('Coordination', 'Clash detection and clash resolution', f.cast.bimeng.employee, istDay(-2));
  state.t3 = await task('Deliverables', 'IFC model export', f.cast.bimeng.employee, istDay(0));
  state.t4 = await task('Deliverables', 'Revit model preparation', f.cast.bimmod.employee, istDay(1));
  state.t5 = await task('Modelling', 'Slab modelling', f.cast.bimmod.employee, '');
});

after(async () => { await f?.stop(); });

test('only BIM logins read the engineer dashboard; the nav points role bim here', async () => {
  for (const who of ['tl', 'engineer', 'dmh']) {
    assert.equal((await call(who, '/api/bim-engineer/dashboard')).status, 403, `${who} dashboard`);
    assert.equal((await call(who, '/api/bim-engineer/meta')).status, 403, `${who} meta`);
  }
  const boot = await call('bimeng', '/api/meta/bootstrap');
  assert.ok(boot.body.nav.some((n) => n.view === 'bim-engineer'), 'BIM login has the dashboard in the nav');
  const meta = await call('bimeng', '/api/bim-engineer/meta');
  assert.equal(meta.status, 200);
  assert.deepEqual(meta.body.me.name, 'Bim Engineer');
  assert.equal(meta.body.modelFileLimitMb, 200);
  assert.deepEqual(meta.body.categories, ['Modelling', 'Coordination', 'Deliverables']);
  // No allocation / assignment endpoints for the engineer.
  assert.equal((await call('bimeng', '/api/bim-engineer/allocations', { method: 'POST', body: {} })).status, 404);
  assert.equal((await call('bimeng', '/api/bim-engineer/tasks', { method: 'POST', body: {} })).status, 404);
  assert.equal((await call('bimeng', '/api/bim-tl/allocations', { method: 'POST', body: {} })).status, 403);
});

test('dashboard cards and details show only the engineer’s own assigned work', async () => {
  const dash = await call('bimeng', '/api/bim-engineer/dashboard');
  assert.equal(dash.status, 200);
  assert.equal(dash.body.cards.length, 10);
  assert.deepEqual(dash.body.cards.map((c) => c.key), ['projects', 'assigned', 'inProgress', 'pending', 'submitted', 'revision', 'issues', 'clashes', 'completed', 'overdue']);
  assert.deepEqual([card(dash, 'projects'), card(dash, 'assigned'), card(dash, 'inProgress'), card(dash, 'pending'), card(dash, 'overdue')], [1, 3, 0, 3, 1]);
  assert.deepEqual(dash.body.buckets, { Upcoming: 1, 'Due Today': 1, Overdue: 1, Completed: 0 });
  const assigned = await call('bimeng', '/api/bim-engineer/cards/assigned');
  assert.equal(assigned.body.tasks.length, 3);
  assert.ok(assigned.body.tasks.every((t) => t.projectName === 'Assigned workflow project'));
  const projects = (await call('bimeng', '/api/bim-engineer/projects')).body.items;
  assert.equal(projects.length, 1);
  assert.equal(projects[0].stage, 'GFC');
  assert.equal(projects[0].leadName, 'Sanath Joshi');
  assert.equal(projects[0].scope, 'Structural BIM model, GFC stage');
  assert.match(projects[0].location, /Bengaluru/);
  assert.equal(projects[0].taskCounts.mine, 3);
  const detail = await call('bimeng', `/api/bim-engineer/projects/${f.project}`);
  assert.equal(detail.body.item.projectCode, 'TEST-ASSIGNED');
  assert.equal(detail.body.tasks.length, 3);
  // The modeller sees only their own two tasks.
  const mod = await call('bimmod', '/api/bim-engineer/dashboard');
  assert.deepEqual([card(mod, 'assigned'), card(mod, 'pending'), card(mod, 'overdue')], [2, 2, 0]);
  assert.equal((await call('bimmod', '/api/bim-engineer/tasks')).body.items.length, 2);
  assert.equal((await call('bimeng', `/api/bim-engineer/tasks/${state.t4}`)).status, 404, 'another person’s task is hidden');
  assert.equal((await call('engineer', '/api/bim-engineer/tasks')).status, 403);
});

test('daily progress update keeps a work log and moves the task to In Progress', async () => {
  const r = await uploadFields('bimeng', `/api/bim-engineer/tasks/${state.t1}/updates`, {
    date: istDay(0), activity: 'Column modelling', element: 'Columns C1-C12', workCompleted: 'Modelled 40% of the columns',
    progressPct: '40', pendingWork: 'Beams', issuesFaced: 'None', supportRequired: 'Grid clarification', expectedCompletion: istDay(4),
  }, { files: [['progress.png', 'png bytes']] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.item.status, 'In Progress');
  assert.equal(r.body.item.progressPct, 40);
  assert.equal(r.body.item.updates.length, 1);
  assert.equal(r.body.item.updates[0].screenshots.length, 1);
  assert.equal((await uploadFields('bimeng', `/api/bim-engineer/tasks/${state.t1}/updates`, { date: istDay(0) }, {})).status, 400, 'activity or work is required');
  assert.equal((await uploadFields('bimeng', `/api/bim-engineer/tasks/${state.t4}/updates`, { activity: 'x' }, {})).status, 404, 'not my task');
  const log = await call('bimeng', '/api/bim-engineer/daily-log');
  assert.equal(log.body.items.length, 1);
  assert.equal(log.body.items[0].task, 'Column and beam modelling');
  assert.equal(log.body.items[0].progressPct, 40);
  assert.equal((await call('bimeng', `/api/bim-engineer/tasks/${state.t1}/status`, { method: 'POST', body: { status: 'On Hold', note: 'Waiting for grid' } })).body.item.status, 'On Hold');
  assert.equal((await call('bimeng', `/api/bim-engineer/tasks/${state.t1}/status`, { method: 'POST', body: { status: 'Submitted for Review' } })).status, 400, 'review states go through submit');
  assert.equal((await call('bimeng', `/api/bim-engineer/tasks/${state.t1}/status`, { method: 'POST', body: { status: 'In Progress' } })).body.item.status, 'In Progress');
  const dash = await call('bimeng', '/api/bim-engineer/dashboard');
  assert.equal(card(dash, 'inProgress'), 1);
});

test('submit a model, receive the Team Lead’s revision, resubmit and track approval', async () => {
  assert.equal((await uploadFields('bimeng', `/api/bim-engineer/tasks/${state.t1}/submit`, { remarks: 'First issue' }, {})).status, 400, 'model file is required');
  const submit = await uploadFields('bimeng', `/api/bim-engineer/tasks/${state.t1}/submit`, { remarks: 'First issue' }, { modelFile: [['model-v1.rvt', 'revit v1']] });
  assert.equal(submit.status, 201, JSON.stringify(submit.body));
  assert.equal(submit.body.item.status, 'Submitted for Review');
  assert.equal(submit.body.item.submissions.length, 1);
  assert.equal(submit.body.item.submissions[0].version, 1);
  assert.ok(await notes('bimtl', 'bim-model-submitted') >= 1, 'Team Lead told a model was submitted');
  let dash = await call('bimeng', '/api/bim-engineer/dashboard');
  assert.equal(card(dash, 'submitted'), 1);
  assert.equal((await uploadFields('bimeng', `/api/bim-engineer/tasks/${state.t1}/submit`, {}, { modelFile: [['again.rvt', 'x']] })).status, 409, 'already with the Team Lead');
  // The Team Lead returns it for correction through the TL dashboard.
  const ret = await call('bimtl', `/api/bim-tl/tasks/${state.t1}/review/return`, { method: 'POST', body: { remarks: 'Grid C4 is off by 150 mm' } });
  assert.equal(ret.status, 200, JSON.stringify(ret.body));
  dash = await call('bimeng', '/api/bim-engineer/dashboard');
  assert.equal(card(dash, 'submitted'), 0);
  assert.equal(card(dash, 'revision'), 1);
  const returned = (await call('bimeng', `/api/bim-engineer/tasks/${state.t1}`)).body.item;
  assert.equal(returned.status, 'Revision Required');
  assert.equal(returned.submissions[0].reviewComments.at(-1).text, 'Grid C4 is off by 150 mm');
  const resub = await uploadFields('bimeng', `/api/bim-engineer/tasks/${state.t1}/submit`, { remarks: 'Grid corrected' }, {
    modelFile: [['model-v2.rvt', 'revit v2']], ifcFile: [['model-v2.ifc', 'ifc v2']], supportingDrawings: [['plan.pdf', 'pdf'], ['section.pdf', 'pdf']],
  });
  assert.equal(resub.status, 201, JSON.stringify(resub.body));
  assert.equal(resub.body.item.status, 'Resubmitted');
  assert.equal(resub.body.item.submissions.length, 2);
  assert.equal(resub.body.item.submissions[1].version, 2);
  assert.equal(resub.body.item.submissions[1].supportingDrawings.length, 2);
  assert.ok(await notes('bimtl', 'bim-model-resubmitted') >= 1);
  dash = await call('bimeng', '/api/bim-engineer/dashboard');
  assert.equal(card(dash, 'revision'), 0);
  assert.equal(card(dash, 'submitted'), 1);
  assert.equal((await call('bimeng', `/api/bim-tl/tasks/${state.t1}/review/approve`, { method: 'POST', body: {} })).status, 403, 'engineers cannot approve');
  const appr = await call('bimtl', `/api/bim-tl/tasks/${state.t1}/review/approve`, { method: 'POST', body: { note: 'Good' } });
  assert.equal(appr.status, 200, JSON.stringify(appr.body));
  dash = await call('bimeng', '/api/bim-engineer/dashboard');
  assert.equal(card(dash, 'submitted'), 0);
  assert.equal(card(dash, 'completed'), 1);
  const done = (await call('bimeng', `/api/bim-engineer/tasks/${state.t1}`)).body.item;
  assert.equal(done.status, 'Approved');
  assert.ok(await notes('bimeng', 'bim-model-approved') >= 1, 'engineer told the model was approved');
  assert.equal((await uploadFields('bimeng', `/api/bim-engineer/tasks/${state.t1}/updates`, { activity: 'x' }, {})).status, 409, 'closed task');
});

test('raise a clash, add screenshots, update resolution status and see the history', async () => {
  const raise = await call('bimeng', '/api/bim-engineer/issues', {
    method: 'POST',
    body: { project: f.project, task: state.t2, type: 'Clash', element: 'Beam B12 / duct', discipline: 'MEP', description: 'Duct passes through beam B12', priority: 'High', team: 'MEP Team', dueDate: istDay(3) },
  });
  assert.equal(raise.status, 201, JSON.stringify(raise.body));
  state.issue = raise.body.item._id;
  assert.equal(raise.body.item.status, 'Reported');
  assert.ok(await notes('bimtl', 'bim-issue-raised') >= 1, 'Team Lead told an issue was raised');
  let dash = await call('bimeng', '/api/bim-engineer/dashboard');
  assert.deepEqual([card(dash, 'issues'), card(dash, 'clashes')], [1, 1]);
  const shot = await uploadFields('bimeng', `/api/bim-engineer/issues/${state.issue}/files?kind=screenshots`, {}, { files: [['clash.png', 'png'], ['clash-2.png', 'png']] });
  assert.equal(shot.body.item.screenshots.length, 2);
  const fixed = await uploadFields('bimeng', `/api/bim-engineer/issues/${state.issue}/files?kind=corrected`, {}, { files: [['fixed.png', 'png']] });
  assert.equal(fixed.body.item.correctedScreenshots.length, 1);
  assert.equal((await call('bimeng', `/api/bim-engineer/issues/${state.issue}/status`, { method: 'POST', body: { status: 'Closed' } })).status, 400);
  const under = await call('bimeng', `/api/bim-engineer/issues/${state.issue}/status`, { method: 'POST', body: { status: 'Under Coordination', note: 'MEP team informed' } });
  assert.equal(under.body.item.status, 'Under Coordination');
  const res = await call('bimeng', `/api/bim-engineer/issues/${state.issue}/status`, { method: 'POST', body: { status: 'Resolved', note: 'Duct lowered 200 mm' } });
  assert.equal(res.body.item.status, 'Resolved');
  assert.ok(res.body.item.resolvedAt);
  dash = await call('bimeng', '/api/bim-engineer/dashboard');
  assert.deepEqual([card(dash, 'issues'), card(dash, 'clashes')], [0, 0]);
  const full = await call('bimeng', `/api/bim-engineer/issues/${state.issue}`);
  assert.ok(full.body.item.history.length >= 3, 'communication history kept');
  assert.equal((await call('bimmod', `/api/bim-engineer/issues/${state.issue}`)).status, 404, 'another person’s issue is hidden');
  // A drawing request stays pending in the follow-ups.
  const dr = await call('bimeng', '/api/bim-engineer/issues', { method: 'POST', body: { project: f.project, type: 'Drawing request', description: 'Need the revised GFC foundation plan' } });
  assert.equal(dr.status, 201);
  assert.equal(dr.body.item.status, 'Open');
  state.drawingIssue = dr.body.item._id;
  assert.equal((await call('bimeng', '/api/bim-engineer/issues', { method: 'POST', body: { project: f.other, type: 'Clash', description: 'Not my project' } })).status, 404);
});

test('documents: the latest approved revision is marked separately from the latest upload', async () => {
  const fields = { project: f.project, category: 'Structural Drawing', name: 'Foundation plan', revision: 'R1' };
  const v1 = await uploadFields('bimtl', '/api/bim-tl/files', fields, { file: [['foundation-r1.pdf', 'r1 pdf']] });
  assert.equal(v1.status, 201, JSON.stringify(v1.body));
  assert.equal((await call('bimtl', `/api/bim-tl/files/${v1.body.item._id}/approve`, { method: 'POST', body: {} })).status, 200);
  const v2 = await uploadFields('bimtl', '/api/bim-tl/files', { ...fields, revision: 'R2', remarks: 'Revised grid' }, { file: [['foundation-r2.pdf', 'r2 pdf']] });
  assert.equal(v2.status, 201, JSON.stringify(v2.body));
  const docs = await call('bimeng', '/api/bim-engineer/files');
  assert.equal(docs.status, 200);
  const doc = docs.body.items.find((x) => x.name === 'Foundation plan');
  assert.equal(doc.version, 2);
  assert.equal(doc.revision, 'R2');
  assert.equal(doc.approved, false);
  assert.equal(doc.latestApproved.revision, 'R1');
  assert.equal(doc.latestApproved.version, 1);
  const versions = await call('bimeng', `/api/bim-engineer/files/${doc._id}/versions`);
  assert.deepEqual(versions.body.items.map((x) => [x.version, x.approved]), [[2, false], [1, true]]);
  const dl = await fetch(`${f.base}/api/bim-engineer/files/${doc.latestApproved._id}/download`, { headers: { Cookie: cookies.bimeng } });
  assert.equal(dl.status, 200);
  assert.equal(await dl.text(), 'r1 pdf');
  const foreign = await M.BimFile.create({ project: f.other, category: 'Structural Drawing', name: 'Other project plan', version: 1, file: 'bim/foreign.pdf' });
  assert.equal((await fetch(`${f.base}/api/bim-engineer/files/${foreign._id}/download`, { headers: { Cookie: cookies.bimeng } })).status, 404);
  // My own submission file downloads; a colleague’s task file stays private.
  const mine = (await call('bimeng', `/api/bim-engineer/tasks/${state.t1}`)).body.item.submissions.at(-1);
  assert.equal((await fetch(`${f.base}/api/bim-engineer/download/${mine.modelFile.file}`, { headers: { Cookie: cookies.bimeng } })).status, 200);
  const theirs = await uploadFields('bimmod', `/api/bim-engineer/tasks/${state.t4}/updates`, { activity: 'Modelling' }, { files: [['mod-only.png', 'png']] });
  const modFile = theirs.body.item.updates[0].screenshots[0].file;
  assert.equal((await fetch(`${f.base}/api/bim-engineer/download/${modFile}`, { headers: { Cookie: cookies.bimeng } })).status, 404);
  assert.equal((await fetch(`${f.base}/api/bim-engineer/download/${modFile}`, { headers: { Cookie: cookies.bimmod } })).status, 200);
});

test('pending & follow-ups buckets, kinds and the daily work log', async () => {
  const all = await call('bimeng', '/api/bim-engineer/follow-ups');
  assert.equal(all.body.kinds.length, 9);
  assert.deepEqual(all.body.counts, { Upcoming: 1, 'Due Today': 1, Overdue: 1, Completed: 2 });
  assert.equal(all.body.byKind.Completed, 2);
  assert.equal(all.body.byKind['Task approaching due date'], 1);
  assert.equal(all.body.byKind['Overdue task'], 1);
  assert.equal(all.body.byKind['Awaiting revised drawings or design inputs'], 1);
  const overdue = await call('bimeng', '/api/bim-engineer/follow-ups?bucket=Overdue');
  assert.equal(overdue.body.items.length, 1);
  assert.equal(overdue.body.items[0].activity, 'Clash detection and clash resolution');
  assert.equal(overdue.body.items[0].flags[0], 'Overdue');
  const dr = await call('bimeng', '/api/bim-engineer/follow-ups?kind=Awaiting revised drawings or design inputs');
  assert.equal(dr.body.items.length, 1);
  assert.equal(dr.body.items[0].refType, 'issue');
  const log = await call('bimeng', '/api/bim-engineer/daily-log');
  assert.equal(log.body.items.length, 1);
  assert.equal((await call('bimeng', `/api/bim-engineer/daily-log?from=${istDay(1)}`)).body.items.length, 0);
});

test('own performance: on-time, delayed, submissions, revisions and clash counts', async () => {
  const perf = await call('bimeng', '/api/bim-engineer/performance');
  assert.equal(perf.status, 200);
  const t = perf.body.totals;
  assert.equal(t.assigned, 3);
  assert.equal(t.completed, 1);
  assert.equal(t.pending, 2);
  assert.equal(t.overdue, 1);
  assert.equal(t.onTimePct, 100);
  assert.equal(t.delayed, 1);
  assert.equal(t.modelsSubmitted, 2);
  assert.equal(t.modelsApproved, 1);
  assert.equal(t.revisions, 1);
  assert.equal(t.clashesRaised, 2);
  assert.equal(t.clashesResolved, 1);
  assert.equal(t.progressPct, 33);
  assert.equal(t.projects, 1);
  assert.equal(perf.body.daily.length, 1);
  assert.equal(perf.body.daily[0].updates, 1);
  assert.ok(perf.body.weekly.length >= 1);
  const mod = (await call('bimmod', '/api/bim-engineer/performance')).body.totals;
  assert.equal(mod.assigned, 2);
  assert.equal(mod.completed, 0);
  assert.equal(mod.modelsSubmitted, 0);
});
