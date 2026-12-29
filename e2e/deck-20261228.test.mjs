import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';

// 28 Dec 2026: client PDF p4 - "Give the checkbox option for all services, because they will
// allot multiple people for a project." The project page can name several Team Leads for one service.
let f; const cookies = {}; const people = {};
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const call = async (who, path, method = 'GET', body) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', ...(who && { Cookie: cookies[who] }) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const activate = (project, body) => call('admin', `/api/projects/${project._id}/activate`, 'POST', body);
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
  await setupFinanceTeam();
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

// 29 Dec 2026: client deck p8, p10 - Sachin (Travel, Bills & Reimbursements) and Shantha (Purchase Order
// Management) lose the Admin menu; only their finance page, Update Work Progress, Leave & Travel and
// Employee support stay (Announcements was not marked). Their logins move to the Finance Team role.
const FINANCE_ONLY = {
  sachin: ['finance-bills', 'admin-work-update', 'leave-travel', 'employee-support', 'announcements'],
  shantha: ['finance-po', 'admin-work-update', 'leave-travel', 'employee-support', 'announcements'],
};
const ADMIN_NAV = ['dashboard', 'dashboard', 'billing', 'certificates', 'teams', 'branches', 'transmittal', 'admin-work-update', 'leave-travel', 'employee-support', 'my-meetings'];
const HR_NAV = ['dashboard', 'dashboard', 'certificates', 'teams', 'hr', 'branches', 'transmittal-log', 'admin-work-update', 'leave-travel', 'meetings', 'employee-support'];
const views = async (who) => (await call(who, '/api/meta/bootstrap')).data.nav.map((n) => n.view);
const login = async (key) => {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
  assert.equal(r.status, 200, `login ${key}`);
  return r.headers.get('set-cookie').split(';')[0];
};

