import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';
import { REASON_MESSAGE, isMeaningfulReason } from '../api/src/utils/reasonText.js';
import { REASON_MESSAGE as WEB_REASON_MESSAGE, isMeaningfulReason as webIsMeaningfulReason } from '../web/src/lib/reasonText.js';
import { istDayKey } from '../api/src/config/attendance.js';

// 19 Dec 2026 (S9 / WP7): a late-login or extra-hours reason of "." / "!!" must be
// rejected at sign-in, sign-out and in work updates; early-logout reasons unchanged.
let f; let AttendanceDay; const cookies = {};
async function call(who, path, method = 'GET', body) {
  const r = await fetch(f.base + path, { method, headers: { Cookie: cookies[who], ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
}
async function login(who) {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[who].email, password: f.password }) });
  assert.equal(r.status, 200, `${who} login`);
  cookies[who] = r.headers.get('set-cookie').split(';')[0];
}
const todayKey = () => istDayKey(new Date());
async function setDoc(who, fields) {
  await AttendanceDay.updateOne(
    { employee: f.cast[who].employee, date: todayKey() },
    { $set: { logoutAt: null, lateReason: null, earlyLogoutReason: null, extraHoursReason: null, extraHoursStatus: null, extraHours: null, ...fields } },
  );
}
const docOf = (who) => AttendanceDay.findOne({ employee: f.cast[who].employee, date: todayKey() });

before(async () => {
  f = await startLocalFixture();
  ({ AttendanceDay } = await import('../api/src/models/AttendanceDay.js'));
  for (const who of ['engineer', 'qs', 'outsider']) await login(who);
});
after(async () => f?.stop());

test('unit: reasonText (api + web) needs at least 3 letters', () => {
  for (const fn of [isMeaningfulReason, webIsMeaningfulReason]) {
    assert.equal(fn('.'), false);
    assert.equal(fn('!!'), false);
    assert.equal(fn('...'), false);
    assert.equal(fn(''), false);
    assert.equal(fn('   '), false);
    assert.equal(fn(null), false);
    assert.equal(fn(undefined), false);
    assert.equal(fn('ab'), false, 'two letters is not meaningful');
    assert.equal(fn('123'), false);
    assert.equal(fn('n/a'), false);
    assert.equal(fn('Traffic jam'), true);
    assert.equal(fn('site visit'), true);
    assert.equal(fn('abc'), true);
    assert.equal(fn('!!a!!b!!c'), true);
  }
  assert.equal(REASON_MESSAGE, 'Enter the reason in words — punctuation or symbols alone are not accepted.');
  assert.equal(WEB_REASON_MESSAGE, REASON_MESSAGE);
});

test('PATCH /api/attendance/reason: "." and "!!" rejected when late, words accepted; early reason untouched', async () => {
  const [y, m, d] = todayKey().split('-').map(Number);
  const lateLoginAt = new Date(Date.UTC(y, m - 1, d, 10, 30) - 5.5 * 3600000);
  await setDoc('engineer', { loginAt: lateLoginAt, workingDay: true });

  for (const bad of ['.', '!!']) {
    const res = await call('engineer', '/api/attendance/reason', 'PATCH', { lateReason: bad });
    assert.equal(res.status, 400, bad);
    assert.equal(res.data.message, REASON_MESSAGE);
  }
  // Early-logout reasons are not touched by WP7: "." is still accepted there.
  const early = await call('engineer', '/api/attendance/reason', 'PATCH', { earlyLogoutReason: '.' });
  assert.equal(early.status, 200, JSON.stringify(early.data));
  assert.equal((await docOf('engineer')).earlyLogoutReason, '.');

  const ok = await call('engineer', '/api/attendance/reason', 'PATCH', { lateReason: 'Traffic jam' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await docOf('engineer')).lateReason, 'Traffic jam');
});

test('sign-out (working day, over 8h): extra-hours "." rejected, words accepted', async () => {
  await setDoc('qs', { loginAt: new Date(Date.now() - 9 * 3600000), workingDay: true, lateReason: 'Traffic jam' });
  const held = await call('qs', '/api/auth/logout', 'POST', { extraHoursReason: '.' });
  assert.equal(held.status, 400);
  assert.equal(held.data.code, 'EXTRA_HOURS_REASON_REQUIRED');
  assert.equal(held.data.message, REASON_MESSAGE);

  const out = await call('qs', '/api/auth/logout', 'POST', { extraHoursReason: 'site visit' });
  assert.equal(out.status, 200, JSON.stringify(out.data));
  const doc = await docOf('qs');
  assert.equal(doc.extraHoursReason, 'site visit');
  assert.equal(doc.extraHoursStatus, 'pending');
});

