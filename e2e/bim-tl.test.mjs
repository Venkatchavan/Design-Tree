import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { startLocalFixture } from './local-fixture.mjs';

// 15 Dec 2026: BIM Team Lead dashboard (Stream 5): allocation, tasks, model review & QC,
// coordination issues, document versions, escalation, follow-ups, performance and alerts.
let f;
let M;
const cookies = {};
const api = (path) => import(pathToFileURL(resolve(import.meta.dirname, '../api', path)).href);
const istDay = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offsetDays * 86400000));
const call = async (who, path, { method = 'GET', body } = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const upload = async (who, path, fields, files, field = 'file') => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  for (const [name, content] of files) form.append(field, new Blob([content]), name);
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
  // The project was allotted to the BIM service by the Design Management team.
  await Project.updateOne({ _id: f.project }, { $set: { services: ['SMEPF', 'BIM'] } });
  M = {
    ...(await api('src/models/BimAllocation.js')), ...(await api('src/models/BimTask.js')), ...(await api('src/models/BimIssue.js')),
    ...(await api('src/models/BimFile.js')), ...(await api('src/models/Notification.js')),
  };
  M.alerts = await api('src/services/bimAlerts.js');
  M.scope = await api('src/utils/bimScope.js');
  for (const key of ['bimtl', 'bimeng', 'bimmod', 'tl', 'dmh', 'td', 'engineer']) await login(key);
});
after(async () => { await f?.stop(); });

test('only the BIM Team Lead writes; DMH reads; engineers and others get 403', async () => {
  for (const who of ['bimeng', 'tl', 'engineer']) {
    assert.equal((await call(who, '/api/bim-tl/dashboard')).status, 403, `${who} dashboard`);
    assert.equal((await call(who, '/api/bim-tl/allocations', { method: 'POST', body: {} })).status, 403, `${who} allocate`);
  }
  assert.equal((await call('bimtl', '/api/bim-tl/dashboard')).status, 200);
  assert.equal((await call('dmh', '/api/bim-tl/dashboard')).status, 200, 'DMH reads');
  assert.equal((await call('dmh', '/api/bim-tl/allocations', { method: 'POST', body: { project: f.project, stage: 'CD', scope: 'x' } })).status, 403, 'DMH cannot allocate');
  const boot = await call('bimtl', '/api/meta/bootstrap');
  assert.ok(boot.body.nav.some((n) => n.view === 'bim-tl'), 'TL has the dashboard in the nav');
});

test('dashboard shows 10 cards; the allotted project is yet to be allocated', async () => {
  const dash = await call('bimtl', '/api/bim-tl/dashboard');
  assert.equal(dash.body.cards.length, 10);
  assert.deepEqual(dash.body.cards.map((c) => c.key), ['total', 'yet', 'inProgress', 'review', 'coordination', 'approval', 'revision', 'approved', 'overdue', 'completed']);
  assert.equal(card(dash, 'total'), 1);
  assert.equal(card(dash, 'yet'), 1);
  const pool = await call('bimtl', '/api/bim-tl/projects/pool');
  assert.deepEqual(pool.body.items.map((p) => p._id), [f.project]);
  const detail = await call('bimtl', '/api/bim-tl/cards/yet');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.pool.length, 1);
  assert.equal((await call('bimtl', '/api/bim-tl/cards/nope')).status, 404);
});

