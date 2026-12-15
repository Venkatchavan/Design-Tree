import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { startLocalFixture } from './local-fixture.mjs';

// 15 Dec 2026: QA/QC Log work (deck slide 6) and the QA/QC Team Lead dashboard
// (deck slide 8 / "DT-MIS - QA/QC TEAM LEAD DASHBOARD" doc), end to end.
let f;
const cookies = {};
const api = (path) => import(pathToFileURL(resolve(import.meta.dirname, '../api', path)).href);
const call = async (who, path, { method = 'GET', body } = {}) => {
  const r = await fetch(f.base + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const upload = async (who, path, parts, fields = {}) => {
  const form = new FormData();
  for (const [name, text] of parts) form.append(name, new Blob([text], { type: 'text/plain' }), `${name}-file.txt`);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const r = await fetch(f.base + path, { method: 'POST', headers: { Cookie: cookies[who] }, body: form });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const raw = async (who, path) => {
  const r = await fetch(f.base + path, { headers: { Cookie: cookies[who] } });
  return { status: r.status, type: r.headers.get('content-type') ?? '', buf: Buffer.from(await r.arrayBuffer()) };
};
const login = async (key) => {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
  assert.equal(r.status, 200, `Login ${key}`);
  cookies[key] = r.headers.get('set-cookie').split(';')[0];
};
const istDay = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + offset * 86400000));

const state = {};
const visitBody = (extra = {}) => ({
  project: f.project, activityType: 'Quality Inspection', date: istDay(), siteArea: 'Block A - level 3 slab', inspectionCategory: 'Structural',
  hoursSpent: 6.5, inspectionStatus: 'Completed', observations: 'Honeycombing on column C4; cover short on beam B12', correctiveActions: 'Rectify with polymer mortar', ...extra,
});

before(async () => {
  f = await startLocalFixture();
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  const extra = [
    ['qatl', 'team_lead', { firstName: 'Arunagiri', lastName: 'S', designation: 'Principal Team Lead - QA/QC', department: 'QA/QC' }],
    ['qaeng1', 'qaqc', { firstName: 'Ravi', lastName: 'Kumar', designation: 'Engineer - QA/QC', department: 'QA/QC' }],
    ['qaeng2', 'qaqc', { firstName: 'Meena', lastName: 'Iyer', designation: 'Engineer - QA/QC', department: 'QA/QC' }],
    ['qahead', 'qaqc_head', { firstName: 'Qa', lastName: 'Head', designation: 'QA/QC Specifications Head', department: 'QA/QC' }],
  ];
  for (const [key, role, emp] of extra) {
    const e = await Employee.create({ empId: `TEST-${key}`, branch: 'Test HQ', ...emp });
    const u = await User.create({ name: `${emp.firstName} ${emp.lastName}`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  for (const key of ['qatl', 'qaeng1', 'qaeng2', 'qahead', 'tl', 'engineer', 'outsider']) await login(key);
});
after(async () => { await f?.stop(); });

test('Team Lead endpoints are for the QA/QC Team Lead only; the lead lands on the dashboard', async () => {
  const boot = await call('qatl', '/api/meta/bootstrap');
  assert.equal(boot.body.home, 'qaqc-tl');
  assert.ok(boot.body.nav.some((n) => n.view === 'qaqc-tl'));
  for (const who of ['qaeng1', 'tl', 'engineer', 'qahead']) {
    assert.equal((await call(who, '/api/qaqc/dashboard')).status, 403, `${who} cannot open the TL dashboard`);
    assert.equal((await call(who, '/api/qaqc/allocations')).status, 403);
    assert.equal((await call(who, '/api/qaqc/reports/project-status')).status, 403);
  }
  assert.equal((await call('qaeng1', '/api/qaqc/follow-ups')).status, 403);
  const dash = await call('qatl', '/api/qaqc/dashboard');
  assert.equal(dash.status, 200);
  assert.deepEqual(dash.body.cards.map((c) => c.key), ['allotted', 'active', 'inspection', 'visits-completed', 'pending-reports', 'pending-approvals', 'open-observations', 'pending-rectifications', 'overdue-followups', 'approved']);
  assert.ok(dash.body.cards.every((c) => c.value === 0));
  const meta = await call('qatl', '/api/qaqc/meta');
  assert.equal(meta.body.isLead, true);
  assert.deepEqual(meta.body.engineers.map((e) => e.name).sort(), ['Arunagiri S', 'Meena Iyer', 'Qa Head', 'Ravi Kumar']);
  assert.ok(meta.body.activityTypes.includes('Follow-up Visit'));
  assert.equal((await call('qaeng1', '/api/qaqc/meta')).body.isLead, false);
});

test('TL allocates projects to engineers; duplicates and non-QA/QC engineers are refused; engineers see only allocated projects', async () => {
  const un = await call('qatl', '/api/qaqc/allocations/unallocated?all=1');
  assert.ok(un.body.items.some((p) => p._id === f.project), 'unallocated list shows the project');
  assert.equal((await call('qaeng1', '/api/qaqc/my/projects')).body.items.length, 0, 'nothing allocated yet');
  assert.equal((await call('qaeng1', `/api/projects/${f.project}`)).status, 404);

  const bad = await call('qatl', '/api/qaqc/allocations', { method: 'POST', body: { project: f.project, engineers: [{ employee: f.cast.engineer.employee }] } });
  assert.equal(bad.status, 400, 'a non QA/QC employee cannot be allocated');
  const none = await call('qatl', '/api/qaqc/allocations', { method: 'POST', body: { project: f.project, engineers: [] } });
  assert.equal(none.status, 400);

  const created = await call('qatl', '/api/qaqc/allocations', { method: 'POST', body: { project: f.project, engineers: [{ employee: f.cast.qaeng1.employee, responsibilities: 'Structural inspections and NCRs' }], targetInspectionDate: istDay(5), location: 'Plot 12, Whitefield' } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  state.alloc = created.body.item;
  assert.equal(state.alloc.status, 'Allocated');
  assert.equal(state.alloc.branch, 'Test HQ');
  assert.equal(state.alloc.engineers[0].name, 'Ravi Kumar');
  assert.equal(state.alloc.history[0].action, 'Allocated');
  const dup = await call('qatl', '/api/qaqc/allocations', { method: 'POST', body: { project: f.project, engineers: [{ employee: f.cast.qaeng2.employee }] } });
  assert.equal(dup.status, 409, 'duplicate active allocation');

  const { Notification } = await api('src/models/Notification.js');
  const note = await Notification.findOne({ users: f.cast.qaeng1.user, type: 'qaqc-allocation' }).lean();
  assert.ok(note, 'allocation notifies the engineer');

  assert.deepEqual((await call('qaeng1', '/api/qaqc/my/projects')).body.items.map((p) => p._id), [f.project]);
  assert.equal((await call('qaeng1', `/api/projects/${f.project}`)).status, 200, 'allocated project opens');
  assert.equal((await call('qaeng2', '/api/qaqc/my/projects')).body.items.length, 0, 'engineer 2 sees only their own allocation');
  assert.equal((await call('qaeng2', `/api/projects/${f.project}`)).status, 404);

  const outside = await call('qaeng1', '/api/qaqc/my/visits', { method: 'POST', body: visitBody({ project: f.other }) });
  assert.equal(outside.status, 403, 'cannot log against a project that is not allocated');

  // Reassign: add a second engineer, then drop the first; history keeps both steps.
  const add = await call('qatl', `/api/qaqc/allocations/${state.alloc._id}`, { method: 'PUT', body: { engineers: [{ employee: f.cast.qaeng1.employee, responsibilities: 'Structural inspections and NCRs' }, { employee: f.cast.qaeng2.employee, responsibilities: 'Audits' }] } });
  assert.equal(add.status, 200);
  assert.equal(add.body.item.engineers.length, 2);
  assert.equal((await call('qaeng2', `/api/projects/${f.project}`)).status, 200);
  const drop = await call('qatl', `/api/qaqc/allocations/${state.alloc._id}`, { method: 'PUT', body: { engineers: [{ employee: f.cast.qaeng1.employee, responsibilities: 'Structural inspections and NCRs' }], note: 'Meena moves to another site' } });
  assert.equal(drop.status, 200);
  assert.deepEqual(drop.body.item.history.map((h) => h.action), ['Allocated', 'Reassigned', 'Reassigned']);
  assert.equal((await call('qaeng2', `/api/projects/${f.project}`)).status, 404, 'removed engineer loses the project');
  const list = await call('qatl', '/api/qaqc/allocations');
  assert.equal(list.body.items.length, 1);
  assert.ok(!(await call('qatl', '/api/qaqc/allocations/unallocated?all=1')).body.items.some((p) => p._id === f.project));
});

test('engineer logs a visit with every slide-6 field, uploads files and submits; the TL returns it, then approves the resubmission', async () => {
  const made = await call('qaeng1', '/api/qaqc/my/visits', { method: 'POST', body: visitBody({ nextFollowUpDate: istDay(4), raiseObservation: { isNcr: true, severity: 'High' } }) });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const v = made.body.item;
  state.visit = v;
  assert.equal(v.approvalStatus, 'Draft');
  assert.equal(v.visitType, 'Quality Inspection', 'visit type mirrors the activity type');
  assert.equal(v.hoursSpent, 6.5);
  assert.equal(v.inspectionCategory, 'Structural');
  assert.match(v.visitId, /^SV-\d{4}-\d{3}$/);
  assert.equal((await call('qatl', '/api/qaqc/allocations')).body.items[0].status, 'Under Inspection', 'first visit moves the allocation to Under Inspection');

  const files = await upload('qaeng1', `/api/qaqc/my/visits/${v._id}/files`, [['photos', 'jpg-bytes'], ['photos', 'jpg-bytes-2'], ['reports', 'report-bytes']]);
  assert.equal(files.status, 200, JSON.stringify(files.body));
  assert.equal(files.body.item.photos.length, 2);
  assert.equal(files.body.item.reports.length, 1);
  const dl = await raw('qaeng1', `/api/qaqc/files/${files.body.item.reports[0].file}`);
  assert.equal(dl.status, 200);
  assert.equal(dl.buf.toString(), 'report-bytes');
  assert.equal((await raw('outsider', `/api/qaqc/files/${files.body.item.reports[0].file}`)).status, 404, 'an unrelated engineer cannot download it');
  assert.equal((await raw('qatl', `/api/qaqc/files/${files.body.item.photos[0]}`)).status, 200, 'the TL can open the photographs');
  assert.equal((await raw('qaeng1', `/api/documents/files/${files.body.item.photos[0]}`)).status, 200, 'photographs also open through the existing documents route');

  // A visit missing hours cannot be submitted.
  const thin = await call('qaeng1', '/api/qaqc/my/visits', { method: 'POST', body: { project: f.project, activityType: 'Site Visit', date: istDay() } });
  assert.equal((await call('qaeng1', `/api/qaqc/my/visits/${thin.body.item._id}/submit`, { method: 'POST' })).status, 400);

  // Nothing pending for the TL until submission.
  assert.equal((await call('qatl', '/api/qaqc/approvals')).body.items.length, 0);
  const sub = await call('qaeng1', `/api/qaqc/my/visits/${v._id}/submit`, { method: 'POST' });
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  assert.equal(sub.body.item.approvalStatus, 'Submitted');
  assert.ok(sub.body.item.submittedAt);
  assert.equal((await call('qaeng1', `/api/qaqc/my/visits/${v._id}`, { method: 'PATCH', body: { hoursSpent: 7 } })).status, 409, 'a submitted report is locked');
  assert.equal((await call('qaeng1', `/api/qaqc/visits/${v._id}/review`, { method: 'POST', body: { action: 'approve' } })).status, 403, 'engineers cannot review');

  const { Notification } = await api('src/models/Notification.js');
  assert.ok(await Notification.findOne({ users: f.cast.qatl.user, type: 'qaqc-approval-pending' }), 'TL is told a report awaits approval');
  assert.ok(await Notification.findOne({ users: f.cast.qatl.user, type: 'qaqc-observation' }), 'TL is told about the NCR');

  const pending = await call('qatl', '/api/qaqc/approvals');
  assert.equal(pending.body.items.length, 1);
  assert.equal(pending.body.items[0].can.review, true);
  assert.equal((await call('qatl', '/api/qaqc/dashboard')).body.cards.find((c) => c.key === 'pending-approvals').value, 1);

  // Return needs remarks; then the engineer corrects and resubmits.
  const noRemarks = await call('qatl', `/api/qaqc/visits/${v._id}/review`, { method: 'POST', body: { action: 'return' } });
  assert.equal(noRemarks.status, 400);
  assert.match(noRemarks.body.message, /remarks/i);
  const returned = await call('qatl', `/api/qaqc/visits/${v._id}/review`, { method: 'POST', body: { action: 'return', remarks: 'Add rebar cover readings for B12.' } });
  assert.equal(returned.status, 200);
  assert.equal(returned.body.item.approvalStatus, 'Returned');
  assert.equal(returned.body.item.reviewRemarks, 'Add rebar cover readings for B12.');
  assert.ok(await Notification.findOne({ users: f.cast.qaeng1.user, type: 'qaqc-returned' }), 'engineer is told it was returned');
  assert.equal((await call('qatl', `/api/qaqc/visits/${v._id}/review`, { method: 'POST', body: { action: 'approve' } })).status, 409, 'only submitted reports are reviewed');

  const fix = await call('qaeng1', `/api/qaqc/my/visits/${v._id}`, { method: 'PATCH', body: { observations: 'Honeycombing on C4; cover on B12 measured 18 mm against 25 mm.' } });
  assert.equal(fix.status, 200);
  const resub = await call('qaeng1', `/api/qaqc/my/visits/${v._id}/submit`, { method: 'POST' });
  assert.equal(resub.body.item.approvalStatus, 'Submitted');
  assert.equal(resub.body.item.revision, 1);

  const approved = await call('qatl', `/api/qaqc/visits/${v._id}/review`, { method: 'POST', body: { action: 'approve', remarks: 'Accepted.' } });
  assert.equal(approved.status, 200);
  const item = approved.body.item;
  assert.equal(item.approvalStatus, 'Approved');
  assert.equal(item.status, 'Approved');
  assert.equal(item.approvedBy.name, 'Arunagiri S');
  assert.ok(item.reviewedAt && item.approvedAt && item.submittedAt);
  assert.deepEqual(item.history.map((h) => h.action), ['Logged', 'Submitted', 'Returned for revision', 'Edited', 'Resubmitted', 'Approved']);
  const detail = await call('qaeng1', `/api/qaqc/visits/${v._id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.observations.length, 1, 'the NCR raised from the visit is linked');
  state.ncr = detail.body.observations[0];
  assert.equal((await call('qaeng2', `/api/qaqc/visits/${v._id}`)).status, 404);
});

test('request information, forward to the QA/QC head, and final approval', async () => {
  const made = await call('qaeng1', '/api/qaqc/my/visits', { method: 'POST', body: visitBody({ activityType: 'Quality Audit', hoursSpent: 3, inspectionCategory: 'MEPF' }) });
  const id = made.body.item._id;
  await call('qaeng1', `/api/qaqc/my/visits/${id}/submit`, { method: 'POST' });
  const info = await call('qatl', `/api/qaqc/visits/${id}/review`, { method: 'POST', body: { action: 'request-info' } });
  assert.equal(info.status, 400, 'additional information needs a note');
  assert.equal((await call('qatl', `/api/qaqc/visits/${id}/review`, { method: 'POST', body: { action: 'request-info', remarks: 'Which pump room?' } })).body.item.approvalStatus, 'Info Requested');
  assert.equal((await call('qaeng1', `/api/qaqc/my/visits/${id}/submit`, { method: 'POST' })).body.item.revision, 1);
  const fwd = await call('qatl', `/api/qaqc/visits/${id}/review`, { method: 'POST', body: { action: 'forward', remarks: 'Needs the Head sign-off' } });
  assert.equal(fwd.status, 200, JSON.stringify(fwd.body));
  assert.equal(fwd.body.item.approvalStatus, 'Forwarded');
  assert.equal((await call('qatl', `/api/qaqc/visits/${id}/head-review`, { method: 'POST', body: { action: 'approve' } })).status, 403, 'the TL cannot give the final approval');
  const queue = await call('qahead', '/api/qaqc/forwarded');
  assert.deepEqual(queue.body.items.map((x) => x._id), [id]);
  assert.equal((await call('qahead', `/api/qaqc/visits/${id}`)).status, 200);
  assert.equal((await call('qahead', `/api/qaqc/visits/${id}/head-review`, { method: 'POST', body: { action: 'return' } })).status, 400);
  const fin = await call('qahead', `/api/qaqc/visits/${id}/head-review`, { method: 'POST', body: { action: 'approve', remarks: 'Final.' } });
  assert.equal(fin.status, 200);
  assert.equal(fin.body.item.approvalStatus, 'Approved');
  assert.equal(fin.body.item.approvedBy.name, 'Qa Head');
});

test('NCR: verify, assign a corrective action, rectification evidence, re-inspection, closure', async () => {
  const id = state.ncr._id;
  assert.equal(state.ncr.isNcr, true);
  assert.equal(state.ncr.status, 'Open');
  assert.match(state.ncr.discId, /^NCR-/);
  assert.equal((await call('qaeng1', `/api/qaqc/observations/${id}/action`, { method: 'POST', body: { action: 'close', remarks: 'x' } })).status, 403);

  const early = await call('qatl', `/api/qaqc/observations/${id}/action`, { method: 'POST', body: { action: 'assign', assignee: f.cast.qaeng1.employee, correctiveAction: 'Chip and repair', targetDate: istDay(3) } });
  assert.equal(early.status, 409, 'an NCR is verified and approved before action is assigned');
  const ok = await call('qatl', `/api/qaqc/observations/${id}/action`, { method: 'POST', body: { action: 'approve-ncr', remarks: 'Confirmed on site' } });
  assert.equal(ok.body.item.status, 'Under Review');
  assert.ok(ok.body.item.ncrApprovedAt);
  const missing = await call('qatl', `/api/qaqc/observations/${id}/action`, { method: 'POST', body: { action: 'assign', assignee: f.cast.qaeng1.employee, correctiveAction: 'Chip and repair' } });
  assert.equal(missing.status, 400, 'target date is mandatory');
  const assigned = await call('qatl', `/api/qaqc/observations/${id}/action`, { method: 'POST', body: { action: 'assign', assignee: f.cast.qaeng1.employee, correctiveAction: 'Chip and repair with polymer mortar', targetDate: istDay(3) } });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  assert.equal(assigned.body.item.status, 'Action Assigned');
  assert.equal(assigned.body.item.assigneeName, 'Ravi Kumar');

  const { Notification } = await api('src/models/Notification.js');
  assert.ok(await Notification.findOne({ users: f.cast.qaeng1.user, type: 'qaqc-action-assigned' }), 'assignee is told');
  const mine = await call('qaeng1', '/api/qaqc/my/observations');
  assert.deepEqual(mine.body.items.map((o) => o._id), [id]);
  assert.equal((await call('qaeng2', '/api/qaqc/my/observations')).body.items.length, 0);

  const noEvidence = await call('qaeng1', `/api/qaqc/observations/${id}/progress`, { method: 'POST', body: { status: 'Awaiting Re-inspection' } });
  assert.equal(noEvidence.status, 400, 'evidence or a note is needed');
  const ev = await upload('qaeng1', `/api/qaqc/observations/${id}/evidence`, [['files', 'after-photo']], { note: 'Repaired C4' });
  assert.equal(ev.status, 200, JSON.stringify(ev.body));
  assert.equal(ev.body.item.status, 'Rectification in Progress');
  assert.equal(ev.body.item.evidence.length, 1);
  assert.equal((await raw('qatl', `/api/qaqc/files/${ev.body.item.evidence[0].file}`)).buf.toString(), 'after-photo');
  const prog = await call('qaeng1', `/api/qaqc/observations/${id}/progress`, { method: 'POST', body: { status: 'Awaiting Re-inspection', note: 'Repair complete, ready for re-inspection' } });
  assert.equal(prog.body.item.status, 'Awaiting Re-inspection');

  const re = await call('qatl', `/api/qaqc/observations/${id}/action`, { method: 'POST', body: { action: 'reinspect', reinspectionDate: istDay(2) } });
  assert.equal(re.status, 200);
  assert.ok(await Notification.findOne({ users: f.cast.qaeng1.user, type: 'qaqc-reinspection' }), 're-inspection scheduled notification');
  const back = await call('qatl', `/api/qaqc/observations/${id}/action`, { method: 'POST', body: { action: 'return' } });
  assert.equal(back.status, 400, 'returning needs remarks');
  const closed = await call('qatl', `/api/qaqc/observations/${id}/action`, { method: 'POST', body: { action: 'close', remarks: 'Re-inspected, satisfactory' } });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.item.status, 'Closed');
  assert.ok(closed.body.item.closedAt);
  assert.deepEqual(closed.body.item.history.map((h) => h.action), ['NCR raised', 'NCR verified and approved', 'Status → Under Review', 'Corrective action assigned', 'Rectification evidence uploaded', 'Status → Rectification in Progress', 'Status → Awaiting Re-inspection', 'Re-inspection scheduled', 'Closure approved']);
  assert.ok(await Notification.findOne({ users: f.cast.qaeng1.user, type: 'qaqc-closed' }), 'closure notification');
  assert.equal((await call('qatl', `/api/qaqc/observations/${id}/action`, { method: 'POST', body: { action: 'review' } })).status, 409);
  const open = await call('qatl', '/api/qaqc/observations?status=open');
  assert.equal(open.body.items.length, 0);
  assert.equal((await call('qatl', '/api/qaqc/observations?ncr=1')).body.items.length, 1);
});

test('follow-ups move between Upcoming, Due Today, Overdue and Completed; the alert sweep notifies once', async () => {
  const mk = async (day, extra = {}) => {
    const r = await call('qaeng1', '/api/qaqc/my/visits', { method: 'POST', body: visitBody({ nextFollowUpDate: day, activityType: 'Follow-up Visit', siteArea: `Area ${day}`, ...extra }) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.item;
  };
  const upcoming = await mk(istDay(6));
  const today = await mk(istDay(0));
  const overdue = await mk(istDay(-2));
  const view = async (name, who = 'qatl', path = '/api/qaqc/follow-ups') => (await call(who, `${path}?view=${encodeURIComponent(name)}&type=Site%20follow-up`)).body;
  assert.deepEqual((await view('Upcoming')).items.map((i) => i.id).sort(), [upcoming._id, state.visit._id].sort());
  assert.deepEqual((await view('Due Today')).items.map((i) => i.id), [today._id]);
  assert.deepEqual((await view('Overdue')).items.map((i) => i.id), [overdue._id]);
  const mineOverdue = await view('Overdue', 'qaeng1', '/api/qaqc/my/follow-ups');
  assert.deepEqual(mineOverdue.items.map((i) => i.id), [overdue._id]);
  assert.equal((await view('Overdue', 'qaeng2', '/api/qaqc/my/follow-ups')).items.length, 0);
  const all = await call('qatl', '/api/qaqc/follow-ups');
  assert.ok(all.body.counts.Overdue >= 1 && all.body.counts.Upcoming >= 1);
  assert.ok(all.body.items.some((i) => i.type === 'Pending inspection report'), 'draft reports show as pending inspection reports');
  assert.ok(all.body.items.some((i) => i.type === 'Upcoming site visit'), 'the target inspection date shows as an upcoming site visit');
  assert.ok((await call('qatl', '/api/qaqc/dashboard')).body.cards.find((c) => c.key === 'overdue-followups').value >= 1);

  const { sweep } = await api('src/services/qaqcAlerts.js');
  const { Notification } = await api('src/models/Notification.js');
  const first = await sweep();
  assert.equal(first, 2, 'one overdue and one due-today reminder');
  const titles = (await Notification.find({ type: /^qaqc-follow-up/ }).lean()).map((n) => n.title);
  assert.ok(titles.some((t) => t.startsWith('Overdue follow-up')), 'overdue reminder');
  assert.ok(titles.some((t) => t.startsWith('Follow-up due today')), 'due today reminder');
  assert.ok(await Notification.findOne({ users: f.cast.qatl.user, type: 'qaqc-follow-up-overdue' }), 'TL gets the overdue reminder');
  assert.ok(await Notification.findOne({ users: f.cast.qaeng1.user, type: 'qaqc-follow-up-overdue' }), 'engineer gets the overdue reminder');
  const count = await Notification.countDocuments();
  assert.equal(await sweep(), 0, 'a second sweep repeats nothing');
  assert.equal(await Notification.countDocuments(), count);

  // Completing the follow-up moves it to Completed; rescheduling reopens it.
  const done = await call('qaeng1', `/api/qaqc/visits/${overdue._id}/follow-up`, { method: 'POST', body: { done: true } });
  assert.equal(done.status, 200);
  assert.deepEqual((await view('Completed')).items.map((i) => i.id), [overdue._id]);
  assert.equal((await view('Overdue')).items.length, 0);
  assert.equal((await call('qaeng2', `/api/qaqc/visits/${overdue._id}/follow-up`, { method: 'POST', body: { done: false } })).status, 404);
  const moved = await call('qatl', `/api/qaqc/visits/${today._id}/follow-up`, { method: 'POST', body: { nextFollowUpDate: istDay(1) } });
  assert.equal(moved.status, 200);
  assert.deepEqual((await view('Upcoming')).items.map((i) => i.id).sort(), [today._id, upcoming._id, state.visit._id].sort());
});

test('TL monitors visits with filters; performance, and the eight reports download as JSON, Excel and PDF', async () => {
  const all = await call('qatl', '/api/qaqc/visits');
  assert.ok(all.body.items.length >= 5);
  const row = all.body.items.find((v) => v._id === state.visit._id);
  for (const k of ['projectName', 'employeeName', 'date', 'siteArea', 'activityType', 'inspectionCategory', 'hoursSpent', 'inspectionStatus', 'observations', 'photos', 'reports', 'nextFollowUpDate']) assert.ok(row[k] !== undefined, `monitor row has ${k}`);
  assert.equal(row.projectName, 'Assigned workflow project');
  const q = (s) => call('qatl', `/api/qaqc/visits?${s}`);
  assert.equal((await q(`project=${f.project}`)).body.items.length, all.body.items.length);
  assert.equal((await q(`project=${f.other}`)).body.items.length, 0);
  assert.equal((await q(`employee=${f.cast.qaeng2.employee}`)).body.items.length, 0);
  assert.ok((await q(`employee=${f.cast.qaeng1.employee}&category=Structural&status=Completed`)).body.items.length >= 1);
  assert.equal((await q('category=Civil')).body.items.length, 0);
  assert.equal((await q('branch=Nowhere')).body.items.length, 0);
  assert.ok((await q('branch=Test%20HQ')).body.items.length >= 1);
  assert.equal((await q(`from=${istDay(10)}`)).body.items.length, 0);
  assert.ok((await q(`from=${istDay(-1)}&to=${istDay(1)}`)).body.items.length >= 1);

  const perf = await call('qatl', '/api/qaqc/performance');
  const ravi = perf.body.employees.find((e) => e.name === 'Ravi Kumar');
  assert.equal(ravi.projectsAssigned, 1);
  assert.ok(ravi.manHours >= 6.5);
  assert.ok(ravi.siteVisitsCompleted >= 1);
  assert.equal(ravi.reportsApproved, 2);
  assert.equal(ravi.reportsReturned, 1);
  assert.equal(ravi.rectificationsCompleted, 1);
  assert.ok(ravi.reportsSubmitted >= 2);
  assert.equal(perf.body.projects.length, 1);
  assert.equal(perf.body.projects[0].closedObservations, 1);

  const cards = await call('qatl', '/api/qaqc/dashboard');
  const value = (k) => cards.body.cards.find((c) => c.key === k).value;
  assert.equal(value('allotted'), 1);
  assert.equal(value('inspection'), 1);
  assert.equal(value('approved'), 2);
  assert.equal(value('open-observations'), 0);
  const list = await call('qatl', '/api/qaqc/dashboard/approved');
  assert.equal(list.body.kind, 'visits');
  assert.equal(list.body.items.length, 2);
  assert.equal((await call('qatl', '/api/qaqc/dashboard/nonsense')).status, 404);

  const types = ['project-status', 'employee-visits', 'inspection-approval', 'observations', 'ncr-tracking', 'follow-ups', 'man-hours', 'monthly-branch'];
  assert.deepEqual((await call('qatl', '/api/qaqc/meta')).body.reportTypes.map((r) => r.key), types);
  for (const type of types) {
    const json = await call('qatl', `/api/qaqc/reports/${type}`);
    assert.equal(json.status, 200, type);
    assert.ok(Array.isArray(json.body.rows) && json.body.columns.length, `${type} json`);
    const xlsx = await raw('qatl', `/api/qaqc/reports/${type}?format=xlsx`);
    assert.equal(xlsx.status, 200, `${type} xlsx`);
    assert.match(xlsx.type, /spreadsheetml/);
    assert.equal(xlsx.buf.subarray(0, 2).toString(), 'PK');
    const pdf = await raw('qatl', `/api/qaqc/reports/${type}?format=pdf`);
    assert.equal(pdf.status, 200, `${type} pdf`);
    assert.match(pdf.type, /application\/pdf/);
    assert.equal(pdf.buf.subarray(0, 4).toString(), '%PDF');
  }
  assert.equal((await call('qatl', '/api/qaqc/reports/nope')).status, 404);
  const hours = (await call('qatl', '/api/qaqc/reports/man-hours')).body.rows.find((r) => r.name === 'Ravi Kumar');
  assert.ok(hours.manHours >= 6.5);
  const monthly = (await call('qatl', '/api/qaqc/reports/monthly-branch')).body.rows;
  assert.ok(monthly.some((r) => r.branch === 'Test HQ' && r.visits >= 5 && r.closed === 1));
  assert.equal((await call('qatl', `/api/qaqc/reports/employee-visits?employee=${f.cast.qaeng2.employee}`)).body.rows.length, 0);
});

test('the existing site-visit route and form still work', async () => {
  const legacy = await call('qaeng1', '/api/functions/site-visits', { method: 'POST', body: { project: f.project, visitType: 'Routine', date: istDay(), remarksClient: 'Client walked the site', additionalVisit: true } });
  assert.equal(legacy.status, 201, JSON.stringify(legacy.body));
  assert.equal(legacy.body.item.visitType, 'Routine');
  assert.equal(legacy.body.item.status, 'Logged');
  assert.equal(legacy.body.item.approvalStatus, undefined, 'legacy visits carry no approval status');
  const list = await call('qaeng1', '/api/functions/site-visits');
  assert.ok(list.body.items.some((v) => v._id === legacy.body.item._id));
  const photos = await upload('qaeng1', `/api/documents/visits/${legacy.body.item._id}/photos`, [['photos', 'legacy-photo']]);
  assert.equal(photos.status, 200);
  assert.equal((await call('qatl', `/api/qaqc/visits?project=${f.project}`)).body.items.some((v) => v._id === legacy.body.item._id), true, 'legacy visits appear in the TL monitor');
  const disc = await call('qaeng1', '/api/functions/discrepancies', { method: 'POST', body: { project: f.project, issue: 'Beam mark mismatch', severity: 'High' } });
  assert.equal(disc.status, 201);
  assert.equal(disc.body.item.status, 'Open');
  assert.equal((await call('qaeng1', `/api/functions/discrepancies/${disc.body.item._id}`, { method: 'PUT', body: { status: 'In Progress' } })).status, 200);
  assert.equal((await call('qatl', '/api/qaqc/observations?status=open')).body.items.some((o) => o._id === disc.body.item._id), false, 'only QA/QC observations are in the TL list');
});

test('the TL cannot approve their own report; approval reminders and target-date alerts are sent once', async () => {
  // Pool: a QA/QC team and a handover put projects in front of the TL before allocation.
  const { Team, Project } = f.models;
  const { ServiceHandover } = await api('src/models/ServiceHandover.js');
  const pooled = await Project.create({ name: 'QA/QC pool project', code: 'TEST-QAQC-POOL', branch: 'Test HQ', services: ['STR'], status: 'Active' });
  await Team.create({ name: 'QA/QC team', service: 'QA/QC', branch: 'Test HQ', lead: f.cast.qatl.employee, projects: [pooled._id], members: [] });
  const handed = await Project.create({ name: 'QA/QC handover project', code: 'TEST-QAQC-HAND', branch: 'Test HQ', services: ['STR'], status: 'Active' });
  await ServiceHandover.create({ project: handed._id, fromService: 'STR', toServices: ['QA/QC'], stage: 'GFC' });
  const un = await call('qatl', '/api/qaqc/allocations/unallocated');
  assert.deepEqual(un.body.items.map((p) => p.code).sort(), ['TEST-QAQC-HAND', 'TEST-QAQC-POOL']);
  assert.equal((await call('qatl', `/api/projects/${pooled._id}`)).status, 200, 'the TL reads pooled projects');
  const pool = await call('qatl', '/api/qaqc/allocations', { method: 'POST', body: { project: String(pooled._id), engineers: [{ employee: f.cast.qaeng2.employee }], targetInspectionDate: istDay(-1) } });
  assert.equal(pool.status, 201);

  // The TL logs and submits a visit of their own: it can only be forwarded.
  const own = await call('qatl', '/api/qaqc/my/visits', { method: 'POST', body: visitBody({ project: String(pooled._id) }) });
  assert.equal(own.status, 201, JSON.stringify(own.body));
  assert.equal((await call('qatl', `/api/qaqc/my/visits/${own.body.item._id}/submit`, { method: 'POST' })).status, 200);
  const self = await call('qatl', `/api/qaqc/visits/${own.body.item._id}/review`, { method: 'POST', body: { action: 'approve' } });
  assert.equal(self.status, 403);
  assert.match(self.body.message, /own report/i);
  const seen = await call('qatl', `/api/qaqc/visits/${own.body.item._id}`);
  assert.equal(seen.body.item.can.review, false);
  assert.equal(seen.body.item.can.forward, true);

  // Reminders: a report waiting for more than a day, and an allocation whose target date has passed.
  const { SiteVisit } = await api('src/models/SiteVisit.js');
  await SiteVisit.collection.updateOne({ _id: (await SiteVisit.findById(own.body.item._id).select('_id'))._id }, { $set: { submittedAt: new Date(Date.now() - 3 * 86400000) } });
  const { sweep } = await api('src/services/qaqcAlerts.js');
  const { Notification } = await api('src/models/Notification.js');
  assert.equal(await sweep(), 3, 'approval reminder, overdue inspection date, and the follow-up rescheduled to tomorrow');
  assert.ok(await Notification.findOne({ type: 'qaqc-approval-pending', title: /still|pending approval/i, users: f.cast.qatl.user }));
  assert.ok(await Notification.findOne({ type: 'qaqc-follow-up-overdue', users: f.cast.qaeng2.user, title: /inspection of/ }), 'the allocated engineer hears about the missed target date');
  assert.equal(await sweep(), 0);
});