async function setupFinanceTeam() {
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  for (const [key, email, first] of [['sachin', 'billspayable@designtreeconsultants.com', 'Sachin'], ['shantha', 'shantha@designtreeconsultants.com', 'Shantha']]) {
    const e = await Employee.create({ empId: `D28-${key}`, firstName: first, lastName: 'Finance', designation: 'Finance Executive', department: 'Admin', branch: 'Test HQ' });
    const u = await User.create({ name: `${first} Finance`, email, role: 'finance_member', employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  const hrEmployee = await Employee.create({ empId: 'D28-hr', firstName: 'Hr', lastName: 'Person', designation: 'HR', department: 'HR', branch: 'Test HQ' });
  const hr = await User.create({ name: 'Hr Person', email: 'hr28@datum-test.example', role: 'hr', employee: hrEmployee._id, passwordHash: hash });
  f.cast.hr28 = { email: hr.email, employee: String(hrEmployee._id), user: String(hr._id) };
  await f.models.Project.create({ name: 'Internal / Non-billable', code: 'D28-INTERNAL', branch: 'Test HQ', status: 'Active' });
  for (const key of ['admin', 'sachin', 'shantha', 'hr28']) cookies[key] = await login(key);
}

test('finance team menus: exactly the finance page, Update Work Progress, Leave & Travel, Employee support and Announcements', async () => {
  for (const who of ['sachin', 'shantha']) {
    const boot = (await call(who, '/api/meta/bootstrap')).data;
    assert.deepEqual(boot.nav.map((n) => n.view), FINANCE_ONLY[who], who);
    assert.equal(boot.role.key, 'finance_member');
    assert.equal(boot.home, FINANCE_ONLY[who][0], 'lands on the finance dashboard they run');
    assert.deepEqual(boot.nav.map((n) => n.label), [who === 'sachin' ? 'Travel, Bills & Reimbursements' : 'Purchase Order Management', 'Update Work Progress', 'Leave & Travel', 'Employee support', 'Announcements']);
    for (const gone of ['Dashboard', 'Projects', 'Billing', 'Completion Certificates', 'Teams', 'Branches', 'Transmittal', 'Project Area Variance', 'Meetings']) assert.ok(!boot.nav.some((n) => n.label === gone), `${who} has no ${gone}`);
    assert.equal(boot.capabilities.stageTimeline, false);
  }
  // The other Admin logins are untouched.
  const roles = await import(new URL('../api/src/config/roles.js', import.meta.url).href);
  assert.deepEqual(roles.NAV_BY_ROLE.admin_billing.map((i) => i.view), ADMIN_NAV);
  assert.deepEqual(roles.NAV_BY_ROLE.hr.map((i) => i.view), HR_NAV);
  assert.deepEqual(roles.NAV_BY_ROLE.finance_member.map((i) => i.view), ['admin-work-update', 'leave-travel', 'employee-support']);
  assert.equal(roles.homeView('finance_member'), 'admin-work-update');
  assert.ok(roles.NAV_BY_ROLE.finance_member.some((i) => i.view === roles.homeView('finance_member')), 'the role home is in its menu');
  const admin = await views('admin');
  assert.deepEqual(admin.filter((v) => !['area-sft', 'travel-booking'].includes(v)), [...ADMIN_NAV, 'announcements']);
  assert.ok(!admin.includes('finance-po') && !admin.includes('finance-bills'));
  assert.equal((await call('admin', '/api/meta/bootstrap')).data.home, 'dashboard');
});

test('a finance team login can save a work update, apply for leave and open employee support', async () => {
  for (const who of ['sachin', 'shantha']) {
    const saved = await call(who, '/api/work-entries', 'POST', { hours: 4, notes: `Work update by ${who}` });
    assert.equal(saved.status, 201, JSON.stringify(saved.data));
    assert.equal(String(saved.data.entry.employee), f.cast[who].employee);
    const list = await call(who, '/api/work-entries?mine=true');
    assert.equal(list.status, 200);
    assert.ok(list.data.items.some((e) => e.notes === `Work update by ${who}`), 'shows under My submissions');

    const leave = await call(who, '/api/leave-travel/leave', 'POST', { leaveType: 'Casual', from: '2027-01-12', to: '2027-01-13', reason: 'Family' });
    assert.equal(leave.status, 201, JSON.stringify(leave.data));
    assert.deepEqual(leave.data.item.flowStages, ['hr'], 'HR approves, as for Admin; no Team Lead step');
    assert.equal(leave.data.item.status, 'Pending HR');
    assert.ok((await call(who, '/api/leave-travel/leave/mine')).data.items.some((l) => l.leaveType === 'Casual'));
    for (const path of ['/api/leave-travel/travel/mine', '/api/leave-travel/allowances/mine', '/api/leave-travel/holidays', '/api/projects?status=Active', `/api/employees/${f.cast[who].employee}`]) assert.equal((await call(who, path)).status, 200, path);

    const ticket = await call(who, '/api/support', 'POST', { kind: 'query', subject: `Query from ${who}`, details: 'Please check' });
    assert.equal(ticket.status, 201, JSON.stringify(ticket.data));
    assert.ok((await call(who, '/api/support/mine')).data.items.some((t) => t.subject === `Query from ${who}`));
  }
});

test('a finance team login reaches the finance page API and its own permissions only', async () => {
  const bills = await call('sachin', '/api/finance-team/meta');
  assert.equal(bills.status, 200, JSON.stringify(bills.data));
  assert.ok(bills.data.access.bills && !bills.data.access.po && !bills.data.access.manage);
  assert.equal((await call('sachin', '/api/finance-team/trips')).status, 200);
  assert.equal((await call('sachin', '/api/finance-team/po')).status, 403);
  const po = await call('shantha', '/api/finance-team/meta');
  assert.equal(po.status, 200, JSON.stringify(po.data));
  assert.ok(po.data.access.po && !po.data.access.bills);
  assert.equal((await call('shantha', '/api/finance-team/po')).status, 200);
  assert.equal((await call('shantha', '/api/finance-team/trips')).status, 403);
  // The Admin login holds no finance permission of its own.
  assert.equal((await call('admin', '/api/finance-team/meta')).status, 403);
});

test('Admin APIs answer 403 to a finance team login, and still work for Admin', async () => {
  const gets = ['/api/billing/claims', '/api/billing/quoted-fees', '/api/projects/stats', '/api/projects/next-code', '/api/projects/next-job-number', '/api/certificates', '/api/certificates/templates/all', '/api/certificates/requests/all',
    '/api/transmittals', '/api/transmittals/export', '/api/transmittal-register', '/api/teams/company-directory', '/api/teams/lead-teams', '/api/attendance', '/api/users', '/api/employees/spoc-options', '/api/employees/allocation-options',
    '/api/leave-travel/travel/log', '/api/meta/geocode?q=Bangalore'];
  for (const who of ['sachin', 'shantha']) {
    for (const path of gets) assert.equal((await call(who, path)).status, 403, `${who} GET ${path}`);
    for (const [path, body] of [['/api/projects', { name: 'x' }], ['/api/branches', { name: 'x' }], ['/api/transmittals', {}], ['/api/leave-travel/holidays', { name: 'x', date: '2027-01-26' }], ['/api/users', {}], ['/api/certificates', {}], ['/api/transmittal-register', {}], ['/api/billing/claims', {}]]) {
      assert.equal((await call(who, path, 'POST', body)).status, 403, `${who} POST ${path}`);
    }
  }
  for (const path of ['/api/billing/claims', '/api/certificates', '/api/transmittals', '/api/users', '/api/teams/company-directory', '/api/attendance']) assert.equal((await call('admin', path)).status, 200, `admin GET ${path}`);
});

test('a finance team login signs out without man-hours, exactly like Admin', async () => {
  const roles = await import(new URL('../api/src/config/roles.js', import.meta.url).href);
  const attendance = await import(new URL('../api/src/config/attendance.js', import.meta.url).href);
  assert.ok(roles.MAN_HOUR_EXEMPT_ROLES.includes('finance_member') && roles.MAN_HOUR_EXEMPT_ROLES.includes('admin_billing'));
  assert.ok(attendance.isAttendanceExemptRole('finance_member'));
  const session = src('web/src/lib/session.js');
  assert.match(session, /role === 'finance_member'/);
  assert.match(session, /'receptionist',\r?\n\s+'finance_member',/);
  for (const who of ['sachin', 'shantha']) {
    const fresh = await login(who);
    const as = (path, method = 'GET', body) => fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: fresh }, body: body ? JSON.stringify(body) : undefined });
    assert.equal((await (await as('/api/spoc/man-hours/status')).json()).required, false, 'no man-hour entry is required');
    assert.equal((await (await as('/api/meta/bootstrap')).json()).policy.attendance.exempt, true);
    const status = await (await as('/api/attendance/status')).json();
    assert.equal(status.exempt, true);
    assert.equal((await as('/api/attendance/reason', 'PATCH', { earlyLogoutReason: 'x' })).status, 200);
    const out = await as('/api/auth/logout', 'POST', {});
    assert.equal(out.status, 200, await out.text());
  }
});