test('allocate to engineer and modeller; duplicate active allocation is 409', async () => {
  const body = { project: f.project, stage: 'GFC', scope: 'Structural BIM model, GFC', engineers: [f.cast.bimeng.employee], modellers: [f.cast.bimmod.employee], priority: 'High', targetDate: istDay(30), remarks: 'Start now' };
  assert.equal((await call('bimtl', '/api/bim-tl/allocations', { method: 'POST', body: { ...body, scope: ' ' } })).status, 400);
  assert.equal((await call('bimtl', '/api/bim-tl/allocations', { method: 'POST', body: { ...body, engineers: ['0'.repeat(24)] } })).status, 400, 'unknown employee');
  const r = await call('bimtl', '/api/bim-tl/allocations', { method: 'POST', body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  state.alloc = r.body.item._id;
  assert.match(r.body.item.number, /^BIMA-/);
  assert.equal(r.body.item.derivedStatus, 'Not Started');
  assert.equal(r.body.item.engineers[0].name, 'Bim Engineer');
  const dup = await call('bimtl', '/api/bim-tl/allocations', { method: 'POST', body });
  assert.equal(dup.status, 409);
  assert.equal(await M.BimAllocation.countDocuments({ project: f.project, stage: 'GFC' }), 1);
  assert.ok(await notes('bimeng', 'bim-allocation') >= 1, 'engineer notified of the allocation');
  const dash = await call('bimtl', '/api/bim-tl/dashboard');
  assert.equal(card(dash, 'yet'), 0);
  assert.equal(card(dash, 'total'), 1);
  // Another stage of the same project is allowed; cancelling frees the slot.
  const cd = await call('bimtl', '/api/bim-tl/allocations', { method: 'POST', body: { ...body, stage: 'CD' } });
  assert.equal(cd.status, 201);
  assert.equal((await call('bimtl', `/api/bim-tl/allocations/${cd.body.item._id}/cancel`, { method: 'POST', body: {} })).status, 400, 'cancel needs a reason');
  assert.equal((await call('bimtl', `/api/bim-tl/allocations/${cd.body.item._id}/cancel`, { method: 'POST', body: { note: 'Wrong stage' } })).status, 200);
  assert.equal((await call('bimtl', '/api/bim-tl/allocations', { method: 'POST', body: { ...body, stage: 'CD' } })).status, 201, 'cancelled allocation no longer blocks');
  // Priority / target change by the TL.
  const upd = await call('bimtl', `/api/bim-tl/allocations/${state.alloc}`, { method: 'PUT', body: { priority: 'Critical', note: 'Client escalated' } });
  assert.equal(upd.body.item.priority, 'Critical');
  assert.ok(await notes('bimmod', 'bim-priority') >= 1, 'team told about the priority change');
});

test('create tasks, notify the assignee, and track the activity types', async () => {
  const body = { allocation: state.alloc, category: 'Modelling', activity: 'Column and beam modelling', element: 'Columns C1-C12', description: 'Model columns and beams', assignee: f.cast.bimeng.employee, dueDate: istDay(5), priority: 'High', tlRemarks: 'Use latest GFC drawings' };
  const outside = await call('bimtl', '/api/bim-tl/tasks', { method: 'POST', body: { ...body, assignee: f.cast.engineer.employee } });
  assert.equal(outside.status, 400, 'assignee must be on the project team');
  const r = await call('bimtl', '/api/bim-tl/tasks', { method: 'POST', body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  state.task = r.body.item._id;
  assert.equal(r.body.item.status, 'Not Started');
  assert.equal(r.body.item.assignee.name, 'Bim Engineer');
  assert.ok(await notes('bimeng', 'bim-task-assigned') >= 1);
  const coord = await call('bimtl', '/api/bim-tl/tasks', { method: 'POST', body: { allocation: state.alloc, category: 'Coordination', activity: 'Clash detection and clash resolution', assignee: f.cast.bimmod.employee, dueDate: istDay(8) } });
  state.coordTask = coord.body.item._id;
  const deliv = await call('bimtl', '/api/bim-tl/tasks', { method: 'POST', body: { allocation: state.alloc, category: 'Deliverables', activity: 'IFC model export', assignee: f.cast.bimeng.employee, dueDate: istDay(-2) } });
  state.delivTask = deliv.body.item._id;
  const list = await call('bimtl', '/api/bim-tl/tasks');
  assert.equal(list.body.items.length, 3);
  assert.deepEqual(['Modelling', 'Coordination', 'Deliverables'].map((k) => list.body.byCategory[k].total), [1, 1, 1]);
  assert.equal(list.body.byCategory.Deliverables.overdue, 1);
  // Priority change notifies the assignee; a due date change needs a reason.
  const before = await notes('bimeng', 'bim-priority');
  await call('bimtl', `/api/bim-tl/tasks/${state.task}`, { method: 'PUT', body: { priority: 'Critical' } });
  assert.equal(await notes('bimeng', 'bim-priority'), before + 1);
  assert.equal((await call('bimtl', `/api/bim-tl/tasks/${state.task}`, { method: 'PUT', body: { dueDate: istDay(6) } })).status, 400);
  assert.equal((await call('bimtl', `/api/bim-tl/tasks/${state.task}`, { method: 'PUT', body: { dueDate: istDay(6), reason: 'Revised drawings' } })).status, 200);
  const full = await call('bimtl', `/api/bim-tl/tasks/${state.task}`);
  assert.equal(full.body.item.dueRevisions.length, 1);
  assert.ok(full.body.item.history.length >= 3);
  // Reference drawing attachment.
  const att = await upload('bimtl', `/api/bim-tl/tasks/${state.task}/attachments`, {}, [['ref.pdf', 'pdf bytes']], 'files');
  assert.equal(att.status, 200, JSON.stringify(att.body));
  assert.equal(att.body.item.attachments.length, 1);
  assert.equal((await upload('bimeng', `/api/bim-tl/tasks/${state.task}/attachments`, {}, [['x.pdf', 'x']], 'files')).status, 403);
  // Reassign needs a team member.
  const re = await call('bimtl', `/api/bim-tl/tasks/${state.task}/reassign`, { method: 'POST', body: { assignee: f.cast.bimmod.employee } });
  assert.equal(re.body.item.assignee.name, 'Bim Modeller');
  await call('bimtl', `/api/bim-tl/tasks/${state.task}/reassign`, { method: 'POST', body: { assignee: f.cast.bimeng.employee } });
});

test('model review: remarks mandatory on return, resubmission, approve, forward, final', async () => {
  const submit = async (version, status) => {
    const t = await M.BimTask.findById(state.task);
    t.submissions.push({ version, activity: 'Column and beam modelling', modelFile: { file: `bim/v${version}.rvt`, name: `v${version}.rvt` }, ifcFile: { file: `bim/v${version}.ifc`, name: `v${version}.ifc` }, remarks: `Version ${version}`, status, submittedBy: f.cast.bimeng.user, submittedByEmployee: f.cast.bimeng.employee });
    t.status = status;
    t.firstSubmittedAt ??= new Date();
    await t.save();
  };
  await submit(1, 'Submitted for Review');
  let dash = await call('bimtl', '/api/bim-tl/dashboard');
  assert.equal(card(dash, 'review'), 1);
  const queue = await call('bimtl', '/api/bim-tl/reviews');
  assert.equal(queue.body.pending.length, 1);
  assert.equal(queue.body.pending[0].latestSubmission.version, 1);
  const start = await call('bimtl', `/api/bim-tl/tasks/${state.task}/review/start`, { method: 'POST', body: {} });
  assert.equal(start.body.item.status, 'Under Review');
  // Return: remarks are mandatory.
  const noRemarks = await call('bimtl', `/api/bim-tl/tasks/${state.task}/review/return`, { method: 'POST', body: { remarks: '  ' } });
  assert.equal(noRemarks.status, 400);
  assert.match(noRemarks.body.message, /mandatory/i);
  assert.equal((await call('bimtl', `/api/bim-tl/tasks/${state.task}`)).body.item.status, 'Under Review', 'unchanged after the rejected return');
  const ret = await call('bimtl', `/api/bim-tl/tasks/${state.task}/review/return`, { method: 'POST', body: { remarks: 'Column grid C4 is off by 150 mm', checks: { alignment: false, standards: true } } });
  assert.equal(ret.status, 200, JSON.stringify(ret.body));
  assert.equal(ret.body.item.status, 'Revision Required');
  assert.equal(ret.body.item.revisions, 1);
  assert.equal(ret.body.item.submissions[0].reviewComments.at(-1).text, 'Column grid C4 is off by 150 mm');
  assert.ok(await notes('bimeng', 'bim-revision-requested') >= 1);
  dash = await call('bimtl', '/api/bim-tl/dashboard');
  assert.equal(card(dash, 'revision'), 1);
  // Resubmission, approval and forwarding to QA/QC.
  await submit(2, 'Resubmitted');
  assert.equal((await call('bimtl', '/api/bim-tl/reviews')).body.pending[0].latestSubmission.status, 'Resubmitted');
  const forward = await call('bimtl', `/api/bim-tl/tasks/${state.task}/review/approve`, { method: 'POST', body: { note: 'Good', forwardTo: 'QA/QC', checks: { completeness: true, accuracy: true, standards: true, alignment: true, clashesResolved: true } } });
  assert.equal(forward.body.item.status, 'Approved');
  assert.equal(forward.body.item.reviewStage, 'QA/QC');
  assert.equal(forward.body.item.submissions.length, 2, 'revision history kept');
  dash = await call('bimtl', '/api/bim-tl/dashboard');
  assert.equal(card(dash, 'approval'), 1);
  assert.equal(card(dash, 'approved'), 1);
  assert.equal((await call('bimtl', `/api/bim-tl/tasks/${state.task}/review/final`, { method: 'POST', body: {} })).status, 409, 'cannot finalise while with QA/QC');
  const cleared = await call('bimtl', `/api/bim-tl/tasks/${state.task}/review/stage-result`, { method: 'POST', body: { result: 'cleared', note: 'QA/QC ok' } });
  assert.equal(cleared.body.item.reviewStage, 'Final');
  const fin = await call('bimtl', `/api/bim-tl/tasks/${state.task}/review/final`, { method: 'POST', body: { note: 'Issued' } });
  assert.equal(fin.body.item.status, 'Completed');
  assert.ok(await notes('bimeng', 'bim-final-approval') >= 1);
  assert.ok(await notes('bimeng', 'bim-model-approved') >= 1);
  // Review actions are TL-only.
  assert.equal((await call('bimeng', `/api/bim-tl/tasks/${state.task}/review/approve`, { method: 'POST', body: {} })).status, 403);
});

test('coordination issues: raise, assign responsibility, resolve, history', async () => {
  const raise = await call('bimtl', '/api/bim-tl/issues', { method: 'POST', body: { project: f.project, type: 'Clash', element: 'Beam B12 / duct', discipline: 'MEP', description: 'Duct passes through beam B12', priority: 'High', team: 'MEP Team', dueDate: istDay(3) } });
  assert.equal(raise.status, 201, JSON.stringify(raise.body));
  state.issue = raise.body.item._id;
  assert.equal(raise.body.item.status, 'Reported');
  const bad = await call('bimtl', `/api/bim-tl/issues/${state.issue}/assign`, { method: 'POST', body: {} });
  assert.equal(bad.status, 400);
  const assign = await call('bimtl', `/api/bim-tl/issues/${state.issue}/assign`, { method: 'POST', body: { assignee: f.cast.bimeng.employee, note: 'Resolve with MEP' } });
  assert.equal(assign.body.item.assignee.name, 'Bim Engineer');
  assert.ok(await notes('bimeng', 'bim-issue-assigned') >= 1);
  let dash = await call('bimtl', '/api/bim-tl/dashboard');
  assert.equal(card(dash, 'coordination'), 1);
  assert.equal((await call('bimtl', `/api/bim-tl/issues/${state.issue}/comment`, { method: 'POST', body: { note: 'Lower the duct by 200 mm' } })).status, 200);
  const shot = await upload('bimtl', `/api/bim-tl/issues/${state.issue}/files?kind=corrected`, {}, [['fixed.png', 'png']], 'files');
  assert.equal(shot.body.item.correctedScreenshots.length, 1);
  const open = await call('bimtl', '/api/bim-tl/issues?unresolved=1');
  assert.equal(open.body.items.length, 1);
  const res = await call('bimtl', `/api/bim-tl/issues/${state.issue}/status`, { method: 'POST', body: { status: 'Resolved', note: 'Duct lowered' } });
  assert.equal(res.body.item.status, 'Resolved');
  assert.ok(res.body.item.resolvedAt);
  assert.equal((await call('bimtl', `/api/bim-tl/issues/${state.issue}/status`, { method: 'POST', body: { status: 'Nonsense' } })).status, 400);
  assert.equal((await call('bimtl', '/api/bim-tl/issues?unresolved=1')).body.items.length, 0);
  const full = await call('bimtl', `/api/bim-tl/issues/${state.issue}`);
  assert.ok(full.body.item.history.length >= 4, 'communication history kept');
  dash = await call('bimtl', '/api/bim-tl/dashboard');
  assert.equal(card(dash, 'coordination'), 0);
  // A drawing request stays a pending item until resolved.
  const dr = await call('bimtl', '/api/bim-tl/issues', { method: 'POST', body: { project: f.project, type: 'Drawing request', description: 'Need revised GFC foundation plan', team: 'Structural Design Team' } });
  assert.equal(dr.status, 201);
  const fu = await call('bimtl', '/api/bim-tl/follow-ups?kind=Awaiting revised structural drawings');
  assert.equal(fu.body.items.length, 1);
});

test('document versions: a new upload supersedes the latest; approve marks the revision', async () => {
  const fields = { project: f.project, category: 'Revit Model', name: 'Main model', revision: 'R1' };
  const v1 = await upload('bimtl', '/api/bim-tl/files', fields, [['main-v1.rvt', 'model v1']]);
  assert.equal(v1.status, 201, JSON.stringify(v1.body));
  assert.equal(v1.body.item.version, 1);
  const v2 = await upload('bimtl', '/api/bim-tl/files', { ...fields, revision: 'R2', remarks: 'Revised' }, [['main-v2.rvt', 'model v2']]);
  assert.equal(v2.body.item.version, 2);
  assert.equal(v2.body.supersededVersion, 1);
  const latest = await call('bimtl', '/api/bim-tl/files?latest=1');
  assert.deepEqual(latest.body.items.map((x) => x.version), [2]);
  const versions = await call('bimtl', `/api/bim-tl/files/${v2.body.item._id}/versions`);
  assert.deepEqual(versions.body.items.map((x) => [x.version, x.isLatest]), [[2, true], [1, false]]);
  assert.equal(String(versions.body.items[1].supersededBy), v2.body.item._id);
  assert.equal((await call('bimtl', `/api/bim-tl/files/${v1.body.item._id}/approve`, { method: 'POST', body: {} })).status, 409, 'only the latest can be approved');
  assert.equal((await call('bimtl', `/api/bim-tl/files/${v2.body.item._id}/approve`, { method: 'POST', body: {} })).body.item.approved, true);
  const dl = await fetch(`${f.base}/api/bim-tl/files/${v2.body.item._id}/download`, { headers: { Cookie: cookies.bimtl } });
  assert.equal(dl.status, 200);
  assert.equal(await dl.text(), 'model v2');
  const other = await upload('bimtl', '/api/bim-tl/files', { ...fields, project: f.other }, [['x.rvt', 'x']]);
  assert.equal(other.status, 404, 'project not allotted to BIM');
  assert.equal((await upload('bimeng', '/api/bim-tl/files', fields, [['x.rvt', 'x']])).status, 403);
  const stored = new URL(`/api/bim-tl/download/${v2.body.item.file}`, f.base);
  assert.equal((await fetch(stored, { headers: { Cookie: cookies.bimtl } })).status, 200);
});

test('escalation reaches the TD / DMH with a notification; others are refused', async () => {
  const body = { kind: 'task', id: state.delivTask, to: f.cast.td.user, reason: 'Deliverable is 2 days late' };
  assert.equal((await call('bimtl', '/api/bim-tl/escalate', { method: 'POST', body: { ...body, reason: '' } })).status, 400);
  assert.equal((await call('bimtl', '/api/bim-tl/escalate', { method: 'POST', body: { ...body, to: f.cast.bimeng.user } })).status, 400, 'only TD / DMH');
  const before = await notes('td', 'bim-escalation');
  const r = await call('bimtl', '/api/bim-tl/escalate', { method: 'POST', body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await notes('td', 'bim-escalation'), before + 1);
  const issueEsc = await call('bimtl', '/api/bim-tl/escalate', { method: 'POST', body: { kind: 'issue', id: state.issue, to: f.cast.dmh.user, reason: 'Unresolved clash' } });
  assert.equal(issueEsc.status, 201);
  const list = await call('bimtl', '/api/bim-tl/escalations');
  assert.equal(list.body.items.length, 2);
  assert.equal((await call('bimeng', '/api/bim-tl/escalate', { method: 'POST', body })).status, 403);
  const targets = (await call('bimtl', '/api/bim-tl/meta')).body.escalationTargets.map((t) => t.role);
  assert.ok(targets.includes('technical_director') && targets.includes('design_mgmt_head'));
});

test('pending & follow-ups buckets, activity log fields and revised due date', async () => {
  // Today / tomorrow / overdue tasks on top of the ones already made.
  for (const [activity, due] of [['Slab modelling', istDay(0)], ['Staircase modelling', istDay(1)]]) {
    await call('bimtl', '/api/bim-tl/tasks', { method: 'POST', body: { allocation: state.alloc, category: 'Modelling', activity, assignee: f.cast.bimmod.employee, dueDate: due } });
  }
  const all = await call('bimtl', '/api/bim-tl/follow-ups');
  assert.deepEqual(all.body.kinds.length > 8, true);
  const counts = all.body.counts;
  // Completed: the finished task + the resolved clash; Overdue: IFC export (2 days late); Due today: slab.
  assert.equal(counts.Completed, 2);
  assert.equal(counts.Overdue, 1);
  assert.equal(counts['Due Today'], 1);
  const overdue = await call('bimtl', '/api/bim-tl/follow-ups?bucket=Overdue');
  assert.equal(overdue.body.items.length, 1);
  assert.equal(overdue.body.items[0].activity, 'IFC model export');
  assert.ok(overdue.body.items[0].flags.includes('Overdue deliverable'));
  assert.equal(overdue.body.items[0].assignee, 'Bim Engineer');
  const dueToday = await call('bimtl', '/api/bim-tl/follow-ups?bucket=Due Today');
  assert.equal(dueToday.body.items[0].activity, 'Slab modelling');
  // Remarks / action taken / revised due date go to the activity log.
  assert.equal((await call('bimtl', `/api/bim-tl/tasks/${state.delivTask}/follow-up`, { method: 'POST', body: { revisedDue: istDay(2) } })).status, 400, 'revised due date needs remarks');
  const fu = await call('bimtl', `/api/bim-tl/tasks/${state.delivTask}/follow-up`, { method: 'POST', body: { remarks: 'Waiting for IFC settings', actionTaken: 'Called engineer', revisedDue: istDay(2) } });
  assert.equal(fu.status, 200, JSON.stringify(fu.body));
  const after = await call('bimtl', '/api/bim-tl/follow-ups?kind=Overdue deliverable');
  assert.equal(after.body.items.length, 0, 'no longer overdue after the revised due date');
  const row = (await call('bimtl', '/api/bim-tl/follow-ups?q=IFC')).body.items[0];
  assert.equal(row.remarks, 'Waiting for IFC settings');
  assert.equal(row.actionTaken, 'Called engineer');
  assert.ok(row.revisedDue && row.origDue);
  // Put it back overdue for the alert test.
  await M.BimTask.updateOne({ _id: state.delivTask }, { $set: { dueDate: new Date(`${istDay(-2)}T00:00:00.000Z`) } });
});

test('performance numbers', async () => {
  const perf = await call('bimtl', '/api/bim-tl/performance');
  assert.equal(perf.status, 200);
  const eng = perf.body.employees.find((e) => e.employee.name === 'Bim Engineer');
  // Bim Engineer: modelling task (completed, 1 revision, submitted on time) + overdue IFC deliverable.
  assert.equal(eng.assigned, 2);
  assert.equal(eng.completed, 1);
  assert.equal(eng.pending, 1);
  assert.equal(eng.overdue, 1);
  assert.equal(eng.revisions, 1);
  assert.equal(eng.onTime, 1);
  assert.equal(eng.delayed, 1);
  assert.equal(eng.modellingPct, 100);
  assert.equal(eng.unresolvedIssues, 0);
  const mod = perf.body.employees.find((e) => e.employee.name === 'Bim Modeller');
  assert.equal(mod.assigned, 3);
  assert.equal(mod.completed, 0);
  assert.equal(mod.pending, 3);
  assert.equal(perf.body.totals.assigned, 5);
  assert.ok(perf.body.byBranch.length >= 1 && perf.body.byProject.length === 1);
  const filtered = await call('bimtl', `/api/bim-tl/performance?employee=${f.cast.bimeng.employee}`);
  assert.equal(filtered.body.totals.assigned, 2);
  const workload = await call('bimtl', '/api/bim-tl/workload');
  assert.equal(workload.body.employees.find((e) => e.name === 'Bim Engineer').overdue, 1);
  assert.equal(workload.body.byTeam[0].projects >= 1, true);
  const pdf = await fetch(`${f.base}/api/bim-tl/reports/performance`, { headers: { Cookie: cookies.bimtl } });
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get('content-type'), /pdf/);
  assert.equal((await fetch(`${f.base}/api/bim-tl/reports/tasks`, { headers: { Cookie: cookies.bimtl } })).status, 200);
});

test('bimAlerts sweep fires once; scope lists allocated projects; audit trail', async () => {
  const count = () => M.Notification.countDocuments({ type: { $in: ['bim-task-overdue', 'bim-task-due-soon', 'bim-model-submitted', 'bim-model-resubmitted', 'bim-issue-raised', 'bim-issue-overdue'] } });
  // A fresh first submission and a resubmission (not yet reviewed) reach the TL through the sweep.
  const push = async (taskId, version, status) => {
    const t = await M.BimTask.findById(taskId);
    t.submissions.push({ version, modelFile: { file: 'bim/n.rvt', name: 'n.rvt' }, status, submittedBy: f.cast.bimmod.user });
    t.status = status;
    await t.save();
  };
  await push(state.coordTask, 1, 'Submitted for Review');
  await push(state.delivTask, 2, 'Resubmitted');
  const first = await M.alerts.runSweep();
  assert.ok(first > 0, 'first sweep sends alerts');
  const afterFirst = await count();
  assert.ok(afterFirst > 0);
  assert.ok(await notes('bimeng', 'bim-task-overdue') >= 1, 'engineer told of the overdue task');
  assert.ok(await notes('bimtl', 'bim-model-submitted') >= 1, 'TL told a model was submitted');
  assert.ok(await notes('bimtl', 'bim-model-resubmitted') >= 1, 'TL told a model was resubmitted');
  assert.ok(await notes('bimmod', 'bim-task-due-soon') >= 1, 'due-today / tomorrow alert');
  assert.equal(await M.alerts.runSweep(), 0, 'second sweep sends nothing');
  assert.equal(await count(), afterFirst);
  // bimScopeIds
  assert.deepEqual(await M.scope.bimScopeIds({ id: f.cast.bimeng.user }, f.cast.bimeng.employee), [f.project]);
  assert.deepEqual(await M.scope.bimScopeIds({ id: f.cast.engineer.user }, f.cast.engineer.employee), []);
  const audit = await call('bimtl', '/api/bim-tl/audit');
  assert.ok(audit.body.items.length >= 10);
  assert.ok(audit.body.items.some((r) => r.kind === 'Document'));
  assert.ok(audit.body.items.some((r) => /Returned for correction/.test(r.action)));
  // Filters: employee and stage.
  assert.equal((await call('bimtl', `/api/bim-tl/allocations?employee=${f.cast.bimeng.employee}`)).body.items.length, 3, 'GFC, the cancelled CD and the new CD');
  assert.equal((await call('bimtl', '/api/bim-tl/allocations?stage=SD')).body.items.length, 0);
  // Hold and complete an allocation.
  const hold = await call('bimtl', `/api/bim-tl/allocations/${state.alloc}/status`, { method: 'POST', body: { status: 'On Hold', note: 'Client hold' } });
  assert.equal(hold.body.item.derivedStatus, 'On Hold');
});
