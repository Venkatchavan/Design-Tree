import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startLocalFixture } from './local-fixture.mjs';
import { io } from '../web/node_modules/socket.io-client/build/esm-debug/index.js';

// 18 Dec 2026: with RESTRICT_PUBLIC_ENTRY on, the public URL (X-DT-Entry: public, set by the gateway
// for every port except 80 / 443) is for superuser / client / architect and logins with publicAccess.
process.env.RESTRICT_PUBLIC_ENTRY = 'true';
const apiFile = (path) => import(pathToFileURL(resolve(import.meta.dirname, '../api', path)).href);
const OFFICE = 'OFFICE_NETWORK_ONLY';
// Async on purpose: a blocking spawn stalls this process, which also drains the in-memory mongod's output.
const SCRIPT = resolve(import.meta.dirname, '../api/src/scripts/set-public-access.js');
function runScript(env, ...args) {
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ...env } });
    let out = ''; let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', fail);
    p.on('close', (status) => done({ status, out, err }));
  });
}
let f; let config; let forgetSessionUser; let AttendanceDay; let hash; const cast = {};

async function call(path, { entry, cookie, method = 'GET', body, headers = {} } = {}) {
  const h = { ...headers };
  if (entry !== undefined) h['X-DT-Entry'] = entry;
  if (cookie) h.Cookie = cookie;
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(f.base + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})), setCookie: r.headers.get('set-cookie') };
}
const login = (email, entry) => call('/api/auth/login', { method: 'POST', entry, body: { email, password: f.password } });
const cookieOf = (res) => res.setCookie.split(';')[0];

async function person(key, role, extra = {}) {
  const { Employee, User } = f.models;
  const employee = await Employee.create({ empId: extra.empId ?? `PEA-${key}`, firstName: `Entry ${key}`, lastName: 'Person', department: 'Structural', branch: 'Test HQ', ...extra.employee });
  const user = await User.create({ name: `Entry ${key}`, email: extra.email ?? `${key}@entry-test.example`, role, employee: employee._id, passwordHash: hash, ...extra.user });
  await Employee.updateOne({ _id: employee._id }, { user: user._id });
  cast[key] = { employee, user, email: user.email };
  return cast[key];
}

before(async () => {
  f = await startLocalFixture();
  ({ config } = await apiFile('src/config/config.js'));
  ({ forgetSessionUser } = await apiFile('src/middlewares/auth.js'));
  ({ AttendanceDay } = await apiFile('src/models/AttendanceDay.js'));
  hash = (await f.models.User.findOne({ email: f.cast.tl.email }).select('+passwordHash')).passwordHash;
  config.restrictPublicEntry = true;
  await person('allowed', 'engineer_drafter', { user: { publicAccess: true } });
  await person('plain', 'engineer_drafter');
  await person('su', 'superuser');
  await person('client', 'client');
  await person('architect', 'architect');
});
after(async () => f?.stop());

test('an allowed login signs in and works on the public URL', async () => {
  const res = await login(cast.allowed.email, 'public');
  assert.equal(res.status, 200);
  assert.ok(res.setCookie);
  assert.equal((await call('/api/auth/me', { entry: 'public', cookie: cookieOf(res) })).status, 200);
});

test('a login without public access is refused on the public URL with no cookie and no attendance', async () => {
  const before = await AttendanceDay.countDocuments({ employee: cast.plain.employee._id });
  const res = await login(cast.plain.email, 'public');
  assert.equal(res.status, 403);
  assert.equal(res.data.code, OFFICE);
  assert.match(res.data.message, /office network/i);
  assert.equal(res.setCookie, null);
  assert.equal(await AttendanceDay.countDocuments({ employee: cast.plain.employee._id }), before);
  // The wrong password is still a plain 401: nothing is revealed before the password check.
  const bad = await call('/api/auth/login', { method: 'POST', entry: 'public', body: { email: cast.plain.email, password: 'wrong-password' } });
  assert.equal(bad.status, 401);
});

test('the same login signs in on the private URL, and its cookie stops working on the public URL', async () => {
  const res = await login(cast.plain.email, 'private');
  assert.equal(res.status, 200);
  const cookie = cookieOf(res);
  assert.equal((await call('/api/auth/me', { entry: 'private', cookie })).status, 200);
  for (const path of ['/api/auth/me', '/api/meta/bootstrap']) {
    const pub = await call(path, { entry: 'public', cookie });
    assert.equal(pub.status, 403, path);
    assert.equal(pub.data.code, OFFICE);
    assert.equal((await call(path, { entry: 'private', cookie })).status, 200, path);
  }
});

test('live updates (socket.io) follow the same door rule', async () => {
  const cookie = cookieOf(await login(cast.plain.email, 'private'));
  const connect = (entry) => new Promise((resolve) => {
    const s = io(f.base, { extraHeaders: { Cookie: cookie, 'X-DT-Entry': entry }, transports: ['websocket'], reconnection: false });
    s.once('connect', () => { s.disconnect(); resolve('connected'); });
    s.once('connect_error', (e) => { s.disconnect(); resolve(e.message); });
  });
  assert.equal(await connect('private'), 'connected');
  assert.equal(await connect('public'), 'unauthorized');
});

