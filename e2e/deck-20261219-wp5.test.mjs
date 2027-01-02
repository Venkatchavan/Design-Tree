import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { startLocalFixture } from './local-fixture.mjs';

// 19 Dec 2026 deck, WP5 (S14-S17): QA/QC engineer Work tracking - approvers, discrepancy on the
// visit form, "Share with team", and the Log work / Revisions / Log conveyance / RFI tabs.
let f;
const cookies = {};
const api = (path) => import(pathToFileURL(resolve(import.meta.dirname, '../api', path)).href);
const call = async (who, path, { method = 'GET', body } = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const login = async (key) => {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
  assert.equal(r.status, 200, `Login ${key}`);
  cookies[key] = r.headers.get('set-cookie').split(';')[0];
};
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const visitBody = (extra = {}) => ({
  project: f.project, activityType: 'Quality Inspection', date: day, siteArea: 'Block A', inspectionCategory: 'Structural',
  hoursSpent: 4, inspectionStatus: 'Completed', observations: 'Cover short on beam B12', ...extra,
});
const src = (p) => readFileSync(resolve(import.meta.dirname, '..', p), 'utf8');

before(async () => {
  f = await startLocalFixture();
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  const extra = [
    ['qatl', 'team_lead', 'qatl@datum-test.example', { firstName: 'Arunagiri', lastName: 'S', designation: 'Principal Team Lead - QA/QC', department: 'QA/QC' }],
    ['bnc', 'assoc_technical_director', 'bnc@designtreeconsultants.com', { firstName: 'B N', lastName: 'Chandrasekar', designation: 'Associate Director', department: 'QA/QC' }],
    ['qaeng', 'qaqc', 'qaeng@datum-test.example', { firstName: 'Ankith', lastName: 'K', designation: 'Engineer - QA/QC', department: 'QA/QC' }],
  ];
  for (const [key, role, email, emp] of extra) {
    const e = await Employee.create({ empId: `TEST-${key}`, branch: 'Test HQ', ...emp });
    const u = await User.create({ name: `${emp.firstName} ${emp.lastName}`, email, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email, employee: String(e._id), user: String(u._id) };
  }
  await login('qatl'); await login('bnc'); await login('qaeng'); await login('tl');
  const made = await call('qatl', '/api/qaqc/allocations', { method: 'POST', body: { project: f.project, engineers: [{ employee: f.cast.qaeng.employee }] } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
});
after(async () => { await f?.stop(); });

test('S14: BNC (allow-listed email) gets the QA/QC TL approvals nav', async () => {
  const boot = await call('bnc', '/api/meta/bootstrap');
  assert.ok(boot.body.nav.some((n) => n.view === 'qaqc-tl'));
});

test('S15: a visit with a discrepancy makes exactly one linked Discrepancy; meta lists STR team leads', async () => {
  const meta = await call('qaeng', '/api/qaqc/meta');
  assert.ok(meta.body.strTeamLeads.some((p) => p._id === f.cast.tl.employee), 'fixture tl is an STR team lead');
  const made = await call('qaeng', '/api/qaqc/my/visits', { method: 'POST', body: visitBody({
    additionalVisit: true, discrepancyFound: true, sharedWith: [f.cast.tl.employee],
    discrepancy: { category: 'Drawing', discipline: 'Structural', severity: 'High', issue: 'Column size differs from drawing' },
  }) });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.ok(made.body.discrepancyId);
  const { Discrepancy } = await api('src/models/Discrepancy.js');
  const rows = await Discrepancy.find({ siteVisit: made.body.item._id }).lean();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].category, 'Drawing');
  assert.equal(rows[0].issue, 'Column size differs from drawing');
  assert.equal(String(made.body.item.additionalVisit), 'true');
  const bad = await call('qaeng', '/api/qaqc/my/visits', { method: 'POST', body: visitBody({ discrepancyFound: true, discrepancy: { category: 'Bogus', issue: 'x' } }) });
  assert.equal(bad.status, 400);
  globalThis.__wp5Visit = made.body.item._id;
});

test('S14: submitting notifies the shared STR TL and both approvers', async () => {
  const id = globalThis.__wp5Visit;
  const sub = await call('qaeng', `/api/qaqc/my/visits/${id}/submit`, { method: 'POST' });
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  const { Notification } = await api('src/models/Notification.js');
  assert.ok(await Notification.findOne({ users: f.cast.tl.user, type: 'qaqc-shared' }), 'STR TL notified');
  for (const who of ['qatl', 'bnc']) assert.ok(await Notification.findOne({ users: f.cast[who].user, type: 'qaqc-approval-pending' }), `${who} notified`);
});

test('S14-S17: source checks', () => {
  const log = src('web/src/components/qaqc/QaqcLogWork.jsx');
  assert.match(log, /Share with team/);
  assert.doesNotMatch(log, /Submit for approval/);
  const page = src('web/src/pages/WorkTrackingPage.jsx');
  assert.doesNotMatch(page, /Log site visit/);
  assert.doesNotMatch(page, /Weekly report/);
  assert.match(page, /label: 'Log conveyance'/);
  assert.match(page, /label: 'RFI'/);
});

// 2 Jan 2027: QA/QC has no Update Work Progress, so the sign-out check counts the hours logged in Work tracking.
test('sign-out check: hours of a site visit dated today count for a QA/QC login', async () => {
  const { SiteVisit } = await api('src/models/SiteVisit.js');
  await SiteVisit.deleteMany({ employee: f.cast.qaeng.employee });
  const status = async () => (await call('qaeng', '/api/spoc/man-hours/status')).body;
  assert.deepEqual(await status(), { required: true, logged: false, hours: 0 });
  assert.equal((await call('qaeng', '/api/qaqc/my/visits', { method: 'POST', body: visitBody({ date: '2026-12-01' }) })).status, 201);
  assert.equal((await status()).logged, false, 'another day does not count');
  assert.equal((await call('qaeng', '/api/qaqc/my/visits', { method: 'POST', body: visitBody({ hoursSpent: 2.5 }) })).status, 201);
  assert.deepEqual(await status(), { required: true, logged: true, hours: 2.5 });
});
