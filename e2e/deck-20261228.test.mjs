import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';

// 28 Dec 2026: client PDF p4 - "Give the checkbox option for all services, because they will
// allot multiple people for a project." The project page can name several Team Leads for one service.
let f; const cookies = {}; const people = {};
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const call = async (who, path, method = 'GET', body) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', ...(who && { Cookie: cookies[who] }) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const activate = (project, body) => call('td', `/api/projects/${project._id}/activate`, 'POST', body);
const fresh = (key) => f.models.Project.create({ name: `Multi ${key}`, code: `D28-${key}`, jobNumber: `KA-D28-${key}`, services: ['STR'], branch: 'Test HQ' });
const ids = (rows) => rows.map((r) => String(r.employee)).sort();
const welcomes = async (who, project) => (await call(who, '/api/notifications')).data.items
  .filter((n) => n.project === String(project._id) && /has been allocated to you/.test(n.title ?? '')).length;
const oid = (v) => new f.models.Project.base.Types.ObjectId(v);
const reload = (project) => f.models.Project.findById(project._id).lean();

before(async () => {
  f = await startLocalFixture();
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  for (const key of ['tl2', 'tl3', 'tl4']) {
    const e = await Employee.create({ empId: `D28-${key}`, firstName: key, lastName: 'Lead', designation: 'Team Lead', department: 'Structure', branch: 'Test HQ' });
    const u = await User.create({ name: `${key} Lead`, email: `${key}@datum-test.example`, role: 'team_lead', employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  // 28 Dec 2026: Technical Directors of the other services (client PDF p5).
  const md = (await Employee.findById(f.cast.md.employee)).firstName;
  const tds = [
    ['tdelec', 'Technical Director', 'Electrical', 'technical_director'],
    ['tdfire', 'Technical Director - Fire', '', 'technical_director'],
    ['tdstr', 'Technical Director', 'Structure', 'technical_director'],
    ['tddm', 'Technical Director', 'Design Management', 'technical_director'],
    ['atdelec', 'Associate Technical Director', 'Electrical', 'assoc_technical_director'],
  ];
  for (const [key, designation, department, role] of tds) {
    const e = await Employee.create({ empId: `D28-${key}`, firstName: key, lastName: 'Director', designation, department, branch: 'Test HQ', reportingManager: `${md} Workflow` });
    const u = await User.create({ name: `${key} Director`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  // Someone under the Electrical TD, and a standing team the TD leads.
  const under = await Employee.create({ empId: 'D28-under', firstName: 'Under', lastName: 'Elec', designation: 'Design Engineer', department: 'Electrical', branch: 'Test HQ', director: 'tdelec Director' });
  f.cast.under = { employee: String(under._id) };
  await f.models.Team.create({ name: 'Elec standing', service: 'ELE', branch: 'Test HQ', lead: f.cast.tdelec.employee, members: [{ employee: f.cast.engineer.employee }] });
  for (const key of ['td', 'dmh', 'tdelec', 'tdfire', 'tl2', 'tl3', 'tl4', 'engineer']) {
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
    assert.equal(r.status, 200, key);
    cookies[key] = r.headers.get('set-cookie').split(';')[0];
    people[key] = f.cast[key].employee;
  }
});
after(async () => f?.stop());

test('two Team Leads for one service: two rows, both see the project, both are told', async () => {
  const p = await fresh('TWO');
  const r = await activate(p, { service: 'STR', teamLeads: [people.tl2, people.tl3] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const saved = await reload(p);
  assert.equal(saved.activation.status, 'Activated');
  assert.equal(saved.activation.noSpoc, true);
  assert.equal(saved.activation.service, 'STR');
  assert.deepEqual(saved.activation.teamLeads.map(String), [people.tl2, people.tl3]);
  assert.equal(String(saved.activation.teamLead), people.tl2, 'teamLead stays the first person for older readers');
  assert.equal(saved.principalTeamLeads.length, 2);
  assert.ok(saved.principalTeamLeads.every((row) => row.service === 'STR' && row.role === 'Team Lead' && row.approvalStatus === 'Approved'));
  assert.deepEqual(ids(saved.principalTeamLeads), [people.tl2, people.tl3].sort());
  // Same convention as two rows of one service in the Team allocation form: one service team, the first lead leads, the rest are members.
  const team = await f.models.Team.findOne({ allocationProject: p._id, allocationService: /struct/i, active: true }).lean();
  assert.equal(String(team.lead), people.tl2);
  assert.deepEqual(team.members.map((m) => String(m.employee)), [people.tl3]);
  for (const who of ['tl2', 'tl3']) {
    assert.equal((await call(who, `/api/projects/${p._id}`)).status, 200, `${who} opens the project`);
    assert.equal(await welcomes(who, p), 1, `${who} is notified once`);
  }
  assert.equal((await call('engineer', `/api/projects/${p._id}`)).status, 404, 'someone who was not chosen still cannot open it');
});

test('changing to one of them plus a new one: the removed person loses the row, only the new one is told', async () => {
  const p = await fresh('CHG');
  await f.models.Project.updateOne({ _id: p._id }, { $set: { principalTeamLeads: [{ service: 'HVAC', employee: f.cast.tl.employee, name: 'Other service lead', role: 'Principal Team Lead', approvalStatus: 'Approved', nominatedBy: 'Director X' }] } });
  assert.equal((await activate(p, { service: 'STR', teamLeads: [people.tl2, people.tl3] })).status, 200);
  // A nomination recorded on a person who stays must survive the next save.
  await f.models.Project.updateOne({ _id: p._id, 'principalTeamLeads.employee': people.tl3 }, { $set: { 'principalTeamLeads.$.nominatedBy': 'Nominator Y' } });
  const told = { tl2: await welcomes('tl2', p), tl3: await welcomes('tl3', p), tl4: await welcomes('tl4', p) };
  assert.deepEqual(told, { tl2: 1, tl3: 1, tl4: 0 });

  const r = await activate(p, { service: 'STR', teamLeads: [people.tl3, people.tl4] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const saved = await reload(p);
  assert.deepEqual(saved.activation.teamLeads.map(String), [people.tl3, people.tl4]);
  assert.equal(String(saved.activation.teamLead), people.tl3);
  const rows = saved.principalTeamLeads;
  assert.deepEqual(ids(rows.filter((row) => row.service === 'STR')), [people.tl3, people.tl4].sort());
  assert.ok(!rows.some((row) => String(row.employee) === people.tl2), 'the removed person has no row');
  assert.equal(rows.find((row) => String(row.employee) === people.tl3).nominatedBy, 'Nominator Y');
  const other = rows.find((row) => row.service === 'HVAC');
  assert.ok(other && other.nominatedBy === 'Director X' && String(other.employee) === f.cast.tl.employee, 'another service row is untouched');
  assert.equal(await welcomes('tl2', p), 1, 'the removed person gets nothing new');
  assert.equal(await welcomes('tl3', p), 1, 'the person who stays is not told again');
  assert.equal(await welcomes('tl4', p), 1, 'the newly added person is told');
  const team = await f.models.Team.findOne({ allocationProject: p._id, allocationService: /struct/i, active: true }).lean();
  assert.equal(String(team.lead), people.tl3);
  assert.deepEqual(team.members.map((m) => String(m.employee)), [people.tl4]);
  assert.equal((await call('tl2', `/api/projects/${p._id}`)).status, 404, 'the removed person no longer sees the project');
  assert.equal((await call('tl4', `/api/projects/${p._id}`)).status, 200);
});

test('a single teamLead (older body) still works and is stored as a list of one', async () => {
  const p = await fresh('LEGACY');
  const r = await activate(p, { service: 'STR', teamLead: people.tl2 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const saved = await reload(p);
  assert.deepEqual(saved.activation.teamLeads.map(String), [people.tl2]);
  assert.equal(String(saved.activation.teamLead), people.tl2);
  assert.deepEqual(ids(saved.principalTeamLeads), [people.tl2]);
  assert.equal(await welcomes('tl2', p), 1);
  // A project activated before teamLeads existed (only teamLead on the document) is replaced cleanly.
  const old = await fresh('OLDDOC');
  await f.models.Project.collection.updateOne({ _id: old._id }, { $set: { status: 'Active', 'activation.status': 'Activated', 'activation.noSpoc': true, 'activation.service': 'STR', 'activation.teamLead': oid(people.tl2), principalTeamLeads: [{ service: 'STR', employee: oid(people.tl2), name: 'tl2 Lead', role: 'Team Lead', approvalStatus: 'Approved' }] } });
  const moved = await activate(old, { service: 'STR', teamLeads: [people.tl3, people.tl4] });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
  assert.deepEqual(ids((await reload(old)).principalTeamLeads), [people.tl3, people.tl4].sort());
});

test('someone who is not an eligible Team Lead is refused, and nothing is saved', async () => {
  const p = await fresh('BAD');
  const r = await activate(p, { service: 'STR', teamLeads: [people.tl2, people.engineer] });
  assert.equal(r.status, 400, JSON.stringify(r.data));
  const saved = await reload(p);
  assert.notEqual(saved.activation?.status, 'Activated');
  assert.equal((saved.principalTeamLeads ?? []).length, 0);
  assert.equal(await welcomes('tl2', p), 0);
  assert.equal((await activate(p, { service: 'STR', teamLead: people.engineer })).status, 400);
  assert.equal((await activate(p, { teamLeads: [people.tl2] })).status, 400, 'the service is required');
  assert.equal((await activate(p, { service: 'STR', teamLeads: ['not-an-id'] })).status, 400);
  assert.equal((await activate(p, { service: 'STR', teamLeads: Array(51).fill(people.tl2) })).status, 400, 'at most 50');
});

test('the same person listed twice is stored once and told once', async () => {
  const p = await fresh('DUP');
  const r = await activate(p, { service: 'STR', teamLeads: [people.tl3, people.tl3, people.tl3.toUpperCase(), people.tl2], teamLead: people.tl3 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const saved = await reload(p);
  assert.deepEqual(saved.activation.teamLeads.map(String), [people.tl3, people.tl2]);
  assert.equal(saved.principalTeamLeads.length, 2);
  assert.equal(await welcomes('tl3', p), 1);
});

test('the project page offers the checkbox list for every service, SMEPF keeps its one SPOC', () => {
  const page = src('web/src/pages/ProjectDetailPage.jsx');
  assert.match(page, /<EmployeeCheckList/);
  assert.match(page, /teamLeads: teamLeadIds/);
  assert.match(page, /Team Lead\$\{teamLeadIds\.length > 1 \? 's' : ''\}/);
  assert.match(page, /Change Team Leads/);
  assert.match(page, /\{ coordinator: spocId \}/);
  assert.match(page, /No SPOC \(not required for this project\)/);
  const list = src('web/src/components/EmployeeSelect.jsx');
  assert.match(list, /export function EmployeeCheckList/);
  assert.match(list, /type="checkbox"/);
});

const rowFor = (employee, service = 'Electrical') => ({ service, employee, name: 'x', role: 'Team lead', nominatedBy: 'Director X', approvalStatus: 'Approved' });
const optionIds = async () => { const o = (await call('dmh', '/api/employees/allocation-options')).data; return { o, leads: o.teamLeads.map((t) => t._id), directors: o.directors.map((t) => t._id) }; };

test('Team allocation: Technical Directors of the other services are Team leads as well as Directors', async () => {
  const { o, leads, directors } = await optionIds();
  for (const key of ['tdelec', 'tdfire']) {
    assert.ok(leads.includes(f.cast[key].employee), `${key} is a Team lead option`);
    assert.ok(directors.includes(f.cast[key].employee), `${key} stays a Director option`);
  }
  assert.ok(!leads.includes(f.cast.tdstr.employee), 'a Structure TD is not added');
  assert.ok(!leads.includes(f.cast.tddm.employee), 'Design Management is not a service');
  assert.ok(directors.includes(f.cast.tdstr.employee) && directors.includes(f.cast.tddm.employee));
  assert.ok(!leads.includes(f.cast.td.employee), 'the Structural TD of the fixture is unchanged');
  assert.ok(leads.includes(f.cast.atdelec.employee) && leads.includes(f.cast.atd.employee), 'ATDs stay listed');
  assert.ok(leads.includes(f.cast.tl.employee) && leads.includes(f.cast.tl2.employee), 'Team Leads stay listed');
  const entry = o.teamLeads.find((t) => t._id === f.cast.tdelec.employee);
  assert.equal(entry.role, 'technical_director');
  // Only themselves and the standing team they lead, not the people who report up to them.
  assert.deepEqual([...entry.team].sort(), [f.cast.tdelec.employee, f.cast.engineer.employee].sort());
  assert.ok(!entry.team.includes(f.cast.under.employee));
  assert.equal(entry.director?._id, f.cast.md.employee, 'the nearest director above');
  assert.deepEqual(o.teamLeads.find((t) => t._id === f.cast.tdfire.employee).team, [f.cast.tdfire.employee]);
});

test('a Technical Director is also eligible as the single-service Team Lead of the project panel', async () => {
  const p = await fresh('TDACT');
  const r = await activate(p, { service: 'ELE', teamLeads: [people.tdelec, people.tl2] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
});

test('recording a Technical Director as the Team lead: row saved, team led by them, project in their My team', async () => {
  const p = await fresh('TDREC');
  const saved = await call('dmh', `/api/projects/${p._id}/team-leads`, 'PUT', { principalTeamLeads: [rowFor(people.tdelec)] });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const rows = (await reload(p)).principalTeamLeads;
  assert.equal(rows.length, 1);
  assert.equal(String(rows[0].employee), people.tdelec);
  assert.equal(rows[0].role, 'Team lead');
  const team = await f.models.Team.findOne({ allocationProject: p._id, active: true }).lean();
  assert.equal(String(team.lead), people.tdelec, 'the only lead is a TD, so the TD leads the team');
  const mine = (await call('tdelec', '/api/teams/mine')).data.items;
  assert.ok(mine.some((t) => t.projects.some((x) => String(x._id) === String(p._id))), 'shows in the TD\'s My team');
  assert.equal((await call('tdelec', `/api/projects/${p._id}`)).status, 200);
  assert.equal(await welcomes('tdelec', p), 1);
});

test('with a team_lead login on the same service, that person still leads and the TD is a member', async () => {
  const p = await fresh('TDMIX');
  const r = await call('dmh', `/api/projects/${p._id}/team-leads`, 'PUT', { principalTeamLeads: [rowFor(people.tdfire, 'Fire'), rowFor(people.tl2, 'Fire')] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const team = await f.models.Team.findOne({ allocationProject: p._id, active: true }).lean();
  assert.equal(String(team.lead), people.tl2);
  assert.deepEqual(team.members.map((m) => String(m.employee)), [people.tdfire]);
  assert.ok((await call('tdfire', '/api/teams/mine')).data.items.some((t) => t.projects.some((x) => String(x._id) === String(p._id))));
});

// 29 Dec 2026: client - super user: a blank Emp ID must start with DT, not EMP (example DT-24-1333).
const kolkataYY = (date) => String(Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(date)) % 100).padStart(2, '0');
const pad4 = (n) => String(n).padStart(4, '0');
const dtNumbers = async () => (await f.models.Employee.find({ empId: /^DT-\d{2}-\d+$/ }).select('empId').lean()).map((e) => Number(e.empId.split('-')[2]));
const highestDt = async () => Math.max(0, ...(await dtNumbers()));
const newAuto = (key, extra = {}) => f.models.Employee.create({ firstName: `Auto ${key}`, lastName: 'Id', department: 'Structure', ...extra });

test('blank Emp ID gets DT-<this year>-<highest + 1>, never EMP', async () => {
  const expectedMax = await highestDt();
  const e = await newAuto('plain');
  assert.equal(e.empId, `DT-${kolkataYY(new Date())}-${pad4(expectedMax + 1)}`);
  assert.doesNotMatch(e.empId, /^EMP-/);
});

test('the joining year, when given, sets the YY part', async () => {
  const expectedMax = await highestDt();
  const e = await newAuto('joined', { dateOfJoining: new Date('2024-06-10T00:00:00Z') });
  assert.equal(e.empId, `DT-24-${pad4(expectedMax + 1)}`);
});

test('an entered Emp ID is kept (upper-cased) and not replaced', async () => {
  const e = await newAuto('typed', { empId: 'dt-26-7777' });
  assert.equal(e.empId, 'DT-26-7777');
});

test('DT-CON and DT_08 style ids do not move the running number', async () => {
  await newAuto('con1', { empId: 'DT-CON-16' });
  await newAuto('con2', { empId: 'DT_08-121' });
  await newAuto('con3', { empId: 'DT-CON-99999' });
  const expectedMax = await highestDt();
  const e = await newAuto('after-con');
  assert.equal(e.empId, `DT-${kolkataYY(new Date())}-${pad4(expectedMax + 1)}`);
});

test('five parallel creates get five different, consecutive DT ids', async () => {
  const start = await highestDt();
  const made = await Promise.all([1, 2, 3, 4, 5].map((i) => newAuto(`par${i}`)));
  const ids = made.map((e) => e.empId);
  assert.equal(new Set(ids).size, 5, ids.join(', '));
  assert.ok(ids.every((id) => /^DT-\d{2}-\d{4}$/.test(id)), ids.join(', '));
  assert.deepEqual(ids.map((id) => Number(id.split('-')[2])).sort((a, b) => a - b), [1, 2, 3, 4, 5].map((i) => start + i));
});