test('superuser, client and architect are allowed on the public URL by role', async () => {
  for (const key of ['su', 'client', 'architect']) {
    const res = await login(cast[key].email, 'public');
    assert.equal(res.status, 200, key);
    assert.equal((await call('/api/auth/me', { entry: 'public', cookie: cookieOf(res) })).status, 200, key);
  }
});

test('a missing or unrecognised X-DT-Entry counts as public', async () => {
  for (const entry of [undefined, '', 'private,public', 'public,private', 'Private-ish', 'internal']) {
    const res = await login(cast.plain.email, entry);
    assert.equal(res.status, 403, JSON.stringify(entry));
    assert.equal(res.data.code, OFFICE);
  }
  // Only the exact value private (any case, padded) is the office door.
  for (const entry of ['private', ' PRIVATE ']) assert.equal((await login(cast.plain.email, entry)).status, 200, JSON.stringify(entry));
});

test('health, logout and the public certificate link routes still work on the public URL', async () => {
  assert.equal((await call('/api/health', { entry: 'public' })).status, 200);
  assert.equal((await call('/api/auth/logout', { method: 'POST', entry: 'public', body: {} })).status, 200);
  const cert = await call(`/api/certificates/public/${'0'.repeat(64)}`, { entry: 'public' });
  assert.equal(cert.status, 404);
  assert.notEqual(cert.data.code, OFFICE);
});

test('revoking public access takes effect for the next request', async () => {
  const { User } = f.models;
  const res = await login(cast.allowed.email, 'public');
  const cookie = cookieOf(res);
  assert.equal((await call('/api/auth/me', { entry: 'public', cookie })).status, 200);
  await User.updateOne({ _id: cast.allowed.user._id }, { $set: { publicAccess: false } });
  forgetSessionUser(cast.allowed.user._id);
  try {
    const after = await call('/api/auth/me', { entry: 'public', cookie });
    assert.equal(after.status, 403);
    assert.equal(after.data.code, OFFICE);
    assert.equal((await login(cast.allowed.email, 'public')).status, 403);
  } finally {
    await User.updateOne({ _id: cast.allowed.user._id }, { $set: { publicAccess: true } });
    forgetSessionUser(cast.allowed.user._id);
  }
});

test('with the flag off nothing is restricted', async () => {
  config.restrictPublicEntry = false;
  try {
    const res = await login(cast.plain.email, 'public');
    assert.equal(res.status, 200);
    assert.equal((await call('/api/auth/me', { entry: 'public', cookie: cookieOf(res) })).status, 200);
    assert.equal((await login(cast.plain.email)).status, 200);
  } finally { config.restrictPublicEntry = true; }
});

test('gateway: only ports 80 and 443 are private, and every proxied location passes X-DT-Entry', () => {
  const nginx = readFileSync(resolve(import.meta.dirname, '../gateway/nginx.conf'), 'utf8');
  const map = nginx.match(/map\s+\$server_port\s+\$dt_entry\s*\{([^}]*)\}/);
  assert.ok(map, 'map $server_port $dt_entry present');
  const entries = map[1].split(';').map((s) => s.trim()).filter(Boolean).map((s) => s.split(/\s+/));
  assert.deepEqual(entries.filter(([, v]) => v === 'private').map(([k]) => k).sort(), ['443', '80']);
  assert.deepEqual(entries.find(([k]) => k === 'default'), ['default', 'public']);
  assert.equal(entries.length, 3);

  const locations = readFileSync(resolve(import.meta.dirname, '../gateway/locations.conf'), 'utf8').replace(/\r\n/g, '\n');
  const blocks = locations.split(/^(?=location\s)/m).filter((b) => /^location\s/.test(b));
  const proxied = blocks.filter((b) => /proxy_pass/.test(b));
  assert.ok(proxied.length >= 4, 'socket.io, /api/, salesforce push and login are proxied');
  for (const b of proxied) assert.match(b, /proxy_set_header\s+X-DT-Entry\s+\$dt_entry;/, b.split('\n')[0]);
  assert.equal((locations.match(/proxy_pass/g) ?? []).length, proxied.length, 'no proxy_pass outside a location block');
});

