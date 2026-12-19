import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';

// 19 Dec 2026 deck WP4: S30 no employee-search box, S31 Branch on team allocation, S32 directory
// controls read-only only, S33 TL mapping, S34 Teams counts for Design Management Head, S35 no search inputs.
let f; const cookies = {};
async function call(who, path) {
  const r = await fetch(f.base + path, { headers: { Cookie: cookies[who] } });
  return { status: r.status, data: await r.json() };
}
async function td(key, email, department) {
  const { Employee, User } = f.models;
  const employee = await Employee.create({ empId: `W4-${key}`, firstName: `W4 ${key}`, lastName: 'Person', department, branch: 'Test HQ' });
  const user = await User.create({ name: `W4 ${key}`, email, role: 'technical_director', employee: employee._id, passwordHash: (await User.findOne({ email: f.cast.tl.email }).select('+passwordHash')).passwordHash });
  await Employee.updateOne({ _id: employee._id }, { user: user._id });
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: f.password }) });
  assert.equal(r.status, 200); cookies[key] = r.headers.get('set-cookie').split(';')[0];
}
before(async () => {
  f = await startLocalFixture();
  await td('dmh', 'santoshkumar@designtreeconsultants.com', 'Design Management');
  await td('hvac', 'hvactd@deck-test.example', 'HVAC');
  await td('odd', 'oddtd@deck-test.example', 'Landscape Studio');
});
after(async () => f?.stop());

test('S34: Design Management Head sees company projects and members', async () => {
  const { status, data } = await call('dmh', '/api/teams/company-directory?branch=Test HQ');
  assert.equal(status, 200);
  assert.ok(data.projects.length >= 1);
  assert.ok(data.total >= 1);
  assert.notEqual(data.scope, 'department');
});

test('S34: a TD whose department matches a team stays department-scoped', async () => {
  const { status, data } = await call('hvac', '/api/teams/company-directory?branch=Test HQ');
  assert.equal(status, 200);
  assert.equal(data.scope, 'department');
  assert.deepEqual(data.projects.map(p => p.name), ['Unrelated project']);
});

// 19 Dec 2026 review: the exemption is Santosh's email only; a TD whose department matches
// no team must not become company-wide.
test('S34: a TD whose department matches no team is not widened to the company', async () => {
  const { status, data } = await call('odd', '/api/teams/company-directory?branch=Test HQ');
  assert.equal(status, 200);
  assert.equal(data.scope, 'department');
  assert.equal(data.projects.length, 0);
});

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
test('S30-S35: source assertions', () => {
  assert.match(read('../web/src/components/EmployeeSelect.jsx'), /showSearch=\{false\}/);
  const alloc = read('../web/src/pages/MyCoordinationPage.jsx');
  assert.match(alloc, /aria-label="Branch"/);
  assert.match(alloc, /\{readOnly && <div[^>]*>\s*<DirectoryControls/);
  const teams = read('../web/src/pages/DirectorTeamsPage.jsx');
  assert.doesNotMatch(teams, /director-project-search|director-member-search|title="Projects"/);
  const tl = read('../web/src/pages/TlMappingPage.jsx');
  assert.doesNotMatch(tl, /title="Project"/);
  assert.match(tl, /TeamAllocationPanel/);
});
