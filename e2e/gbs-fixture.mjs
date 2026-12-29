import assert from 'node:assert/strict';
import { startLocalFixture } from './local-fixture.mjs';

// 29 Dec 2026: people, projects and call helpers for the Green Building tests (gbs.test.mjs).
export const api2 = (p) => import(new URL(`../api/src/${p}`, import.meta.url).href);

// [key, role, department, designation, first name, last name]
export const PEOPLE = [
  ['nupur', 'technical_director', 'GBS', 'Technical Director - GBS', 'Nupur', 'Risbood'],
  ['annie', 'engineer_drafter', 'GBS', 'Project Manager - GBS', 'Annie', 'Usha'],
  ['srmgr', 'engineer_drafter', 'GBS', 'Sr. Manager - Technical', 'Sri', 'Manager'],
  ['deepak', 'gbs', 'PHE', 'CAD Engineer - PHE', 'Deepak', 'Kumar'],
  ['site', 'engineer_drafter', 'Structure', 'Site Coordinator', 'Sam', 'Site'],
  ['pm3', 'engineer_drafter', 'GBS', 'Project Manager - GBS', 'Pia', 'Third'],
  ['hvactd', 'technical_director', 'HVAC', 'Technical Director - HVAC', 'Hari', 'Vac'],
  ['gbshead', 'gbs_head', 'GBS', 'GBS Head', 'Gita', 'Head'],
];

export async function startGbsFixture() {
  process.env.RESTRICT_PUBLIC_ENTRY = 'false';
  const f = await startLocalFixture();
  const { User, Employee, Project } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  for (const [key, role, department, designation, first, last] of PEOPLE) {
    const e = await Employee.create({ empId: `GBS-${key}`, firstName: first, lastName: last, designation, department, branch: 'Test HQ' });
    const u = await User.create({ name: `${first} ${last}`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  const cookies = {};
  const login = async (key) => {
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
    assert.equal(r.status, 200, `Login ${key}`);
    cookies[key] = r.headers.get('set-cookie').split(';')[0];
  };
  for (const key of ['admin', 'md', 'wd', 'ed', 'finance', 'engineer', 'tl', 'td', ...PEOPLE.map((p) => p[0])]) await login(key);
  const call = async (who, path, { method = 'GET', body } = {}) => {
    const r = await fetch(f.base + path, { method, headers: { Cookie: cookies[who], 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  let n = 0;
  const makeProject = (name, extra = {}) => Project.create({ name, code: `GBS-T${++n}`, jobNumber: `KA-GBS-${n}`, branch: 'Test HQ', services: ['GBS'], status: 'Active', clientName: 'Acme Green', location: { label: 'Pune' }, ...extra });
  return { f, cookies, call, makeProject, models: f.models };
}