test('script: dry-run writes nothing; --apply grants; re-apply is a no-op; --revoke-missing revokes', async () => {
  const { User } = f.models;
  await person('sa', 'engineer_drafter', { email: 'sa@entry-test.example', empId: 'DT-PEA-1' });
  await person('sb', 'engineer_drafter', { email: 'sb-login@entry-test.example', empId: 'DT-PEA-2' });
  await person('shared', 'engineer_drafter', { email: 'shared@entry-test.example', empId: 'DT-PEA-3' });
  await person('stale', 'engineer_drafter', { email: 'stale@entry-test.example', empId: 'DT-PEA-4', user: { publicAccess: true } });
  const dir = mkdtempSync(join(tmpdir(), 'public-access-'));
  const file = join(dir, 'rows.json');
  writeFileSync(file, JSON.stringify([
    { empId: 'DT-PEA-X1', name: 'Email Match', branch: 'B', department: 'D', designation: 'E', email: 'SA@entry-test.example' },
    { empId: 'dt-pea-2', name: 'Id Match', branch: 'B', department: 'D', designation: 'E', email: 'sb-sheet@entry-test.example' },
    { empId: 'DT-PEA-3', name: 'Shared One', branch: 'B', department: 'D', designation: 'E', email: 'shared@entry-test.example' },
    { empId: 'DT-PEA-X2', name: 'Shared Two', branch: 'B', department: 'D', designation: 'E', email: 'shared@entry-test.example' },
    { empId: 'DT-PEA-X3', name: 'Nobody', branch: 'B', department: 'D', designation: 'E', email: 'nobody@entry-test.example' },
  ]));
  const run = (...args) => runScript({}, ...args);
  const flag = async (key) => (await User.findById(cast[key].user._id).lean()).publicAccess === true;
  // stdout can also carry a dotenv banner and the trailing "granted" line; the report is the first JSON object.
  const reportOf = (out) => JSON.parse(out.slice(out.indexOf('{\n'), out.indexOf('\n}\n') + 2));

  const dry = await run('--file', file);
  assert.equal(dry.status, 0, dry.err);
  const report = reportOf(dry.out);
  assert.equal(report.mode, 'dry-run');
  assert.equal(report.counts.rows, 5);
  assert.equal(report.counts.toGrant, 3);
  assert.equal(report.counts.unmatchedRows, 1);
  assert.equal(report.unmatched[0].empId, 'DT-PEA-X3');
  assert.equal(report.sharedEmail.length, 1);
  assert.equal(report.sharedEmail[0].email, 'shared@entry-test.example');
  assert.equal(report.emailMismatch.length, 1);
  assert.equal(report.emailMismatch[0].loginEmail, 'sb-login@entry-test.example');
  assert.deepEqual(report.grantedNotInSheet.map((u) => u.email).sort(), ['allowed@entry-test.example', 'stale@entry-test.example']);
  assert.ok(report.officeOnlyActiveByRole.engineer_drafter >= 1);
  assert.ok(!('superuser' in report.officeOnlyActiveByRole));
  for (const key of ['sa', 'sb', 'shared']) assert.equal(await flag(key), false, `${key} untouched by dry-run`);

  const applied = await run('--file', file, '--apply');
  assert.equal(applied.status, 0, applied.err);
  for (const key of ['sa', 'sb', 'shared', 'stale']) assert.equal(await flag(key), true, key);
  assert.equal(await flag('plain'), false);

  const again = await run('--file', file, '--apply');
  assert.equal(again.status, 0, again.err);
  assert.equal(reportOf(again.out).counts.toGrant, 0);
  assert.match(again.out, /"granted": 0|"granted":0/);

  const revoked = await run('--file', file, '--apply', '--revoke-missing');
  assert.equal(revoked.status, 0, revoked.err);
  assert.equal(await flag('stale'), false);
  assert.equal(await flag('allowed'), false);
  for (const key of ['sa', 'sb', 'shared']) assert.equal(await flag(key), true, key);
});

test('script: --email grants and revokes one login, and rejects bad arguments', async () => {
  const { User } = f.models;
  const flag = async () => (await User.findById(cast.plain.user._id).lean()).publicAccess === true;
  const run = runScript;
  assert.equal((await run({}, '--email', 'PLAIN@entry-test.example')).status, 0);
  assert.equal(await flag(), false, 'dry-run');
  assert.equal((await run({}, '--email', 'PLAIN@entry-test.example', '--apply')).status, 0);
  assert.equal(await flag(), true);
  assert.equal((await run({}, '--email', 'plain@entry-test.example', '--revoke', '--apply')).status, 0);
  assert.equal(await flag(), false);
  assert.notEqual((await run({}, '--email', 'nobody@entry-test.example', '--apply')).status, 0, 'unknown login');
  assert.notEqual((await run({}, '--email', 'plain@entry-test.example', '--bogus')).status, 0, 'unknown flag');
  assert.notEqual((await run({}, '--file', 'x.json', '--email', 'plain@entry-test.example')).status, 0, 'both modes');
  assert.notEqual((await run({}, '--file', 'x.json', '--revoke')).status, 0, '--revoke needs --email');
  const noUri = await run({ MONGO_URI: '' }, '--email', 'plain@entry-test.example');
  assert.notEqual(noUri.status, 0);
  assert.match(noUri.err, /MONGO_URI/);
});
