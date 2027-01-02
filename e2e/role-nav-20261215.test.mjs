import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { startLocalFixture } from './local-fixture.mjs';

// 15 Dec 2026: Stream 0 shared wiring — service-lead flags, nav / home per login,
// the coordinator teamViewOf scope, and the stub modules later streams fill in.
let f;
const cookies = {};
const api = (path) => import(pathToFileURL(resolve(import.meta.dirname, '../api', path)).href);
const call = async (who, path) => {
  const r = await fetch(f.base + path, { headers: { Cookie: cookies[who] } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const login = async (key) => {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
  assert.equal(r.status, 200, `Login ${key}`);
  cookies[key] = r.headers.get('set-cookie').split(';')[0];
};
const views = (boot) => boot.body.nav.map((n) => n.view);

before(async () => {
  f = await startLocalFixture();
  const { User, Employee, Team, SpocAllocation } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  const extra = [
    ['qaqchead', 'qaqc_head', { firstName: 'Qa', lastName: 'Head', designation: 'QA/QC Specifications Head', department: 'QA/QC' }],
    ['qaqcengr', 'qaqc', { firstName: 'Qa', lastName: 'Engineer', designation: 'Engineer - QA/QC', department: 'QA/QC' }],
    ['qaqctl', 'team_lead', { firstName: 'Arunagiri', lastName: 'S', designation: 'Principal Team Lead - QA/QC', department: 'QA/QC' }],
    ['qshead', 'team_lead', { firstName: 'Sumathi', lastName: 'K R', designation: 'Principal Team Lead - QS', department: 'QS' }],
    ['qsengr', 'qs', { firstName: 'Bebi', lastName: 'Pujar', designation: 'Engineer - QS', department: 'QS' }],
    ['bimtl', 'team_lead', { firstName: 'Sanath', lastName: 'Joshi', designation: 'Team Lead - BIM', department: 'BIM' }],
    ['bimteamlead', 'team_lead', { firstName: 'Bim', lastName: 'Teamlead', designation: 'Senior Engineer', department: 'Structural' }],
    ['bimhead', 'bim_head', { firstName: 'Bim', lastName: 'Head', designation: 'BIM Head', department: 'BIM' }],
    ['bimengr', 'bim', { firstName: 'Bim', lastName: 'Modeller', designation: 'BIM Engineer', department: 'BIM' }],
    ['shruthi', 'coordinator', { firstName: 'Shruthi', lastName: 'N', designation: 'SPOC', department: 'Design Management' }],
    ['krishna', 'coordinator', { firstName: 'Krishna', lastName: 'M', designation: 'SPOC', department: 'Design Management', teamViewOf: 'Shruthi N' }],
    ['spoc2', 'coordinator', { firstName: 'Plain', lastName: 'Spoc', designation: 'SPOC', department: 'Design Management' }],
  ];
  for (const [key, role, emp] of extra) {
    const e = await Employee.create({ empId: `TEST-${key}`, branch: 'Test HQ', ...emp });
    const u = await User.create({ name: `${emp.firstName} ${emp.lastName}`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  await Team.create({ name: 'BIM coordination', service: 'BIM', branch: 'Test HQ', lead: f.cast.bimteamlead.employee, members: [] });
  // Shruthi owns the "other" project; Krishna only reaches it through teamViewOf.
  await SpocAllocation.create({ project: f.other, coordinator: f.cast.shruthi.employee, status: 'Approved', services: ['STR'] });
  for (const key of ['qaqchead', 'qaqcengr', 'qaqctl', 'qshead', 'qsengr', 'bimtl', 'bimteamlead', 'bimhead', 'bimengr', 'krishna', 'spoc2', 'tl', 'spoc', 'qs']) await login(key);
});
after(async () => { await f?.stop(); });

test('qaqc: no Transmittal Log in the left nav', async () => {
  const boot = await call('qaqcengr', '/api/meta/bootstrap');
  assert.ok(!views(boot).includes('transmittal-log'));
  assert.ok(views(boot).includes('work-tracking'));
  assert.equal(boot.body.home, 'work-tracking');
  assert.ok(!views(boot).includes('qaqc-tl'), 'engineer is not a TL');
  // 2 Jan 2027: QA/QC logs its work in Work tracking only; other roles keep the item.
  assert.ok(!views(boot).includes('update-work-progress'));
  assert.ok(views(await call('qaqctl', '/api/meta/bootstrap')).includes('update-work-progress'));
});

test('qaqc_head: Dashboard kept, no Update Work Progress; My team replaces QA/QC Specifications (24 Dec 2026)', async () => {
  const boot = await call('qaqchead', '/api/meta/bootstrap');
  const nav = views(boot);
  assert.ok(nav.includes('dashboard'));
  assert.ok(!nav.includes('qaqc-specs'));
  assert.ok(!nav.includes('update-work-progress'));
  assert.equal(boot.body.home, 'qaqc-tl');
  assert.equal(boot.body.nav.find((n) => n.view === 'dashboard').label, 'Dashboard');
});

test('QA/QC TL login (Arunagiri): qaqc-tl first, no Transmittal Log, lands on qaqc-tl', async () => {
  const boot = await call('qaqctl', '/api/meta/bootstrap');
  assert.ok(views(boot).includes('qaqc-tl'));
  assert.ok(!views(boot).includes('transmittal-log'));
  assert.ok(views(boot).includes('my-team'));
  assert.equal(boot.body.home, 'qaqc-tl');
  assert.equal(boot.body.views['qaqc-tl'].path, '/qaqc/team-lead');
  assert.equal(boot.body.nav.find((n) => n.view === 'qaqc-tl').label, 'QA/QC TL dashboard');
  assert.ok(!views(boot).includes('qs-head-dashboard') && !views(boot).includes('bim-tl'));
});

test('QS Head login (Sumathi): qs-head-dashboard, no Transmittal Log, lands on it; QS engineers get My QS Works instead (22 Dec 2026)', async () => {
  const head = await call('qshead', '/api/meta/bootstrap');
  assert.ok(views(head).includes('qs-head-dashboard'));
  assert.ok(!views(head).includes('transmittal-log'));
  assert.ok(views(head).includes('qs-allocation'), 'existing QS Allocation entry is kept');
  assert.equal(head.body.home, 'qs-head-dashboard');
  assert.equal(head.body.views['qs-head-dashboard'].path, '/qs/head');
  const member = await call('qsengr', '/api/meta/bootstrap');
  assert.ok(!views(member).includes('qs-head-dashboard'));
  assert.ok(views(member).includes('my-qs-works'));
  assert.equal(member.body.home, 'my-qs-works');
  const qsRole = await call('qs', '/api/meta/bootstrap');
  assert.ok(views(qsRole).includes('my-qs-works'));
  assert.ok(!views(head).includes('my-qs-works'));
});

test('BIM: leads land on bim-tl, bim role lands on bim-engineer', async () => {
  for (const key of ['bimtl', 'bimteamlead', 'bimhead']) {
    const boot = await call(key, '/api/meta/bootstrap');
    assert.ok(views(boot).includes('bim-tl'), `${key} nav`);
    assert.equal(boot.body.home, 'bim-tl', `${key} home`);
    assert.equal(boot.body.views['bim-tl'].path, '/bim/team-lead');
  }
  const engr = await call('bimengr', '/api/meta/bootstrap');
  assert.equal(engr.body.home, 'bim-engineer');
  assert.ok(views(engr).includes('bim-engineer'));
  assert.ok(views(engr).includes('work-tracking'));
  assert.ok(!views(engr).includes('bim-tl'));
  assert.equal(engr.body.views['bim-engineer'].path, '/bim/my-dashboard');
  assert.equal(engr.body.nav.find((n) => n.view === 'bim-engineer').label, 'BIM dashboard');
});

test('plain team lead keeps Transmittal Log and its home', async () => {
  const boot = await call('tl', '/api/meta/bootstrap');
  assert.ok(views(boot).includes('transmittal-log'));
  for (const v of ['qaqc-tl', 'qs-head-dashboard', 'bim-tl', 'bim-engineer']) assert.ok(!views(boot).includes(v), v);
  assert.equal(boot.body.home, 'my-team');
  assert.ok(views(boot).includes('qs-allocation'), 'Structural TL still sees QS Allocation');
});

test('coordinator with teamViewOf reads that SPOC\'s projects; others do not', async () => {
  assert.equal((await call('krishna', `/api/projects/${f.other}`)).status, 200, 'Krishna sees Shruthi\'s project');
  assert.equal((await call('spoc2', `/api/projects/${f.other}`)).status, 404);
  assert.equal((await call('spoc', `/api/projects/${f.other}`)).status, 404);
  assert.equal((await call('spoc', `/api/projects/${f.project}`)).status, 200, 'own scope unchanged');
  assert.equal((await call('krishna', `/api/projects/${f.project}`)).status, 404, 'not widened beyond the named SPOC');
  const { projectScopeIds } = await api('src/utils/projectScope.js');
  const ids = await projectScopeIds({ id: f.cast.krishna.user, role: 'coordinator' });
  assert.deepEqual(ids, [f.other]);
});

test('stubs are importable and expose the contracts later streams expect', async () => {
  for (const name of ['qaqc', 'qsHead', 'bimTl', 'bimEngineer']) {
    const m = await api(`src/routes/${name}.routes.js`);
    assert.equal(typeof m.default, 'function', name);
    assert.equal(typeof m.default.use, 'function', `${name} is an express Router`);
  }
  for (const name of ['qaqcAlerts', 'qsAlerts', 'bimAlerts']) {
    const m = await api(`src/services/${name}.js`);
    assert.equal(await m.run(), undefined, name);
  }
  assert.deepEqual(await (await api('src/utils/qaqcScope.js')).qaqcScopeIds({}, null), []);
  assert.deepEqual(await (await api('src/utils/bimScope.js')).bimScopeIds({}, null), []);
});

test('service lead flags, due buckets and the table PDF helper', async () => {
  const { leadFlags } = await api('src/utils/serviceLeads.js');
  assert.deepEqual(leadFlags({ role: 'team_lead', employee: { department: 'QA/QC', designation: 'Principal Team Lead - QA/QC' } }), { qaqcLead: true, bimLead: false, bimMember: false });
  assert.equal(leadFlags({ role: 'team_lead', employee: { department: 'QA/QC', designation: 'Engineer' } }).qaqcLead, false);
  assert.equal(leadFlags({ role: 'team_lead', employee: { department: 'Structural', designation: 'Team Lead' } }).qaqcLead, false);
  assert.equal(leadFlags({ role: 'bim_head' }).bimLead, true);
  assert.equal(leadFlags({ role: 'team_lead', employee: { department: 'Structural' }, bimTeamLead: true }).bimLead, true);
  assert.deepEqual(leadFlags({ role: 'bim', employee: { department: 'BIM', designation: 'Engineer' } }), { qaqcLead: false, bimLead: false, bimMember: true });

  const { dueBucket, bucketCounts } = await api('src/utils/dueBuckets.js');
  assert.equal(dueBucket({ dueDate: '2026-12-20' }, '2026-12-15'), 'Upcoming');
  assert.equal(dueBucket({ dueDate: '2026-12-15' }, '2026-12-15'), 'Due Today');
  assert.equal(dueBucket({ dueDate: new Date('2026-12-14T00:00:00Z') }, '2026-12-15'), 'Overdue');
  assert.equal(dueBucket({ dueDate: '2026-12-01', done: true }, '2026-12-15'), 'Completed');
  assert.deepEqual(bucketCounts([{ d: '2026-12-20' }, { d: '2026-12-15' }, { d: '2026-12-01' }, { d: '2026-12-01', x: 1 }], (i) => ({ dueDate: i.d, done: !!i.x }), '2026-12-15'), { Upcoming: 1, 'Due Today': 1, Overdue: 1, Completed: 1 });

  const { sendTablePdf } = await api('src/utils/tablePdf.js');
  const { PassThrough } = await import('node:stream');
  const res = new PassThrough();
  res.type = () => {}; res.setHeader = () => {};
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  const done = new Promise((ok) => res.on('end', ok));
  sendTablePdf(res, { title: 'T', columns: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B', width: 2 }], rows: Array.from({ length: 80 }, (_, i) => ({ a: i, b: `row ${i}` })) });
  await done;
  assert.equal(Buffer.concat(chunks).subarray(0, 5).toString(), '%PDF-');
});
