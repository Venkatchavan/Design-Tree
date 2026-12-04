import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalFixture } from './local-fixture.mjs';

// 04 Dec 2026: Stage completion approvals on every project.
//  - A project with no saved services still gets stage trackers (name tag, else SMEPF).
//  - TL sets the target dates; every team member on the project can read them.
//  - TL marks the stage completed → SPOC approves → TD of the service gives the final approval.
let f;
const cookies = {};
const call = async (who, path, { method = 'GET', body } = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
let tagged, untagged;

before(async () => {
  f = await startLocalFixture();
  const { Project, Team, SpocAllocation } = f.models;
  tagged = await Project.create({ name: 'Imported Residential Tower STR', code: 'TEST-NOSVC-STR', branch: 'Test HQ', status: 'Active' });
  untagged = await Project.create({ name: 'Imported Mixed Use', code: 'TEST-NOSVC', branch: 'Test HQ', status: 'Active' });
  await Team.create({ name: 'Imported STR team', service: 'STR', branch: 'Test HQ', lead: f.cast.tl.employee, projects: [tagged._id], members: [{ employee: f.cast.engineer.employee }] });
  await SpocAllocation.create({ project: tagged._id, coordinator: f.cast.spoc.employee, status: 'Approved' });
  for (const key of ['tl', 'spoc', 'td', 'engineer', 'dmh']) {
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
    assert.equal(r.status, 200, key);
    cookies[key] = r.headers.get('set-cookie').split(';')[0];
  }
});
after(async () => { await f?.stop(); });

const timeline = (who, project) => call(who, `/api/billing/stage-timeline?project=${project}`);
const stage = (who, body) => call(who, '/api/billing/stages', { method: 'POST', body: { project: String(tagged._id), service: 'Structural', stage: 'CD', ...body } });

test('projects without saved services still show stage trackers', async () => {
  const a = await timeline('tl', tagged._id);
  assert.equal(a.status, 200);
  assert.deepEqual(a.body.summaries.map((s) => s.service), ['STR']);
  assert.equal(a.body.project.servicesDerived, true);
  const b = await timeline('td', untagged._id);
  assert.deepEqual(b.body.summaries.map((s) => s.service).sort(), ['Electrical', 'Fire', 'Mechanical', 'Plumbing', 'Structural']);
});

test('TL sets dates for the team, marks complete, SPOC then TD approve', async () => {
  let row = (await timeline('tl', tagged._id)).body.items.find((r) => r.stage === 'CD');
  assert.equal(row.permissions.plan, true, 'TL plans dates');
  let r = await stage('tl', { service: row.service, planDates: true, startDate: '2026-11-01', plannedCompletion: '2026-11-20', expectedVersion: row.__v });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  const seen = await timeline('engineer', tagged._id);
  assert.equal(seen.status, 200, 'team member reads the timeline');
  assert.equal(seen.body.items.find((x) => x.stage === 'CD').plannedCompletion.slice(0, 10), '2026-11-20');

  r = await stage('tl', { service: row.service, requestCompletion: true, actualCompletion: '2026-11-19', expectedVersion: r.body.item.__v });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await stage('td', { service: row.service, approveCompletion: true, expectedVersion: r.body.item.__v })).status, 409, 'TD waits for SPOC');
  r = await stage('spoc', { service: row.service, confirmCompletion: true, expectedVersion: r.body.item.__v });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  row = (await timeline('td', tagged._id)).body.items.find((x) => x.stage === 'CD');
  assert.equal(row.permissions.approve, true, 'TD of the service gives the final approval');
  r = await stage('td', { service: row.service, approveCompletion: true, expectedVersion: row.__v });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.item.confirmationStatus, 'TD Approved');
  assert.equal(r.body.item.billingReadiness, 'Ready for billing');
  assert.ok(r.body.item.history.some((h) => h.action === 'TD final approval — ready for billing'));
});
