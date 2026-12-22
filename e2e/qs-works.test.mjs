import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { startLocalFixture } from './local-fixture.mjs';

// 22 Dec 2026: QS works v1.0 — QS Head Dashboard and My QS Works acceptance criteria and refusals.
let f;
const cookies = {};
const api = (path) => import(pathToFileURL(resolve(import.meta.dirname, '../api', path)).href);
const call = async (who, path, { method = 'GET', body } = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const qs = (who, path, options) => call(who, `/api/qs-works${path}`, options);
const post = (who, path, body = {}) => qs(who, path, { method: 'POST', body });
const put = (who, path, body) => qs(who, path, { method: 'PUT', body });
const del = (who, path, body = {}) => qs(who, path, { method: 'DELETE', body });
// Expect a status and show the server message when it differs.
const is = async (promise, status, note = '') => {
  const r = await promise;
  assert.equal(r.status, status, `${note} ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const login = async (key) => {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
  assert.equal(r.status, 200, `Login ${key}`);
  cookies[key] = r.headers.get('set-cookie').split(';')[0];
};
const bell = async (who) => (await call(who, '/api/notifications')).body.items ?? [];
// IST calendar day, `offset` days from today.
const day = (offset) => new Date(Date.now() + 5.5 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
const cardOf = (overview) => Object.fromEntries(overview.cards.map((c) => [c.key, c.count]));
const detail = async (request = R, who = 'qshead') => is(qs(who, `/requests/${request}`), 200);
const work = async (workNo, request = R) => (await detail(request)).works.find((w) => w.workNo === workNo);
const allot = (body, who = 'qshead') => put(who, '/items/allot', { request: R, ...body });
const submitBody = (extra = {}) => ({ selfChecked: true, ...extra });

let R; let number;
let eng; let eng2;
const ids = {};
const models = {};

before(async () => {
  f = await startLocalFixture();
  const { User, Employee, Project, Team } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  const extra = [
    ['qshead', 'team_lead', { firstName: 'Sumathi', lastName: 'K R', designation: 'Principal Team Lead - QS', department: 'QS' }],
    ['qseng', 'qs', { firstName: 'Bebi', lastName: 'Pujar', designation: 'Engineer - QS', department: 'QS' }],
    ['qseng2', 'qs', { firstName: 'Other', lastName: 'Engineer', designation: 'Engineer - QS', department: 'QS' }],
    ['tl2', 'team_lead', { firstName: 'Second', lastName: 'Lead', designation: 'Team Lead', department: 'Structural' }],
  ];
  for (const [key, role, emp] of extra) {
    const e = await Employee.create({ empId: `TEST-${key}`, branch: 'Test HQ', ...emp });
    const u = await User.create({ name: `${emp.firstName} ${emp.lastName}`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  eng = f.cast.qseng.employee;
  eng2 = f.cast.qseng2.employee;
  await Project.updateOne({ _id: f.project }, { jobNumber: 'WO-1001', clientName: 'Acme Developers', currentStage: 'GFC' });
  for (const key of ['p2', 'p3', 'p4', 'p5', 'p6']) {
    ids[key] = String((await Project.create({ name: `QS ${key} project`, code: `TEST-${key}`, branch: 'Branch B', services: ['STR'] }))._id);
  }
  await Team.create({ name: 'Second Structural team', service: 'STR', branch: 'Test HQ', lead: f.cast.tl2.employee, projects: [f.other], members: [] });
  for (const key of ['td', 'tl', 'tl2', 'dmh', 'md', 'engineer', 'qshead', 'qseng', 'qseng2']) await login(key);
  for (const name of ['QsAllocation', 'QsWorkItem', 'QsTimesheet', 'QsBoq']) Object.assign(models, await api(`src/models/${name}.js`));
  await Promise.all(Object.values(models).filter((m) => m?.init).map((m) => m.init()));
});
after(async () => { await f?.stop(); });

test('a Structural TL allocates a DT-MIS project; details are read from DT-MIS and the QS Head is told', async () => {
  const list = await is(qs('tl', '/allocatable-projects'), 200);
  const p = list.items.find((x) => x._id === f.project);
  assert.deepEqual([p.code, p.workOrderNo, p.branch, p.client, p.stage], ['WO-1001', 'WO-1001', 'Test HQ', 'Acme Developers', 'GFC']);
  assert.ok(!list.items.some((x) => x._id === ids.p2), 'only the TL\'s own projects');
  await is(qs('qseng', '/allocatable-projects'), 403);
  await is(qs('qshead', '/allocatable-projects'), 403, 'the QS Head does not allocate');
  await is(qs('engineer', '/meta'), 403, 'no QS access');

  const body = { project: f.project, stage: 'GFC', requiredBy: day(21), priority: 'Medium', scope: 'Structural BOQ for the GFC set' };
  await is(post('qseng', '/requests', body), 403);
  await is(post('qshead', '/requests', body), 403);
  await is(post('engineer', '/requests', body), 403);
  await is(post('tl', '/requests', { ...body, stage: undefined }), 400);
  await is(post('tl', '/requests', { ...body, requiredBy: '2026-02-31' }), 400);
  await is(post('tl', '/requests', { ...body, status: 'Completed' }), 400, 'client status is refused');
  await is(post('tl', '/requests', { ...body, project: ids.p2 }), 404, 'outside the TL\'s projects');
  const created = await is(post('tl', '/requests', body), 201);
  R = created.item._id;
  number = created.item.number;
  assert.match(number, /^QSA-\d{4}-\d{4}$/);
  assert.equal(created.item.status, 'New – awaiting allotment');
  assert.equal(created.item.pendingWith, 'QS Head');
  assert.equal(created.item.allocatedBy.name, 'Test tl');
  assert.deepEqual(created.item.counts, { applicable: 39, approved: 0, awaitingCheck: 0, unallotted: 39 });
  assert.equal(created.item.can.allot, false, 'the TL does not allot');
  await is(post('tl', '/requests', body), 409, 'one open request per project');
  assert.ok(!(await is(qs('tl', '/allocatable-projects'), 200)).items.some((x) => x._id === f.project));
  assert.ok((await bell('qshead')).some((n) => /BOQ request/.test(n.title) && n.type === 'qs-works-allocated'));

  const d = await detail();
  assert.equal(d.works.length, 39);
  assert.deepEqual([d.works[0].workNo, d.works[38].workNo], ['1.1', '7.3']);
  assert.equal(d.log[0].action, 'Project allocated for BOQ');
});

test('access: head sees all, TL only their own, management read only, engineers no head screens', async () => {
  const meta = await is(qs('qshead', '/meta'), 200);
  assert.equal(meta.level, 'head');
  assert.ok(meta.engineers.some((e) => e._id === eng && e.openWorks === 0));
  assert.ok(meta.escalateTo.some((u) => u._id === f.cast.dmh.user));
  assert.deepEqual(meta.tls.map((t) => t.name), ['Test tl']);
  assert.ok(meta.designStages.includes('GFC'));
  assert.equal((await is(qs('tl', '/meta'), 200)).level, 'tl');
  assert.equal((await is(qs('tl', '/meta'), 200)).escalateTo.length, 0);
  assert.equal((await is(qs('qseng', '/meta'), 200)).level, 'engineer');
  for (const path of ['/overview', '/checks', '/pending', '/performance', '/coordination', '/activity', `/requests/${R}`]) {
    await is(qs('qseng', path), 403, path);
  }
  assert.equal((await is(qs('tl2', '/overview'), 200)).items.length, 0);
  await is(qs('tl2', `/requests/${R}`), 404);
  for (const who of ['dmh', 'md']) {
    const o = await is(qs(who, '/overview'), 200);
    assert.equal(o.level, 'management');
    assert.ok(Object.values(o.items[0].can).every((v) => v === false));
    await is(put(who, '/items/allot', { request: R, workNos: ['1.1'], engineer: eng }), 403);
    await is(post(who, `/requests/${R}/hold`, { reason: 'x' }), 403);
    await is(post(who, `/requests/${R}/comments`, { text: 'x' }), 403);
  }
});

test('allot one work, a stage and in bulk; N.A. leaves every count; each change is logged', async () => {
  for (const who of ['qseng', 'tl', 'dmh']) await is(allot({ workNos: ['1.1'], engineer: eng }, who), 403);
  await is(allot({ workNos: ['1.1'] }), 400, 'nothing to change');
  await is(allot({ workNos: ['9.9'], engineer: eng }), 400);
  await is(allot({ workNos: ['1.1'], engineer: f.cast.engineer.employee }), 400, 'QS department only');
  await is(allot({ workNos: ['1.1'], engineer: eng, status: 'Approved' }), 400);

  const one = await is(allot({ workNos: ['1.1'], engineer: eng, startDate: day(0), targetDate: day(5), instructions: 'Check the latest set' }), 200);
  assert.deepEqual(one, { updated: 1, skipped: 0, warnings: [] });
  let d = await detail();
  assert.equal(d.item.status, 'Not Started', 'works allotted, none started');
  assert.equal(d.item.counts.unallotted, 38);
  assert.equal(d.log[0].action, 'Work allotted');
  assert.equal(d.log[0].workNo, '1.1');
  assert.equal(d.works[0].instructions, 'Check the latest set');

  const before1 = (await bell('qseng2')).length;
  const late = await is(allot({ workNos: ['2.1', '2.2', '2.3'], engineer: eng2, targetDate: day(40) }), 200);
  assert.equal(late.updated, 3);
  assert.match(late.warnings[0], /later than the BOQ required-by/);
  assert.equal((await bell('qseng2')).length, before1 + 1, 'one notice per engineer per call');

  // Unticking makes a work N.A. and removes it from all counts.
  assert.equal((await is(allot({ workNos: ['7.1', '7.2', '7.3'], required: false }), 200)).updated, 3);
  d = await detail();
  assert.equal(d.item.counts.applicable, 36);
  const o = await is(qs('qshead', '/overview'), 200);
  assert.deepEqual(o.byStage.find((s) => s.no === 7), { no: 7, name: 'Environmental & Compliance', approved: 0, applicable: 0 });
  await is(allot({ workNos: ['7.1'], engineer: eng }), 409, 'restore first');
  const stage = await is(allot({ workNos: ['7.1', '7.2'], engineer: eng, required: true }), 200);
  assert.deepEqual([stage.updated, stage.skipped], [0, 2], 'applying to a stage does not undo N.A.');
  assert.equal((await is(allot({ workNos: ['7.1'], required: true }), 200)).updated, 1, 'restore');
  await is(allot({ workNos: ['7.1'], required: false }), 200);

  // Re-allotment and target date changes are logged.
  await is(allot({ workNos: ['2.3'], engineer: eng }), 200);
  assert.equal((await detail()).log[0].action, 'Work re-allotted');
  await is(allot({ workNos: ['2.3'], targetDate: day(6) }), 200);
  assert.equal((await detail()).log[0].action, 'Target date changed');
  await is(allot({ workNos: ['2.3'], targetDate: '', instructions: '', engineer: null }), 200);
  assert.equal((await work('2.3')).engineer, null);
  assert.equal((await work('2.3')).targetDate, null);
  await is(allot({ workNos: ['2.3'], engineer: eng2 }), 200);

  const meta = await is(qs('qshead', '/meta'), 200);
  assert.equal(meta.engineers.find((e) => e._id === eng).openWorks, 1);
  assert.equal(meta.engineers.find((e) => e._id === eng2).openWorks, 3);
  assert.ok((await bell('qseng')).some((n) => n.type === 'qs-works-allotted' && n.link.view === 'my-qs-works'));
  // The allotted engineer can now open the DT-MIS project.
  assert.ok((await models.QsAllocation.findById(R).lean()).qsTeam.map(String).includes(eng));
});

test('an engineer sees and acts on their own works only; the QS Head looks on read only', async () => {
  const mine = await is(qs('qseng', '/my/works'), 200);
  assert.equal(mine.readOnly, false);
  assert.deepEqual(mine.items.map((i) => i.workNo), ['1.1']);
  assert.equal(mine.cards.open, 1);
  assert.equal(mine.cards.due7, 1);
  assert.equal(mine.items[0].request.number, number);
  ids.w11 = mine.items[0]._id;
  ids.w21 = (await work('2.1'))._id;

  await is(qs('qseng', `/my/works/${ids.w21}`), 404, 'another engineer\'s work');
  for (const [path, body] of [['start', {}], ['log', { date: day(0), hours: 1, progress: 1, remark: 'x' }], ['submit', submitBody()], ['message', { text: 'x' }],
    ['delay', { reason: 'Other', expected: day(1), details: 'x' }]]) {
    await is(post('qseng', `/my/works/${ids.w21}/${path}`, body), 404, path);
  }
  await is(qs('qseng', `/my/works?engineer=${eng2}`), 403, 'only the Head uses ?engineer');
  await is(qs('tl', '/my/works'), 403);
  await is(qs('dmh', '/my/works'), 403);
  await is(qs('tl', `/my/works?engineer=${eng}`), 403);

  const view = await is(qs('qshead', `/my/works?engineer=${eng}`), 200);
  assert.equal(view.readOnly, true);
  assert.equal(view.engineer.name, 'Bebi Pujar');
  assert.equal(view.items.length, 1);
  assert.equal((await is(qs('qshead', `/my/works/${ids.w11}`), 200)).readOnly, true);
  await is(post('qshead', `/my/works/${ids.w11}/start?engineer=${eng}`), 403);
  await is(post('qshead', `/my/works/${ids.w11}/start`), 404, 'the Head is not the allotted engineer');
  await is(post('qseng', `/my/works/${ids.w11}/start?engineer=${eng}`), 403);
  await is(post('qseng', `/items/${ids.w11}/approve`), 403, 'engineers do not approve');
  await is(post('qseng', `/items/${ids.w11}/revise`, { remarks: 'x' }), 403);
  await is(post('qseng', `/requests/${R}/return`), 403);
  await is(del('qseng', `/requests/${R}`, { reason: 'x' }), 403);
});

test('start, log, submit, revise, resubmit and approve, with the refusals', async () => {
  const url = `/my/works/${ids.w11}`;
  await is(post('qseng', `${url}/submit`, submitBody()), 409, 'not started yet');
  const started = await is(post('qseng', `${url}/start`), 200);
  assert.equal(started.item.status, 'In progress');
  assert.ok(started.item.startedAt);
  await is(post('qseng', `${url}/start`), 409);
  assert.equal((await detail()).item.status, 'In Progress');

  const entry = { date: day(0), hours: 2.5, progress: 40, remark: 'Drawings received' };
  await is(post('qseng', `${url}/log`, { ...entry, date: day(1) }), 400, 'future date');
  await is(post('qseng', `${url}/log`, { ...entry, hours: 0.1 }), 400);
  await is(post('qseng', `${url}/log`, { ...entry, hours: 17 }), 400);
  await is(post('qseng', `${url}/log`, { ...entry, remark: ' ' }), 400);
  await is(post('qseng', `${url}/log`, entry), 200);
  const logged = await is(post('qseng', `${url}/log`, { ...entry, date: day(-1), hours: 1.25, progress: 60 }), 200);
  assert.deepEqual([logged.item.hours, logged.item.progress], [3.75, 60]);

  await is(post('qseng', `${url}/submit`, {}), 400, 'self-check tick required');
  await is(post('qseng', `${url}/submit`, { selfChecked: false }), 400);
  await is(post('qseng', `${url}/submit`, submitBody({ outputLink: 'javascript:alert(1)' })), 400);
  const sub = await is(post('qseng', `${url}/submit`, submitBody({ note: 'Set checked', outputLink: '\\\\server\\QS Files\\arrangement.xlsx' })), 200);
  assert.equal(sub.item.status, 'Submitted');
  assert.equal(sub.item.progress, 100);
  await is(post('qseng', `${url}/log`, entry), 409, 'with the QS Head');

  const checks = await is(qs('qshead', '/checks'), 200);
  const waiting = checks.awaiting.find((i) => i._id === ids.w11);
  assert.equal(waiting.engineerNote, 'Set checked');
  assert.equal(waiting.outputLink, '\\\\server\\QS Files\\arrangement.xlsx');
  assert.ok(waiting.selfCheckedAt);
  assert.equal(waiting.request.number, number);
  assert.equal(cardOf(await is(qs('qshead', '/overview'), 200)).awaitingCheck, 1);
  assert.ok((await bell('qshead')).some((n) => /Work submitted/.test(n.title)));

  await is(post('qshead', `/items/${ids.w11}/revise`, {}), 400, 'remarks required');
  await is(post('qshead', `/items/${ids.w11}/revise`, { remarks: '   ' }), 400);
  await is(post('tl', `/items/${ids.w11}/revise`, { remarks: 'x' }), 403);
  await is(post('tl', `/items/${ids.w11}/approve`), 403);
  const revised = await is(post('qshead', `/items/${ids.w11}/revise`, { remarks: 'P-lines are missing' }), 200);
  assert.deepEqual([revised.item.status, revised.item.revisionNo, revised.item.headRemark], ['Revise', 1, 'P-lines are missing']);
  await is(post('qshead', `/items/${ids.w11}/approve`), 409);
  let d = await detail();
  assert.equal(d.item.status, 'Revision Required');
  const auto = d.followUps.find((x) => x.auto && x.workNo === '1.1');
  assert.deepEqual([auto.status, auto.due.slice(0, 10), auto.ownerName], ['Open', day(3), 'Bebi Pujar']);
  assert.equal((await is(qs('qseng', '/my/works'), 200)).items[0].headRemark, 'P-lines are missing');
  assert.ok((await bell('qseng')).some((n) => /Revise R1/.test(n.title)));

  await is(post('qseng', `${url}/submit`, submitBody()), 409, 'use Resubmit');
  await is(post('qseng', `${url}/resubmit`, submitBody()), 400, 'what was corrected is required');
  await is(post('qseng', `${url}/resubmit`, { corrected: 'Added', selfChecked: false }), 400);
  const re = await is(post('qseng', `${url}/resubmit`, submitBody({ corrected: 'Added the P-lines' })), 200);
  assert.equal(re.item.status, 'Resubmitted');
  d = await detail();
  assert.equal(d.followUps.find((x) => x.auto && x.workNo === '1.1').status, 'Done');

  const ok = await is(post('qshead', `/items/${ids.w11}/approve`), 200);
  assert.equal(ok.item.status, 'Approved');
  await is(post('qshead', `/items/${ids.w11}/approve`), 409);
  await is(allot({ workNos: ['1.1'], engineer: eng2 }), 409, 'locked once approved');
  assert.ok((await bell('qseng')).some((n) => /Work approved/.test(n.title)));

  // The activity log carries every engineer action, and the engineer sees it on the work.
  const actions = (await detail()).log.filter((l) => l.workNo === '1.1').map((l) => l.action);
  for (const a of ['Work started', 'Time logged', 'Work submitted', 'Sent back for revision', 'Work resubmitted', 'Work approved']) assert.ok(actions.includes(a), a);
  const own = await is(qs('qseng', `/my/works/${ids.w11}`), 200);
  assert.equal(own.timesheet.length, 2);
  assert.ok(own.log.some((l) => l.action === 'Work submitted'));

  // An approved work can be reopened (counts as a revision) and approved again.
  await is(post('qshead', `/items/${ids.w11}/reopen`, {}), 400);
  const reopened = await is(post('qshead', `/items/${ids.w11}/reopen`, { remarks: 'Grid changed' }), 200);
  assert.deepEqual([reopened.item.status, reopened.item.revisionNo, reopened.item.approvedAt], ['Revise', 2, null]);
  await is(post('qseng', `${url}/resubmit`, submitBody({ corrected: 'Grid updated' })), 200);
  await is(post('qshead', `/items/${ids.w11}/approve`), 200);
});

test('an overdue work stays flagged until a delay with a future date; a late submit needs a reason', async () => {
  await is(allot({ workNos: ['3.1'], engineer: eng, targetDate: day(-2) }), 200);
  ids.w31 = (await work('3.1'))._id;
  const url = `/my/works/${ids.w31}`;
  let mine = await is(qs('qseng', '/my/works'), 200);
  const row = mine.items.find((i) => i._id === ids.w31);
  assert.deepEqual([row.overdue, row.delayUnexplained, row.daysLate], [true, true, 2]);
  assert.deepEqual([mine.cards.overdue, mine.cards.unexplained], [1, 1]);

  await is(post('qseng', `${url}/delay`, { reason: 'Bored', expected: day(1), details: 'x' }), 400);
  await is(post('qseng', `${url}/delay`, { reason: 'Other', expected: day(-1), details: 'x' }), 400, 'expected date today or later');
  await is(post('qseng', `${url}/delay`, { reason: 'Other', expected: day(3), details: ' ' }), 400);
  const delayed = await is(post('qseng', `${url}/delay`, { reason: 'Awaiting drawings / design input', expected: day(3), details: 'Core wall drawings pending' }), 200);
  assert.equal(delayed.item.delayUnexplained, false);
  assert.equal(delayed.item.delay.reason, 'Awaiting drawings / design input');
  mine = await is(qs('qseng', '/my/works'), 200);
  assert.deepEqual([mine.cards.overdue, mine.cards.unexplained], [1, 0]);

  await is(post('qseng', `${url}/log`, { date: day(0), hours: 4, progress: 80, remark: 'Take-off' }), 200);
  await is(post('qseng', `${url}/submit`, submitBody()), 400, 'late reason required');
  const sub = await is(post('qseng', `${url}/submit`, submitBody({ lateReason: 'Drawings came late' })), 200);
  assert.equal(sub.item.lateReason, 'Drawings came late');
  const waiting = (await is(qs('qshead', '/checks'), 200)).awaiting.find((i) => i._id === ids.w31);
  assert.equal(waiting.lateReason, 'Drawings came late');
  assert.ok((await detail()).log.some((l) => l.action === 'Delay explained' && l.workNo === '3.1'));
  await is(post('qshead', `/items/${ids.w31}/approve`), 200);
});

test('messages between the engineer and the QS Head', async () => {
  await is(allot({ workNos: ['3.2'], engineer: eng, targetDate: day(2) }), 200);
  ids.w32 = (await work('3.2'))._id;
  await is(post('qseng', `/my/works/${ids.w32}/message`, { text: 'Which specification do I follow?' }), 201);
  await is(post('qshead', `/items/${ids.w32}/message`, { text: 'Use revision B' }), 201);
  await is(post('tl', `/items/${ids.w32}/message`, { text: 'x' }), 403);
  const own = await is(qs('qseng', `/my/works/${ids.w32}`), 200);
  assert.deepEqual(own.messages.map((m) => [m.to, m.text]), [['head', 'Which specification do I follow?'], ['engineer', 'Use revision B']]);
  assert.ok((await bell('qshead')).some((n) => n.type === 'qs-works-message'));
  assert.ok((await bell('qseng')).some((n) => n.type === 'qs-works-message'));
  assert.equal((await detail()).messages.length, 2);
  const asTl = await detail(R, 'tl');
  assert.equal(asTl.messages.length, 0, 'messages stay between the engineer and the QS Head');
  assert.ok(!asTl.log.some((l) => l.action.startsWith('Message to ')));
});

test('timesheet totals match the entries; corrections are open for 2 days', async () => {
  const sheet = await is(qs('qseng', '/my/timesheet'), 200);
  const total = sheet.entries.reduce((s, e) => s + e.hours, 0);
  assert.equal(total, 7.75);
  assert.equal(sheet.days.length, 14);
  assert.equal(sheet.days.reduce((s, x) => s + x.hours, 0), total);
  assert.deepEqual(sheet.byProject.map((p) => [p.project, p.hours]), [['Assigned workflow project', total]]);
  const e = sheet.entries.find((x) => x.workNo === '3.1');
  assert.equal(e.editable, true);

  await is(put('qseng2', `/my/timesheet/${e._id}`, { hours: 1 }), 404, 'own entries only');
  await is(put('qshead', `/my/timesheet/${e._id}?engineer=${eng}`, { hours: 1 }), 403);
  await is(put('qseng', `/my/timesheet/${e._id}`, {}), 400);
  await is(put('qseng', `/my/timesheet/${e._id}`, { hours: 20 }), 400);
  await is(put('qseng', `/my/timesheet/${e._id}`, { date: day(1) }), 400);
  assert.equal((await is(put('qseng', `/my/timesheet/${e._id}`, { hours: 5 }), 200)).item.hours, 5);
  assert.equal((await work('3.1')).hours, 5);
  await models.QsTimesheet.collection.updateOne({ _id: new models.QsTimesheet.base.Types.ObjectId(e._id) }, { $set: { createdAt: new Date(Date.now() - 3 * 86400000) } });
  await is(put('qseng', `/my/timesheet/${e._id}`, { hours: 6 }), 409, 'locked after 2 days');
  assert.equal((await is(qs('qseng', '/my/timesheet'), 200)).entries.find((x) => x._id === e._id).editable, false);

  const view = await is(qs('qshead', `/my/timesheet?engineer=${eng}`), 200);
  assert.ok(view.entries.every((x) => !x.editable));
});

test('settings, follow-ups, design queries, documents and comments', async () => {
  const url = `/requests/${R}`;
  await is(put('tl', `${url}/settings`, { priority: 'High' }), 403);
  const set = await is(put('qshead', `${url}/settings`, { priority: 'High', awaitingInput: 'Revised drawings' }), 200);
  assert.deepEqual([set.item.priority, set.item.awaitingInput, set.item.pendingWith], ['High', 'Revised drawings', 'Structural Design TL']);
  let d = await detail();
  const input = d.followUps.filter((x) => x.subject === 'Awaiting design input');
  assert.deepEqual(input.map((x) => [x.status, x.due.slice(0, 10)]), [['Open', day(5)]]);
  await is(put('qshead', `${url}/settings`, { awaitingInput: '' }), 200);
  assert.equal((await detail()).followUps.find((x) => x.subject === 'Awaiting design input').status, 'Done');

  await is(post('tl', `${url}/follow-ups`, { subject: 'x', due: day(1) }), 403);
  await is(post('qshead', `${url}/follow-ups`, { subject: 'x' }), 400);
  const fu = await is(post('qshead', `${url}/follow-ups`, { subject: 'Chase the GFC set', remarks: 'Basement', due: day(-1) }), 201);
  await is(put('tl', `${url}/follow-ups/${fu.followUp._id}`, { close: true }), 403);
  const upd = await is(put('qshead', `${url}/follow-ups/${fu.followUp._id}`, { actionTaken: 'Called the TL', revisedDue: day(4) }), 200);
  assert.deepEqual([upd.followUp.actionTaken, upd.followUp.revisedDue.slice(0, 10)], ['Called the TL', day(4)]);
  assert.equal((await is(put('qshead', `${url}/follow-ups/${fu.followUp._id}`, { close: true }), 200)).followUp.status, 'Done');

  await is(post('qseng2', `${url}/queries`, { type: 'Bogus', text: 'x' }), 400);
  await is(post('tl', `${url}/queries`, { type: 'Missing drawings', text: 'x' }), 403);
  await is(post('tl2', `${url}/queries`, { type: 'Missing drawings', text: 'x' }), 404);
  const q = await is(post('qseng', `${url}/queries`, { type: 'Missing drawings', text: 'Retaining wall sections', dueDate: day(3) }), 201);
  assert.equal(q.query.state, 'Open');
  assert.equal((await detail()).item.awaitingInput, 'Missing drawings');
  assert.ok((await bell('tl')).some((n) => n.type === 'qs-works-query'));
  await is(post('qshead', `${url}/queries/${q.query._id}/respond`, { response: 'x' }), 403);
  await is(post('tl2', `${url}/queries/${q.query._id}/respond`, { response: 'x' }), 403, 'another TL');
  await is(post('qseng', `${url}/queries/${q.query._id}/respond`, { response: 'x' }), 403);
  const ans = await is(post('tl', `${url}/queries/${q.query._id}/respond`, { response: 'Sections uploaded' }), 200);
  assert.deepEqual([ans.query.state, ans.query.response], ['Answered', 'Sections uploaded']);
  assert.ok((await bell('qshead')).some((n) => n.type === 'qs-works-response'));
  await is(post('qseng2', `${url}/queries/${q.query._id}/close`), 403, 'head or raiser');
  assert.equal((await is(post('qseng', `${url}/queries/${q.query._id}/close`), 200)).query.state, 'Closed');
  assert.equal((await detail()).item.awaitingInput, '', 'closing the last query clears the flag');
  await is(post('tl', `${url}/queries/${q.query._id}/respond`, { response: 'late' }), 409);

  const doc = { type: 'BOQ Excel', title: 'BOQ v1', link: 'https://files.example/boq.xlsx' };
  await is(post('qshead', `${url}/documents`, { ...doc, link: 'javascript:alert(1)' }), 400);
  await is(post('qshead', `${url}/documents`, { ...doc, type: 'Photo' }), 400);
  await is(post('tl2', `${url}/documents`, doc), 404);
  const added = await is(post('qshead', `${url}/documents`, doc), 201);
  await is(del('qseng', `${url}/documents/${added.document._id}`), 403, 'head or who added it');
  const own = await is(post('qseng', `${url}/documents`, { ...doc, title: 'Calc', link: '\\\\nas\\qs\\calc.xlsx' }), 201);
  await is(del('qseng', `${url}/documents/${own.document._id}`), 200);
  await is(post('qshead', `${url}/comments`, { text: 'Weekly review done' }), 201);

  const co = await is(qs('qshead', '/coordination'), 200);
  assert.equal(co.queries[0].request.number, number);
  assert.deepEqual(co.documents.map((x) => [x.title, x.project.name]), [['BOQ v1', 'Assigned workflow project']]);
  assert.equal((await is(qs('tl2', '/coordination'), 200)).queries.length, 0);
  d = await detail();
  assert.ok(d.log.some((l) => l.action === 'Comment' && l.note === 'Weekly review done'));
});

test('cards, pending lists and performance match the records, with filters', async () => {
  await is(allot({ workNos: ['3.3'], engineer: eng2, targetDate: day(-1) }), 200);
  const items = await models.QsWorkItem.find({ request: R }).lean();
  const o = await is(qs('qshead', '/overview'), 200);
  assert.deepEqual(o.cards.map((c) => c.label), [
    'BOQ requests', 'New – works to allot', 'Works in progress', 'Works awaiting PTL check', 'Revision required',
    'All works approved – to return', 'Returned to Structural Design', 'Overdue', 'Completed (acknowledged)',
  ]);
  assert.equal(cardOf(o).requests, 1);
  assert.equal(cardOf(o).inProgress, 1);
  assert.equal(o.byStage.reduce((s, x) => s + x.applicable, 0), items.filter((i) => i.status !== 'N.A.').length);
  assert.equal(o.byStage.reduce((s, x) => s + x.approved, 0), items.filter((i) => i.status === 'Approved').length);
  assert.equal(o.statusSummary.find((s) => s.status === 'In Progress').count, 1);

  for (const [query, n] of [
    [`branch=Test HQ`, 1], ['branch=Branch B', 0], [`tl=${f.cast.tl.user}`, 1], [`tl=${f.cast.tl2.user}`, 0], [`engineer=${eng}`, 1],
    [`engineer=${f.cast.qshead.employee}`, 0], ['stage=GFC', 1], ['stage=Tender', 0], ['status=In Progress', 1], ['status=Completed', 0],
    [`from=${day(20)}&to=${day(22)}`, 1], [`to=${day(10)}`, 0], ['q=wo-1001', 1], ['q=nothing', 0], ['card=new', 1],
  ]) assert.equal((await is(qs('qshead', `/overview?${encodeURI(query)}`), 200)).items.length, n, query);
  await is(qs('qshead', '/overview?tl=nope'), 400);

  const p = await is(qs('qshead', '/pending'), 200);
  assert.deepEqual(p.lists.map((l) => l.label), [
    'New requests – works to allot', 'Works awaiting PTL check', 'Revision requests pending', 'All works approved – to return',
    'Returned – awaiting acknowledgement', 'Due in the next 14 days', 'Overdue', 'Works past their target date', 'Awaiting drawings / design input',
  ]);
  const list = (key) => p.lists.find((l) => l.key === key).items;
  assert.equal(list('new').length, 1);
  assert.deepEqual(list('pastTarget').map((i) => i.workNo), ['3.3']);
  assert.ok(list('pastTarget')[0].requestId);
  assert.equal(list('overdue').length, 0);
  assert.ok(p.followUps.some((x) => x.subject === 'Chase the GFC set' && x.status === 'Done'));
  assert.equal((await is(qs('qshead', `/pending?engineer=${eng}`), 200)).lists.find((l) => l.key === 'pastTarget').items.length, 0);

  const perf = await is(qs('qshead', '/performance'), 200);
  const bebi = perf.engineers.find((e) => e._id === eng);
  const own = items.filter((i) => String(i.engineer) === eng);
  assert.equal(bebi.allotted, own.length);
  assert.equal(bebi.approved, own.filter((i) => i.status === 'Approved').length);
  assert.equal(bebi.inHand, bebi.allotted - bebi.approved - bebi.awaitingCheck);
  assert.equal(bebi.revisions, 2);
  assert.equal(bebi.delays, 1);
  assert.equal(bebi.onTimePct, 50, '1.1 on time, 3.1 late');
  const rows = await models.QsTimesheet.find({ employee: eng }).lean();
  assert.equal(bebi.hours, rows.reduce((s, x) => s + x.hours, 0));
  assert.equal(perf.engineers.find((e) => e._id === eng2).pastTarget, 1);
  assert.deepEqual(perf.tls.map((t) => [t.name, t.requests, t.open, t.returned]), [['Test tl', 1, 1, 0]]);
  assert.deepEqual(perf.handBacks, { onTime: 0, delayed: 0 });
  assert.equal((await is(qs('qshead', `/performance?engineer=${eng2}`), 200)).engineers.length, 1);

  const mine = await is(qs('qseng', '/my/performance'), 200);
  assert.deepEqual([mine.allotted, mine.approved, mine.approvalRate, mine.revisions, mine.delays], [3, 2, 67, 2, 1]);
  assert.equal(mine.onTimePct, 50);
  assert.equal(mine.submittedOnTimePct, 50);
  assert.equal(mine.hours, bebi.hours);
  assert.equal(mine.avgHoursPerApproved, Math.round((bebi.hours / 2) * 100) / 100);
  assert.equal(mine.byProject[0].works, 3);
  assert.equal(mine.byStage.reduce((s, x) => s + x.allotted, 0), 3);

  const projects = await is(qs('qseng', '/my/projects'), 200);
  assert.deepEqual(projects.items[0].myWorks, { approved: 2, allotted: 3, total: 3 });
  assert.deepEqual([projects.items[0].tl.name, projects.items[0].nextDue], ['Test tl', day(2)]);
  assert.ok((await is(qs('qseng', '/my/notifications'), 200)).items.every((n) => n.type.startsWith('qs-works')));
  const act = await is(qs('qshead', '/activity'), 200);
  assert.ok(act.notifications.length && act.notifications.every((n) => n.type.startsWith('qs-works')));
  assert.ok(act.log.some((l) => l.action === 'Work allotted' && l.requestId === R));
  const history = (await is(qs('qshead', '/checks'), 200)).history.map((h) => h.action);
  for (const a of ['Work approved', 'Sent back for revision', 'Work reopened', 'Work resubmitted']) assert.ok(history.includes(a), a);
});

test('reminders: due in 2 days and overdue, once per target date, never on held requests', async () => {
  const { runWorks, sweep } = await api('src/services/qsAlerts.js');
  await is(post('qshead', `/requests/${R}/hold`, {}), 400, 'reason required');
  await is(post('tl', `/requests/${R}/hold`, { reason: 'x' }), 403);
  const held = await is(post('qshead', `/requests/${R}/hold`, { reason: 'Awaiting GFC set' }), 200);
  assert.equal(held.item.status, 'On Hold');
  assert.equal(await runWorks(), 0, 'held requests are left alone');

  // Held works are read-only.
  await is(post('qshead', `/requests/${R}/hold`, { reason: 'again' }), 409);
  await is(allot({ workNos: ['3.4'], engineer: eng }), 409);
  await is(post('qseng', `/my/works/${ids.w32}/start`), 409);
  await is(post('qseng', `/my/works/${ids.w32}/log`, { date: day(0), hours: 1, progress: 5, remark: 'x' }), 409);
  await is(post('qseng', `/my/works/${ids.w32}/message`, { text: 'x' }), 409);
  await is(post('qshead', `/items/${ids.w11}/reopen`, { remarks: 'x' }), 409);
  assert.equal((await is(qs('qseng', '/my/works'), 200)).items.find((i) => i._id === ids.w32).locked, true);
  await is(post('qseng', `/requests/${R}/comments`, { text: 'x' }), 409);
  await is(post('qseng', `/requests/${R}/queries`, { type: 'Missing drawings', text: 'x' }), 409);
  await is(post('qseng', `/requests/${R}/documents`, { type: 'BOQ Excel', title: 'x', link: 'https://files.example/x' }), 409);

  await is(post('qshead', `/requests/${R}/resume`), 200);
  await is(post('qshead', `/requests/${R}/resume`), 409);
  assert.equal((await detail()).item.status, 'In Progress', 'status follows the works again');

  // 3.2 is due in 2 days (engineer); 3.3 is overdue (engineer and QS Head).
  assert.ok(await runWorks() >= 2);
  assert.equal(await runWorks(), 0, 'once per target date');
  assert.ok((await bell('qseng')).some((n) => n.type === 'qs-works-due'));
  assert.ok((await bell('qseng2')).some((n) => n.type === 'qs-works-overdue'));
  assert.ok((await bell('qshead')).some((n) => n.type === 'qs-works-overdue'));
  await is(allot({ workNos: ['3.3'], targetDate: day(-3) }), 200);
  assert.equal(await runWorks(), 1, 'a new target date is reminded again');
  assert.equal(await sweep(), 0, 'the old sweep ignores works requests');
});

test('the old QS endpoints keep listing works requests but cannot change them', async () => {
  const old = await is(call('tl', '/api/qs-allocations'), 200);
  const row = old.items.find((i) => i._id === R);
  assert.equal(row.status, 'In Progress');
  assert.ok(row.log.length && !row.log.some((l) => l.action.startsWith('Message to ')), 'messages stay between the engineer and the QS Head');
  assert.deepEqual([row.can.accept, row.can.progress, row.can.team, row.can.cancel], [false, false, false, false]);
  assert.ok((await is(call('tl', `/api/qs-allocations/project/${f.project}`), 200)).items[0].lastUpdate);
  const message = 'This request is managed in the QS Head Dashboard.';
  for (const [who, path, method, body] of [
    ['qshead', `/api/qs-allocations/${R}/status`, 'POST', { status: 'Completed' }],
    ['qshead', `/api/qs-allocations/${R}/team`, 'PUT', { members: [eng] }],
    ['tl', `/api/qs-allocations/${R}/note`, 'POST', { note: 'x' }],
    ['tl', `/api/qs-allocations/${R}/cancel`, 'POST', { note: 'x' }],
    ['qshead', `/api/qs-head/allocations/${R}/hold`, 'POST', { reason: 'x' }],
    ['qshead', `/api/qs-head/allocations/${R}/assign`, 'POST', { qsTeamLead: eng, engineers: [eng2], priority: 'High', targetSubmissionDate: day(5) }],
    ['qshead', `/api/qs-head/allocations/${R}/follow-ups`, 'POST', { due: day(1), remarks: 'x' }],
    ['qshead', `/api/qs-head/allocations/${R}/coordination`, 'POST', { kind: 'Missing drawings', subject: 'x' }],
    ['qshead', `/api/qs-head/allocations/${R}/boq`, 'POST', {}],
  ]) assert.equal((await is(call(who, path, { method, body }), 409, path)).message, message, path);
  const dash = await is(call('qshead', '/api/qs-head/dashboard'), 200);
  assert.ok(!dash.items.some((i) => i._id === R));
  assert.ok(!(await is(call('qshead', '/api/qs-head/audit'), 200)).items.some((i) => i.allocation === R));
});

test('all approved, return to the allocating TL, acknowledge; everything is then read only', async () => {
  await is(post('qshead', `/requests/${R}/return`), 409, 'works still open');
  const open = (await detail()).works.filter((w) => !['Approved', 'N.A.'].includes(w.status));
  await is(allot({ workNos: open.filter((w) => !w.engineer).map((w) => w.workNo), required: false }), 200);
  const last = (await detail()).works.filter((w) => !['Approved', 'N.A.'].includes(w.status));
  for (const w of last) {
    const who = w.engineer._id === eng ? 'qseng' : 'qseng2';
    if (w.status === 'Not started') await is(post(who, `/my/works/${w._id}/start`), 200);
    await is(post(who, `/my/works/${w._id}/submit`, submitBody({ lateReason: 'Late set' })), 200);
  }
  assert.equal((await detail()).item.status, 'In Progress');
  for (const w of last) await is(post('qshead', `/items/${w._id}/approve`), 200);
  let d = await detail();
  assert.equal(d.item.status, 'All Works Approved', 'without manual action');
  assert.ok(d.item.approvedOn);
  assert.equal(d.item.can.return, true);
  assert.ok((await bell('qshead')).some((n) => n.type === 'qs-works-all-approved'));
  assert.equal(cardOf(await is(qs('qshead', '/overview'), 200)).toReturn, 1);
  assert.equal((await is(qs('qshead', '/checks'), 200)).toReturn[0]._id, R);

  await is(post('tl', `/requests/${R}/acknowledge`), 409, 'not returned yet');
  await is(post('qseng', `/requests/${R}/return`), 403);
  await is(post('tl', `/requests/${R}/return`), 403);
  const back = await is(post('qshead', `/requests/${R}/return`, { note: 'BOQ attached' }), 200);
  assert.deepEqual([back.item.status, back.item.returnNote, back.item.pendingWith], ['Returned to Structural Design', 'BOQ attached', 'Structural Design TL']);
  assert.ok((await bell('tl')).some((n) => n.type === 'qs-works-returned'));
  assert.ok(!(await bell('tl2')).some((n) => n.type === 'qs-works-returned'), 'the allocating TL only');
  await is(post('qshead', `/items/${ids.w11}/reopen`, { remarks: 'x' }), 409);
  await is(allot({ workNos: ['1.2'], required: true }), 409);
  await is(post('qseng', `/my/works/${ids.w11}/message`, { text: 'x' }), 409);

  await is(post('tl2', `/requests/${R}/acknowledge`), 403, 'another TL');
  await is(post('qshead', `/requests/${R}/acknowledge`), 403);
  await is(post('qseng', `/requests/${R}/acknowledge`), 403);
  assert.equal((await is(qs('tl', `/requests/${R}`), 200)).item.can.acknowledge, true);
  const done = await is(post('tl', `/requests/${R}/acknowledge`), 200);
  assert.equal(done.item.status, 'Completed');
  assert.ok((await bell('qshead')).some((n) => n.type === 'qs-works-acknowledged'));
  await is(post('tl', `/requests/${R}/acknowledge`), 409);
  await is(post('qseng', `/my/works/${ids.w11}/start`), 409);
  await is(post('qshead', `/requests/${R}/hold`, { reason: 'x' }), 409);
  await is(del('qshead', `/requests/${R}`, { reason: 'x' }), 409);
  d = await detail();
  assert.equal(d.log[0].action, 'Acknowledged');
  const perf = await is(qs('qshead', '/performance'), 200);
  assert.deepEqual(perf.handBacks, { onTime: 1, delayed: 0 });
  assert.deepEqual([perf.tls[0].returned, perf.tls[0].acknowledged, perf.tls[0].open], [1, 1, 0]);
  // With the first one completed the project can be allocated again.
  assert.ok((await is(qs('tl', '/allocatable-projects'), 200)).items.some((x) => x._id === f.project));
});

test('escalate, delete with a reason, and withdraw before allotment', async () => {
  const body = { project: f.project, stage: 'Tender', requiredBy: day(-1), priority: 'Low' };
  const two = await Promise.all([post('tl', '/requests', body), post('td', '/requests', body)]);
  assert.deepEqual(two.map((r) => r.status).sort(), [201, 409], 'two clicks at once make one request');
  const made = two.find((r) => r.status === 201).body.item;
  assert.equal(made.scope, 'BOQ');
  assert.equal(made.overdue, true);
  const url = `/requests/${made._id}`;
  await is(post('tl', `${url}/escalate`, { to: f.cast.dmh.user, reason: 'Late' }), 403);
  await is(post('qshead', `${url}/escalate`, { to: f.cast.engineer.user, reason: 'Late' }), 400);
  await is(post('qshead', `${url}/escalate`, { to: f.cast.dmh.user }), 400);
  const esc = await is(post('qshead', `${url}/escalate`, { to: f.cast.dmh.user, reason: 'Past the required date' }), 201);
  assert.equal(esc.escalation.toName, 'Test dmh');
  assert.ok((await bell('dmh')).some((n) => n.type === 'qs-works-escalation'));
  await is(qs('dmh', url), 200);
  await is(del('tl', url, { reason: 'x' }), 403);
  await is(del('qshead', url, {}), 400);
  assert.equal((await is(del('qshead', url, { reason: 'Raised in error' }), 200)).item.status, 'Cancelled');
  assert.ok(!(await is(qs('qshead', '/overview'), 200)).items.some((i) => i._id === made._id));
  assert.ok((await is(qs('qshead', '/activity'), 200)).log.some((l) => l.action === 'Request deleted' && l.note === 'Raised in error'));

  // The allocator may still withdraw a request nobody has been allotted on.
  const again = (await is(post('tl', '/requests', body), 201)).item;
  await is(call('tl2', `/api/qs-allocations/${again._id}/cancel`, { method: 'POST', body: { note: 'x' } }), 404);
  await is(call('tl', `/api/qs-allocations/${again._id}/cancel`, { method: 'POST', body: { note: 'Wrong stage' } }), 200);
  await is(post('tl', '/requests', body), 201);
});

test('conversion: open old allocations without BOQ versions become works requests', async () => {
  const { QsAllocation, QsBoq, QsWorkItem } = models;
  const base = {
    stage: 'GFC', scope: 'Old brief', allocatedBy: f.cast.tl.user, qsHead: f.cast.qshead.employee, qsTeam: [eng], status: 'In Progress',
  };
  const old = (n, project, extra = {}) => QsAllocation.create({ ...base, number: `OLD-${n}`, project, ...extra });
  const plain = await old(1, ids.p2, { followUps: [{ due: new Date(), auto: true, stage: 'BOQ submission', remarks: 'BOQ submission due' }] });
  const boq = await old(2, ids.p3);
  await QsBoq.create({ allocation: boq._id, project: ids.p3, version: 1, engineer: eng, status: 'Draft' });
  const older = await old(3, ids.p4);
  await new Promise((done) => setTimeout(done, 20));
  const newer = await old(4, ids.p4, { stage: 'Tender' });
  const closed = await old(5, ids.p5, { status: 'Completed' });
  const held = await old(6, ids.p6, { status: 'On Hold' });

  const script = (args) => {
    const r = spawnSync(process.execPath, ['src/scripts/convert-qs-works-20261222.js', ...args], { cwd: resolve(import.meta.dirname, '../api'), env: process.env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.match(script([]), /Dry-run only/);
  assert.equal(await QsAllocation.countDocuments({ number: /^OLD-/, flow: 'works' }), 0);
  assert.match(script(['--apply']), /Applied\. converted: 3, skipped: 2\./);
  const get = (doc) => QsAllocation.findById(doc._id).lean();
  const converted = await get(plain);
  assert.deepEqual([converted.flow, converted.status, converted.qsTeam.length, converted.followUps[0].status], ['works', 'New – awaiting allotment', 0, 'Done']);
  assert.match(converted.log.at(-1).note, /QS team before conversion: Bebi Pujar/);
  assert.equal(await QsWorkItem.countDocuments({ request: plain._id }), 39);
  assert.equal((await get(boq)).flow, undefined);
  assert.equal((await get(older)).flow, undefined);
  assert.equal((await get(newer)).flow, 'works');
  assert.equal((await get(closed)).flow, undefined);
  assert.equal((await get(held)).status, 'On Hold');
  assert.match(script(['--apply']), /converted: 0/);
  // A converted request works in the new dashboard.
  await is(put('qshead', '/items/allot', { request: String(plain._id), workNos: ['1.1'], engineer: eng }), 200);
  assert.equal((await detail(String(plain._id))).item.status, 'Not Started');
  await is(post('td', '/requests', { project: ids.p2, stage: 'GFC', requiredBy: day(5), priority: 'Low' }), 409);
});