test('leave and support requests of a finance team login are handled like an Admin login', async () => {
  const { LeaveRequest } = await import(new URL('../api/src/models/LeaveRequest.js', import.meta.url).href);
  const approval = await import(new URL('../api/src/config/approvalFlow.js', import.meta.url).href);
  assert.ok(approval.isTlStageExempt('finance_member') && approval.isTlStageExempt('admin_billing'));
  // Even when seated in a team with a Team Lead, the request goes straight to HR.
  await f.models.Team.updateOne({ name: 'Assigned Structural team' }, { $push: { members: { employee: f.cast.sachin.employee } } });
  const made = await call('sachin', '/api/leave-travel/leave', 'POST', { leaveType: 'Sick', from: '2027-02-01', to: '2027-02-01' });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  assert.deepEqual((await LeaveRequest.findById(made.data.item._id).lean()).flowStages, ['hr']);
  // HR decides it.
  const queue = (await call('hr28', '/api/leave-travel/approvals/queue')).data.leave;
  assert.ok(queue.some((l) => l._id === made.data.item._id), 'HR sees it in the approvals queue');
  const decided = await call('hr28', `/api/leave-travel/leave/${made.data.item._id}/decision`, 'PATCH', { status: 'Approved', remarks: 'Approved' });
  assert.equal(decided.status, 200, JSON.stringify(decided.data));
  assert.equal(decided.data.item.status, 'Approved');
  // Nobody with a finance team login can decide leave.
  assert.equal((await call('sachin', `/api/leave-travel/leave/${made.data.item._id}/decision`, 'PATCH', { status: 'Approved' })).status, 403);
});

