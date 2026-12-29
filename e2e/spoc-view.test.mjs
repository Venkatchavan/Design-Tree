import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 29 Dec 2026: client PDF p6 - "Apart from structures, TD/ATD/PTL/SR TL/TL of other services will also perform as
// SPOC for some projects. Add SPOC on the left navigation bar and provide similar dashboard of design management
// SPOCs, which gets displayed when clicked on projects."
// "Acting as SPOC" is the same app under /spoc: every API request of that view carries X-Act-As: spoc and the
// server answers as the SPOC role for eligible logins only.
let f, uploadDir, AttendanceDay, Notification, navFor, canActAsSpoc;
const cookies = {};
const people = {};
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const call = async (who, path, { method = 'GET', body, act = false } = {}) => {
  const r = await fetch(f.base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(who && { Cookie: cookies[who] }), ...(act && { 'X-Act-As': 'spoc' }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => ({})), raw: r };
};
const as = (who, path, opts = {}) => call(who, path, { ...opts, act: true });
const day = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const views = (nav) => nav.map((n) => n.view);
const projectIds = (data) => (data.items ?? []).map((p) => String(p._id));

before(async () => {
  uploadDir = await mkdtemp(join(tmpdir(), 'spoc-view-'));
  process.env.TEST_UPLOAD_DIR = uploadDir;
  const { startLocalFixture } = await import('./local-fixture.mjs');
  f = await startLocalFixture();
  ({ AttendanceDay } = await import('../api/src/models/AttendanceDay.js'));
  ({ Notification } = await import('../api/src/models/Notification.js'));
  ({ navFor } = await import('../api/src/config/roles.js'));
  ({ canActAsSpoc } = await import('../api/src/utils/spocOptions.js'));
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  // [key, role, designation, department, extra employee fields]
  const roster = [
    ['hvacTl', 'team_lead', 'Team Lead', 'HVAC'],
    ['ptlElec', 'team_lead', 'Principal Team Lead - Electrical', 'Electrical'],
    ['srTlPhe', 'team_lead', 'Sr. Team Lead', 'PHE'],
    ['elecTd', 'technical_director', 'Technical Director', 'Electrical'],
    ['pheAtd', 'assoc_technical_director', 'Associate Technical Director', 'PHE'],
    ['fireTd', 'technical_director', 'Technical Director - Fire', ''],
    ['blankTl', 'team_lead', 'Team Lead', ''],
    ['qsTl', 'team_lead', 'Team Lead - QS', 'QS'],
    ['strTl', 'team_lead', 'Team Lead', 'Structure'],
    ['strsTl', 'team_lead', 'Team Lead', 'Structures'],
    ['strCodeTd', 'technical_director', 'Technical Director', 'STR'],
    ['strTd', 'technical_director', 'Technical Director', 'Structure'],
    ['dmTd', 'technical_director', 'Technical Director', 'Design Management'],
    ['exitedTl', 'team_lead', 'Team Lead', 'HVAC', { status: 'Exited' }],
  ];
  for (const [key, role, designation, department, extra = {}] of roster) {
    const e = await Employee.create({ empId: `SV-${key}`, firstName: key, lastName: 'Person', designation, department, branch: 'Test HQ', ...extra });
    const u = await User.create({ name: `${key} Person`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id), role };
  }
  for (const key of [...roster.map((r) => r[0]), 'admin', 'td', 'tl', 'atd', 'spoc', 'engineer', 'dmh']) {
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
    assert.equal(r.status, 200, key);
    cookies[key] = r.headers.get('set-cookie').split(';')[0];
    people[key] = f.cast[key].employee;
  }
});
after(async () => {
  await f?.stop();
  if (uploadDir) await rm(uploadDir, { recursive: true, force: true });
});

