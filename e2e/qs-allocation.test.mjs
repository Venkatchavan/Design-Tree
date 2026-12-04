import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalFixture } from './local-fixture.mjs';

// 04 Dec 2026: Structural AD / TD / ATD / PTL / TL / Sr. TL allocate a project to
// the QS Head with a stage and the work to be done; the QS Head accepts, picks
// the QS team, and the project becomes visible to QS.
let f;
const cookies = {};
const call = async (who, path, { method = 'GET', body } = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const login = async (key, email) => {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: f.password }) });
  assert.equal(r.status, 200, `Login ${key}`);
  cookies[key] = r.headers.get('set-cookie').split(';')[0];
};

before(async () => {
  f = await startLocalFixture();
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  const extra = [
    ['qshead', { firstName: 'Sumathi', lastName: 'K R', designation: 'Principal Team Lead - QS', department: 'QS' }, 'team_lead'],
    ['qseng', { firstName: 'Bebi', lastName: 'Pujar', designation: 'Engineer - QS', department: 'QS' }, 'qs'],
    ['eletl', { firstName: 'Ele', lastName: 'Lead', designation: 'Team Lead - Electrical', department: 'Electrical' }, 'team_lead'],
  ];
  for (const [key, emp, role] of extra) {
    const e = await Employee.create({ empId: `TEST-${key}`, branch: 'Test HQ', ...emp });
    const u = await User.create({ name: `${emp.firstName} ${emp.lastName}`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  for (const key of ['td', 'tl', 'qshead', 'qseng', 'eletl', 'engineer']) await login(key, f.cast[key].email);
});
after(async () => { await f?.stop(); });

test('Structural allocates to the QS Head; QS accepts, picks team, completes', async () => {
  const boot = await call('tl', '/api/meta/bootstrap');
  assert.ok(boot.body.nav.some((n) => n.view === 'qs-allocation'), 'Structural TL sees QS Allocation');
  const eleBoot = await call('eletl', '/api/meta/bootstrap');
  assert.ok(!eleBoot.body.nav.some((n) => n.view === 'qs-allocation'), 'Electrical TL does not');
  const engBoot = await call('engineer', '/api/meta/bootstrap');
  assert.ok(!engBoot.body.nav.some((n) => n.view === 'qs-allocation'), 'Engineer does not');

  const meta = await call('tl', '/api/qs-allocations/meta');
  assert.equal(meta.status, 200);
  assert.equal(meta.body.canAllocate, true);
  assert.deepEqual(meta.body.qsHeads.map((h) => h.name), ['Sumathi K R']);
  assert.ok(meta.body.stages.includes('GFC'));

  const projects = await call('tl', '/api/qs-allocations/projects');
  assert.deepEqual(projects.body.items.map((p) => p._id), [f.project], 'TL allocates only their own projects');

  const qsHead = meta.body.qsHeads[0]._id;
  const denied = await call('eletl', '/api/qs-allocations', { method: 'POST', body: { project: f.project, stage: 'GFC', scope: 'BOQ', qsHead } });
  assert.equal(denied.status, 403);
  const missing = await call('tl', '/api/qs-allocations', { method: 'POST', body: { project: f.project, stage: 'GFC', scope: ' ', qsHead } });
  assert.equal(missing.status, 400);
  const other = await call('tl', '/api/qs-allocations', { method: 'POST', body: { project: f.other, stage: 'GFC', scope: 'BOQ', qsHead } });
  assert.equal(other.status, 404);

  // QS Head cannot see the project before allocation.
  assert.equal((await call('qshead', `/api/projects/${f.project}`)).status, 404);

  const created = await call('tl', '/api/qs-allocations', { method: 'POST', body: { project: f.project, stage: 'GFC', scope: 'BOQ for substructure as per GFC set', qsHead, requiredBy: '2026-12-20' } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const item = created.body.item;
  assert.equal(item.status, 'Allocated');
  assert.equal(item.qsHeadName, 'Sumathi K R');
  const dup = await call('td', '/api/qs-allocations', { method: 'POST', body: { project: f.project, stage: 'GFC', scope: 'Again', qsHead } });
  assert.equal(dup.status, 409);

  const inbox = await call('qshead', '/api/qs-allocations');
  assert.equal(inbox.body.items.length, 1);
  assert.equal(inbox.body.items[0].can.accept, true);
  assert.equal((await call('qshead', `/api/projects/${f.project}`)).status, 200, 'QS Head now sees the project');

  assert.equal((await call('qseng', `/api/qs-allocations/${item._id}/status`, { method: 'POST', body: { status: 'Accepted' } })).status, 404, 'QS engineer not on it yet');
  assert.equal((await call('qshead', `/api/qs-allocations/${item._id}/status`, { method: 'POST', body: { status: 'Accepted' } })).status, 200);
  const qsMeta = await call('qshead', '/api/qs-allocations/meta');
  assert.ok(qsMeta.body.qsTeam.some((m) => m._id === f.cast.qseng.employee));
  assert.equal((await call('qshead', `/api/qs-allocations/${item._id}/team`, { method: 'PUT', body: { members: [f.cast.engineer.employee] } })).status, 400, 'Only QS members');
  assert.equal((await call('qshead', `/api/qs-allocations/${item._id}/team`, { method: 'PUT', body: { members: [f.cast.qseng.employee] } })).status, 200);

  assert.equal((await call('qseng', `/api/qs-allocations/${item._id}/status`, { method: 'POST', body: { status: 'In Progress' } })).status, 200);
  assert.equal((await call('qseng', `/api/qs-allocations/${item._id}/status`, { method: 'POST', body: { status: 'Completed', note: 'BOQ issued' } })).status, 200);

  const mine = await call('tl', '/api/qs-allocations');
  assert.equal(mine.body.items[0].status, 'Completed');
  assert.deepEqual(mine.body.items[0].log.map((l) => l.action), ['Allocated to QS', 'Status → Accepted', 'QS team updated', 'Status → In Progress', 'Status → Completed']);
  assert.equal((await call('eletl', '/api/qs-allocations')).status, 403);
});
