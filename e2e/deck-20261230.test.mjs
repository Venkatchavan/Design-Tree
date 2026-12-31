import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startLocalFixture } from './local-fixture.mjs';

// 30 Dec 2026: client PDF "30-12-26" and the note on the SPOC revision entry.
let f; const cookies = {}; const api = (p) => import(new URL(`../api/src/${p}`, import.meta.url));
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const call = async (who, path, method = 'GET', body, headers = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who], ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const boot = async (who, headers) => (await call(who, '/api/meta/bootstrap', 'GET', undefined, headers)).data;
const views = (b) => b.nav.map((n) => n.view);
const label = (b, view) => b.nav.find((n) => n.view === view)?.label;
const FOUR = ['md', 'wd', 'pruthvi', 'manju'];

before(async () => {
  f = await startLocalFixture();
  const { User, Employee, Team } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  for (const [key, role, designation, department, email] of [
    ['pruthvi', 'executive_director', 'Director', 'Management', 'pruthviraj@designtreeconsultants.com'],
    ['manju', 'executive_director', 'Director', 'Management', 'manjunath@designtreeconsultants.com'],
    ['srinivasa', 'associate_director', 'Associate Director - Structure', 'Structure', 'srinivasarao@designtreeconsultants.com'],
    ['santosh', 'technical_director', 'Technical Director', 'Design Management', 'santoshkumar@designtreeconsultants.com'],
    ['strTd', 'technical_director', 'Technical Director - Structures', 'Structure'],
    ['eleTd', 'technical_director', 'Technical Director - Electrical', 'Electrical'],
    ['eleAtd', 'assoc_technical_director', 'Associate Technical Director', 'Electrical'],
    ['qshead', 'qs_head', 'Principal Team Lead - QS', 'QS'],
    ['gbs', 'gbs', 'Sr. Manager - Technical - GBS', 'GBS'],
    ['hr', 'hr', 'HR', 'HR'],
    ['fin', 'engineer_drafter', 'Accounts Executive', 'Finance'],
  ]) {
    const e = await Employee.create({ empId: `D30-${key}`, firstName: key, lastName: 'Person', designation, department, branch: 'Test HQ' });
    const u = await User.create({ name: `${key} Person`, email: email ?? `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  await Employee.updateOne({ _id: f.cast.srinivasa.employee }, { firstName: 'Srinivasa Rao', lastName: 'Bollimuntha' });
  await Team.create({ name: 'Second Structural team', service: 'STR', branch: 'Test HQ', lead: f.cast.td.employee, members: [{ employee: f.cast.tl.employee }] });
  for (const key of ['md', 'wd', 'ed', 'pruthvi', 'manju', 'srinivasa', 'associate', 'santosh', 'strTd', 'eleTd', 'eleAtd', 'qshead', 'gbs', 'hr', 'fin', 'finance', 'tl', 'spoc', 'engineer', 'outsider', 'peer', 'admin']) {
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
    assert.equal(r.status, 200, key);
    cookies[key] = r.headers.get('set-cookie').split(';')[0];
  }
});
after(async () => f?.stop());

test('p1: the SPOC view of a Technical Director has no Meetings or Escalation; an ATD keeps them', async () => {
  const { spocViewNav } = await api('config/roles.js');
  const list = (r) => spocViewNav(r).map((n) => n.view);
  assert.deepEqual(list('technical_director'), list('assoc_technical_director').filter((v) => !['meetings', 'escalations'].includes(v)));
  assert.ok(list('assoc_technical_director').includes('meetings') && list('team_lead').includes('escalations'));
  const td = await boot('eleTd', { 'X-Act-As': 'spoc' });
  assert.equal(td.role.label, 'SPOC');
  assert.ok(!views(td).includes('meetings') && !views(td).includes('escalations'));
  const own = views(await boot('eleTd'));
  assert.ok(own.includes('meetings') && own.includes('escalations'), 'the own menu is unchanged');
});

test('p2: the GBS login has Escalation in place of the two work items, and can raise one on its projects', async () => {
  const nav = views(await boot('gbs'));
  assert.ok(nav.includes('escalations') && nav.includes('gbs-my-work'));
  assert.ok(!nav.includes('update-work-progress') && !nav.includes('work-tracking'));
  const { GbsProject } = await api('models/gbs/GbsProject.js');
  assert.deepEqual((await call('gbs', '/api/escalations/projects')).data.items, []);
  await GbsProject.create({ project: f.project, sm: f.cast.gbs.employee, leadRole: 'sm' });
  assert.deepEqual((await call('gbs', '/api/escalations/projects')).data.items.map((p) => p._id), [f.project]);
  const body = { scope: 'Project', category: 'Project Delays', priority: 'High', subject: 'Late inputs', description: 'Waiting', requiredBy: '2027-01-10', level: 2, assignedTo: f.cast.eleTd.user };
  assert.equal((await call('gbs', '/api/escalations', 'POST', { ...body, project: f.other })).status, 404);
  assert.equal((await call('gbs', '/api/escalations', 'POST', { ...body, project: f.project })).status, 201);
  assert.equal((await call('gbs', '/api/escalations')).data.items.length, 1);
  assert.equal((await call('engineer', '/api/escalations')).status, 403);
});

test('p4, p5: Management and Billing leave the menu of the four founding directors only', async () => {
  for (const who of FOUR) {
    const b = await boot(who);
    assert.ok(!views(b).includes('management') && !views(b).includes('billing'), who);
    assert.ok(views(b).includes('billing-status') && views(b).includes('work-progress') && views(b).includes('finance-hub'), who);
    assert.equal(b.capabilities.foundingDirector, true);
  }
  const ed = await boot('ed');
  assert.ok(views(ed).includes('management') && views(ed).includes('billing'), 'another Executive Director keeps both');
  assert.equal(ed.capabilities.foundingDirector, false);
  assert.ok(views(await boot('admin')).includes('billing'));
});

test('p5: Finance is a log for the four; other finance logins are unchanged', async () => {
  for (const who of FOUR) {
    const m = await call(who, '/api/finance-team/meta');
    assert.equal(m.status, 200);
    for (const area of ['po', 'bills']) assert.deepEqual(m.data.access[area], { edit: false, approve: false, pay: false, download: true, verify: false, import: false }, who);
    assert.equal(m.data.access.manage, false);
    assert.equal((await call(who, '/api/finance-team/po', 'POST', {})).status, 403);
    assert.equal((await call(who, '/api/finance-team/po/import', 'POST', { rows: [] })).status, 403);
    assert.equal((await call(who, '/api/finance-team/trips', 'POST', {})).status, 403);
    assert.equal((await call(who, '/api/finance-team/settings', 'PUT', {})).status, 403);
    for (const path of ['po', 'trips', 'log']) assert.equal((await call(who, `/api/finance-team/${path}`)).status, 200, `${who} reads ${path}`);
  }
  assert.equal((await call('ed', '/api/finance-team/meta')).data.access.po.edit, true);
  assert.equal((await call('finance', '/api/finance-team/meta')).data.access.po.approve, true);
});

test('p6, p8, p9: names and items for the founding and executive directors; nobody else changes', async () => {
  for (const who of [...FOUR, 'ed']) {
    const b = await boot(who);
    assert.equal(label(b, 'qaqc-specs'), 'QAQC');
    assert.equal(label(b, 'peer-review-head'), 'DT-Peer Review');
    assert.equal(label(b, 'qs-head-dashboard'), 'QS');
    assert.ok(!views(b).includes('qs-head') && !views(b).includes('qs-allocation'), who);
    assert.equal((await call(who, '/api/dt-peer-review/meta')).status, 200);
    assert.equal((await call(who, '/api/dt-peer-review', 'POST', { project: f.project, reviewTeam: [] })).status, 403, 'read only');
  }
  assert.equal(label(await boot('santosh'), 'qs-head-dashboard'), 'QS Head Dashboard');
  assert.equal(label(await boot('qshead'), 'qs-head-dashboard'), 'QS Head Dashboard');
});

test('p7, p16: the shorter overview is for the four and Srinivasa Rao', async () => {
  for (const [who, brief] of [...FOUR.map((w) => [w, true]), ['srinivasa', true], ['ed', false]]) {
    const { access } = (await call(who, '/api/dt-peer-review/meta')).data;
    assert.equal(access.brief, brief, who);
    assert.equal(access.viewer, true, who);
  }
  assert.equal((await call('associate', '/api/dt-peer-review/meta')).status, 403);
  assert.match(src('web/src/components/DtPeerReviewOverview.jsx'), /NOT_IN_BRIEF = \['matrix', 'pipeline', 'severityPanel', 'breakdown', 'consultants', 'repeats', 'cycles', 'daily'\]/);
});

// ---- p11 ---------------------------------------------------------------------------------------
const leave = { leaveType: 'Casual Leave', from: '2027-01-12', to: '2027-01-12', reason: 'Personal' };
test('p11: the Team Lead alone approves leave; travel keeps HR', async () => {
  const made = await call('engineer', '/api/leave-travel/leave', 'POST', leave);
  assert.deepEqual([made.data.item.flowStages, made.data.item.status], [['tl'], 'Pending']);
  const path = `/api/leave-travel/leave/${made.data.item._id}/decision`;
  assert.equal((await call('hr', path, 'PATCH', { status: 'Approved', remarks: 'ok' })).status, 409);
  const done = await call('tl', path, 'PATCH', { status: 'Approved', remarks: 'Covered' });
  assert.equal(done.data.item.status, 'Approved');
  const trip = await call('engineer', '/api/leave-travel/travel', 'POST', { project: f.project, fromCity: 'A', toCity: 'B', purpose: 'Site visit', departureDate: '2027-01-12', returnDate: '2027-01-13' });
  assert.deepEqual(trip.data.item?.flowStages, ['tl', 'hr'], JSON.stringify(trip.data));
});
test('p11: a login with no Team Lead is not left without an approver', async () => {
  assert.deepEqual((await call('eleTd', '/api/leave-travel/leave', 'POST', leave)).data.item.flowStages, ['hr']);
  assert.deepEqual((await call('fin', '/api/leave-travel/leave', 'POST', leave)).data.item.flowStages, ['finance']);
});
test('p11: the script moves the waiting requests, and only those', async () => {
  const { LeaveRequest } = await api('models/LeaveRequest.js');
  const mk = (extra) => LeaveRequest.create({ ...leave, employee: f.cast.engineer.employee, createdBy: f.cast.engineer.user, flowStages: ['tl', 'hr'], ...extra });
  const waiting = await mk({});
  const cleared = await mk({ stages: { tl: { status: 'Approved' } } });
  const old = await mk({ stages: { tl: { status: 'Approved' }, hr: { status: 'Approved' } } });
  assert.deepEqual([waiting.status, cleared.status, old.status], ['Pending', 'Pending HR', 'Approved']);
  const run = (...args) => new Promise((ok, no) => execFile(process.execPath, [fileURLToPath(new URL('../api/src/scripts/leave-team-lead-only.js', import.meta.url)), ...args], { env: { ...process.env } }, (e, out, err) => (e ? no(new Error(err)) : ok(out))));
  assert.match(await run(), /Dry run only: 2 would change/);
  assert.equal((await LeaveRequest.findById(cleared._id)).status, 'Pending HR');
  assert.match(await run('--apply'), /Changed 2\./);
  const now = async (d) => { const x = await LeaveRequest.findById(d._id).lean(); return [x.flowStages, x.status]; };
  assert.deepEqual(await now(waiting), [['tl'], 'Pending']);
  assert.deepEqual(await now(cleared), [['tl'], 'Approved']);
  assert.deepEqual(await now(old), [['tl', 'hr'], 'Approved']);
  assert.match(await run(), /0 would change/);
});

// ---- p15 ---------------------------------------------------------------------------------------
test('p15: Srinivasa sees a QS log of the projects nominated under them; Structural TDs see theirs', async () => {
  const { Project } = f.models;
  const { QsAllocation } = await api('models/QsAllocation.js');
  const row = (extra) => ({ service: 'STR', name: 'Test tl', employee: f.cast.tl.employee, approvalStatus: 'Approved', ...extra });
  const mine = await Project.create({ name: 'Nominated', code: 'D30-N', services: ['STR'], principalTeamLeads: [row({ nominatedBy: 'Srinivasa Rao Bollimuntha' })] });
  const proposed = await Project.create({ name: 'Only proposed', code: 'D30-P', services: ['STR'], principalTeamLeads: [row({ nominatedBy: 'Srinivasa Rao Bollimuntha', approvalStatus: 'Proposed' })] });
  const theirs = await Project.create({ name: 'TD project', code: 'D30-T', services: ['STR'], principalTeamLeads: [row({ nominatedBy: 'strTd Person' })] });
  const other = await Project.create({ name: 'Nobody', code: 'D30-O', services: ['STR'] });
  let n = 0;
  for (const p of [mine, proposed, theirs, other]) await QsAllocation.create({ number: `D30-${n += 1}`, project: p._id, stage: 'GFC', scope: 'BOQ', allocatedBy: f.cast.tl.user, allocatedByName: 'TL', qsHead: f.cast.qshead.employee, qsHeadName: 'QS', status: 'Allocated' });
  const seen = async (who) => (await call(who, '/api/qs-allocations')).data.items.map((a) => a.project.name).sort();
  assert.deepEqual(await seen('srinivasa'), ['Nominated']);
  assert.deepEqual(await seen('strTd'), ['TD project']);
  assert.equal((await seen('md')).length, 4);
  assert.ok(views(await boot('srinivasa')).includes('qs-allocation'));
  const meta = (await call('srinivasa', '/api/qs-allocations/meta')).data;
  assert.deepEqual([meta.canAllocate, meta.logOnly], [false, true]);
  assert.equal((await call('strTd', '/api/qs-allocations/meta')).data.canAllocate, true);
  assert.equal((await call('srinivasa', '/api/qs-allocations', 'POST', { project: String(mine._id), stage: 'Tender', scope: 'x', qsHead: f.cast.qshead.employee })).status, 403);
  const a = (await call('srinivasa', '/api/qs-allocations')).data.items[0];
  assert.ok(Object.values(a.can).every((v) => !v));
  assert.equal((await call('srinivasa', `/api/qs-allocations/${a._id}/note`, 'POST', { note: 'x' })).status, 403);
});

// ---- note: SPOC revision entry -----------------------------------------------------------------
test('note: a SPOC logs a revision with the chosen "Raised by" and people to notify, on own projects only', async () => {
  const body = { project: f.project, details: 'Change', stage: 'Concept Design', drawing: 'D-1', notifyEmployees: [f.cast.eleTd.employee] };
  for (const raisedBy of ['Internal', 'Client', 'Architect', 'PMC']) {
    const r = await call('spoc', '/api/work/revisions', 'POST', { ...body, raisedBy });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.item.raisedBy, raisedBy);
    assert.deepEqual(r.data.item.notifyEmployees, [f.cast.eleTd.employee]);
  }
  assert.equal((await call('spoc', '/api/work/revisions', 'POST', { ...body, project: f.other })).status, 403);
  // No services saved on the project: its team still gives the service, so the team is told.
  const bare = await f.models.Project.create({ name: 'No services', code: 'D30-B', activation: { status: 'Activated', spoc: f.cast.spoc.employee } });
  await f.models.Team.create({ name: 'Bare team', service: 'STR', branch: 'Test HQ', lead: f.cast.tl.employee, projects: [bare._id], members: [{ employee: f.cast.engineer.employee }] });
  const b = await call('spoc', '/api/work/revisions', 'POST', { ...body, project: String(bare._id) });
  assert.equal(b.data.item.service, 'STR');
  assert.ok(b.data.item.autoNotified.some((a) => a.email === f.cast.tl.email));
  const page = src('web/src/pages/ProjectDetailPage.jsx');
  assert.match(page, /coord === 'revisions' && isSpoc && project && <RevisionEntryPanel/);
  assert.doesNotMatch(page, /Architect revision entry/);
});

test('screens: Overview only for directors, plain page for directors and the QS Head, quoted fee form first', () => {
  const qs = src('web/src/pages/QsHeadDashboardPage.jsx');
  assert.match(qs, /const tabs = director \? \[\{ key: 'overview'/);
  assert.match(qs, /const plain = director \|\| meta\?\.level === 'head';/);
  assert.doesNotMatch(qs, /Open engineer/);
  const bill = src('web/src/pages/BillingPage.jsx');
  const admin = bill.slice(bill.lastIndexOf("the form is above the list"));
  assert.ok(admin.indexOf('Set / update quoted fee') < admin.indexOf('title="Project quoted fee"'));
  assert.match(src('web/src/pages/WorkProgressPage.jsx'), /foundingDirector && <ExtraHoursApprovals \/>/);
});