const YES = ['hvacTl', 'ptlElec', 'srTlPhe', 'elecTd', 'pheAtd', 'fireTd'];
const NO = ['blankTl', 'qsTl', 'strTl', 'strsTl', 'strCodeTd', 'strTd', 'dmTd', 'exitedTl', 'tl', 'td', 'atd', 'engineer', 'admin', 'spoc', 'dmh'];

// ---- B. who may act as SPOC ----

test('eligible: TL / PTL / Sr. TL / TD / ATD of services other than Structure and Design Management', async () => {
  for (const key of YES) {
    assert.equal(await canActAsSpoc({ id: f.cast[key].user, role: f.cast[key].role }), true, `${key} can act (function)`);
    const r = await as(key, '/api/meta/bootstrap');
    assert.equal(r.status, 200, `${key} can act (API)`);
  }
});

test('not eligible: Structure variants, Design Management, QS (own menu), unknown service, exited, engineer, admin, coordinator', async () => {
  for (const key of NO) {
    assert.equal(await canActAsSpoc({ id: f.cast[key].user, role: f.cast[key].role }), false, `${key} cannot act (function)`);
    const r = await as(key, '/api/meta/bootstrap');
    assert.equal(r.status, 403, `${key} is refused`);
    assert.equal(r.data.code, 'SPOC_VIEW_NOT_ALLOWED');
  }
});

test('a blank department uses the designation discipline; no discipline means not eligible', async () => {
  assert.equal(await canActAsSpoc({ id: f.cast.fireTd.user }), true);
  assert.equal(await canActAsSpoc({ id: f.cast.blankTl.user }), false);
  const strBlank = await f.models.Employee.create({ empId: 'SV-strblank', firstName: 'Strblank', designation: 'Team Lead - Structure', department: '', branch: 'Test HQ' });
  const login = await f.models.User.create({ name: 'Strblank', email: 'strblank@datum-test.example', role: 'team_lead', employee: strBlank._id, passwordHash: 'x' });
  assert.equal(await canActAsSpoc({ id: String(login._id) }), false, 'Structure by designation');
  await f.models.User.updateOne({ _id: login._id }, { isActive: false });
  await f.models.Employee.updateOne({ _id: strBlank._id }, { designation: 'Team Lead - HVAC' });
  assert.equal(await canActAsSpoc({ id: String(login._id) }), false, 'an inactive login never');
  await f.models.User.updateOne({ _id: login._id }, { isActive: true });
  assert.equal(await canActAsSpoc({ id: String(login._id) }), true, 'HVAC by designation');
});

// ---- C. being assigned ----

test('SPOC picker: the original coordinators plus the eligible logins, sorted by name, each with branch / department / designation', async () => {
  const r = await call('td', '/api/employees/spoc-options');
  assert.equal(r.status, 200);
  const ids = r.data.items.map((i) => i._id);
  for (const key of YES) assert.ok(ids.includes(people[key]), `${key} is offered`);
  for (const key of NO.filter((k) => k !== 'spoc')) assert.ok(!ids.includes(people[key]), `${key} is not offered`);
  assert.ok(ids.includes(people.spoc), 'the coordinator login is still offered');
  const hvac = r.data.items.find((i) => i._id === people.hvacTl);
  assert.equal(hvac.department, 'HVAC');
  assert.equal(hvac.branch, 'Test HQ');
  assert.equal(hvac.designation, 'Team Lead');
  assert.equal(hvac.empId, 'SV-HVACTL');
  const names = r.data.items.map((i) => i.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)), 'sorted by name');
  assert.equal(new Set(ids).size, ids.length, 'nobody twice');
  // "needs HR review" stays about coordinator logins only.
  assert.ok(!r.data.unavailable.some((u) => /Person$/.test(u.name)));
  assert.ok(!JSON.stringify(r.data).includes('@datum-test.example'));
});

test('the helper text on the project page says who appears and the options show the designation', () => {
  const page = src('web/src/pages/ProjectDetailPage.jsx');
  assert.doesNotMatch(page, /Only active SPOC logins linked to eligible employee records appear\. Other employee roles are excluded\./);
  assert.match(page, /Team Lead, PTL, Sr\. TL, ATD and TD logins of the services other than Structure and Design Management/);
  assert.match(page, /\[e\.designation, e\.department, e\.branch\]/);
});

