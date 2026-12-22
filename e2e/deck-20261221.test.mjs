import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';
import { designationOptions, designationKey, DESIGNATIONS } from '../web/src/lib/designations.js';
import { ALL_SERVICES, coversStageService } from '../web/src/lib/allServices.js';
import { areaVarianceText } from '../web/src/lib/areaVariance.js';

// 21 Dec 2026 review deck (17 slides).
let f; const cookies = {};
async function call(who, path, method = 'GET', body) {
  const r = await fetch(f.base + path, { method, headers: { Cookie: cookies[who], ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
}
async function login(who, email) {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: f.password }) });
  assert.equal(r.status, 200); cookies[who] = r.headers.get('set-cookie').split(';')[0];
}
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const people = {};
before(async () => {
  f = await startLocalFixture();
  const { Employee, User } = f.models;
  const hash = (await User.findOne({ email: f.cast.tl.email }).select('+passwordHash')).passwordHash;
  for (const [key, email, role] of [['santosh', 'santoshkumar@designtreeconsultants.com', 'technical_director'], ['arpitha', 'arpithad@designtreeconsultants.com', 'peer_reviewer'], ['hr', 'hr@datum-test.example', 'hr']]) {
    const e = await Employee.create({ empId: `D21-${key}`, firstName: key, lastName: 'Test', department: 'Design Management', branch: 'Test HQ' });
    await User.create({ name: key, email, role, employee: e._id, passwordHash: hash });
    await login(key, email);
  }
  people.fire = String((await Employee.create({ empId: 'D21-fire', firstName: 'Fire', lastName: 'Engineer', designation: 'Design Engineer - F&LS', department: 'F&LS', branch: 'Other' }))._id);
  for (const k of ['admin', 'td', 'tl', 'spoc', 'engineer', 'outsider', 'peer']) await login(k, f.cast[k].email);
});
after(async () => f?.stop());

