import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';

// 29 Dec 2026: client PDF "29-12-2026".
let f; const cookies = {}; const people = {};
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const signIn = (email, password) => fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
const call = async (who, path, method = 'GET', body, headers = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', ...(who && { Cookie: cookies[who] }), ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})), raw: r };
};
const SPOC = { 'X-Act-As': 'spoc' };
const fresh = (key, extra = {}) => f.models.Project.create({ name: `Deck29 ${key}`, code: `D29-${key}`, jobNumber: `KA-D29-${key}`, services: ['ELE'], branch: 'Test HQ', ...extra });

before(async () => {
  f = await startLocalFixture();
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  for (const [key, role, designation, department, email] of [
    ['santosh', 'technical_director', 'Technical Director', 'Design Management', 'santoshkumar@designtreeconsultants.com'],
    ['azhar', 'assoc_technical_director', 'Associate Technical Director', 'Electrical'],
    ['pheTl', 'team_lead', 'Team Lead', 'PHE'],
    ['strLead', 'team_lead', 'Team Lead', 'Structure'],
    ['eleEng', 'engineer_drafter', 'Design Engineer', 'Electrical'],
  ]) {
    const e = await Employee.create({ empId: `D29-${key}`, firstName: key, lastName: 'Person', designation, department, branch: 'Test HQ' });
    const u = await User.create({ name: `${key} Person`, email: email ?? `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  for (const key of ['santosh', 'azhar', 'pheTl', 'strLead', 'eleEng', 'td', 'admin', 'spoc', 'engineer']) {
    const r = await signIn(f.cast[key].email, f.password);
    assert.equal(r.status, 200, key);
    cookies[key] = r.headers.get('set-cookie').split(';')[0];
    people[key] = f.cast[key].employee;
  }
});
after(async () => f?.stop());

// ---- p1: only Santosh among the Technical Directors assigns the SPOC -------------------------
test('p1: another Technical Director cannot assign the SPOC by any route, and nothing is saved', async () => {
  const p = await fresh('P1');
  const path = `/api/projects/${p._id}/activate`;
  for (const body of [{ coordinator: people.spoc }, { noSpoc: true }, { service: 'ELE', teamLead: people.azhar }]) {
    const r = await call('td', path, 'POST', body);
    assert.equal(r.status, 403, JSON.stringify(body));
    assert.match(r.data.message, /Design Management Head/);
  }
  assert.equal((await call('td', '/api/spoc/allocations', 'POST', { project: p._id, coordinator: people.spoc })).status, 403);
  const saved = await f.models.Project.findById(p._id).lean();
  assert.notEqual(saved.activation?.status, 'Activated');
  assert.equal(await f.models.SpocAllocation.countDocuments({ project: p._id }), 0);
  assert.equal((await call('santosh', path, 'POST', { coordinator: people.spoc })).status, 200, 'Santosh assigns');
  const row = await f.models.SpocAllocation.findOne({ project: p._id }).lean();
  assert.equal((await call('td', `/api/spoc/allocations/${row._id}`, 'PATCH', { status: 'Proposed' })).status, 403);
});
test('p1: the project page shows the controls to the Design Management Head only', () => {
  const page = src('web/src/pages/ProjectDetailPage.jsx');
  assert.match(page, /const canAssignSpoc = isAdmin \|\| \(isTD && isDmh\);/);
  assert.doesNotMatch(page, /\(isAdmin \|\| isTD\)/);
});

// ---- p2: consolidated report -----------------------------------------------------------------
test('p2: the consolidated report has no travel column and names Administrative Expenses', () => {
  const block = /export const REPORT_COLUMNS = \[([\s\S]*?)\n\];/.exec(src('web/src/lib/financeDashExport.js'))[1];
  assert.deepEqual([...block.matchAll(/\['(\w)', '([^']+)'\]/g)].map((m) => m[1]), ['A', 'B', 'E', 'F', 'C', 'G', 'O', 'H']);
  assert.match(block, /\['O', 'Administrative Expenses'\]/);
  assert.doesNotMatch(block, /Travel|Overheads/);
});