let P1, P2, notifications;
const fresh = (key, extra = {}) => f.models.Project.create({ name: `SPOC view ${key}`, code: `SV-${key}`, jobNumber: `KA-SV-${key}`, services: ['SMEPF'], branch: 'Test HQ', ...extra });
const activate = (project, body) => call('admin', `/api/projects/${project._id}/activate`, { method: 'POST', body });

test('assigning an HVAC TL as SPOC through activate works; ineligible people are still refused', async () => {
  P1 = await fresh('ONE');
  P2 = await fresh('TWO');
  const bad = await fresh('BAD');
  for (const key of ['strTl', 'tl', 'engineer', 'dmTd', 'blankTl']) {
    assert.equal((await activate(bad, { coordinator: people[key] })).status, 400, key);
  }
  assert.equal(await f.models.SpocAllocation.countDocuments({ project: bad._id }), 0);
  assert.notEqual((await f.models.Project.findById(bad._id)).activation?.status, 'Activated');

  const r = await activate(P1, { coordinator: people.hvacTl });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.project.activation.status, 'Activated');
  assert.equal(r.data.allocation.status, 'Approved');
  assert.equal(String(r.data.allocation.coordinator), people.hvacTl);
  assert.equal(String((await f.models.Project.findById(P1._id)).activation.spoc), people.hvacTl);
  // A different eligible login for the other project, so the two do not mix.
  assert.equal((await activate(P2, { coordinator: people.elecTd })).status, 200);
});

// ---- D. menu ----

test('normal view: only the eligible logins get one SPOC item, after Projects; the rest of the menu is unchanged', async () => {
  const tl = (await call('hvacTl', '/api/meta/bootstrap')).data;
  // The rest is the menu the role always had (plus the per-login Project Area item of PTLs and TLs of the services).
  assert.deepEqual(views(tl.nav.filter((n) => n.view !== 'spoc-view')), views(navFor('team_lead', { areaSft: true })));
  assert.deepEqual(views(tl.nav), ['dashboard', 'dashboard', 'spoc-view', 'work-progress', 'area-sft', 'transmittal-log', 'update-work-progress', 'leave-travel', 'employee-support', 'my-team', 'my-meetings', 'escalations', 'announcements']);
  assert.deepEqual(tl.nav[1], { view: 'dashboard', label: 'Projects', path: '/dashboard' });
  assert.deepEqual(tl.nav[2], { view: 'spoc-view', label: 'SPOC', path: '/spoc' });
  assert.equal(tl.role.key, 'team_lead');
  assert.equal(tl.home, 'my-team', 'the home of the login is unchanged');
  assert.equal(tl.capabilities.spocView, true);
  const td = (await call('elecTd', '/api/meta/bootstrap')).data;
  assert.deepEqual(views(td.nav.filter((n) => n.view !== 'spoc-view')), views(navFor('technical_director', { areaSft: true })));
  assert.deepEqual(views(td.nav), ['dashboard', 'dashboard', 'spoc-view', 'certificates', 'teams', 'transmittal-log', 'meetings', 'leave-travel', 'employee-support', 'my-team', 'escalations', 'area-sft', 'announcements']);
  const atd = (await call('pheAtd', '/api/meta/bootstrap')).data;
  assert.equal(views(atd.nav).filter((v) => v === 'spoc-view').length, 1);
  assert.equal(atd.nav[views(atd.nav).indexOf('spoc-view') - 1].label, 'Projects');
  // Nobody else's menu changes.
  for (const key of NO) {
    const r = await call(key, '/api/meta/bootstrap');
    assert.equal(r.status, 200, key);
    assert.ok(!views(r.data.nav).includes('spoc-view'), `${key} has no SPOC item`);
    assert.notEqual(r.data.capabilities.spocView, true);
  }
});

