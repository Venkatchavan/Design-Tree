import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalFixture } from './local-fixture.mjs';

// 19 Dec 2026 deck WP6: S10 meeting type spelling, S29 compact log filter (UI), S41 absent non-invitees.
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
  await login('spoc', f.cast.spoc.email);
  await login('tl', f.cast.tl.email);
});
after(async () => f?.stop());

test('S10: spoc creates a meeting with type DesignTree / Architect', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const res = await call('spoc', '/api/meetings', 'POST', {
    project: f.project,
    title: 'Architect sync',
    category: 'Scheduled',
    type: 'DesignTree / Architect',
    services: ['Structural'],
    date: today,
    startTime: '10:00',
    endTime: '11:00',
    mode: 'Online',
    link: 'https://meet.example.test/arch',
    participants: [{ employee: f.cast.engineer.employee }],
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.equal(res.data.item?.type, 'DesignTree / Architect');
  assert.equal(res.data.item?.conductedBy ?? '', '');
  f.meetingId = res.data.item._id;
});

test('S41: spoc records absent non-invitees; TL cannot; absence log shows both', async () => {
  assert.ok(f.meetingId, 'meeting created');
  const held = await call('spoc', `/api/meetings/${f.meetingId}/held`, 'PATCH');
  assert.equal(held.status, 200, JSON.stringify(held.data));

  const tlTry = await call('tl', `/api/meetings/${f.meetingId}/attendance`, 'PUT', {
    absentees: [{ name: 'Visitor X' }],
  });
  assert.equal(tlTry.status, 403, JSON.stringify(tlTry.data));

  const save = await call('spoc', `/api/meetings/${f.meetingId}/attendance`, 'PUT', {
    attendance: [{ employee: f.cast.engineer.employee, present: false, reason: 'On leave' }],
    absentees: [{ name: 'Visitor X', reason: 'Client side' }, { employee: f.cast.tl.employee, reason: 'Site visit' }],
  });
  assert.equal(save.status, 200, JSON.stringify(save.data));
  assert.equal((save.data.item?.absentees ?? []).length, 2);

  const log = await call('spoc', `/api/meetings/absence-log?project=${f.project}`);
  assert.equal(log.status, 200, JSON.stringify(log.data));
  const names = (log.data.items ?? []).map((r) => {
    const e = r.employee && typeof r.employee === 'object' ? eName(r.employee) : r.employee;
    return e || r.employee?.name;
  });
  assert.ok(names.includes('Visitor X'), 'typed absentee present');
  assert.ok(names.some((n) => /tl/i.test(String(n))), 'employee absentee present');
});

function eName(e){ return [e?.firstName, e?.lastName].filter(Boolean).join(' '); }

test('S10: no Arictech left in web/src', async () => {
  const { execSync } = await import('node:child_process');
  // 19 Dec 2026: S10 guard — new spelling only in web source.
  const cmd = "Get-ChildItem -Path web/src -Recurse -Include *.js,*.jsx | Select-String -Pattern 'Arictech' -SimpleMatch | ForEach-Object { $_.Path + ':' + $_.LineNumber }";
  const out = execSync(`powershell -NoProfile -Command "${cmd}"`, { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).trim();
  assert.equal(out, '', out);
});
