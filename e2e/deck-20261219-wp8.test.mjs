import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 19 Dec 2026 deck, WP8: S5 QS updates tab, S13 Internal Team, S18 TD branch dropdowns, S40 bell tabs (UI source gates).
const src = (p) => readFileSync(new URL(`../web/src/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('S5: "Updates from QS" tab is gated by canAllocate', () => {
  const s = src('pages/QsAllocationPage.jsx');
  assert.match(s, /if \(meta\.canAllocate\) tabs\.push\(\['updates', 'Updates from QS'\]\)/);
  assert.match(s, /active === 'updates'/);
});

test('S13: Internal Team option and team select are gated by engineer_drafter', () => {
  const s = src('pages/MyWorkPage.jsx');
  assert.match(s, /isEngineerRole = role === 'engineer_drafter'/);
  assert.match(s, /isEngineerRole && <option>Internal Team<\/option>/);
  assert.match(s, /isEngineerRole && awaitingOn === 'Internal Team'/);
  assert.match(s, /team: awaitTeam/);
});

test('S18: branch toggle is gated by technical_director', () => {
  const s = src('pages/DashboardPage.jsx');
  assert.match(s, /isTd = roleKey === 'technical_director'/);
  assert.match(s, /\{isTd && \(\s*<button/);
  assert.match(s, /e\.stopPropagation\(\); setOpenBranch/);
  assert.match(s, /queryKey: \['branch-projects', openBranch\]/);
});

test('S40: NotifBell renders Meetings / Projects / Others tabs', () => {
  const s = src('components/NotifBell.jsx');
  for (const l of ['Meetings', 'Projects', 'Others']) assert.ok(s.includes(`'${l}'`));
  assert.match(s, /tabItems\.map/);
});

// 19 Dec 2026 (review): real API checks behind the UI gates above.
import { before, after } from 'node:test';
import { startLocalFixture } from './local-fixture.mjs';
import { notificationCategory } from '../web/src/lib/notificationCategory.js';

let f; const cookies = {};
async function call(who, path, method = 'GET', body) {
  const r = await fetch(f.base + path, { method, headers: { Cookie: cookies[who], ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
}
async function login(who, email) {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: f.password }) });
  assert.equal(r.status, 200); cookies[who] = r.headers.get('set-cookie').split(';')[0];
}
before(async () => {
  f = await startLocalFixture();
  for (const who of ['engineer', 'tl', 'td']) await login(who, f.cast[who].email);
});
after(async () => f?.stop());

test('S13 API: engineer logs an Internal Team awaiting item with a team; it reads back for the engineer and the TL', async () => {
  const c = await call('engineer', '/api/functions/rfis', 'POST', { project: f.project, type: 'Awaiting response', description: 'WP8 waiting on MEP', assignedTo: 'Internal Team', team: 'M' });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  assert.equal(c.data.item.team, 'M');
  const mine = await call('engineer', '/api/functions/rfis?mine=true');
  assert.equal(mine.status, 200);
  const row = mine.data.items.find((r) => r.description === 'WP8 waiting on MEP');
  assert.equal(row?.assignedTo, 'Internal Team');
  assert.equal(row?.team, 'M');
  const tl = await call('tl', `/api/functions/rfis?project=${f.project}`);
  assert.equal(tl.status, 200);
  assert.equal(tl.data.items.find((r) => r.description === 'WP8 waiting on MEP')?.team, 'M');
});

test('S18 API: a TD can list a branch\'s projects via status-summary?branch=', async () => {
  const hq = await call('td', '/api/projects/status-summary?branch=' + encodeURIComponent('Test HQ'));
  assert.equal(hq.status, 200);
  assert.ok(hq.data.items.some((p) => String(p._id) === f.project), 'fixture project listed');
  const none = await call('td', '/api/projects/status-summary?branch=' + encodeURIComponent('No Such Branch'));
  assert.equal(none.status, 200);
  assert.equal(none.data.items.length, 0);
});

test('S40 API: a real meeting notification (project + link view "meeting") lands in Meetings; a project one in Projects', async () => {
  const { notify } = await import('../api/src/models/Notification.js');
  await notify({ users: [f.cast.engineer.user], project: f.project, link: { view: 'meeting', id: f.project }, title: 'Design review', type: 'meeting' });
  await notify({ users: [f.cast.engineer.user], project: f.project, link: { view: 'project-detail', id: f.project }, title: 'New project: WP8', type: 'project-created' });
  const r = await call('engineer', '/api/notifications');
  assert.equal(r.status, 200);
  const meeting = r.data.items.find((n) => n.title === 'Design review');
  const project = r.data.items.find((n) => n.title === 'New project: WP8');
  assert.equal(notificationCategory(meeting), 'meetings');
  assert.equal(notificationCategory(project), 'projects');
});