test('the SPOC item goes first when the menu has no Projects item, and only when asked for', () => {
  assert.equal(navFor('engineer_drafter', { spocView: true })[0].view, 'spoc-view');
  assert.ok(!navFor('engineer_drafter').some((n) => n.view === 'spoc-view'));
  assert.ok(!navFor('team_lead').some((n) => n.view === 'spoc-view'));
  const withItem = navFor('team_lead', { spocView: true });
  assert.deepEqual(withItem.filter((n) => n.view !== 'spoc-view'), navFor('team_lead'));
});

test('SPOC view bootstrap: role SPOC, home dashboard, Back to my dashboard then the coordinator items, no per-login extras', async () => {
  const r = await as('hvacTl', '/api/meta/bootstrap');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.role, { key: 'coordinator', label: 'SPOC', actual: 'team_lead' });
  assert.equal(r.data.home, 'dashboard');
  assert.deepEqual(r.data.nav, [
    { view: 'spoc-exit', label: 'Back to my dashboard', path: '/' },
    { view: 'dashboard', label: 'Dashboard', path: '/dashboard' },
    { view: 'dashboard', label: 'Projects', path: '/dashboard' },
    { view: 'transmittal-log', label: 'Transmittal Log', path: '/transmittals' },
    { view: 'my-coordination', label: 'My coordination', path: '/my-coordination' },
    { view: 'meetings', label: 'Meetings', path: '/meetings' },
    { view: 'escalations', label: 'Escalation', path: '/escalations' },
  ]);
  const caps = r.data.capabilities;
  assert.equal(caps.designTeam, false);
  assert.equal(caps.designMgmtHead, false);
  assert.deepEqual(caps.ownServices, []);
  assert.deepEqual(caps.finance, { team: null, dash: null });
  assert.equal(caps.travel, null);
  assert.deepEqual(caps.dtPeerReview, { read: false, allot: false });
  // A TD and an ATD get the same SPOC menu.
  for (const key of ['elecTd', 'pheAtd']) {
    const x = (await as(key, '/api/meta/bootstrap')).data;
    assert.deepEqual(views(x.nav), ['spoc-exit', 'dashboard', 'dashboard', 'transmittal-log', 'my-coordination', 'meetings', 'escalations'], key);
    assert.equal(x.role.key, 'coordinator');
  }
  // Without the header the same login is its own role again.
  assert.equal((await call('hvacTl', '/api/meta/bootstrap')).data.role.key, 'team_lead');
  const me = await as('hvacTl', '/api/auth/me');
  assert.equal(me.data.user.role, 'coordinator');
  assert.equal(me.data.user.actualRole, 'team_lead');
  assert.equal(me.data.user.id, f.cast.hvacTl.user);
  assert.equal((await call('hvacTl', '/api/auth/me')).data.user.role, 'team_lead');
});

// ---- A / F. working as SPOC ----

test('SPOC view: only the projects where the person is the SPOC; the normal view is unchanged', async () => {
  const list = await as('hvacTl', '/api/projects');
  assert.equal(list.status, 200);
  assert.deepEqual(projectIds(list.data), [String(P1._id)]);
  assert.equal((await as('hvacTl', `/api/projects/${P1._id}`)).status, 200);
  assert.equal((await as('hvacTl', `/api/projects/${P2._id}`)).status, 404);
  assert.deepEqual(projectIds((await as('elecTd', '/api/projects')).data), [String(P2._id)]);
  // Normal view: the same login is not on either project.
  assert.equal((await call('hvacTl', `/api/projects/${P1._id}`)).status, 404);
  assert.ok(!projectIds((await call('hvacTl', '/api/projects')).data).includes(String(P1._id)));
  // The SPOC workspace lists exactly the person's allocations.
  const mine = await as('hvacTl', '/api/spoc/allocations/mine');
  assert.deepEqual(mine.data.items.map((a) => String(a.project._id)), [String(P1._id)]);
  assert.equal((await as('hvacTl', '/api/projects/status-summary')).status, 200);
  assert.equal((await as('hvacTl', '/api/projects/stats')).status, 200);
});