test('S2/S9: new services are accepted; only the Design Management Head may pick any employee', async () => {
  const { Project } = f.models;
  for (const service of ['MEPF', 'SHM', 'GBS', 'QMSE']) {
    const p = await Project.create({ name: `S2 ${service}`, code: `D21-${service}`, jobNumber: `KA-${service}`, services: ['STR'] });
    const r = await call('td', `/api/projects/${p._id}/activate`, 'POST', { service, teamLead: f.cast.tl.employee });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  const p = await Project.create({ name: 'S9', code: 'D21-S9', jobNumber: 'KA-S9', services: ['FIRE'] });
  const other = await call('td', `/api/projects/${p._id}/activate`, 'POST', { service: 'FIRE', teamLead: people.fire });
  assert.equal(other.status, 400, 'other directors still pick Team Leads only');
  const ok = await call('santosh', `/api/projects/${p._id}/activate`, 'POST', { service: 'FIRE', teamLead: people.fire });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
});

test('S2: the stage filter covers aliases and bundles', () => {
  for (const s of ['MEPF', 'SHM', 'GBS', 'QMSE']) assert.ok(ALL_SERVICES.some((x) => x.value === s));
  assert.ok(coversStageService('HVAC', 'Mechanical'));
  assert.ok(coversStageService('MEPF', 'FIRE'));
  assert.ok(!coversStageService('MEP', 'STR'));
  assert.ok(!coversStageService('SHM', 'STR'));
});

test('S3: a directory member is allocated, and removal undoes only that', async () => {
  const { Project, Team, SpocAllocation } = f.models;
  const p = await Project.create({ name: 'S3', code: 'D21-S3', jobNumber: 'KA-S3', services: ['STR'], branch: 'Test HQ',
    principalTeamLeads: [{ service: 'Structural', employee: f.cast.tl.employee, name: 'TL', role: 'Team lead', approvalStatus: 'Approved' }] });
  await SpocAllocation.create({ project: p._id, coordinator: f.cast.spoc.employee, status: 'Approved', services: ['STR'] });
  // Teams with no saved allocation rows must survive an unrelated addition, and keep their people.
  const elec = await Team.create({ name: 'E', service: 'Electrical', allocationProject: p._id, allocationService: 'Electrical', lead: f.cast.tl.employee, members: [{ employee: f.cast.engineer.employee }], projects: [p._id] });
  const url = `/api/projects/${p._id}/directory-members`;
  const outsider = f.cast.outsider.employee;
  const add = await call('spoc', url, 'PUT', { members: [{ service: 'Structural', employee: outsider }, { service: 'Structural', employee: f.cast.tl.employee }] });
  assert.equal(add.status, 200, JSON.stringify(add.data));
  const str = await Team.findOne({ allocationProject: p._id, allocationService: 'Structural' });
  assert.equal(String(str.lead), f.cast.tl.employee);
  assert.ok(str.members.some((m) => String(m.employee) === outsider));
  assert.equal(str.name, 'KA-S3 - Structural');
  assert.equal((await Team.findById(elec._id)).active, true, 'the other service team is untouched');
  assert.equal((await call('outsider', `/api/projects/${p._id}`)).status, 200, 'the member can open the project');
  const bell = await call('outsider', '/api/notifications');
  assert.ok(JSON.stringify(bell.data).includes('has been allocated to you'));
  const dir = await call('spoc', `/api/projects/${p._id}/directory`);
  const rows = dir.data.services.find((s) => s.service === 'Structural').rows.filter((r) => r.name.startsWith('Test outsider'));
  assert.equal(rows.length, 1, 'listed once');

  await call('spoc', url, 'PUT', { members: [{ service: 'Structural', employee: outsider }, { service: 'Electrical', employee: outsider }] });
  const e2 = await Team.findById(elec._id);
  assert.equal(String(e2.lead), f.cast.tl.employee);
  assert.equal(e2.members.length, 2);

  await call('spoc', url, 'PUT', { members: [] });
  const after = await Team.findOne({ allocationProject: p._id, allocationService: 'Structural' });
  assert.equal(after.active, true);
  assert.equal(String(after.lead), f.cast.tl.employee, 'the Team Lead allocated elsewhere stays');
  assert.ok(!after.members.some((m) => String(m.employee) === outsider));
});

test('S6: 13 designations for every service, no duplicates, saved value kept', () => {
  const list = designationOptions({ existing: ['Technical Director - Structures', 'Technical Director - Structure', 'Asst.Design Engineer – Structure', 'CAD Engineer - PHE'], department: 'HVAC', current: 'Team Lead - Structures' });
  assert.equal(list[0], 'Team Lead - Structures');
  assert.ok(list.includes('Technical Director - HVAC'));
  assert.equal(list.filter((d) => designationKey(d) === 'technical director|structure').length, 1);
  assert.ok(list.includes('CAD Engineer - PHE'));
  assert.deepEqual(list.slice(1, 14), DESIGNATIONS.map((d) => `${d} - HVAC`));
  assert.equal(new Set(list.map(designationKey)).size, list.length);
});

test('S10: projects can be searched by job number', async () => {
  const r = await call('admin', '/api/projects?search=KA-S9');
  assert.deepEqual(r.data.items.map((p) => p.jobNumber), ['KA-S9']);
});

test('S11: salary slip notices go to HR only, other tickets still reach Admin', async () => {
  await call('engineer', '/api/support', 'POST', { kind: 'salary-slip', subject: 'Salary slip D21' });
  await call('engineer', '/api/support', 'POST', { kind: 'query', subject: 'Query D21' });
  await new Promise((r) => setTimeout(r, 300));
  const admin = JSON.stringify((await call('admin', '/api/notifications')).data);
  const hr = JSON.stringify((await call('hr', '/api/notifications')).data);
  assert.ok(!admin.includes('Salary slip D21')); assert.ok(admin.includes('Query D21'));
  assert.ok(hr.includes('Salary slip D21')); assert.ok(hr.includes('Query D21'));
});

test('S14/S15: only Admin gets the area and coordination menus, and can revise SPOC services', async () => {
  const nav = async (who) => (await call(who, '/api/meta/bootstrap')).data.nav.map((n) => n.view);
  const admin = await nav('admin');
  assert.ok(admin.includes('area-variance') && admin.includes('my-coordination'));
  for (const who of ['td', 'tl', 'spoc', 'hr']) assert.ok(!(await nav(who)).includes('area-variance'), who);
  const save = await call('admin', '/api/service-dashboards', 'PUT', { project: f.project, service: 'QS', workOrderQuotedArea: 1000, revisedArea: 1100, areaRevisions: [{ name: 'R01' }] });
  assert.equal(save.status, 200);
  assert.equal(areaVarianceText(save.data.item), '+100 sq.ft (+10.0%)');
  assert.equal(areaVarianceText({ workOrderQuotedArea: 1000 }), '—');
  const mine = await call('admin', '/api/spoc/allocations/mine');
  const alloc = mine.data.items.find((a) => String(a.project._id) === f.project);
  assert.ok(alloc?.coordinator?.firstName);
  const add = await call('admin', `/api/spoc/allocations/${alloc._id}/services`, 'POST', { services: [{ service: 'GBS', date: '2027-01-10' }] });
  assert.equal(add.status, 200, JSON.stringify(add.data));
  assert.equal((await call('tl', `/api/spoc/allocations/${alloc._id}/services`, 'POST', { services: [{ service: 'BIM', date: '2027-01-10' }] })).status, 403);
});

test('S16/S17: allotters open on DT Peer Review with no Dashboard item; other reviewers keep theirs', async () => {
  const a = (await call('arpitha', '/api/meta/bootstrap')).data;
  assert.equal(a.home, 'dt-peer-review');
  assert.ok(!a.nav.some((n) => n.label === 'Dashboard' || n.view === 'peer-dashboard'));
  assert.ok(a.nav.some((n) => n.view === 'dt-peer-review'));
  const p = (await call('peer', '/api/meta/bootstrap')).data;
  assert.ok(p.nav.some((n) => n.label === 'Dashboard'));
  assert.ok(!src('web/src/pages/DtPeerReviewPage.jsx').includes('PeerReviewDashboard'));
});

test('UI source: S1, S4, S5, S7, S8, S13', () => {
  assert.match(src('web/src/components/LeadTeamMembersPanel.jsx'), /Other team members \(all branches\)/);
  assert.match(src('web/src/components/SpocArchitectRevisionEntry.jsx'), /ALL_SERVICE_NAMES/);
  assert.match(src('web/src/components/ProjectDirectoryPanel.jsx'), /ALL_SERVICE_NAMES/);
  assert.ok(!/leadName|my team lead`/.test(src('web/src/pages/MyWorkPage.jsx')));
  assert.ok(!src('web/src/pages/MyTeamPage.jsx').includes('Team lead: ${'));
  const detail = src('web/src/pages/ProjectDetailPage.jsx');
  assert.match(detail, /allBranches=\{isDmh/);
  assert.ok(!detail.includes('Edit dates') && !/BOQ built-up|boqBuiltUpArea/i.test(detail));
});