// 29 Dec 2026: client PDF p9 - the automatic notice for a logged revision is removed for Yamuna, Shantha,
// Chandra Shekar, Sachin, Jeevan, Raghavendra (Admin) and Mitra, Mithun (ED). It goes to the four founding
// directors, Jayashree's admin@ login, the directors the Design Management Head nominated for the service on
// that project, and the project's own team. The "Auto-notified" column is no longer shown.
test('a revision notifies exactly the four directors, admin@, the nominated director and the project team (mail and bell)', async () => {
  const { User, Employee, Project, Team } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  const make = async (key, email, role, extra = {}) => {
    const e = await Employee.create({ empId: `D28R-${key}`, firstName: key, lastName: 'Revision', designation: role, department: 'Admin', branch: 'Test HQ', ...extra });
    const u = await User.create({ name: `${key} Revision`, email, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email, employee: String(e._id), user: String(u._id) };
    cookies[key] = await login(key);
  };
  const D = '@designtreeconsultants.com';
  // The four directors, under any role; the admin@ login; the logins that must stay silent.
  await make('reddy', `reddy${D}`, 'founding_director');
  await make('prasanna', `prasanna${D}`, 'working_director');
  await make('pruthviraj', `pruthviraj${D}`, 'executive_director');
  await make('manjunath', `manjunath${D}`, 'engineer_drafter');
  await make('jayashree', `admin${D}`, 'admin_billing');
  await make('yamuna', `yamuna${D}`, 'admin_billing');
  await make('mitra', `mitra${D}`, 'executive_director');
  await make('mithun', `mithun${D}`, 'executive_director');
  cookies.tl = await login('tl');
  for (const key of ['md', 'wd', 'ed', 'admin', 'tdstr', 'tl2']) cookies[key] ??= await login(key);

  // tdelec is nominated by the Design Management Head for Structure on this project; tdstr is above the
  // Team Lead in the reporting chain but was not nominated.
  await Employee.updateOne({ _id: f.cast.tl.employee }, { reportingManager: 'tdstr Director' });
  const project = await Project.create({ name: 'Revision notice', code: 'D28-REV', jobNumber: 'KA-D28-REV', services: ['STR'], branch: 'Test HQ', status: 'Active',
    principalTeamLeads: [{ employee: f.cast.tl.employee, service: 'STR', role: 'Team Lead', nominatedBy: 'tdelec Director', approvalStatus: 'Approved' }] });
  await Team.create({ name: 'Revision notice Structural', service: 'STR', branch: 'Test HQ', lead: f.cast.tl.employee, projects: [project._id], members: [{ employee: f.cast.engineer.employee }, { employee: f.cast.qs.employee }] });

  const made = await call('tl', '/api/work/revisions', 'POST', { project: String(project._id), details: 'Beam size changed', service: 'STR', raisedBy: 'Internal', drawing: 'REV-1' });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const told = made.data.item.autoNotified.map((a) => a.email).sort();
  const expected = [`reddy${D}`, `prasanna${D}`, `pruthviraj${D}`, `manjunath${D}`, `admin${D}`, f.cast.tdelec.email, f.cast.tl.email, f.cast.engineer.email, f.cast.qs.email].sort();
  assert.deepEqual(told, expected);
  const label = (email) => made.data.item.autoNotified.find((a) => a.email === email).label;
  assert.equal(label(`admin${D}`), 'Admin');
  assert.equal(label(f.cast.tdelec.email), 'TD');
  assert.equal(label(f.cast.tl.email), 'Team lead');
  assert.ok(!(made.data.item.emailLog ?? []).some((l) => /auto-notified/i.test(l)), 'the mail log carries no auto-notified lines');

  // The bell: the same people (the author, tl, is not told about their own entry), nobody else.
  const bell = async (who) => (await call(who, '/api/notifications')).data.items.filter((n) => n.type === 'revision' && n.project === String(project._id));
  const bellKeys = ['reddy', 'prasanna', 'pruthviraj', 'manjunath', 'jayashree', 'tdelec', 'engineer', 'qs'];
  for (const key of bellKeys) {
    cookies[key] ??= await login(key);
    assert.equal((await bell(key)).length, 1, `${key} gets the bell`);
  }
  const silent = ['yamuna', 'mitra', 'mithun', 'md', 'wd', 'ed', 'admin', 'tdstr', 'tl2', 'tl'];
  for (const key of silent) assert.equal((await bell(key)).length, 0, `${key} gets no bell`);
  const { Notification } = await import(new URL('../api/src/models/Notification.js', import.meta.url).href);
  const rows = await Notification.find({ project: project._id, type: 'revision' }).lean();
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].roles, [], 'no role broadcast, so no push to a whole role either');
});

test('no Auto-notified text anywhere in web/src and the component is gone', () => {
  const walk = (dir) => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(dir + d.name + '/') : [dir + d.name]));
  const files = walk('../web/src/').filter((p) => /.(jsx?|css)$/.test(p));
  assert.ok(files.length > 50);
  for (const p of files) assert.doesNotMatch(readFileSync(new URL(p, import.meta.url), 'utf8'), /auto-?notified|RevisionNotified/i, p);
  assert.throws(() => src('web/src/components/RevisionNotified.jsx'));
});
