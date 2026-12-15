import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalFixture } from './local-fixture.mjs';

// 15 Dec 2026 deck: S4 superuser duplicate merge, S7 QA/QC head is exempt from the man-hour
// sign-out gate, S11/12 a SPOC who sees another SPOC's team (teamViewOf) reads that SPOC's allocations.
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
  const employee = await Employee.create({ empId: extra.empId ?? `DECK-${key}`, firstName: extra.firstName ?? `Deck ${key}`, lastName: extra.lastName ?? 'Person', department: 'Structural', branch: 'Test HQ', ...extra.employee });
  const user = extra.noLogin ? null : await User.create({ name: `Deck ${key}`, email: `${key}@deck-test.example`, role, employee: employee._id, passwordHash: (await User.findOne({ email: f.cast.tl.email }).select('+passwordHash')).passwordHash });
  if (user) await Employee.updateOne({ _id: employee._id }, { user: user._id });
  cast[key] = { employee, user, email: user?.email };
  return cast[key];
}

before(async () => {
  f = await startLocalFixture();
  await person('su', 'superuser');
  await person('hr', 'hr');
  await person('qh', 'qaqc_head');
  await person('fd', 'founding_director');
  await person('krishna', 'coordinator', { firstName: 'Krishna', lastName: 'M', empId: 'EMP-0050', employee: { teamViewOf: 'TEST-spoc' } });
  for (const key of ['su', 'hr', 'qh', 'fd', 'krishna']) await login(key, cast[key].email);
  await login('admin', f.cast.admin.email);
  await login('spoc', f.cast.spoc.email);
});
after(async () => f?.stop());

test('S4: non-superusers cannot list or merge duplicates', async () => {
  for (const who of ['hr', 'admin', 'fd']) {
    assert.equal((await call(who, '/api/employees/duplicates')).status, 403);
    assert.equal((await call(who, `/api/employees/${f.cast.tl.employee}/merge`, 'POST', { keepId: f.cast.engineer.employee })).status, 403);
  }
});

test('S4: merge repoints a Team member, a project lead and an allocation, moves the login and deletes the duplicate', async () => {
  const { Employee, User, Team, Project, SpocAllocation } = f.models;
  // Original record (auto EMP id, no login) and the duplicate that holds the HR id and the login.
  const keep = (await person('keep', 'engineer_drafter', { empId: 'EMP-0901', firstName: 'Ravi', lastName: 'Kumar', noLogin: true })).employee;
  const dup = await person('dup', 'engineer_drafter', { empId: 'DT-10-901', firstName: 'Ravi', lastName: 'Kumar', employee: { designation: 'Sr Engineer' } });
  await Team.updateOne({ name: 'Assigned Structural team' }, { $push: { members: { employee: dup.employee._id } } });
  await Project.updateOne({ _id: f.project }, { $set: { principalTeamLeads: [{ employee: dup.employee._id, service: 'STR' }] } });
  const alloc = await SpocAllocation.create({ project: f.other, coordinator: dup.employee._id, status: 'Approved', services: ['STR'] });
  await Employee.updateOne({ _id: f.cast.engineer.employee }, { reportingManager: 'DT-10-901' });

  const listed = await call('su', '/api/employees/duplicates');
  assert.equal(listed.status, 200);
  const group = listed.data.groups.find((g) => g.name === 'Ravi Kumar');
  assert.ok(group, 'group listed');
  assert.deepEqual(group.employees.map((e) => e.empId).sort(), ['DT-10-901', 'EMP-0901']);
  assert.ok(group.employees.find((e) => e.empId === 'DT-10-901').login);

  assert.equal((await call('su', `/api/employees/${keep._id}/merge`, 'POST', { keepId: String(keep._id) })).status, 400);
  const merged = await call('su', `/api/employees/${dup.employee._id}/merge`, 'POST', { keepId: String(keep._id) });
  assert.equal(merged.status, 200, JSON.stringify(merged.data));
  assert.equal(merged.data.loginMoved, true);

  assert.equal(await Employee.findById(dup.employee._id), null, 'duplicate deleted');
  const kept = await Employee.findById(keep._id);
  assert.equal(kept.empId, 'DT-10-901', 'real HR id copied over the auto id');
  assert.equal(kept.designation, 'Sr Engineer', 'empty fields filled');
  assert.equal(String(kept.user), String(dup.user._id));
  assert.equal(String((await User.findById(dup.user._id)).employee), String(keep._id));
  const team = await Team.findOne({ name: 'Assigned Structural team' });
  assert.ok(team.members.some((m) => String(m.employee) === String(keep._id)));
  assert.ok(!team.members.some((m) => String(m.employee) === String(dup.employee._id)));
  assert.equal(String((await Project.findById(f.project)).principalTeamLeads[0].employee), String(keep._id));
  assert.equal(String((await SpocAllocation.findById(alloc._id)).coordinator), String(keep._id));
  assert.equal((await Employee.findById(f.cast.engineer.employee)).reportingManager, 'DT-10-901');
  assert.equal((await call('su', '/api/employees/duplicates')).data.groups.find((g) => g.name === 'Ravi Kumar'), undefined);
});

test('S4: merging two records that both have a login is refused with 409 and changes nothing', async () => {
  const { Employee } = f.models;
  const a = await person('twinA', 'engineer_drafter', { empId: 'EMP-0902', firstName: 'Meena', lastName: 'Rao' });
  const b = await person('twinB', 'engineer_drafter', { empId: 'DT-10-902', firstName: 'Meena', lastName: 'Rao' });
  const res = await call('su', `/api/employees/${b.employee._id}/merge`, 'POST', { keepId: String(a.employee._id) });
  assert.equal(res.status, 409);
  assert.match(res.data.message, /login/i);
  assert.ok(await Employee.findById(b.employee._id), 'duplicate untouched');
  assert.equal((await Employee.findById(a.employee._id)).empId, 'EMP-0902');
});

test('S7: the man-hour sign-out gate does not apply to the QA/QC head', async () => {
  const head = await call('qh', '/api/spoc/man-hours/status');
  assert.equal(head.status, 200);
  assert.equal(head.data.required, false);
  await login('engineer', f.cast.engineer.email);
  assert.equal((await call('engineer', '/api/spoc/man-hours/status')).data.required, true, 'other roles are still gated');
});

test('S11/12: a SPOC with teamViewOf also gets that SPOC allocations, flagged viaTeamOf', async () => {
  const { SpocAllocation } = f.models;
  const own = await SpocAllocation.create({ project: f.other, coordinator: cast.krishna.employee._id, status: 'Approved', services: ['STR'] });
  const res = await call('krishna', '/api/spoc/allocations/mine');
  assert.equal(res.status, 200);
  const ownRow = res.data.items.find((a) => a._id === String(own._id));
  assert.ok(ownRow && !ownRow.viaTeamOf, 'own allocation is not flagged');
  const viaRow = res.data.items.find((a) => String(a.coordinator) === f.cast.spoc.employee);
  assert.ok(viaRow, 'team SPOC allocation included');
  assert.equal(viaRow.viaTeamOf, 'Test spoc Workflow');
  assert.equal(res.data.total, res.data.items.length);
  // The team SPOC themself sees only their own, unflagged.
  const spoc = await call('spoc', '/api/spoc/allocations/mine');
  assert.ok(spoc.data.items.every((a) => !a.viaTeamOf));
});
