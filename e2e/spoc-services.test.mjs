// 02 Dec 2026: SPOC dashboard — Add services / Revise service along with date.
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalFixture } from './local-fixture.mjs';

let f, alloc;
const cookies = {};
async function call(role, path, method = 'GET', body) {
  const res = await fetch(f.base + '/api/spoc' + path, {
    method, headers: { Cookie: cookies[role], 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, data: await res.json() };
}
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

before(async () => {
  f = await startLocalFixture();
  assert(f.isolated && f.base.startsWith('http://127.0.0.1:'));
  for (const key of ['spoc', 'dmh', 'engineer', 'tl']) {
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
    assert.equal(r.status, 200, 'Login ' + key);
    cookies[key] = r.headers.get('set-cookie').split(';')[0];
  }
  const mine = await call('spoc', '/allocations/mine');
  assert.equal(mine.status, 200);
  alloc = mine.data.items[0];
  assert.deepEqual(alloc.services, ['SMEPF']);
});
after(async () => { await f?.stop(); });

test('SPOC adds services with target dates to an allocated project', async () => {
  const r = await call('spoc', `/allocations/${alloc._id}/services`, 'POST', {
    services: [{ service: 'BIM', date: '2027-01-15' }, { service: 'GBS', date: '2027-02-01' }],
    reason: 'Client added BIM and GBS',
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.item.services, ['SMEPF', 'BIM', 'GBS']);
  assert.equal(day(r.data.item.serviceDates.find((d) => d.service === 'BIM').date), '2027-01-15');
  assert.equal(r.data.item.serviceRevisions.length, 2);
  assert.equal(r.data.item.serviceRevisions[0].action, 'Added');
  assert.equal(r.data.item.project.name !== undefined, true, 'project is populated');
});

test('adding a service already covered is refused (including bundle overlap)', async () => {
  const dup = await call('spoc', `/allocations/${alloc._id}/services`, 'POST', { services: [{ service: 'BIM', date: '2027-01-20' }] });
  assert.equal(dup.status, 409);
  const same = await call('spoc', `/allocations/${alloc._id}/services`, 'POST', { services: [{ service: 'smepf', date: '2027-01-20' }] });
  assert.equal(same.status, 409);
  const noDate = await call('spoc', `/allocations/${alloc._id}/services`, 'POST', { services: [{ service: 'Peer Review' }] });
  assert.equal(noDate.status, 400);
});

test('SPOC revises a service along with its date, and the change is logged', async () => {
  const r = await call('spoc', `/allocations/${alloc._id}/services`, 'PATCH', { service: 'BIM', newService: 'Peer Review', date: '2027-03-10', reason: 'Scope changed by client' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.item.services, ['SMEPF', 'Peer Review', 'GBS']);
  assert.equal(day(r.data.item.serviceDates.find((d) => d.service === 'Peer Review').date), '2027-03-10');
  assert.equal(r.data.item.serviceDates.some((d) => d.service === 'BIM'), false);
  const last = r.data.item.serviceRevisions.at(-1);
  assert.equal(last.action, 'Revised');
  assert.equal(last.fromService, 'BIM');
  assert.equal(day(last.fromDate), '2027-01-15');
  assert.equal(day(last.toDate), '2027-03-10');

  // Date-only revision on a legacy service that had no date.
  const dateOnly = await call('spoc', `/allocations/${alloc._id}/services`, 'PATCH', { service: 'SMEPF', date: '2027-04-30', reason: 'Architect delay' });
  assert.equal(dateOnly.status, 200, JSON.stringify(dateOnly.data));
  assert.equal(day(dateOnly.data.item.serviceDates.find((d) => d.service === 'SMEPF').date), '2027-04-30');
});

test('revise rejects no-op, missing reason, unknown service and collisions', async () => {
  const base = `/allocations/${alloc._id}/services`;
  assert.equal((await call('spoc', base, 'PATCH', { service: 'GBS', date: '2027-02-01', reason: 'x' })).status, 400);
  assert.equal((await call('spoc', base, 'PATCH', { service: 'GBS', date: '2027-02-05' })).status, 400);
  assert.equal((await call('spoc', base, 'PATCH', { service: 'HVAC', date: '2027-02-05', reason: 'x' })).status, 404);
  assert.equal((await call('spoc', base, 'PATCH', { service: 'GBS', newService: 'Peer Review', date: '2027-02-05', reason: 'x' })).status, 409);
});

test('only the allotted SPOC or Design Management can change services', async () => {
  const body = { services: [{ service: 'FIRE', date: '2027-05-01' }] };
  assert.equal((await call('engineer', `/allocations/${alloc._id}/services`, 'POST', body)).status, 403);
  assert.equal((await call('tl', `/allocations/${alloc._id}/services`, 'POST', body)).status, 403);
  const other = await f.models.SpocAllocation.create({ project: alloc.project._id, coordinator: f.cast.dmh.employee, status: 'Approved', services: ['STR'] });
  assert.equal((await call('spoc', `/allocations/${other._id}/services`, 'POST', body)).status, 403);
  const dmh = await call('dmh', `/allocations/${alloc._id}/services`, 'POST', body);
  assert.equal(dmh.status, 200, JSON.stringify(dmh.data));
});
