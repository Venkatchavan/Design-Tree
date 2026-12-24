import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { startLocalFixture } from './local-fixture.mjs';

// 22 Dec 2026: Project Area & SFT API. Roles, stages, submission and approval,
// change requests, above-GFC exception, variations, discrepancy / RFI links,
// audit trail and what each login is allowed to see.
let f;
let createAreaRules;
let AreaAudit; let Discrepancy; let Rfi; let SiteVisit;
let month;
const cookies = {};
const api = (path) => import(pathToFileURL(resolve(import.meta.dirname, '../api', path)).href);
const call = async (who, path, { method = 'GET', body } = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const get = (who) => call(who, '/api/area/state');
// Every successful write must add to the revision history.
const write = async (who, path, body, expected, method = 'POST') => {
  const count = await AreaAudit.countDocuments();
  const r = await call(who, `/api/area${path}`, { method, body });
  assert.equal(r.status, expected, `${method} ${path} as ${who}: ${JSON.stringify(r.body)}`);
  if (r.status < 300) assert.ok((await AreaAudit.countDocuments()) > count, `${method} ${path} is in the history`);
  else assert.equal(await AreaAudit.countDocuments(), count, `refused ${method} ${path} leaves no history`);
  return r.body;
};
const bell = async (who) => (await call(who, '/api/notifications')).body.items ?? [];
const login = async (key) => {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
  assert.equal(r.status, 200, `Login ${key}`);
  cookies[key] = r.headers.get('set-cookie').split(';')[0];
};
const rulesOf = (s) => createAreaRules({ configs: s.configs, entries: [...s.entries, ...s.references], submissions: s.submissions, variations: s.variations }, s.today);

const tower = (over) => ({ project: f.project, structure: 'Tower A', category: 'Towers', subcategory: 'Typical floors', drawingNo: 'DT-TD-101', drawingRev: 'R0', ...over });
const basement = (over) => ({ project: f.project, structure: 'Basement', level: 'B1', category: 'Basements', subcategory: 'Basement parking', drawingNo: 'DT-TD-001', drawingRev: 'R0', ...over });
const sub = (stage, service, over) => ({ project: f.project, stage, service, period: stage === 'Construction' ? month : 'Milestone', ...over });
let tdRange; let tdBasement; let qsMeasured;

before(async () => {
  f = await startLocalFixture();
  const { User, Employee, Team } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  const extra = [
    ['eletl', { firstName: 'Elan', lastName: 'Lead', designation: 'Team Lead', department: 'Electrical' }, 'team_lead'],
    ['qshead', { firstName: 'Sumathi', lastName: 'K R', designation: 'Principal Team Lead - QS', department: 'QS' }, 'team_lead'],
    ['qseng', { firstName: 'Bebi', lastName: 'Pujar', designation: 'Engineer - QS', department: 'QS' }, 'qs'],
    ['qaeng', { firstName: 'Quincy', lastName: 'Audit', designation: 'Engineer - QA/QC', department: 'QA/QC' }, 'qaqc'],
    ['qahead', { firstName: 'Ramesh', lastName: 'Specs', designation: 'QA/QC Specifications Head', department: 'QA/QC' }, 'qaqc_head'],
  ];
  for (const [key, emp, role] of extra) {
    const e = await Employee.create({ empId: `TEST-${key}`, branch: 'Test HQ', ...emp });
    const u = await User.create({ name: `${emp.firstName} ${emp.lastName}`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  await Team.create({ name: 'Electrical team', service: 'ELE', branch: 'Test HQ', lead: f.cast.eletl.employee, projects: [f.project] });
  await Team.create({ name: 'QS team', service: 'QS', branch: 'Test HQ', projects: [f.project], members: [{ employee: f.cast.qseng.employee }] });
  await Team.create({ name: 'QA/QC team', service: 'QA/QC', branch: 'Test HQ', projects: [f.project], members: [{ employee: f.cast.qaeng.employee }] });
  ({ createAreaRules } = await api('src/utils/areaRules.js'));
  ({ AreaAudit } = await api('src/models/area/AreaAudit.js'));
  ({ Discrepancy } = await api('src/models/Discrepancy.js'));
  ({ Rfi } = await api('src/models/Rfi.js'));
  ({ SiteVisit } = await api('src/models/SiteVisit.js'));
  for (const key of ['admin', 'tl', 'eletl', 'qshead', 'qseng', 'qaeng', 'qahead', 'td', 'spoc']) await login(key);
  month = (await get('admin')).body.today.slice(0, 7);
});
after(async () => { await f?.stop(); });

test('Only the listed roles open the module; directors are view only', async () => {
  assert.equal((await get('spoc')).status, 403);
  assert.equal((await call('spoc', '/api/area/entries', { method: 'POST', body: {} })).status, 403);
  const roles = { admin: 'admin', tl: 'ptl', eletl: 'ptl', qshead: 'qshead', qseng: 'qs', qaeng: 'qaqc', qahead: 'qaqchead', td: 'lead' };
  for (const [who, role] of Object.entries(roles)) {
    const s = await get(who);
    assert.equal(s.status, 200, who);
    assert.equal(s.body.access.role, role, who);
    assert.equal(s.body.access.allowed, true);
  }
  assert.equal((await get('td')).body.access.readOnly, true);
  assert.match((await call('td', '/api/area/entries', { method: 'POST', body: {} })).body.message, /view only/);
});

test('Admin configures the project; QS and QA/QC do not; every change is recorded', async () => {
  const first = (await get('admin')).body;
  assert.ok(first.unconfigured.some((p) => p._id === f.project));
  assert.ok(first.employees.some((e) => e._id === f.cast.qaeng.employee));
  assert.equal((await get('tl')).body.unconfigured, undefined);

  const config = {
    towers: [{ name: 'Tower A', floors: 3, refuge: [2], service: [] }], basements: 1, stageReached: 'Construction',
    services: ['Structural', 'Electrical', 'QS', 'QA/QC'], qaqcLead: f.cast.qaeng.employee,
    deadlines: { TD: { Structural: '2026-01-10' }, CD: {}, GFC: {} }, constructionDueDay: 7,
  };
  // 24 Dec 2026: a Team Lead can open a project for area entry (see deck-20261222.test.mjs).
  for (const who of ['qseng', 'qaeng']) await write(who, `/config/${f.project}`, config, 403, 'PUT');
  await write('admin', `/config/${f.project}`, { ...config, towers: [{ name: 'Basement', floors: 3 }] }, 400, 'PUT');
  await write('admin', `/config/${f.project}`, { ...config, qaqcLead: f.cast.qseng.employee }, 400, 'PUT');
  await write('admin', `/config/${f.project}`, { ...config, constructionDueDay: 31 }, 400, 'PUT');
  await write('admin', `/config/${f.project}`, { ...config, total: 5 }, 400, 'PUT');
  const saved = await write('admin', `/config/${f.project}`, config, 200, 'PUT');
  assert.deepEqual(saved.item.towers[0], { name: 'Tower A', floors: 3, refuge: [2], service: [] });
  assert.deepEqual(saved.item.mandatory, { drawingNo: true, drawingRev: true, measRef: true });
  await write('admin', `/config/${f.other}`, { towers: [{ name: 'Tower X', floors: 2 }], stageReached: 'TD', services: ['Structural'] }, 200, 'PUT');
  // Saving the same configuration again changes nothing.
  assert.equal((await call('admin', `/api/area/config/${f.project}`, { method: 'PUT', body: saved.item })).status, 200);
  assert.equal(await AreaAudit.countDocuments({ action: { $regex: /^Configuration/ } }), 2);

  assert.deepEqual((await get('tl')).body.projects.map((p) => p._id), [f.project], 'a TL sees only their own projects');
  assert.equal((await get('admin')).body.projects.length, 2);
});

test('Who enters which stage; location, duplicates and validation', async () => {
  const cd = tower({ stage: 'CD', service: 'Structural', level: 'L1', levelTo: 'L3', area: 4000 });
  assert.match((await write('tl', '/entries', cd, 403)).message, /Only Admin/);
  const made = await write('admin', '/entries', cd, 201);
  assert.match(made.item.entryId, /^AR-\d{4}$/);
  assert.deepEqual([made.item.level, made.item.floors, made.item.levels], ['L1–L3', 3, ['L1', 'L2', 'L3']]);
  await write('admin', '/entries', tower({ stage: 'TD', service: 'Structural', level: 'L1', area: 1 }), 403);
  await write('tl', '/entries', tower({ stage: 'TD', service: 'Electrical', level: 'L1', area: 1 }), 403);
  await write('tl', '/entries', tower({ stage: 'Construction', service: 'Structural', level: 'L1', area: 1, period: month }), 403);
  await write('qseng', '/entries', tower({ stage: 'TD', service: 'Structural', level: 'L1', area: 1 }), 403);
  await write('tl', '/entries', tower({ project: f.other, stage: 'TD', service: 'Structural', structure: 'Tower X', level: 'L1', area: 1 }), 404);

  const base = tower({ stage: 'TD', service: 'Structural', level: 'L1', levelTo: 'L3' });
  await write('tl', '/entries', { ...base, area: -5 }, 400);
  await write('tl', '/entries', { ...base, area: 0 }, 400);
  await write('tl', '/entries', { ...base, area: 100, status: 'approved' }, 400);
  await write('tl', '/entries', { ...base, area: 100, levelTo: 'L9' }, 400);
  await write('tl', '/entries', { ...base, area: 100, structure: 'Tower Z' }, 400);
  await write('tl', '/entries', { ...base, area: 100, level: 'All levels', levelTo: '' }, 400);
  await write('tl', '/entries', { ...base, area: 100, subcategory: 'STP' }, 400);
  const incomplete = await write('tl', '/entries', { ...base, area: 4100, drawingNo: '' }, 201);
  assert.deepEqual(incomplete.missing, ['Drawing number'], 'missing fields do not block saving');
  tdRange = incomplete.item;
  assert.equal(tdRange.enteredByName, 'Test tl');

  const dup = await write('tl', '/entries', { ...base, area: 4100 }, 409);
  assert.equal(dup.duplicateOf, tdRange.entryId);
  const second = await write('tl', '/entries', { ...base, area: 4100, confirmDuplicate: true }, 201);

  // Delete draft: archived, not erased.
  await write('eletl', `/entries/${second.item._id}`, null, 404, 'DELETE');
  await write('qseng', `/entries/${second.item._id}`, null, 404, 'DELETE');
  const gone = await write('tl', `/entries/${second.item._id}`, null, 200, 'DELETE');
  assert.equal(gone.item.archived, true);
  assert.ok((await get('tl')).body.entries.some((e) => e.entryId === second.item.entryId && e.archived));

  await write('eletl', '/entries', tower({ stage: 'TD', service: 'Electrical', level: 'L1', area: 900, remarks: 'ELECTRICAL-ONLY' }), 201);
  const qs = await write('qseng', '/entries', tower({ stage: 'TD', service: 'QS', level: 'All levels', subcategory: 'BOQ take-off (all levels)', area: 12000, measRef: 'MB-1', remarks: 'QS-ONLY' }), 201);
  assert.equal(qs.item.floors, 1);
  assert.deepEqual(qs.item.levels, ['G', 'L1', 'L2', 'L3', 'Terrace']);
});

test('Submission is blocked until the checklist passes, then locked; return, resubmit, approve', async () => {
  const blocked = await write('tl', '/submissions/submit', sub('TD', 'Structural'), 409);
  const failed = blocked.checklist.filter((c) => !c.ok).map((c) => c.text);
  assert.ok(failed.some((t) => /missing mandatory/.test(t)));
  assert.ok(failed.some((t) => /No entries yet for: Basement/.test(t)));
  assert.equal((await get('tl')).body.submissions.length, 0, 'a blocked submission leaves nothing behind');
  assert.ok((await get('tl')).body.entries.every((e) => e.status === 'draft'));

  await write('tl', `/entries/${tdRange._id}`, { drawingNo: 'DT-TD-101' }, 200, 'PUT');
  tdBasement = (await write('tl', '/entries', basement({ stage: 'TD', service: 'Structural', area: 6000 }), 201)).item;
  await write('eletl', '/submissions/submit', sub('TD', 'Structural'), 403);
  await write('admin', '/submissions/submit', sub('TD', 'Structural'), 403);
  await write('tl', '/submissions/submit', sub('TD', 'Structural', { period: month }), 400);

  // Two clicks at once give one submission.
  const both = await Promise.all([1, 2].map(() => call('tl', '/api/area/submissions/submit', { method: 'POST', body: sub('TD', 'Structural') })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], JSON.stringify(both.map((r) => r.body)));
  assert.ok((await bell('admin')).some((n) => n.title === 'Area submission awaiting review' && n.link.view === 'area-sft'));

  await write('tl', `/entries/${tdRange._id}`, { area: 1 }, 409, 'PUT');
  await write('tl', `/entries/${tdRange._id}`, null, 409, 'DELETE');
  await write('tl', '/entries', basement({ stage: 'TD', service: 'Structural', subcategory: 'Driveways and circulation', area: 1 }), 409);
  await write('tl', '/entries', basement({ project: f.project.toUpperCase(), stage: 'TD', service: 'Structural', subcategory: 'Driveways and circulation', area: 1 }), 409);
  await write('tl', '/submissions/submit', sub('TD', 'Structural'), 409);

  await write('tl', '/submissions/approve', sub('TD', 'Structural'), 403);
  await write('qshead', '/submissions/approve', sub('TD', 'Structural'), 403);
  await write('admin', '/submissions/return', sub('TD', 'Structural'), 400);
  const back = await write('admin', '/submissions/return', sub('TD', 'Structural', { comment: 'Check the basement area' }), 200);
  assert.equal(back.item.status, 'returned');
  assert.equal(back.item.comment, 'Check the basement area');
  assert.ok((await bell('tl')).some((n) => /returned for correction/.test(n.title)));
  await write('admin', '/submissions/approve', sub('TD', 'Structural'), 409);

  const fixed = await write('tl', `/entries/${tdBasement._id}`, { area: 6200 }, 200, 'PUT');
  assert.equal(fixed.item.status, 'returned');
  const again = await write('tl', '/submissions/submit', sub('TD', 'Structural'), 200);
  assert.equal(again.item.status, 'resubmitted');
  const ok = await write('admin', '/submissions/approve', sub('TD', 'Structural'), 200);
  assert.equal(ok.item.status, 'approved');
  assert.deepEqual(ok.item.history.map((h) => h.action), ['Submitted', 'Returned for correction', 'Resubmitted', 'Approved']);
  const rows = (await get('tl')).body.entries.filter((e) => e.stage === 'TD' && !e.archived);
  assert.ok(rows.length === 2 && rows.every((e) => e.status === 'approved' && e.approvedAt));
  tdBasement = rows.find((e) => e.structure === 'Basement');
  await write('admin', '/submissions/reopen', sub('TD', 'Structural', { comment: 'x' }), 409);
});

test('Approved records change only through an authorised request', async () => {
  await write('tl', `/entries/${tdBasement._id}`, { area: 1 }, 409, 'PUT');
  await write('admin', `/entries/${tdBasement._id}`, { area: 1 }, 409, 'PUT');
  const ask = { entryId: tdBasement.entryId, type: 'correction', reason: 'Wrong area', proposed: { area: 6500 } };
  await write('eletl', '/requests', ask, 404);
  await write('admin', '/requests', ask, 403);
  await write('tl', '/requests', { ...ask, reason: 'Other' }, 400);
  await write('tl', '/requests', { ...ask, proposed: { area: 6200 } }, 400);
  const made = await write('tl', '/requests', ask, 201);
  assert.equal(made.item.requestId, 'RQ-0001');
  await write('tl', '/requests', ask, 409);
  assert.ok((await bell('admin')).some((n) => /correction request awaiting/.test(n.title)));
  await write('tl', `/requests/${made.item._id}/decide`, { approve: true }, 403);
  await write('qshead', `/requests/${made.item._id}/decide`, { approve: true }, 404);

  const done = await write('admin', `/requests/${made.item._id}/decide`, { approve: true, note: 'Verified' }, 200);
  assert.equal(done.entry.entryId, `${tdBasement.entryId}-r1`);
  assert.deepEqual([done.entry.area, done.entry.status, done.entry.rev, done.entry.prevEntryId], [6500, 'approved', 1, tdBasement.entryId]);
  await write('admin', `/requests/${made.item._id}/decide`, { approve: true }, 409);
  let s = (await get('tl')).body;
  const old = s.entries.find((e) => e.entryId === tdBasement.entryId);
  assert.deepEqual([old.superseded, old.supersededBy, old.area], [true, done.entry.entryId, 6200]);
  assert.ok((await bell('tl')).some((n) => /correction request authorised/.test(n.title)));
  assert.equal(rulesOf(s).designTotal(f.project, 'TD', 'Structural'), 4100 * 3 + 6500);
  await write('tl', '/requests', ask, 409);

  const rejected = await write('tl', '/requests', { entryId: done.entry._id, type: 'archive', reason: 'Duplicate entry' }, 201);
  await write('admin', `/requests/${rejected.item.requestId}/decide`, { approve: false }, 200);
  const archive = await write('tl', '/requests', { entryId: done.entry._id, type: 'archive', reason: 'Duplicate entry' }, 201);
  const archived = await write('admin', `/requests/${archive.item._id}/decide`, { approve: true }, 200);
  assert.equal(archived.entry.archived, true);
  s = (await get('tl')).body;
  assert.equal(rulesOf(s).designTotal(f.project, 'TD', 'Structural'), 4100 * 3, 'archived records leave the totals');
  assert.ok(s.entries.some((e) => e.entryId === done.entry.entryId), 'and stay in the register');
});

test('QS measurement above GFC: reason, QS Head approval, Admin exception, reopen', async () => {
  await write('tl', '/entries', tower({ stage: 'GFC', service: 'Structural', level: 'L1', levelTo: 'L3', area: 4000 }), 201);
  const measured = tower({ stage: 'Construction', service: 'QS', level: 'L1', area: 4300, period: month, measRef: 'MB-7', drawingNo: '', drawingRev: '' });
  await write('qseng', '/entries', { ...measured, period: '2099-01' }, 400);
  await write('qseng', '/entries', { ...measured, period: '' }, 400);
  await write('qseng', '/entries', { ...measured, levelTo: 'L3' }, 400);
  qsMeasured = (await write('qseng', '/entries', measured, 201)).item;
  const blocked = await write('qseng', '/submissions/submit', sub('Construction', 'QS'), 409);
  assert.ok(blocked.checklist.some((c) => !c.ok && /above GFC need a reason/.test(c.text)));
  await write('qseng', `/entries/${qsMeasured._id}`, { variationReason: 'Balcony extended on site' }, 200, 'PUT');
  await write('qseng', '/submissions/submit', sub('Construction', 'QS'), 200);
  assert.ok((await bell('qshead')).some((n) => n.title === 'Area submission awaiting review'));

  await write('qseng', '/submissions/approve', sub('Construction', 'QS'), 403);
  await write('qahead', '/submissions/approve', sub('Construction', 'QS'), 403);
  await write('qshead', '/submissions/reopen', sub('Construction', 'QS', { comment: 'x' }), 403);
  await write('admin', '/submissions/reopen', sub('Construction', 'QS'), 400);
  const reopened = await write('admin', '/submissions/reopen', sub('Construction', 'QS', { comment: 'Attach the MB page' }), 200);
  assert.equal(reopened.item.status, 'returned');
  await write('qseng', '/submissions/submit', sub('Construction', 'QS'), 200);
  await write('qshead', '/submissions/approve', sub('Construction', 'QS'), 200);

  await write('qshead', `/entries/${qsMeasured._id}/exception`, {}, 403);
  const exc = await write('admin', `/entries/${qsMeasured._id}/exception`, { note: 'Accepted' }, 200);
  assert.equal(exc.item.exception.byName, 'Test admin');
  await write('admin', `/entries/${qsMeasured._id}/exception`, {}, 409);
  await write('admin', `/entries/${tdRange._id}/exception`, {}, 409);
});

test('QA/QC entry raises a Structural discrepancy and RFI in the existing logs', async () => {
  const visit = await SiteVisit.create({ project: f.project, visitId: 'SV-2026-900', visitType: 'Site Visit' });
  const elsewhere = await SiteVisit.create({ project: f.other, visitId: 'SV-2026-901', visitType: 'Site Visit' });
  const s = (await get('qaeng')).body;
  assert.deepEqual(s.siteVisits.map((v) => v.visitId), ['SV-2026-900']);
  assert.deepEqual((await get('qseng')).body.siteVisits, []);
  const body = tower({ stage: 'Construction', service: 'QA/QC', level: 'L1', period: month, area: 4290, qcArea: 4280, detail: 'Checked with total station', measRef: 'QA-1', drawingNo: '', drawingRev: '', siteVisit: String(visit._id), discrepancy: { issue: 'Slab edge beyond the GFC outline', severity: 'Major', raiseRfi: true } });
  await write('qaeng', '/entries', { ...body, siteVisit: String(elsewhere._id) }, 400);
  await write('tl', '/entries', tower({ stage: 'GFC', service: 'Structural', level: 'G', area: 10, discrepancy: { issue: 'x' } }), 403);
  await write('qseng', '/entries', body, 403);
  const made = await write('qaeng', '/entries', body, 201);
  assert.equal(made.item.siteVisitNo, 'SV-2026-900');
  const disc = await Discrepancy.findById(made.item.discrepancy).lean();
  assert.equal(disc.discId, made.item.discrepancyNo);
  const seen = await call('qaeng', '/api/area/state');
  assert.equal(seen.body.entries.find((e) => e._id === made.item._id).discrepancyStatus, 'Open');
  assert.deepEqual([String(disc.project), disc.discipline, disc.severity, disc.status, disc.qaqc], [f.project, 'Structural', 'High', 'Open', true]);
  const rfi = await Rfi.findById(made.item.rfi).lean();
  assert.equal(rfi.rfiNo, made.item.rfiNo);
  assert.deepEqual([rfi.team, rfi.assignedTo, String(rfi.assignedLead)], ['Structural', 'Test tl Workflow', f.cast.tl.employee]);
  assert.ok((await bell('tl')).some((n) => /Structural area discrepancy/.test(n.title)));
  await write('qaeng', `/entries/${made.item._id}`, { discrepancy: { issue: 'again' } }, 409, 'PUT');

  await write('qaeng', '/submissions/submit', sub('Construction', 'QA/QC'), 200);
  await write('qaeng', '/submissions/approve', sub('Construction', 'QA/QC'), 403);
  await write('qshead', '/submissions/approve', sub('Construction', 'QA/QC'), 403);
  await write('qahead', '/submissions/approve', sub('Construction', 'QA/QC'), 200);
});

test('State never hands another department its records', async () => {
  const [str, ele, qs, qa, lead] = await Promise.all(['tl', 'eletl', 'qseng', 'qaeng', 'td'].map(async (w) => (await get(w)).body));
  const only = (s, service) => {
    for (const list of ['entries', 'submissions', 'requests']) assert.ok(s[list].every((x) => x.service === service), `${service} ${list}`);
    assert.ok(s.audit.every((x) => x.service === service || x.service === null), `${service} audit`);
  };
  only(str, 'Structural'); only(ele, 'Electrical'); only(qs, 'QS'); only(qa, 'QA/QC');
  assert.equal(str.references.length + ele.references.length + lead.references.length, 0);
  assert.equal(ele.entries.length, 1);
  assert.ok(qs.references.length && qs.references.every((r) => r.service === 'Structural' && r.stage !== 'Construction'));
  assert.ok(qa.references.some((r) => r.service === 'QS' && r.stage === 'Construction'));
  assert.ok(qa.references.every((r) => r.service === 'Structural' || (r.service === 'QS' && r.stage === 'Construction')));
  for (const r of [...qs.references, ...qa.references]) {
    assert.equal(r.reference, true);
    for (const key of ['_id', 'enteredBy', 'enteredByName', 'modifiedByName', 'remarks', 'measRef', 'boqRef', 'variationReason', 'discrepancy', 'detail']) assert.equal(r[key], undefined, key);
    assert.deepEqual(r.exception ?? {}, {}, 'only that an exception exists, not who or why');
  }
  assert.doesNotMatch(JSON.stringify(str), /ELECTRICAL-ONLY|QS-ONLY/);
  assert.doesNotMatch(JSON.stringify(qs), /ELECTRICAL-ONLY/);
  assert.deepEqual(new Set(lead.entries.map((e) => e.service)), new Set(['Structural', 'Electrical', 'QS', 'QA/QC']));
  // The figures the page computes from that state.
  assert.equal(rulesOf(qa).gfcArea(f.project, 'Tower A', 'L1'), 4000);
  assert.equal(rulesOf(qa).reconcile(f.project).total, 4300);
});

test('Variations: who may add and edit at each stage, history old to new', async () => {
  const v = (over) => ({ project: f.project, stage: 'TD', structure: 'Tower A', level: 'L1', category: 'Towers', subcategory: 'Typical floors', revisedArea: 4250, reason: 'Balcony added', ...over });
  await write('tl', '/variations', v({ stage: 'CD' }), 403);
  await write('qseng', '/variations', v({ stage: 'CD' }), 403);
  await write('qaeng', '/variations', v({ stage: 'TD' }), 403);
  await write('tl', '/variations', v({ stage: 'Construction' }), 403);
  await write('tl', '/variations', v({ reason: '' }), 400);
  await write('tl', '/variations', v({ revisedArea: 0 }), 400);
  await write('tl', '/variations', v({ project: f.other }), 404);

  const prev = await call('tl', `/api/area/previous-area?project=${f.project}&stage=TD&structure=Tower%20A&level=L1&subcategory=Typical%20floors`);
  assert.deepEqual(prev.body, { previousArea: 4100 });
  for (const who of ['td', 'qaeng']) assert.equal((await call(who, `/api/area/previous-area?project=${f.project}&stage=TD&structure=Tower%20A&level=L1&subcategory=Typical%20floors`)).status, 403, who);
  const before = (await get('admin')).body.entries.length;
  const made = (await write('tl', '/variations', v({ intimatedRole: 'Admin', intimatedBy: 'Someone else' }), 201)).item;
  assert.deepEqual([made.variationId, made.intimatedRole, made.intimatedBy, made.department, made.previousArea], ['VAR-0001', 'PTL', 'Test tl', 'Structural', 4100]);
  assert.equal((await get('admin')).body.entries.length, before, 'a variation does not change area entries');
  assert.ok((await bell('admin')).some((n) => /New TD variation from PTL/.test(n.title)));

  // Other departments' PTL rows are hidden from a PTL; everyone else can view.
  assert.equal((await get('eletl')).body.variations.length, 0);
  assert.equal((await get('qaeng')).body.variations.length, 1);
  await write('eletl', `/variations/${made._id}`, { revisedArea: 1 }, 404, 'PUT');
  await write('qseng', `/variations/${made._id}`, { revisedArea: 1 }, 403, 'PUT');
  await write('qaeng', `/variations/${made._id}`, { revisedArea: 1 }, 403, 'PUT');
  await write('tl', `/variations/${made._id}`, { stage: 'GFC' }, 400, 'PUT');

  const edited = (await write('tl', `/variations/${made._id}`, { revisedArea: 4300 }, 200, 'PUT')).item;
  assert.deepEqual(edited.history.map((h) => h.action), ['Added', 'Updated']);
  assert.deepEqual(edited.history[1].changes, [{ field: 'Revised area', from: '4,250', to: '4,300' }]);
  const byAdmin = (await write('admin', `/variations/${made.variationId}`, { remarks: 'Checked' }, 200, 'PUT')).item;
  assert.deepEqual([byAdmin.intimatedRole, byAdmin.intimatedBy, byAdmin.updatedByName], ['PTL', 'Test tl', 'Test admin']);

  await write('admin', '/variations', v({ stage: 'CD', previousArea: 1, intimatedRole: 'QS', intimatedBy: 'QS team' }), 400);
  await write('admin', '/variations', v({ previousArea: 1 }), 400);
  const cd = (await write('admin', '/variations', v({ stage: 'CD', intimatedRole: 'Admin' }), 201)).item;
  assert.equal(cd.intimatedBy, 'Test admin');
  const forQs = (await write('admin', '/variations', v({ stage: 'GFC', intimatedRole: 'QS', intimatedBy: 'Bebi Pujar' }), 201)).item;
  assert.equal(forQs.department, null);
  assert.ok((await bell('qseng')).some((n) => n.title === 'Variation recorded from your intimation'));
  await write('qseng', `/variations/${forQs._id}`, { reference: 'DT-GFC-1' }, 200, 'PUT');
  await write('tl', `/variations/${forQs._id}`, { reference: 'x' }, 403, 'PUT');
});

test('Structures and services with records cannot be removed; history is append-only', async () => {
  const { configs } = (await get('admin')).body;
  const config = configs[f.project];
  const put = (over) => write('admin', `/config/${f.project}`, { ...config, ...over }, 409, 'PUT');
  assert.match((await put({ towers: [{ name: 'Tower B', floors: 3 }] })).message, /Tower A/);
  assert.match((await put({ towers: [{ name: 'Tower A', floors: 2 }] })).message, /Tower A L3/);
  assert.match((await put({ services: ['Structural', 'QS', 'QA/QC'] })).message, /Electrical/);
  await write('admin', `/config/${f.project}`, { towers: [...config.towers, { name: 'Tower B', floors: 2 }] }, 200, 'PUT');

  await assert.rejects(AreaAudit.updateMany({}, { reason: 'x' }));
  await assert.rejects(AreaAudit.deleteMany({}));
  const actions = new Set((await get('admin')).body.audit.map((a) => a.action));
  for (const a of ['Configuration created', 'Configuration changed', 'Entry created', 'Entry updated', 'Draft deleted', 'Submitted', 'Resubmitted', 'Approved', 'Returned for correction', 'Reopened',
    'Correction requested', 'Correction request authorised', 'Archive requested', 'Archive request authorised', 'Archive request rejected', 'Variation exception authorised', 'Discrepancy raised', 'Variation added', 'Variation updated']) {
    assert.ok(actions.has(a), `history has "${a}"`);
  }
});
