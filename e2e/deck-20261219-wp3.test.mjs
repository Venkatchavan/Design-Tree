import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';

// 19 Dec 2026 deck, WP3: S1 roster source, S2 auto-notified, S38 SPOC architect revision, UI source asserts.
let f; const cookies = {}; const cast = {};
async function call(who, path, method = 'GET', body) {
  const r = await fetch(f.base + path, { method, headers: { Cookie: cookies[who], ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
}
async function login(who, email) {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: f.password }) });
  assert.equal(r.status, 200); cookies[who] = r.headers.get('set-cookie').split(';')[0];
}
async function person(key, role, extra = {}) {
  const { Employee, User } = f.models;
  const employee = await Employee.create({ empId: `WP3-${key}`, firstName: `Wp3${key}`, lastName: 'Person', department: 'Structural', branch: 'Test HQ', ...extra });
  const user = await User.create({ name: `Wp3 ${key}`, email: `${key}@wp3-test.example`, role, employee: employee._id, passwordHash: (await User.findOne({ email: f.cast.tl.email }).select('+passwordHash')).passwordHash });
  await Employee.updateOne({ _id: employee._id }, { user: user._id });
  cast[key] = { employee, user, email: user.email };
}

before(async () => {
  f = await startLocalFixture();
  await person('md', 'founding_director');
  await person('wd', 'working_director');
  await person('rep', 'engineer_drafter');
  await person('spoc2', 'coordinator');
  await f.models.Employee.updateOne({ _id: cast.rep.employee._id }, { reportingManager: f.cast.tl.employee.empId ?? 'x' });
  await login('tl', f.cast.tl.email);
  await login('spoc', f.cast.spoc.email);
  await login('engineer', f.cast.engineer.email);
  await login('spoc2', cast.spoc2.email);
});
after(async () => f?.stop());

test('S1: roster rows carry a source flag; team members are "team"', async () => {
  const r = await call('tl', `/api/work/tasks/assignees?project=${f.project}`);
  assert.equal(r.status, 200);
  assert.ok(r.data.items.length > 0);
  for (const m of r.data.items) assert.ok(['team', 'reporting'].includes(m.source), 'source set');
  const eng = r.data.items.find((m) => String(m.employee?._id) === String(f.cast.engineer.employee));
  assert.equal(eng?.source, 'team');
});

// 29 Dec 2026: the director/admin list changed (see deck-20261228.test.mjs); the STR team stays notified.
test('S2: a TL revision auto-notifies the STR team and only the admin@ Admin; other directors and Admin logins are not told', async () => {
  const r = await call('tl', '/api/work/revisions', 'POST', { project: f.project, details: 'S2 check', service: 'STR', raisedBy: 'Internal' });
  assert.equal(r.status, 201);
  const emails = r.data.item.autoNotified.map((a) => `${a.label}:${a.email}`);
  const labels = r.data.item.autoNotified.map((a) => a.label);
  // The fixture's logins (md@, wd, admin@datum-test.example) are not the four founding directors or admin@.
  assert.ok(!labels.includes('Admin'), 'other Admin logins are not told ' + emails);
  assert.ok(!labels.includes('Founding Director'));
  assert.ok(!labels.includes('Working Director'));
  assert.ok(labels.includes('Team lead'), 'the STR team lead is told ' + emails);
  const eng = r.data.item.autoNotified.find((a) => a.email === f.cast.engineer.email);
  assert.ok(eng, 'engineer notified ' + emails);
});

test('S38: SPOC can log an architect revision on own project only; engineer still works', async () => {
  const ok = await call('spoc', '/api/work/revisions', 'POST', { project: f.project, details: 'Architect asked', raisedBy: 'Client', drawing: 'D-1' });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.item.raisedBy, 'Architect');
  const bad = await call('spoc', '/api/work/revisions', 'POST', { project: f.other, details: 'x' });
  assert.equal(bad.status, 403);
  const bad2 = await call('spoc2', '/api/work/revisions', 'POST', { project: f.project, details: 'x' });
  assert.equal(bad2.status, 403);
  const eng = await call('engineer', '/api/work/revisions', 'POST', { project: f.project, details: 'eng', service: 'STR' });
  assert.equal(eng.status, 201);
});

test('UI source: S1/S2/S3/S4/S8 gates and no EmployeeFilter in the two panels', () => {
  const src = readFileSync(new URL('../web/src/pages/MyTeamPage.jsx', import.meta.url), 'utf8');
  assert.match(src, /Date of submission/);
  assert.match(src, /isLeadView \? \[\] : \[\{\s*key: 'actions'/);
  assert.match(src, /member\.source === 'team'/);
  assert.match(src, /hideService=\{isLeadView\}/);
  const slice = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  assert.doesNotMatch(slice('function AssignWorkPanel', '\nfunction ', ), /<EmployeeFilter/);
  assert.doesNotMatch(src.slice(src.indexOf('function RevisionEntryPanel')), /<EmployeeFilter/);
  const comp = readFileSync(new URL('../web/src/components/SpocArchitectRevisionEntry.jsx', import.meta.url), 'utf8');
  assert.match(comp, /Architect revision entry/);
});
