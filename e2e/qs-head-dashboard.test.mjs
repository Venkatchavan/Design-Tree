import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { startLocalFixture } from './local-fixture.mjs';

// 15 Dec 2026: QS Head dashboard (structural quantity surveying / BOQ only).
// Head allocates to a QS Team Lead + engineers; engineer prepares the BOQ; the
// Team Lead reviews and forwards; the Head returns (remarks mandatory) or
// approves; versions are compared; the approved BOQ is downloaded; follow-ups,
// escalation, coordination, access scoping and the no-BBS rule are covered.
let f;
const cookies = {};
const api = (path) => import(pathToFileURL(resolve(import.meta.dirname, '../api', path)).href);
const call = async (who, path, { method = 'GET', body } = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const raw = (who, path) => fetch(f.base + path, { headers: { Cookie: cookies[who] } });
const upload = async (who, path, fields, fileName = 'boq.xlsx', method = 'POST') => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('files', new Blob(['quantities']), fileName);
  const r = await fetch(f.base + path, { method, headers: { Cookie: cookies[who] }, body: form });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const login = async (key) => {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
  assert.equal(r.status, 200, `Login ${key}`);
  cookies[key] = r.headers.get('set-cookie').split(';')[0];
};
const bell = async (who) => (await call(who, '/api/notifications')).body.items ?? [];
const card = (dash, key) => dash.body.cards.find((c) => c.key === key).count;
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

let alloc1; let alloc2; let boq1; let boq2;

before(async () => {
  f = await startLocalFixture();
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  const extra = [
    ['qshead', { firstName: 'Sumathi', lastName: 'K R', designation: 'Principal Team Lead - QS', department: 'QS' }, 'team_lead'],
    ['qstl', { firstName: 'Tara', lastName: 'Lead', designation: 'Team Lead - QS', department: 'QS' }, 'qs'],
    ['qseng', { firstName: 'Bebi', lastName: 'Pujar', designation: 'Engineer - QS', department: 'QS' }, 'qs'],
    ['qseng2', { firstName: 'Other', lastName: 'Engineer', designation: 'Engineer - QS', department: 'QS' }, 'qs'],
  ];
  for (const [key, emp, role] of extra) {
    const e = await Employee.create({ empId: `TEST-${key}`, branch: 'Test HQ', ...emp });
    const u = await User.create({ name: `${emp.firstName} ${emp.lastName}`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  for (const key of ['td', 'tl', 'dmh', 'engineer', 'qshead', 'qstl', 'qseng', 'qseng2']) await login(key);
});
after(async () => { await f?.stop(); });

test('Head allocates to a Team Lead and engineers, with filters and the nine cards', async () => {
  const meta = await call('tl', '/api/qs-allocations/meta');
  const qsHead = meta.body.qsHeads[0]._id;
  const c1 = await call('tl', '/api/qs-allocations', { method: 'POST', body: { project: f.project, stage: 'GFC', scope: 'Structural BOQ as per GFC set', qsHead } });
  assert.equal(c1.status, 201);
  alloc1 = c1.body.item._id;
  const c2 = await call('td', '/api/qs-allocations', { method: 'POST', body: { project: f.other, stage: 'Tender', scope: 'Tender BOQ', qsHead } });
  assert.equal(c2.status, 201);
  alloc2 = c2.body.item._id;

  assert.equal((await call('engineer', '/api/qs-head/dashboard')).status, 403, 'non-QS user');
  assert.equal((await call('engineer', '/api/qs-head/meta')).status, 403);

  const dash = await call('qshead', '/api/qs-head/dashboard');
  assert.equal(dash.status, 200);
  assert.equal(dash.body.level, 'head');
  assert.deepEqual(dash.body.cards.map((c) => c.label), [
    'Total Projects Allotted', 'Projects Yet to be Allocated', 'BOQ Preparation - In Progress', 'BOQ Pending for Review', 'BOQ Pending for Approval',
    'Revision Required', 'Approved BOQs', 'Overdue Projects', 'Completed Projects',
  ]);
  assert.equal(card(dash, 'total'), 2);
  assert.equal(card(dash, 'yetToAllocate'), 2);
  assert.equal(dash.body.items[0].displayStatus, 'Yet to be assigned');
  assert.equal(dash.body.items.find((i) => i._id === alloc1).workOrderNo, 'TEST-ASSIGNED');

  const meta2 = await call('qshead', '/api/qs-head/meta');
  assert.ok(meta2.body.teamLeads.some((p) => p._id === f.cast.qstl.employee));
  assert.ok(meta2.body.escalateTo.some((p) => p._id === f.cast.dmh.user));
  assert.ok(meta2.body.elements.includes('Shear wall'));

  // Allocation rules.
  const base = { qsTeamLead: f.cast.qstl.employee, engineers: [f.cast.qseng.employee], priority: 'High', targetSubmissionDate: day(10), remarks: 'Start with the foundation' };
  const url = `/api/qs-head/allocations/${alloc1}/assign`;
  assert.equal((await call('qstl', url, { method: 'POST', body: base })).status, 403, 'Team Lead cannot allocate');
  assert.equal((await call('qshead', url, { method: 'POST', body: { ...base, targetSubmissionDate: undefined } })).status, 400, 'target date required');
  assert.equal((await call('qshead', url, { method: 'POST', body: { ...base, engineers: [] } })).status, 400);
  assert.equal((await call('qshead', url, { method: 'POST', body: { ...base, engineers: [f.cast.qstl.employee] } })).status, 400, 'TL not an engineer');
  assert.equal((await call('qshead', url, { method: 'POST', body: { ...base, engineers: [f.cast.engineer.employee] } })).status, 400, 'QS members only');
  const ok = await call('qshead', url, { method: 'POST', body: base });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.item.status, 'Not Started');
  assert.equal(ok.body.item.teamLead.name, 'Tara Lead');
  assert.equal(ok.body.item.priority, 'High');
  assert.deepEqual(ok.body.item.engineers.map((e) => e.name), ['Bebi Pujar']);

  assert.ok((await bell('qstl')).some((n) => /allocated to you/i.test(n.title)), 'new project allocation notice');
  assert.ok((await bell('qseng')).some((n) => /New QS task/.test(n.title)), 'new task assignment notice');

  const after1 = await call('qshead', '/api/qs-head/dashboard');
  assert.equal(card(after1, 'yetToAllocate'), 1);
  assert.equal((await call('qshead', `/api/qs-head/dashboard?card=yetToAllocate`)).body.items.length, 1);
  assert.equal((await call('qshead', `/api/qs-head/dashboard?card=bogus`)).status, 400);
  assert.equal((await call('qshead', `/api/qs-head/dashboard?branch=Test HQ&stage=GFC&tl=${f.cast.qstl.employee}&engineer=${f.cast.qseng.employee}&status=Not Started`)).body.items.length, 1);
  assert.equal((await call('qshead', `/api/qs-head/dashboard?branch=Nowhere`)).body.items.length, 0);
  assert.equal((await call('qshead', `/api/qs-head/dashboard?project=${f.project}`)).body.items.length, 1);
  assert.equal((await call('qshead', `/api/qs-head/dashboard?from=${day(9)}&to=${day(11)}`)).body.items.length, 1);

  // Reassign to another engineer is logged.
  const re = await call('qshead', url, { method: 'POST', body: { ...base, engineers: [f.cast.qseng.employee, f.cast.qseng2.employee] } });
  assert.equal(re.status, 200);
  assert.equal(re.body.item.engineers.length, 2);
  const re2 = await call('qshead', url, { method: 'POST', body: base });
  assert.equal(re2.body.item.engineers.length, 1);
  const det = await call('qshead', `/api/qs-head/allocations/${alloc1}`);
  assert.ok(det.body.log.some((l) => l.action === 'Reassigned'));
  assert.equal(det.body.activities.length, 18, 'structural quantity estimation + BOQ preparation checklist');
  assert.ok(det.body.followUps.some((x) => x.auto && x.stage === 'BOQ submission'), 'automatic follow-up at allocation');
});

test('Access: Team Lead sees own team, engineer own projects, others none; directors read only', async () => {
  const lead = await call('qstl', '/api/qs-head/dashboard');
  assert.equal(lead.status, 200);
  assert.equal(lead.body.level, 'tl');
  assert.deepEqual(lead.body.items.map((i) => i._id), [alloc1]);
  const eng = await call('qseng', '/api/qs-head/dashboard');
  assert.equal(eng.body.level, 'engineer');
  assert.deepEqual(eng.body.items.map((i) => i._id), [alloc1]);
  assert.equal((await call('qseng2', '/api/qs-head/dashboard')).body.items.length, 0, 'engineer not on it');
  assert.equal((await call('qseng2', `/api/qs-head/allocations/${alloc1}`)).status, 404);
  assert.equal((await call('qstl', `/api/qs-head/allocations/${alloc2}`)).status, 404, 'unassigned project is not in the TL scope');
  assert.equal((await call('qstl', '/api/qs-head/meta')).body.teamLeads.length, 0);
  assert.equal((await call('qseng', `/api/qs-head/allocations/${alloc1}/hold`, { method: 'POST', body: { reason: 'x' } })).status, 403);
  // DMH (escalation recipient) reads everything, writes nothing.
  assert.equal((await call('dmh', '/api/qs-head/dashboard')).body.items.length, 2);
  assert.equal((await call('dmh', `/api/qs-head/allocations/${alloc1}/assign`, { method: 'POST', body: {} })).status, 403);
  assert.equal((await call('dmh', `/api/qs-head/allocations/${alloc1}/boq`, { method: 'POST' })).status, 403);
});

test('Activities: element-wise quantity and BOQ activity tracking', async () => {
  const u = `/api/qs-head/allocations/${alloc1}/activities`;
  assert.equal((await call('qseng2', `${u}/concrete`, { method: 'PUT', body: { status: 'Completed' } })).status, 404);
  assert.equal((await call('qseng', `${u}/nope`, { method: 'PUT', body: { status: 'Completed' } })).status, 404);
  assert.equal((await call('qseng', `${u}/concrete`, { method: 'PUT', body: { status: 'Bad' } })).status, 400);
  const r = await call('qseng', `${u}/concrete`, { method: 'PUT', body: { status: 'Completed', quantity: 420.5, unit: 'm3', remarks: 'Raft and columns' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'In Progress', 'first activity moves the project to In Progress');
  assert.equal(r.body.activities.find((a) => a.key === 'concrete').quantity, 420.5);
  assert.equal(r.body.completion.done, 1);
  assert.equal((await call('qshead', '/api/qs-head/dashboard')).body.items.find((i) => i._id === alloc1).completion.done, 1);
});

test('Engineer -> Team Lead -> Head -> approval, with mandatory return remarks and revisions', async () => {
  // Hold blocks the BOQ.
  assert.equal((await call('qshead', `/api/qs-head/allocations/${alloc1}/hold`, { method: 'POST', body: {} })).status, 400, 'hold reason required');
  assert.equal((await call('qshead', `/api/qs-head/allocations/${alloc1}/hold`, { method: 'POST', body: { reason: 'Awaiting GFC set' } })).status, 200);
  assert.equal((await call('qseng', `/api/qs-head/allocations/${alloc1}/boq`, { method: 'POST' })).status, 409);
  assert.equal((await call('qshead', `/api/qs-head/allocations/${alloc1}/resume`, { method: 'POST' })).status, 200);

  assert.equal((await call('qstl', `/api/qs-head/allocations/${alloc1}/boq`, { method: 'POST' })).status, 403, 'only engineers prepare the BOQ');
  const c = await call('qseng', `/api/qs-head/allocations/${alloc1}/boq`, { method: 'POST' });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  boq1 = c.body.item._id;
  assert.equal(c.body.item.version, 1);
  assert.equal(c.body.item.status, 'Draft');
  assert.equal((await call('qseng', `/api/qs-head/allocations/${alloc1}/boq`, { method: 'POST' })).status, 409, 'one open draft');
  assert.equal((await call('qseng', `/api/qs-head/boq/${boq1}/submit`, { method: 'POST', body: {} })).status, 400, 'breakup required');
  assert.equal((await call('qseng', `/api/qs-head/boq/${boq1}`, { method: 'PUT', body: { elements: [{ element: 'Pile', item: 'x', quantity: 1 }] } })).status, 400);
  assert.equal((await call('qstl', `/api/qs-head/boq/${boq1}`, { method: 'PUT', body: { remarks: 'x' } })).status, 403);

  const elements = [
    { element: 'Concrete', item: 'M30 raft', unit: 'm3', quantity: 400 },
    { element: 'Column', item: 'C1 columns', unit: 'm3', quantity: 80 },
    { element: 'Formwork', item: 'Column shuttering', unit: 'm2', quantity: 900 },
    { element: 'Staircase', item: 'Main stair', unit: 'm3', quantity: 12 },
  ];
  const put = await call('qseng', `/api/qs-head/boq/${boq1}`, { method: 'PUT', body: { elements, drawingVerified: true, reconciled: true, remarks: 'First issue' } });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  assert.equal(put.body.item.totals.length, 4);
  const up = await upload('qseng', `/api/qs-head/boq/${boq1}/files`, { category: 'BOQ Excel files' });
  assert.equal(up.status, 201, JSON.stringify(up.body));
  assert.equal(up.body.item.files.length, 1);
  assert.equal(up.body.item.files[0].file, undefined, 'stored path is not exposed');
  assert.equal((await upload('qseng', `/api/qs-head/boq/${boq1}/files`, { category: 'Nonsense' })).status, 400);
  assert.equal((await call('qseng', `/api/qs-head/boq/${boq1}/download`)).status, 409, 'only approved BOQs download');

  const sub = await call('qseng', `/api/qs-head/boq/${boq1}/submit`, { method: 'POST', body: {} });
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  assert.equal(sub.body.status, 'Submitted for Review');
  assert.equal(sub.body.item.status, 'With QS Team Lead');
  assert.ok((await bell('qstl')).some((n) => /submitted for review/i.test(n.title)), 'BOQ submitted notification');
  assert.equal((await call('qseng', `/api/qs-head/boq/${boq1}`, { method: 'PUT', body: { remarks: 'x' } })).status, 403, 'locked after submit');

  assert.equal((await call('qshead', '/api/qs-head/dashboard')).body.cards.find((c2) => c2.key === 'pendingReview').count, 1);
  assert.equal((await call('qshead', `/api/qs-head/boq/${boq1}/head-review`, { method: 'POST', body: { decision: 'approve' } })).status, 409, 'must pass the Team Lead first');
  assert.equal((await call('qseng', `/api/qs-head/boq/${boq1}/tl-review`, { method: 'POST', body: { decision: 'forward' } })).status, 403);
  assert.equal((await call('qstl', `/api/qs-head/boq/${boq1}/tl-review`, { method: 'POST', body: { decision: 'return' } })).status, 400, 'TL return needs remarks');
  const fwd = await call('qstl', `/api/qs-head/boq/${boq1}/tl-review`, { method: 'POST', body: { decision: 'forward', remarks: 'Checked against drawings' } });
  assert.equal(fwd.status, 200, JSON.stringify(fwd.body));
  assert.equal(fwd.body.status, 'Under Review');
  assert.equal((await call('qshead', '/api/qs-head/dashboard')).body.cards.find((c2) => c2.key === 'pendingApproval').count, 1);
  assert.ok((await bell('qshead')).some((n) => /submitted for approval/i.test(n.title)));

  // Head returns: remarks are mandatory.
  const noRemarks = await call('qshead', `/api/qs-head/boq/${boq1}/head-review`, { method: 'POST', body: { decision: 'return' } });
  assert.equal(noRemarks.status, 400);
  assert.match(noRemarks.body.message, /remarks/i);
  assert.equal((await call('qshead', `/api/qs-head/boq/${boq1}/head-review`, { method: 'POST', body: { decision: 'return', remarks: '   ' } })).status, 400);
  assert.equal((await call('qstl', `/api/qs-head/boq/${boq1}/head-review`, { method: 'POST', body: { decision: 'approve' } })).status, 403);
  const ret = await call('qshead', `/api/qs-head/boq/${boq1}/head-review`, { method: 'POST', body: { decision: 'return', remarks: 'Staircase quantity is missing the landing' } });
  assert.equal(ret.status, 200, JSON.stringify(ret.body));
  assert.equal(ret.body.status, 'Revision Required');
  assert.equal(ret.body.item.status, 'Returned by Head');
  assert.ok((await bell('qseng')).some((n) => /Revision requested/.test(n.title)), 'revision requested notice');
  assert.equal((await call('qshead', '/api/qs-head/dashboard?card=revisionRequired')).body.items.length, 1);

  // Resubmit as v2 (starts from v1), change quantities, add and drop items.
  const v2 = await call('qseng', `/api/qs-head/allocations/${alloc1}/boq`, { method: 'POST' });
  assert.equal(v2.status, 201);
  boq2 = v2.body.item._id;
  assert.equal(v2.body.item.version, 2);
  assert.equal(v2.body.item.elements.length, 4, 'copied from v1');
  const elements2 = [
    { element: 'Concrete', item: 'M30 raft', unit: 'm3', quantity: 412 },
    { element: 'Column', item: 'C1 columns', unit: 'm3', quantity: 80 },
    { element: 'Staircase', item: 'Main stair', unit: 'm3', quantity: 14 },
    { element: 'Slab', item: 'Ground floor slab', unit: 'm3', quantity: 55 },
  ];
  assert.equal((await call('qseng', `/api/qs-head/boq/${boq2}`, { method: 'PUT', body: { elements: elements2, remarks: 'Landing added' } })).status, 200);
  const re = await call('qseng', `/api/qs-head/boq/${boq2}/submit`, { method: 'POST', body: {} });
  assert.equal(re.body.status, 'Resubmitted');
  assert.ok((await bell('qstl')).some((n) => /resubmitted/i.test(n.title)), 'resubmission notice');
  assert.equal((await call('qstl', `/api/qs-head/boq/${boq2}/tl-review`, { method: 'POST', body: { decision: 'forward' } })).status, 200);

  const ap = await call('qshead', `/api/qs-head/boq/${boq2}/head-review`, { method: 'POST', body: { decision: 'approve', remarks: 'Approved for tender' } });
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  assert.equal(ap.body.status, 'Approved');
  assert.ok((await bell('qseng')).some((n) => /BOQ approved/.test(n.title)), 'final approval notice');
  assert.ok((await bell('tl')).some((n) => /BOQ approved/.test(n.title)), 'allocator told');
  assert.equal((await call('qseng', `/api/qs-head/allocations/${alloc1}/boq`, { method: 'POST' })).status, 409, 'approved');
});

test('Compare versions, revision history, approved download, completion', async () => {
  const cmp = await call('qshead', `/api/qs-head/allocations/${alloc1}/compare`);
  assert.equal(cmp.status, 200, JSON.stringify(cmp.body));
  assert.equal(cmp.body.from.version, 1);
  assert.equal(cmp.body.to.version, 2);
  const row = (item) => cmp.body.rows.find((r) => r.item === item);
  assert.deepEqual([row('M30 raft').change, row('M30 raft').delta, row('M30 raft').pct], ['Changed', 12, 3]);
  assert.equal(row('M30 raft').deviation, false, '3% is under the 5% threshold');
  assert.equal(row('Main stair').deviation, true);
  assert.equal(row('C1 columns').change, 'Unchanged');
  assert.equal(row('Column shuttering').change, 'Removed');
  assert.equal(row('Ground floor slab').change, 'Added');
  assert.deepEqual(cmp.body.summary, { added: 1, removed: 1, changed: 2, unchanged: 1, deviations: 3 });
  assert.equal((await call('qseng', `/api/qs-head/allocations/${alloc1}/compare?from=1&to=2`)).status, 200);
  assert.equal((await call('qseng', `/api/qs-head/allocations/${alloc1}/compare?from=1&to=9`)).status, 404);

  const rev = await call('qstl', `/api/qs-head/allocations/${alloc1}/revisions`);
  assert.deepEqual(rev.body.items.map((i) => [i.version, i.status]), [[1, 'Returned by Head'], [2, 'Approved']]);
  assert.equal(rev.body.items[0].headReview.remarks, 'Staircase quantity is missing the landing');
  assert.ok(rev.body.items[1].history.length >= 4);

  const dl = await raw('qshead', `/api/qs-head/boq/${boq2}/download`);
  assert.equal(dl.status, 200);
  assert.match(dl.headers.get('content-type'), /spreadsheetml/);
  assert.ok((await dl.arrayBuffer()).byteLength > 500);
  assert.equal((await raw('qseng', `/api/qs-head/boq/${boq2}/download?format=pdf`)).headers.get('content-type'), 'application/pdf');
  assert.equal((await raw('qseng', `/api/qs-head/boq/${boq1}/download`)).status, 409, 'returned version is not downloadable');
  assert.equal((await raw('qseng2', `/api/qs-head/boq/${boq2}/download`)).status, 404, 'out of scope');

  const det = await call('qshead', `/api/qs-head/allocations/${alloc1}`);
  const docs = det.body.documents;
  assert.ok(docs.some((d) => d.category === 'BOQ Excel files'));
  assert.ok(docs.some((d) => d.category === 'Review comments' && /Staircase/.test(d.note)), 'review comments are kept');
  const fileDoc = docs.find((d) => d.downloadable && d.category === 'BOQ Excel files');
  assert.equal((await raw('qseng', `/api/qs-head/allocations/${alloc1}/files/${fileDoc._id}`)).status, 200);
  assert.equal((await raw('qseng2', `/api/qs-head/allocations/${alloc1}/files/${fileDoc._id}`)).status, 404);

  assert.equal((await call('qstl', `/api/qs-head/allocations/${alloc1}/complete`, { method: 'POST' })).status, 403);
  assert.equal((await call('qshead', `/api/qs-head/allocations/${alloc1}/complete`, { method: 'POST' })).status, 200);
  const dash = await call('qshead', '/api/qs-head/dashboard');
  assert.equal(card(dash, 'approved'), 1);
  assert.equal(card(dash, 'completed'), 1);
  assert.equal((await call('qshead', '/api/qs-head/dashboard?card=completed')).body.items[0]._id, alloc1);
});

test('Pending & follow-ups, automatic log, coordination, documents and alerts', async () => {
  // Second allocation: target date already passed, nothing submitted.
  const body = { qsTeamLead: f.cast.qstl.employee, engineers: [f.cast.qseng.employee], priority: 'Critical', targetSubmissionDate: day(-3) };
  assert.equal((await call('qshead', `/api/qs-head/allocations/${alloc2}/assign`, { method: 'POST', body })).status, 201);
  const dash = await call('qshead', '/api/qs-head/dashboard');
  assert.equal(card(dash, 'overdue'), 1);
  assert.equal(dash.body.items.find((i) => i._id === alloc2).bucket, 'Overdue');

  const coord = await call('qshead', `/api/qs-head/allocations/${alloc2}/coordination`, { method: 'POST', body: { kind: 'Missing drawings', subject: 'Basement retaining wall sections', details: 'Not in the issued set' } });
  assert.equal(coord.status, 201, JSON.stringify(coord.body));
  assert.ok((await bell('td')).some((n) => /QS needs from Structural/.test(n.title)), 'Structural is told');
  assert.equal((await call('qseng2', `/api/qs-head/allocations/${alloc2}/coordination`, { method: 'POST', body: { kind: 'Revised drawings', subject: 'x' } })).status, 404);
  assert.equal((await call('qshead', `/api/qs-head/allocations/${alloc2}/coordination`, { method: 'POST', body: { kind: 'Bogus', subject: 'x' } })).status, 400);

  // A manual follow-up already past due, owned by the engineer.
  assert.equal((await call('qseng', `/api/qs-head/allocations/${alloc2}/follow-ups`, { method: 'POST', body: { due: day(-1), remarks: 'x' } })).status, 403, 'engineers do not add follow-ups');
  const fu = await call('qstl', `/api/qs-head/allocations/${alloc2}/follow-ups`, { method: 'POST', body: { due: day(-1), remarks: 'Chase the structural drawings', owner: f.cast.qseng.employee } });
  assert.equal(fu.status, 201);

  const pend = await call('qshead', '/api/qs-head/pending');
  assert.equal(pend.status, 200);
  const sec = Object.fromEntries(pend.body.sections.map((s) => [s.key, s.count]));
  assert.deepEqual(pend.body.sections.map((s) => s.label), [
    'Projects awaiting allocation', 'BOQ preparation pending', 'BOQs pending with Team Leads', 'BOQs pending with QS Head', 'Revision requests pending',
    'Upcoming submission deadlines', 'Overdue BOQ submissions', 'Projects awaiting structural drawings or design inputs',
  ]);
  assert.equal(sec.boqPending, 1);
  assert.equal(sec.overdueSubmissions, 1);
  assert.equal(sec.awaitingInputs, 1);
  assert.equal(sec.withHead, 0);
  const overdueFu = pend.body.followUps.filter((x) => x.bucket === 'Overdue' && String(x.allocation) === alloc2);
  assert.ok(overdueFu.length >= 1);
  assert.ok(pend.body.followUps.some((x) => String(x.allocation) === alloc1 && x.auto && x.status === 'Done'), 'automatic follow-ups are closed as the workflow moves');
  assert.ok(pend.body.buckets.Completed >= 1);
  const manual = pend.body.followUps.find((x) => !x.auto && String(x.allocation) === alloc2);

  // Action taken + revised deadline (reason required), then close.
  const fuUrl = `/api/qs-head/allocations/${alloc2}/follow-ups/${manual._id}`;
  assert.equal((await call('qstl', fuUrl, { method: 'PUT', body: { revisedDue: day(4) } })).status, 400, 'reason required');
  const rev = await call('qstl', fuUrl, { method: 'PUT', body: { revisedDue: day(4), actionTaken: 'Called the Structural TL' } });
  assert.equal(rev.status, 200, JSON.stringify(rev.body));
  assert.equal(rev.body.followUps.find((x) => String(x._id) === String(manual._id)).bucket, 'Upcoming');

  // Alerts: overdue submission + upcoming + overdue follow-up, each once.
  const { sweep: run, run: hourly } = await api('src/services/qsAlerts.js');
  const before1 = (await bell('qstl')).length;
  const sent = await run();
  assert.ok(sent >= 1);
  const tlBell = await bell('qstl');
  assert.ok(tlBell.length > before1);
  assert.ok(tlBell.some((n) => /BOQ submission overdue/.test(n.title)));
  assert.ok((await bell('qshead')).some((n) => /BOQ submission overdue/.test(n.title)));
  assert.equal(await run(), 0, 'alerts fire once per target date');
  assert.equal(await hourly(), undefined);

  // Coordination resolved with a file; awaiting-inputs clears.
  const cid = coord.body.coordination[0]._id;
  const res = await upload('qshead', `/api/qs-head/allocations/${alloc2}/coordination/${cid}`, { status: 'Resolved', response: 'Sections received', category: 'Structural drawings' }, 'sections.pdf', 'PUT');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal((await call('qshead', '/api/qs-head/pending')).body.sections.find((s) => s.key === 'awaitingInputs').count, 0);
  const docUp = await upload('qseng', `/api/qs-head/allocations/${alloc2}/documents`, { category: 'Quantity calculation sheets', note: 'Retaining wall calcs' }, 'calc.xlsx');
  assert.equal(docUp.status, 201, JSON.stringify(docUp.body));
  assert.ok(docUp.body.documents.some((d) => d.category === 'Quantity calculation sheets'));
  assert.ok(docUp.body.documents.some((d) => d.category === 'Structural drawings' && d.name === 'sections.pdf'));
  assert.equal((await upload('qseng', `/api/qs-head/allocations/${alloc2}/documents`, { category: 'Nope' }, 'calc.xlsx')).status, 400);
  assert.equal((await upload('qseng2', `/api/qs-head/allocations/${alloc2}/documents`, { category: 'Structural drawings' }, 'a.pdf')).status, 404);
});

test('Escalation to the Design Management Head, performance metrics, audit trail', async () => {
  const url = `/api/qs-head/allocations/${alloc2}/escalate`;
  assert.equal((await call('qstl', url, { method: 'POST', body: { to: f.cast.dmh.user, reason: 'Late' } })).status, 403, 'only the Head escalates');
  assert.equal((await call('qshead', url, { method: 'POST', body: { to: f.cast.dmh.user } })).status, 400, 'reason required');
  assert.equal((await call('qshead', url, { method: 'POST', body: { to: f.cast.engineer.user, reason: 'Late' } })).status, 400, 'DMH or Director only');
  const esc = await call('qshead', url, { method: 'POST', body: { to: f.cast.dmh.user, reason: 'Structural drawings are 3 days late' } });
  assert.equal(esc.status, 201, JSON.stringify(esc.body));
  assert.equal(esc.body.escalations[0].toName, 'Test dmh');
  assert.match(esc.body.escalations[0].mail, /Email (sent|queued)/);
  const n = (await bell('dmh')).find((x) => /QS escalation/.test(x.title));
  assert.ok(n, 'escalation notification');
  assert.equal(n.link.view, 'qs-head-dashboard');
  assert.equal((await call('dmh', `/api/qs-head/allocations/${alloc2}`)).status, 200, 'recipient can open it');
  assert.equal((await call('qshead', '/api/qs-head/dashboard')).body.items.find((i) => i._id === alloc2).escalated, true);
  const eid = esc.body.escalations[0]._id;
  assert.equal((await call('qshead', `${url.replace('/escalate', '')}/escalations/${eid}/resolve`, { method: 'POST', body: { resolution: 'Drawings received' } })).status, 200);

  const perf = await call('qshead', '/api/qs-head/performance');
  assert.equal(perf.status, 200);
  assert.equal(perf.body.overall.projects, 2);
  assert.equal(perf.body.overall.completionPct, 50);
  assert.equal(perf.body.overall.delayed, 1, 'alloc2 is past target and unsubmitted');
  assert.equal(perf.body.overall.onTime, 1);
  assert.equal(perf.body.overall.avgRevisions, 1, 'one revision on the one project that has a BOQ');
  assert.equal(typeof perf.body.overall.avgPrepDays, 'number');
  assert.equal(typeof perf.body.overall.avgReviewDays, 'number');
  assert.equal(perf.body.branchWise[0].branch, 'Test HQ');
  assert.equal(perf.body.branchWise[0].projects, 2);
  assert.equal(perf.body.tlWise[0].name, 'Tara Lead');
  const bebi = perf.body.engineerWise.find((e) => e.name === 'Bebi Pujar');
  assert.equal(bebi.assigned, 2);
  assert.equal(bebi.pendingWorkload, 1);
  assert.equal(bebi.boqsSubmitted, 2);
  assert.equal(bebi.approved, 1);
  const own = await call('qseng', '/api/qs-head/performance');
  assert.deepEqual(own.body.engineerWise.map((e) => e.name), ['Bebi Pujar']);
  assert.equal((await call('qseng2', '/api/qs-head/performance')).body.overall.projects, 0);
  assert.equal((await call('qstl', '/api/qs-head/performance')).body.tlWise.length, 1);

  const audit = await call('qshead', '/api/qs-head/audit');
  const actions = audit.body.items.map((i) => i.action);
  for (const a of ['Allocated to QS', 'Allocated to QS Team Lead', 'Reassigned', 'BOQ v1 submitted', 'BOQ v1 returned by QS Head', 'BOQ v2 resubmitted', 'BOQ v2 approved', 'Completed']) {
    assert.ok(actions.includes(a), `audit has "${a}"`);
  }
  assert.ok(audit.body.items.some((i) => i.approval && /returned/.test(i.action)));
  assert.equal((await call('qseng2', '/api/qs-head/audit')).body.items.length, 0);
});

test('Existing QS allocation page still works with the new statuses; no BBS anywhere', async () => {
  const list = await call('qstl', '/api/qs-allocations');
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, 2, 'the Team Lead sees their allocations on the QS Allocation page too');
  const meta = await call('qshead', '/api/qs-allocations/meta');
  for (const s of ['Not Started', 'Submitted for Review', 'Under Review', 'Revision Required', 'Resubmitted', 'Approved', 'On Hold']) assert.ok(meta.body.statuses.includes(s), s);

  const payloads = [
    await call('qshead', '/api/qs-head/meta'), await call('qshead', '/api/qs-head/dashboard'), await call('qshead', `/api/qs-head/allocations/${alloc1}`),
    await call('qshead', '/api/qs-head/pending'), await call('qshead', '/api/qs-head/performance'), await call('qshead', `/api/qs-head/allocations/${alloc1}/compare`),
  ];
  for (const p of payloads) assert.equal(p.status, 200);
  assert.doesNotMatch(JSON.stringify(payloads.map((p) => p.body)), /\bbbs\b|bar bending/i);
  const root = resolve(import.meta.dirname, '..');
  for (const file of [
    'api/src/controllers/qsHead.controller.js', 'api/src/validation/qsHead.schema.js', 'api/src/models/QsBoq.js', 'api/src/routes/qsHead.routes.js',
    'api/src/services/qsAlerts.js', 'web/src/pages/QsHeadDashboardPage.jsx', 'web/src/lib/qsHeadApi.js',
  ]) assert.doesNotMatch(readFileSync(resolve(root, file), 'utf8'), /\bbbs\b|bar bending/i, file);
});
