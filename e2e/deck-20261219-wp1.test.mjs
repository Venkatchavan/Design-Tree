import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';
import { isPeerReviewService } from '../api/src/config/services.js';

// 19 Dec 2026 deck, WP1 (project detail page): S19 nav, S20 directors, S39 service options, UI source asserts.
let f; const cookies = {};
async function call(who, path, method = 'GET', body) {
  const r = await fetch(f.base + path, { method, headers: { Cookie: cookies[who], ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
}
async function login(who, email) {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: f.password }) });
  assert.equal(r.status, 200); cookies[who] = r.headers.get('set-cookie').split(';')[0];
}
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const views = (data) => (data.nav ?? []).map((n) => n.view);

before(async () => {
  f = await startLocalFixture();
  const { Employee, User } = f.models;
  const hash = (await User.findOne({ email: f.cast.tl.email }).select('+passwordHash')).passwordHash;
  const employee = await Employee.create({ empId: 'DECK-santosh', firstName: 'Santosh', lastName: 'Kumar', department: 'Design Management', branch: 'Test HQ' });
  await User.create({ name: 'Santosh', email: 'santoshkumar@designtreeconsultants.com', role: 'technical_director', employee: employee._id, passwordHash: hash });
  await login('santosh', 'santoshkumar@designtreeconsultants.com');
  for (const k of ['dmh', 'spoc', 'td', 'tl']) await login(k, f.cast[k].email);
});
after(async () => f?.stop());

test('S19: Design Management Head has no TL mapping nav item, the SPOC has no Peer review comments (S24)', async () => {
  const dmh = await call('dmh', '/api/meta/bootstrap');
  assert.equal(dmh.status, 200);
  assert.ok(!views(dmh.data).includes('tl-mapping'));
  const san = await call('santosh', '/api/meta/bootstrap');
  assert.equal(san.data.capabilities.designMgmtHead, true);
  assert.ok(!views(san.data).includes('tl-mapping'));
  const spoc = await call('spoc', '/api/meta/bootstrap');
  assert.ok(!views(spoc.data).includes('peer-review-comments'));
});

test('S20: directory lists both Directors after the Jt. Managing Director', async () => {
  const r = await call('td', `/api/projects/${f.project}/directory`);
  assert.equal(r.status, 200);
  assert.equal(r.data.common[2].name, 'B.E. Pruthviraj');
  assert.equal(r.data.common[2].role, 'Director');
  assert.equal(r.data.common[3].name, 'B. Manjunath');
  assert.equal(r.data.common[3].email, 'manjunath@designtreeconsultants.com');
});

test('S39: activation accepts the new single-service options and routes peer-review variants', async () => {
  assert.ok(isPeerReviewService('STR Peer Review'));
  assert.ok(isPeerReviewService('MEP Peer Review'));
  assert.ok(!isPeerReviewService('STR BIM'));
  const { Project } = f.models;
  for (const service of ['STR Peer Review', 'MEP', 'MEP BIM']) {
    const p = await Project.create({ name: `wp1 ${service}`, code: `WP1-${service.replace(/\s/g, '')}`, services: ['STR'] });
    const r = await call('santosh', `/api/projects/${p._id}/activate`, 'POST', { service, teamLead: f.cast.tl.employee });
    assert.equal(r.status, 200, `${service}: ${JSON.stringify(r.data)}`);
  }
  const bad = await call('santosh', `/api/projects/${f.other}/activate`, 'POST', { service: 'NOPE', teamLead: f.cast.tl.employee });
  assert.equal(bad.status, 400);
});

test('UI source: S21-S28, S39 gates', () => {
  const detail = src('web/src/pages/ProjectDetailPage.jsx');
  const adminAt = detail.indexOf('{isAdmin ? (');
  assert.equal(detail.split('title="Stage status & timing"').length - 1, 1);
  assert.ok(detail.indexOf('title="Stage status & timing"') > adminAt, 'stage status only in the admin branch');
  assert.match(detail, /\{!isSpoc && \(\s*<Panel title="Scope and services"/);
  assert.ok(!/SPOC_TOP_TABS = .*variations/.test(detail));
  assert.match(detail, /<SpocFollowUpPanel projectId=\{id\} readOnly/);
  assert.match(detail, /canDownload=\{false\}/);
  for (const s of ['MEP', 'STR BIM', 'MEP BIM', 'STR Peer Review', 'MEP Peer Review']) assert.ok(src('web/src/lib/allServices.js').includes(`value: '${s}'`), s); // 21 Dec 2026: shared list
  assert.match(src('web/src/components/StageApprovalPanel.jsx'), /showSummaries=\{false\}/);
  assert.match(src('web/src/components/ProjectDirectoryPanel.jsx'), /\{canDownload && <button/);
  assert.match(src('web/src/components/SpocFollowUpPanel.jsx'), /!readOnly && !!q\.data\?\.canEdit/);
  assert.match(src('web/src/lib/services.js'), /'str peer review':'Peer Review'/);
});