test('SPOC view: reads the project directory of their project, not of another', async () => {
  assert.equal((await as('hvacTl', `/api/projects/${P1._id}/directory`)).status, 200);
  assert.equal((await as('hvacTl', `/api/projects/${P2._id}/directory`)).status, 404);
  assert.equal((await call('hvacTl', `/api/projects/${P1._id}/directory`)).status, 404, 'normal view as before');
});

test('SPOC view: logs an architect revision on their project only', async () => {
  const body = (project) => ({ project: String(project._id), details: 'Architect changed the plant room layout', service: 'HVAC' });
  const r = await as('hvacTl', '/api/work/revisions', { method: 'POST', body: body(P1) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.item.raisedBy, 'Architect');
  const other = await as('hvacTl', '/api/work/revisions', { method: 'POST', body: body(P2) });
  assert.equal(other.status, 403);
  // Normal view: not the SPOC path, so nothing is recorded as an Architect revision on their behalf.
  const plain = await call('hvacTl', '/api/work/revisions', { method: 'POST', body: body(P1) });
  assert.notEqual(plain.data.item?.raisedBy, 'Architect');
});

test('SPOC view: saves SPOC daily work for their project; another project and the normal view are refused', async () => {
  const row = (project, key) => ({ project: String(project._id), service: 'HVAC', areas: [{ key: 'Documents', update: 'Issued the drawing list', hours: 2 }], clientKey: key });
  const ok = await as('hvacTl', '/api/spoc/entries/day', { method: 'POST', body: { date: day(), rows: [row(P1, 'sv-1')] } });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.complete, true);
  const { SpocEntry } = await import('../api/src/models/SpocEntry.js');
  const saved = await SpocEntry.findOne({ clientKey: 'sv-1' }).lean();
  assert.equal(String(saved.employee), people.hvacTl);
  assert.equal(String(saved.project), String(P1._id));
  const bad = await as('hvacTl', '/api/spoc/entries/day', { method: 'POST', body: { date: day(), rows: [row(P2, 'sv-2')] } });
  assert.equal(bad.status, 403, JSON.stringify(bad.data));
  const plain = await call('hvacTl', '/api/spoc/entries/day', { method: 'POST', body: { date: day(), rows: [row(P1, 'sv-3')] } });
  assert.equal(plain.status, 403, 'only SPOC work owners, as before');
});