test('sign-out (Sunday / holiday): extra-hours "." rejected, words accepted', async () => {
  await setDoc('engineer', { loginAt: new Date(Date.now() - 3 * 3600000), workingDay: false, lateReason: 'Traffic jam' });
  const held = await call('engineer', '/api/auth/logout', 'POST', { extraHoursReason: '!!' });
  assert.equal(held.status, 400);
  assert.equal(held.data.code, 'EXTRA_HOURS_REASON_REQUIRED');
  assert.equal(held.data.message, REASON_MESSAGE);

  const out = await call('engineer', '/api/auth/logout', 'POST', { extraHoursReason: 'Traffic jam' });
  assert.equal(out.status, 200, JSON.stringify(out.data));
  assert.equal((await docOf('engineer')).extraHoursReason, 'Traffic jam');
});

test('sign-out: late reason "." rejected with LATE_REASON_REQUIRED', async () => {
  const [y, m, d] = todayKey().split('-').map(Number);
  const lateLoginAt = new Date(Date.UTC(y, m - 1, d, 10, 30) - 5.5 * 3600000);
  await setDoc('outsider', { loginAt: lateLoginAt, workingDay: true });
  const held = await call('outsider', '/api/auth/logout', 'POST', { lateReason: '.', earlyLogoutReason: 'Doctor appointment', extraHoursReason: 'Client deadline' });
  assert.equal(held.status, 400);
  assert.equal(held.data.code, 'LATE_REASON_REQUIRED');
  assert.equal(held.data.message, REASON_MESSAGE);

  const out = await call('outsider', '/api/auth/logout', 'POST', { lateReason: 'Traffic jam', earlyLogoutReason: 'Doctor appointment', extraHoursReason: 'Client deadline' });
  assert.equal(out.status, 200, JSON.stringify(out.data));
  assert.equal((await docOf('outsider')).lateReason, 'Traffic jam');
});

test('sign-out: early-logout "." is still accepted (early reasons unchanged)', async () => {
  await login('outsider');
  await setDoc('outsider', { loginAt: new Date(Date.now() - 2 * 3600000), workingDay: true, lateReason: 'Traffic jam' });
  const out = await call('outsider', '/api/auth/logout', 'POST', { earlyLogoutReason: '.' });
  assert.equal(out.status, 200, JSON.stringify(out.data));
  assert.equal((await docOf('outsider')).earlyLogoutReason, '.');
});

test('work entry over 8h: extraHoursReason "..." rejected, "site visit" accepted', async () => {
  await login('engineer');
  const day = new Date().toISOString().slice(0, 10);
  const blocked = await call('engineer', '/api/work-entries', 'POST', { project: f.project, date: day, hours: 9, category: 'Hourly', taskActivity: 'wp7', extraHoursReason: '...' });
  assert.equal(blocked.status, 400, JSON.stringify(blocked.data));
  assert.equal(blocked.data.message, REASON_MESSAGE);

  const allowed = await call('engineer', '/api/work-entries', 'POST', { project: f.project, date: day, hours: 9, category: 'Hourly', taskActivity: 'wp7', extraHoursReason: 'site visit' });
  assert.equal(allowed.status, 201, JSON.stringify(allowed.data));
});

test('source: clients gate late/extra on isMeaningfulReason, inline field shows the message', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const signOut = read('../web/src/components/SignOutButton.jsx');
  assert.match(signOut, /isMeaningfulReason\(lateReason\)/);
  assert.match(signOut, /isMeaningfulReason\(extraReason\)/);
  assert.match(signOut, /needEarly && !earlyReason\.trim\(\)/, 'early gate unchanged');
  const loginPage = read('../web/src/pages/LoginPage.jsx');
  assert.match(loginPage, /isMeaningfulReason\(lateReason\)/);
  const field = read('../web/src/components/ExtraHoursReasonField.jsx');
  assert.match(field, /isMeaningfulReason\(value\)/);
  assert.match(field, /REASON_MESSAGE/);
});
