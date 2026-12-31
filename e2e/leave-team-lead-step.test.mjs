import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalFixture } from './local-fixture.mjs';

// 02 Dec 2026: standing service teams are often led by a director or by someone
// without a team-lead login. The Team Lead step is added only when a team-lead
// login can actually approve it; otherwise leave / travel goes straight to HR.
// 30 Dec 2026: a leave request with a Team Lead step has no HR step any more.
let f; const cookies = {};
async function call(role, path, method = 'GET', body) {
  const r = await fetch(f.base + path, { method, headers: { Cookie: cookies[role], ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
}
before(async () => {
  f = await startLocalFixture();
  for (const role of ['engineer', 'outsider', 'qs', 'peer']) {
    const u = f.cast[role];
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password: f.password }) });
    assert.equal(r.status, 200); cookies[role] = r.headers.get('set-cookie').split(';')[0];
  }
});
after(async () => f?.stop());

const L = '/api/leave-travel';
const leave = { leaveType: 'Casual Leave', from: '2026-12-10', to: '2026-12-11', reason: 'Personal work' };

test('a team with a team-lead login keeps the Team Lead step', async () => {
  const r = await call('engineer', `${L}/leave`, 'POST', leave);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.deepEqual(r.data.item.flowStages, ['tl']);
});

test('a team whose lead has no team-lead login goes straight to HR', async () => {
  // The peer reviewer's team is led by the Peer Review head (not a team_lead
  // login) and holds no team-lead login: nobody could clear a TL step.
  const r = await call('peer', `${L}/leave`, 'POST', leave);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.deepEqual(r.data.item.flowStages, ['hr']);
});

test('a lead of their own team who also sits in a director-led team is judged on every team', async () => {
  // The outsider leads (and is listed in) the Unrelated team. Put them in a
  // TD-led standing team with the TL: that team gives them a TL step whichever
  // team the database returns first.
  await f.models.Team.create({ name: 'HVAC – TD standing team', service: 'Mechanical', branch: 'Test HQ', lead: f.cast.td.employee, members: [{ employee: f.cast.outsider.employee }, { employee: f.cast.tl.employee }] });
  const r = await call('outsider', `${L}/leave`, 'POST', leave);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.deepEqual(r.data.item.flowStages, ['tl']);
});

test('a director-led team that also holds a team-lead login keeps the Team Lead step', async () => {
  // The qs login is already in the TL's Assigned Structural team; put it in a
  // TD-led standing team together with the TL: the TL can approve, so the step stays.
  await f.models.Team.create({ name: 'QS – TD standing team', service: 'QS', branch: 'Test HQ', lead: f.cast.td.employee, members: [{ employee: f.cast.qs.employee }, { employee: f.cast.tl.employee }] });
  const r = await call('qs', `${L}/leave`, 'POST', leave);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.deepEqual(r.data.item.flowStages, ['tl']);
});