test('SPOC view: raises an escalation for their project; not for another one; the normal view cannot', async () => {
  const body = (project) => ({ scope: 'Project', project: String(project._id), category: 'Technical Issues', priority: 'High', subject: 'Plant room clash', description: 'The architect plan clashes with the duct route.', requiredBy: day(7), level: 1, assignedTo: f.cast.tl.user });
  const projects = await as('hvacTl', '/api/escalations/projects');
  assert.deepEqual(projects.data.items.map((p) => String(p._id)), [String(P1._id)]);
  const r = await as('hvacTl', '/api/escalations', { method: 'POST', body: body(P1) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(String(r.data.item.raisedBy), f.cast.hvacTl.user);
  assert.equal((await as('hvacTl', '/api/escalations', { method: 'POST', body: body(P2) })).status, 404);
  assert.equal((await call('hvacTl', '/api/escalations', { method: 'POST', body: body(P1) })).status, 403, 'only SPOCs raise escalations');
  const listed = await as('hvacTl', '/api/escalations');
  assert.equal(listed.data.items.length, 1);
  assert.equal((await as('hvacTl', '/api/escalations/meta')).data.canRaise, true);
  assert.equal((await call('hvacTl', '/api/escalations/meta')).data.canRaise, false);
});

test('SPOC view: stage timeline rights are the SPOC rights on their project only', async () => {
  const mine = await as('hvacTl', `/api/billing/stage-timeline?project=${P1._id}`);
  assert.equal(mine.status, 200, JSON.stringify(mine.data));
  assert.ok(mine.data.items.length > 0 && mine.data.items.every((row) => row.permissions.approve === false));
  assert.equal((await as('hvacTl', `/api/billing/stage-timeline?project=${P2._id}`)).status, 403);
  assert.equal((await call('hvacTl', `/api/billing/stage-timeline?project=${P1._id}`)).status, 403, 'normal view as before');
});

test('SPOC view pages that other SPOCs have open without a crash even with no project of their own', async () => {
  // elecTd has P2; pheAtd has none: every page the SPOC menu opens answers with its empty state.
  for (const path of ['/api/projects', '/api/projects/stats', '/api/projects/status-summary', '/api/spoc/allocations/mine', '/api/escalations', '/api/escalations/projects', '/api/transmittal-register', '/api/meetings', '/api/spoc/entries']) {
    const r = await as('pheAtd', path);
    assert.ok(r.status < 500 && r.status !== 403, `${path} -> ${r.status}`);
  }
  assert.deepEqual(projectIds((await as('pheAtd', '/api/projects')).data), []);
});

// ---- ineligible logins, the header and ?as=spoc ----

test('the header from an ineligible login is refused on every route; without it nothing changes', async () => {
  for (const key of ['strTl', 'td', 'engineer', 'admin', 'spoc']) {
    for (const path of ['/api/projects', '/api/auth/me', '/api/escalations/meta']) {
      const r = await as(key, path);
      assert.equal(r.status, 403, `${key} ${path}`);
    }
    assert.equal((await call(key, '/api/projects')).status, 200, `${key} normal view`);
  }
  // A wrong value is not the SPOC view.
  const odd = await fetch(f.base + '/api/meta/bootstrap', { headers: { Cookie: cookies.hvacTl, 'X-Act-As': 'admin' } });
  assert.equal((await odd.json()).role.key, 'team_lead');
  // The real coordinator login is not an "eligible TL": no header ever for it.
  assert.equal((await call('spoc', '/api/meta/bootstrap')).data.role.key, 'coordinator');
});

test('?as=spoc works on GET only; the person\'s own alerts, attendance and man-hour gate follow the real role', async () => {
  assert.equal((await call('hvacTl', `/api/projects/${P1._id}?as=spoc`)).status, 200);
  assert.equal((await call('strTl', '/api/projects?as=spoc')).status, 403);
  assert.equal((await call('hvacTl', '/api/spoc/entries/day?as=spoc', { method: 'POST', body: { date: day(), rows: [] } })).status, 403, 'not honoured on a write');
  // Alerts: the person's own role and user, not the SPOC role.
  await Notification.create({ title: 'For team leads', roles: ['team_lead'], type: 'test' });
  await Notification.create({ title: 'For coordinators', roles: ['coordinator'], type: 'test' });
  const titles = (await as('hvacTl', '/api/notifications')).data.items.map((n) => n.title);
  assert.ok(titles.includes('For team leads'));
  assert.ok(!titles.includes('For coordinators'));
  const plain = (await call('hvacTl', '/api/notifications')).data.items.map((n) => n.title);
  assert.deepEqual(titles, plain);
  // A TD has no man-hour sign-out gate; that stays true inside the SPOC view.
  assert.equal((await as('elecTd', '/api/attendance/status')).data.exempt, true);
  assert.equal((await as('elecTd', '/api/spoc/man-hours/status')).data.required, false);
  assert.equal((await as('hvacTl', '/api/spoc/man-hours/status')).data.required, true);
});

test('the "You are the SPOC for ..." alert reaches the person with the my-coordination link', async () => {
  notifications = (await call('hvacTl', '/api/notifications')).data.items;
  const welcome = notifications.find((n) => n.project === String(P1._id) && /has been allocated to you/.test(n.title));
  assert.ok(welcome, 'told once');
  assert.deepEqual(welcome.link, { view: 'my-coordination', id: String(P1._id) });
  assert.equal(notifications.filter((n) => n.project === String(P1._id) && /allocated to you/.test(n.title)).length, 1);
  const bell = src('web/src/components/NotifBell.jsx');
  assert.match(bell, /link\.view === 'my-coordination'\) return `\$\{SPOC_PREFIX\}\/my-coordination`/);
  assert.match(bell, /window\.location\.assign\(path\)/);
  assert.match(bell, /item\.view === 'spoc-view'/);
});

// ---- direct file links ----

test('direct GET links: a SPOC-only project file opens with ?as=spoc, another project\'s file does not', async () => {
  await mkdir(join(uploadDir, 'drawings'), { recursive: true });
  await writeFile(join(uploadDir, 'drawings', 'sv-mine.txt'), 'mine');
  await writeFile(join(uploadDir, 'drawings', 'sv-other.txt'), 'other');
  await f.models.Drawing.create({ project: P1._id, drawingNo: 'SV-1', title: 'Mine', proof: 'drawings/sv-mine.txt' });
  await f.models.Drawing.create({ project: P2._id, drawingNo: 'SV-2', title: 'Other', proof: 'drawings/sv-other.txt' });
  assert.equal((await call('hvacTl', '/api/documents/files/drawings/sv-mine.txt')).status, 404, 'normal view as before');
  const open = await fetch(f.base + '/api/documents/files/drawings/sv-mine.txt?as=spoc', { headers: { Cookie: cookies.hvacTl } });
  assert.equal(open.status, 200);
  assert.equal(await open.text(), 'mine');
  assert.equal((await call('hvacTl', '/api/documents/files/drawings/sv-other.txt?as=spoc')).status, 404);
  assert.equal((await call('strTl', '/api/documents/files/drawings/sv-mine.txt?as=spoc')).status, 403);
});

test('the browser adds the header in one place and the link builders add ?as=spoc', () => {
  const helper = src('web/src/lib/actAs.js');
  assert.match(helper, /export const ACTING_SPOC/);
  assert.match(helper, /pathname === SPOC_PREFIX \|\| window\.location\.pathname\.startsWith\(`\$\{SPOC_PREFIX\}\/`\)/);
  assert.match(helper, /headers\.set\(ACT_AS_HEADER, ACT_AS_VALUE\)/);
  assert.match(helper, /window\.fetch = wrapped/);
  assert.match(helper, /pathname\.startsWith\('\/api\/'\)/);
  assert.match(helper, /if \(!ACTING_SPOC \|\| typeof window === 'undefined' \|\| window\.fetch\.__actAs\) return/);
  assert.match(src('web/src/main.jsx'), /installActAs\(\)/);
  const app = src('web/src/App.jsx');
  assert.match(app, /<BrowserRouter basename=\{ACTING_SPOC \? SPOC_PREFIX : undefined\}>/);
  assert.match(app, /FULL_LOAD_VIEWS = \['spoc-view', 'spoc-exit'\]/);
  assert.match(app, /window\.location\.replace\('\/'\)/);
  const side = src('web/src/components/Sidebar.jsx');
  assert.match(side, /window\.location\.assign\(item\.path === '\/spoc' \? '\/spoc\/' : item\.path\)/);
  assert.match(side, /case 'spoc-view':/);
  for (const [file, pattern] of [
    ['web/src/lib/docsApi.js', /actUrl\(`\$\{API_BASE\}\/api\/documents\/files/],
    ['web/src/lib/qaqcApi.js', /actUrl\(`\$\{API_BASE\}\/api\/qaqc\/files/],
    ['web/src/lib/phase4bApi.js', /actUrl\(`\$\{API_BASE\}\/api\/meetings\/\$\{id\}\/mom\/download/],
    ['web/src/components/MeetingsCommon.jsx', /actUrl\(`\$\{API_BASE\}\/api\/meetings\/\$\{meeting\._id\}\/file/],
    ['web/src/components/meetings/SpocMeetings.jsx', /actUrl\(`\$\{API_BASE\}\/api\/meetings\/\$\{idOf\(meeting\)\}\/file/],
    ['web/src/components/EntryDocuments.jsx', /actUrl\(`\$\{API_BASE\}\$\{path\}/],
  ]) assert.match(src(file), pattern, file);
  // Every other direct fetch of an /api/ URL goes through window.fetch, so nothing else needs the header.
  assert.doesNotMatch(src('web/src/lib/realtime.js'), /X-Act-As/);
});

test('production: nginx serves /spoc/* as the single-page app, and the service worker does not exclude it', () => {
  const nginx = src('gateway/locations.conf');
  assert.match(nginx, /location \/ \{\s*root \/usr\/share\/nginx\/html;\s*try_files \$uri \$uri\/ \/index\.html;\s*\}/);
  assert.doesNotMatch(nginx, /location[^\n]*\/spoc/);
  assert.match(nginx, /location \/api\/ \{/);
  const sw = src('web/src/sw.js');
  assert.ok(sw.includes('denylist: [/^\\/api/, /^\\/socket\\.io/, /^\\/workbench\\//]'));
  assert.ok(![/^\/api/, /^\/socket\.io/, /^\/workbench\//].some((re) => re.test('/spoc/dashboard')));
  const vite = src('web/vite.config.js');
  assert.match(vite, /scope: '\/'/);
  assert.match(vite, /start_url: '\/'/);
});

// ---- G. the Design Management team and the coordinator-only lists ----

test('the Design Management team lists only the original coordinators', async () => {
  const r = await call('dmh', '/api/design-team');
  assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 300));
  const spocIds = (r.data.spocs ?? []).map((s) => String(s.employee?._id ?? s.employee));
  for (const key of YES) assert.ok(!spocIds.includes(people[key]), `${key} is not in the Design Management team`);
  assert.ok(spocIds.includes(people.spoc), 'the coordinator login is');
  const options = await call('dmh', '/api/design-team/assign-options');
  assert.equal(options.status, 200);
  // SMEPF reassignment lists the SPOCs returned with the dashboard (above); assign-options lists the TLs of the services.
  assert.equal(options.status, 200);
});

// ---- sign-out ----

test('sign-out in the SPOC view follows the real role: a TL needs the early sign-out reason, a TD does not', async () => {
  const { istDayKey } = await import('../api/src/config/attendance.js');
  const logout = async (key) => {
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    await AttendanceDay.updateOne({ employee: f.cast[key].employee, date: istDayKey(new Date()) }, { $set: { loginAt: new Date(Date.now() - 30 * 60000), workingDay: true, lateReason: 'Test reason for the late sign-in' } }, { upsert: true });
    const out = await fetch(f.base + '/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-Act-As': 'spoc' }, body: '{}' });
    return { status: out.status, data: await out.json(), cookie };
  };
  const tl = await logout('ptlElec');
  assert.equal(tl.status, 400, JSON.stringify(tl.data));
  assert.equal(tl.data.code, 'EARLY_LOGOUT_REASON_REQUIRED');
  const td = await logout('pheAtd');
  assert.equal(td.status, 200, JSON.stringify(td.data));
  // The TL still signs out once the reason is given, header or not.
  const again = await fetch(f.base + '/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: tl.cookie, 'X-Act-As': 'spoc' }, body: JSON.stringify({ earlyLogoutReason: 'Doctor appointment this afternoon' }) });
  assert.equal(again.status, 200);
  const client = src('web/src/components/SignOutButton.jsx');
  assert.match(client, /const gateRole = realRole \?\? roleKey/);
  assert.match(src('web/src/lib/session.js'), /if \(ACTING_SPOC\) window\.location\.assign\('\/'\)/);
});
