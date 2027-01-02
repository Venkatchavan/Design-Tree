import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalFixture } from './local-fixture.mjs';

// 2 Jan 2027: in Update work progress each other project carries its own Task / Activity.
let f; const cookies = {};
const call = async (who, path, method = 'GET', body) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const day = '2026-09-02';
const save = (otherHours) => call('engineer', '/api/work-entries', 'POST', { project: f.project, date: day, hours: 2, category: 'Hourly', taskActivity: 'model', otherHours });

before(async () => {
  f = await startLocalFixture();
  await f.models.Project.updateOne({ _id: f.other }, { status: 'Active' });
  for (const key of ['md', 'engineer']) {
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
    assert.equal(r.status, 200, key);
    cookies[key] = r.headers.get('set-cookie').split(';')[0];
  }
});
after(async () => f?.stop());

test('the task of an other project is saved, listed and reported on that project only', async () => {
  const made = await save([{ project: f.other, hours: 1, taskActivity: ' Slab detailing ' }]);
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const mine = (await call('engineer', '/api/work-entries?mine=true')).data.items[0];
  assert.equal(mine.taskActivity, 'model');
  assert.equal(mine.otherHours[0].taskActivity, 'Slab detailing');
  const rows = (await call('md', `/api/reports/work-hours?date=${day}`)).data.items[0].reportAllocations;
  assert.deepEqual(rows.map((r) => [String(r.project._id), r.taskActivity, r.hours]), [[String(f.project), undefined, 2], [String(f.other), 'Slab detailing', 1]]);
});

test('the task stays optional and an entry without it reads as before', async () => {
  const made = await save([{ project: f.other, hours: 1 }]);
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const item = (await call('md', `/api/reports/work-hours?date=${day}`)).data.items.find((i) => i.sourceId === made.data.entry._id);
  assert.equal(item.reportAllocations[1].taskActivity, undefined);
  assert.equal(item.reportAllocations[1].notes, 'Saved other-project hours; stage not recorded.');
});
