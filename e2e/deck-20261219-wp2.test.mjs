import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';

// 19 Dec 2026 deck WP2: TL scoping on service dashboards, ownServices, QS project feed, UI source checks.
let f; const cookies = {}; const cast = {};
async function call(who, path, method = 'GET', body) {
  const r = await fetch(f.base + path, { method, headers: { Cookie: cookies[who], ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}
async function login(who, email) {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: f.password }) });
  assert.equal(r.status, 200); cookies[who] = r.headers.get('set-cookie').split(';')[0];
}
async function person(key, role, department) {
  const { Employee, User } = f.models;
  const employee = await Employee.create({ empId: `W2-${key}`, firstName: `Wp2 ${key}`, lastName: 'Person', department, branch: 'Test HQ' });
  const user = await User.create({ name: `Wp2 ${key}`, email: `${key}@wp2-test.example`, role, employee: employee._id, passwordHash: (await User.findOne({ email: f.cast.tl.email }).select('+passwordHash')).passwordHash });
  await Employee.updateOne({ _id: employee._id }, { user: user._id });
  cast[key] = { employee, user, email: user.email };
}

before(async () => {
  f = await startLocalFixture();
  await person('qstl', 'team_lead', 'QS');
  await person('qaqctl', 'team_lead', 'QA/QC');
  await login('qstl', cast.qstl.email);
  await login('qaqctl', cast.qaqctl.email);
  await login('tl', f.cast.tl.email);
  await login('outsider', f.cast.outsider.email);
});
after(async () => f?.stop());

const put = (who, service) => call(who, '/api/service-dashboards', 'PUT', { project: f.project, service, designers: 2 });

test('S27: a Structural TL cannot edit QS / QAQC / GBS / BIM details, but can edit STR', async () => {
  for (const s of ['QS', 'QAQC', 'GBS', 'BIM']) assert.equal((await put('tl', s)).status, 403, s);
  assert.equal((await put('tl', 'STR')).status, 200);
});

test('S27: a QS TL can edit QS', async () => {
  assert.equal((await put('qstl', 'QS')).status, 200);
});

test('S6: bootstrap ownServices', async () => {
  const tl = await call('tl', '/api/meta/bootstrap');
  assert.deepEqual(tl.data.capabilities.ownServices, ['STR']);
  const qa = await call('qaqctl', '/api/meta/bootstrap');
  assert.ok(qa.data.capabilities.ownServices.includes('QAQC'));
});

test('S7: QS updates feed per project', async () => {
  const ok = await call('tl', `/api/qs-allocations/project/${f.project}`);
  assert.equal(ok.status, 200);
  assert.ok(Array.isArray(ok.data.items));
  assert.equal((await call('outsider', `/api/qs-allocations/project/${f.project}`)).status, 404);
});

const src = (p) => readFileSync(new URL(`../web/src/components/${p}`, import.meta.url), 'utf8');

test('S11/S12/S25/S36/S37/S6 source checks', () => {
  assert.ok(!src('DesignTeamPanel.jsx').includes('Edit team & scope status'));
  const qs = src('QsServicePanel.jsx');
  assert.ok(!qs.includes('Team lead review'));
  assert.ok(!qs.includes('QS_TABS'));
  // 21 Dec 2026: the area panels moved to the Project Area Variance page.
  assert.ok(!qs.includes('title="BOQ built-up area"') && !qs.includes('areaOnly'));
  assert.ok(qs.includes('Updates from QS dashboard'));
  assert.match(src('QaqcServicePanel.jsx'), /role !== 'coordinator' \? \[\s*visitCard\('visits', 'No\. of visits'/);
  const ws = src('ProjectServiceWorkspace.jsx');
  assert.match(ws, /TL_SCOPED/);
  assert.match(ws, /!isOwn \? \[\{ key: 'overview'/);
});
