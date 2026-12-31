import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as rules from '../web/src/lib/financeTeamRules.js';
import { billSheets, billTabTables, poSheets, poTabTables, toCsv } from '../web/src/components/financeteam/sheets.js';
import { startLocalFixture } from './local-fixture.mjs';

// 24 Dec 2026: Purchase Order Management and Travel, Bills & Reimbursements — acceptance checks and refusals.
let f;
const cookies = {};
const ids = {};
const call = async (who, path, { method = 'GET', body, form } = {}) => {
  const headers = { Cookie: cookies[who], ...(form ? {} : { 'Content-Type': 'application/json' }) };
  const r = await fetch(f.base + path, { method, headers, body: form ?? (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => ({})) };
};
const api = (who, path, options) => call(who, `/api/finance-team${path}`, options);
const get = (who, path) => api(who, path);
const post = (who, path, body = {}) => api(who, path, { method: 'POST', body });
const put = (who, path, body) => api(who, path, { method: 'PUT', body });
const is = async (promise, status, message) => {
  const r = await promise;
  assert.equal(r.status, status, JSON.stringify(r.body).slice(0, 400));
  if (message) assert.match(r.body.message, message);
  return r.body;
};
const login = async (key) => {
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
  assert.equal(r.status, 200, `Login ${key}`);
  cookies[key] = r.headers.get('set-cookie').split(';')[0];
};
const bell = async (who) => (await call(who, '/api/notifications')).body.items ?? [];
const today = () => rules.istDay();
const day = (offset) => rules.addDays(today(), offset);
const record = async (who, path) => (await is(get(who, path), 200)).item;
// Update with the current version, as the screen does.
const edit = async (who, path, body) => put(who, path, { __v: (await record('finance', path)).__v, ...body });
const listAll = async () => {
  const [po, trips, claims, clientClaims] = await Promise.all(['/po', '/trips', '/claims', '/client-claims'].map((p) => is(get('finance', p), 200)));
  return { po: po.items, trips: trips.items, claims: claims.items, clientClaims: clientClaims.items };
};
const bills = async () => rules.billsView(await listAll(), today());
const cardsOf = (cards) => Object.fromEntries(cards.map((c) => [c.key, c]));
const newPo = (extra = {}) => ({ projectName: 'Assigned workflow project', vendorName: 'Core Lab Testing', amount: 142500, ...extra });
const newTrip = (extra = {}) => ({ employeeId: f.cast.engineer.employee, projectId: f.project, location: 'Hyderabad', travelFrom: day(-10), travelTo: day(-6), ...extra });
const newClaim = (extra = {}) => ({ employeeName: 'Kavya Shetty', projectName: 'Head Office', expenseType: 'Food', amount: 2000, ...extra });
const fullChecks = (extra = {}) => ({ tickets: true, hotel: true, food: true, conveyance: true, cab: true, other: true, hardcopyReceived: true, originalReceived: true, amountMatches: true, verifiedBy: 'Bills member', verifiedOn: today(), ...extra });
const verify = async (who, trip, body = fullChecks()) => post(who, `/trips/${trip}/verify`, { __v: (await record('finance', `/trips/${trip}`)).__v, ...body });
const decide = async (who, path, body) => post(who, `${path}/decision`, { __v: (await record('finance', path)).__v, ...body });
const upload = (who, path, name, type, bytes = Buffer.from('%PDF-1.4 test')) => {
  const form = new FormData();
  form.append('files', new Blob([bytes], { type }), name);
  return api(who, `${path}/files`, { method: 'POST', form });
};

before(async () => {
  // A developer .env may switch on the office-network rule; test requests carry no gateway header.
  process.env.RESTRICT_PUBLIC_ENTRY = 'false';
  f = await startLocalFixture();
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  for (const [key, first, last] of [['pomember', 'Nikhil', 'Bhosale'], ['billsmember', 'Sneha', 'Kulkarni'], ['spare', 'Spare', 'Member']]) {
    const e = await Employee.create({ empId: `TEST-${key}`, firstName: first, lastName: last, department: 'Admin', designation: 'Finance Executive', branch: 'Test HQ' });
    const u = await User.create({ name: `${first} ${last}`, email: `${key}@datum-test.example`, role: 'finance_member', employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  const api2 = (p) => import(new URL(`../api/src/${p}`, import.meta.url).href);
  const { FinanceTeamConfig } = await api2('models/finance/FinanceTeamConfig.js');
  await FinanceTeamConfig.create({ po: { user: f.cast.pomember.user, designation: 'Accounts Executive' }, bills: { user: f.cast.billsmember.user, designation: 'Finance Executive' } });
  const models = await Promise.all([['PurchaseOrder'], ['FinanceTrip'], ['Reimbursement'], ['ClientClaim']].map(async ([n]) => (await api2(`models/finance/${n}.js`))[n]));
  await Promise.all(models.map((m) => m.init()));
  Object.assign(f.models, await api2('models/TravelBooking.js'));
  await f.models.Project.updateOne({ _id: f.project }, { clientName: 'Acme Developers' });
  for (const key of ['finance', 'md', 'wd', 'ed', 'engineer', 'pomember', 'billsmember', 'spare']) await login(key);
});
after(async () => { await f?.stop(); });

test('rules: overdue from the next day, financial year, IST day, shared file identical', () => {
  const state = (dueDate) => rules.poState({ approvalStatus: 'Pending', issueDate: '2026-12-01', dueDate }, '2026-12-24');
  assert.equal(state('2026-12-24').overdue, false);
  assert.equal(state('2026-12-23').daysOverdue, 1);
  assert.equal(rules.poState({ approvalStatus: 'Rejected', dueDate: '2026-12-01' }, '2026-12-24').overdue, false);
  assert.equal(rules.poState({ approvalStatus: 'Approved', completedOn: '2026-12-02', dueDate: '2026-12-01' }, '2026-12-24').overdue, false);
  assert.equal(rules.poState({ approvalStatus: 'Pending', issueDate: '2026-12-21' }, '2026-12-24').waitingLong, false, '3 days is within the limit');
  assert.equal(rules.poState({ approvalStatus: 'Pending', issueDate: '2026-12-20' }, '2026-12-24').waitingLong, true);
  assert.equal(rules.refPrefix('PO', '2027-03-31'), 'DT/PO/26-27/');
  assert.equal(rules.refPrefix('EC', '2027-04-01'), 'DT/EC/27-28/');
  assert.equal(rules.istDay('2026-12-23T19:00:00Z'), '2026-12-24');
  assert.equal(rules.fmtDate('2026-12-05'), '05 Dec 2026');
  assert.equal(rules.money(1084550), '₹10,84,550');
  const read = (p) => readFileSync(resolve(import.meta.dirname, '..', p));
  assert.ok(read('api/src/utils/financeTeamRules.js').equals(read('web/src/lib/financeTeamRules.js')));
});

test('rules: the worked example recovers 10,050 and a linked claim replaces the payable balance', () => {
  const trip = { _id: 't', advance: 30000, expenses: { tickets: 11200, hotel: 14000, food: 3000, conveyance: 2000, cab: 2750, other: 1000 }, status: 'Approved', payBy: '2026-12-01' };
  const client = [{ trip: 't', hospitality: 'Yes', items: ['Accommodation'] }];
  const a = rules.tripAmounts(trip, client);
  assert.deepEqual([a.total, a.covered, a.eligible, a.recover, a.payable], [33950, 14000, 19950, 10050, 0]);
  const owed = { ...trip, advance: 0 };
  assert.equal(rules.tripView(owed, {}, '2026-12-24').payableDue, 33950);
  const linked = rules.tripView(owed, { claims: [{ trip: 't', approvalStatus: 'Pending' }] }, '2026-12-24');
  assert.deepEqual([linked.payableDue, linked.toPay, linked.daysOverdue], [0, false, 0]);
  assert.equal(rules.tripView(owed, { claims: [{ trip: 't', approvalStatus: 'Rejected' }] }, '2026-12-24').payableDue, 33950);
  assert.equal(rules.checklist({ expenses: { food: 1 }, billsSubmitted: true }).total, 6);
});

test('access: each member sees only their own area; the log and settings are for the Finance Head and directors', async () => {
  const po = await is(get('pomember', '/meta'), 200);
  assert.ok(po.access.po && !po.access.bills && !po.access.manage && !po.access.po.approve);
  const b = await is(get('billsmember', '/meta'), 200);
  assert.ok(b.access.bills && !b.access.po && !b.access.bills.approve);
  // 30 Dec 2026: the four founding directors (here md, wd) have Finance as a log only.
  for (const who of ['finance', 'md', 'wd', 'ed']) {
    const m = await is(get(who, '/meta'), 200);
    assert.equal(m.access.po.approve && m.access.bills.approve, ['finance', 'ed'].includes(who), who);
    assert.equal(m.access.manage, who === 'finance');
    await is(get(who, '/log?tab=po'), 200);
  }
  assert.ok(po.projects.some((p) => p._id === f.project && p.client === 'Acme Developers'));
  assert.ok(po.employees.length > 3);
  for (const who of ['engineer', 'spare']) {
    for (const path of ['/meta', '/po', '/trips', '/claims', '/client-claims', '/log', '/settings', '/travel-bookings']) await is(get(who, path), 403);
  }
  for (const who of ['pomember', 'billsmember']) {
    await is(get(who, '/log?tab=po'), 403);
    await is(get(who, '/settings'), 403);
    await is(put(who, '/settings', { po: { approve: true } }), 403);
  }
  await is(get('ed', '/settings'), 403);
  await is(put('ed', '/settings', { limits: { paymentDays: 9 } }), 403);
});

test('a PO saved by the member gets a server number and shows in the Finance Head log; duplicates are refused', async () => {
  const list = await is(get('pomember', '/po'), 200);
  assert.match(list.nextNumber, /^DT\/PO\/\d\d-\d\d\/0001$/);
  const created = (await is(post('pomember', '/po', newPo({ dueDate: day(5), requestedById: f.cast.engineer.employee, gstin: 'ab12cde' })), 201)).item;
  ids.po = created._id;
  ids.poNumber = created.number;
  assert.equal(created.number, list.nextNumber);
  assert.equal(created.approvalStatus, 'Pending');
  assert.equal(created.issueDate, today());
  assert.equal(created.gstin, 'AB12CDE');
  assert.equal(created.project, f.project);
  assert.equal(created.requestedByName, 'Test engineer Workflow');
  assert.equal(created.history[0].byName, 'Nikhil Bhosale');
  const log = await is(get('finance', '/log?tab=po'), 200);
  assert.ok(log.items.some((r) => r.reference === created.number && r.pendingApproval && r.latest.byName === 'Nikhil Bhosale'));
  assert.equal(log.member.name, 'Nikhil Bhosale');

  await is(post('pomember', '/po', newPo({ number: created.number.toLowerCase() })), 409, /already exists/);
  await is(post('pomember', '/po', newPo({ amount: 0 })), 400, /more than zero/);
  await is(post('pomember', '/po', newPo({ vendorName: ' ' })), 400, /vendor/);
  await is(post('pomember', '/po', newPo({ projectName: undefined })), 400, /project/);
  await is(post('pomember', '/po', newPo({ dueDate: day(-1) })), 400, /before the issue date/);
  const many = await Promise.all(Array.from({ length: 5 }, (_, i) => post('pomember', '/po', newPo({ vendorName: `Vendor ${i}`, amount: 100 }))));
  assert.deepEqual(many.map((r) => r.status), [201, 201, 201, 201, 201]);
  assert.equal(new Set(many.map((r) => r.body.item.number)).size, 5);
});

test('the PO member cannot approve, pay before approval or send approval fields', async () => {
  const path = `/po/${ids.po}`;
  await is(decide('pomember', path, { decision: 'approve' }), 403);
  await is(edit('pomember', path, { approvalStatus: 'Approved' }), 403, /Finance Head/);
  await is(edit('pomember', path, { approvalStatus: 'Rejected', reason: 'x' }), 403);
  await is(edit('pomember', path, { approval: { byName: 'me' } }), 403);
  await is(edit('pomember', path, { approvedBy: 'me' }), 403);
  await is(edit('pomember', path, { history: [] }), 403);
  await is(post('pomember', '/po', newPo({ approvalStatus: 'Approved' })), 403);
  await is(edit('pomember', path, { paymentStatus: 'Paid' }), 409, /not approved yet/);
  await is(edit('pomember', path, { paymentStatus: 'Closed' }), 409);
  await is(edit('pomember', path, { completedOn: today() }), 409);
  await is(post('pomember', `${path}/complete`), 409, /not approved yet/);
  await is(post('pomember', '/po', newPo({ paymentStatus: 'Paid' })), 409);
  assert.equal((await record('finance', path)).approvalStatus, 'Pending');
});

test('review, payment, completion and a changed amount sending the PO back for approval', async () => {
  const path = `/po/${ids.po}`;
  await is(edit('pomember', path, { approvalStatus: 'In Review' }), 200);
  assert.ok((await bell('finance')).some((n) => n.link?.view === 'finance-po' && n.link.id === ids.po));
  await is(put('pomember', path, { __v: 0, remarks: 'stale' }), 409, /changed by someone else/);
  await is(decide('finance', path, { decision: 'reject' }), 400, /reason/);
  const approved = (await is(decide('finance', path, { decision: 'approve' }), 200)).item;
  assert.equal(approved.approvalStatus, 'Approved');
  assert.equal(approved.approval.byName, 'Test finance');
  assert.ok((await bell('pomember')).some((n) => /approved/.test(n.title)));
  await is(decide('finance', path, { decision: 'approve' }), 409);
  await is(edit('pomember', path, { approvalStatus: 'Pending' }), 403, /already approved/);
  await is(edit('pomember', path, { paymentStatus: 'Raised', remarks: 'Invoice raised' }), 200);

  const back = (await is(edit('pomember', path, { amount: 150000 }), 200)).item;
  assert.equal(back.approvalStatus, 'In Review');
  assert.equal(back.approval, null);
  const amountLine = back.history.find((h) => h.field === 'amount');
  assert.deepEqual([amountLine.oldValue, amountLine.newValue, amountLine.byName], ['₹1,42,500', '₹1,50,000', 'Nikhil Bhosale']);
  await is(edit('pomember', path, { paymentStatus: 'Paid' }), 409);

  await is(decide('ed', path, { decision: 'approve' }), 200);
  assert.equal((await is(edit('pomember', path, { vendorName: 'Other Lab' }), 200)).item.approvalStatus, 'In Review');
  await is(decide('finance', path, { decision: 'approve' }), 200);
  // An approver's change keeps the approval.
  assert.equal((await is(edit('ed', path, { amount: 151000 }), 200)).item.approvalStatus, 'Approved');
  const done = (await is(post('pomember', `${path}/complete`), 200)).item;
  assert.equal(done.completedOn, today());
  await is(post('pomember', `${path}/complete`), 409);
  await is(edit('pomember', path, { paymentStatus: 'Paid' }), 200);
  await is(edit('pomember', path, { amount: 1 }), 409, /already paid/);
  await is(edit('ed', path, { approvalStatus: 'Rejected', reason: 'no' }), 409, /cannot be withdrawn/);
});

test('a PO due yesterday is 1 day overdue in the card, tab, list and log', async () => {
  const po = (await is(post('pomember', '/po', newPo({ issueDate: day(-5), dueDate: day(-1), vendorName: 'Late Vendor', amount: 23850 })), 201)).item;
  const list = rules.withPoState((await is(get('finance', '/po'), 200)).items, today());
  assert.equal(list.find((p) => p._id === po._id).s.daysOverdue, 1);
  const cards = cardsOf(rules.poCards(list));
  assert.deepEqual([cards.overdue.count, cards.overdue.total], [1, 23850]);
  assert.deepEqual(rules.filterPos(list, { status: 'Overdue' }).map((p) => p._id), [po._id]);
  assert.equal(rules.poNeedsAction(list)[0].title, 'Overdue by 1 day');
  const log = await is(get('finance', '/log?tab=po'), 200);
  assert.equal(log.items.find((r) => r.id === po._id).late, '1 day overdue');

  // Excel and CSV follow the filters and the totals on screen.
  const filtered = rules.filterPos(list, { vendor: 'Late Vendor' });
  const sheets = poSheets(filtered);
  assert.deepEqual(sheets.map((s) => s.name), ['PO register', 'Pending approval', 'Overdue', 'Completed', 'By project', 'By vendor']);
  const total = sheets[0].rows.at(-1)[sheets[0].header.indexOf('PO value (₹)')];
  assert.equal(total, cardsOf(rules.poCards(filtered)).all.total);
  assert.equal(sheets[0].rows.length, filtered.length + 1);
  assert.match(toCsv(poTabTables('overdue', filtered, filtered)), /Late Vendor/);
  assert.match(toCsv(poTabTables('log', filtered, filtered)), /Created/);
  assert.equal(rules.filterPos(list, { q: 'late vendor' }).length, 1);
  assert.equal(rules.filterPos(list, { q: '23850' }).length, 1);
});

test('documents: PDF or image up to 20 MB, opened only through the checked endpoint', async () => {
  const path = `/po/${ids.po}`;
  const saved = (await is(upload('pomember', path, 'quote.pdf', 'application/pdf'), 201)).item;
  const file = saved.files[0];
  assert.equal(file.name, 'quote.pdf');
  assert.ok(!('stored' in file), 'the stored path is not sent out');
  await is(upload('pomember', path, 'run.exe', 'application/octet-stream'), 400, /PDF or image/);
  await is(upload('pomember', path, 'page.pdf', 'text/html'), 400);
  await is(upload('pomember', path, 'page.html', 'application/pdf'), 400);
  await is(upload('pomember', path, 'big.pdf', 'application/pdf', Buffer.alloc(20 * 1024 * 1024 + 1)), 400, /20 MB/);
  await is(upload('billsmember', path, 'x.pdf', 'application/pdf'), 403);
  const download = await fetch(`${f.base}/api/finance-team${path}/files/${file._id}`, { headers: { Cookie: cookies.pomember } });
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /quote\.pdf/);
  await is(get('billsmember', `${path}/files/${file._id}`), 403);
  await is(get('engineer', `${path}/files/${file._id}`), 403);
  await is(api('billsmember', `${path}/files/${file._id}`, { method: 'DELETE' }), 403);
  const removed = (await is(api('pomember', `${path}/files/${file._id}`, { method: 'DELETE' }), 200)).item;
  assert.equal(removed.files.length, 0);
  assert.ok(removed.history.some((h) => h.action === 'Document removed: quote.pdf'));
  assert.equal((await api('pomember', path, { method: 'DELETE' })).status, 404, 'records are never deleted');
});

test('the Bills member cannot open purchase orders, and the PO member cannot open travel, bills or claims', async () => {
  const path = `/po/${ids.po}`;
  for (const p of ['/po', path, `${path}/files/abc`]) await is(get('billsmember', p), 403);
  await is(post('billsmember', '/po', newPo()), 403);
  await is(put('billsmember', path, { __v: 0, remarks: 'x' }), 403);
  await is(post('billsmember', `${path}/decision`, { decision: 'approve', __v: 0 }), 403);
  await is(post('billsmember', `${path}/complete`), 403);
  await is(get('billsmember', '/download-check?area=po'), 403);
  const any = '0123456789abcdef01234567';
  for (const kind of ['trips', 'claims', 'client-claims']) {
    await is(get('pomember', `/${kind}`), 403);
    await is(get('pomember', `/${kind}/${any}`), 403);
    await is(post('pomember', `/${kind}`, {}), 403);
    await is(put('pomember', `/${kind}/${any}`, {}), 403);
    await is(post('pomember', `/${kind}/${any}/decision`, {}), 403);
    await is(upload('pomember', `/${kind}/${any}`, 'x.pdf', 'application/pdf'), 403);
    await is(get('pomember', `/${kind}/${any}/files/${any}`), 403);
  }
  await is(post('pomember', `/trips/${any}/verify`, {}), 403);
  await is(get('pomember', '/travel-bookings'), 403);
});

test('travel: the checklist must be complete before Verified, Approved, Paid or Closed', async () => {
  const expenses = { tickets: 11200, hotel: 14000, food: 3000, conveyance: 2000, cab: 2750, other: 1000 };
  const trip = (await is(post('billsmember', '/trips', newTrip({ advance: 30000, expenses, billsSubmitted: true })), 201)).item;
  ids.trip = trip._id;
  const path = `/trips/${trip._id}`;
  assert.equal(trip.status, 'Pending');
  assert.equal(trip.billsReceivedOn, today());
  assert.equal(trip.employeeName, 'Test engineer Workflow');
  assert.equal(trip.empId, 'TEST-ENGINEER');
  assert.equal(trip.client, 'Acme Developers');
  for (const status of ['Verified', 'Paid', 'Closed']) await is(edit('billsmember', path, { status }), 409, /checklist/);
  await is(edit('billsmember', path, { status: 'Approved' }), 403);
  await is(edit('finance', path, { status: 'Approved' }), 409, /checklist/);
  await is(decide('finance', path, { decision: 'approve' }), 409, /not verified/);
  await is(decide('billsmember', path, { decision: 'approve' }), 403);
  await is(post('billsmember', '/trips', newTrip({ status: 'Verified' })), 409);

  const partly = (await is(verify('billsmember', trip._id, { tickets: true, hardcopyReceived: true }), 200)).item;
  assert.equal(partly.status, 'In Review');
  const done = (await is(verify('billsmember', trip._id), 200)).item;
  assert.equal(done.status, 'Verified');
  assert.ok((await bell('finance')).some((n) => /settlement verified/.test(n.title)));
  assert.equal((await is(verify('billsmember', trip._id, { food: false }), 200)).item.status, 'In Review', 'removing a check returns it');
  assert.equal((await is(verify('billsmember', trip._id), 200)).item.status, 'Verified');

  const client = (await is(post('billsmember', '/client-claims', { tripId: trip._id, hospitality: 'Yes', items: ['Accommodation'] }), 201)).item;
  ids.client = client._id;
  assert.equal(client.employeeName, 'Test engineer Workflow');
  assert.equal(client.client, 'Acme Developers');
  assert.equal(client.travelFrom, day(-10));
  assert.equal(client.eligibleAmount, 19950, 'suggested: trip total less client-covered items');
  const view = (await bills()).trips.find((t) => t._id === trip._id);
  assert.deepEqual([view.v.total, view.v.covered, view.v.recover, view.v.payable], [33950, 14000, 10050, 0]);

  const approved = (await is(decide('finance', path, { decision: 'approve' }), 200)).item;
  assert.equal(approved.status, 'Approved');
  assert.equal(approved.payBy, day(7));
  assert.ok((await bell('billsmember')).some((n) => /settlement approved/.test(n.title)));
  const changed = (await is(edit('billsmember', path, { advance: 1000 }), 200)).item;
  assert.equal(changed.status, 'Verified', 'needs approval again');
  assert.equal(changed.approval, null);
  await is(edit('billsmember', path, { status: 'Paid' }), 409, /not approved/);
  await is(edit('billsmember', path, { status: 'Closed' }), 409, /not approved/);
  await is(decide('finance', path, { decision: 'reject' }), 400, /reason/);
  const back = (await is(decide('finance', path, { decision: 'reject', reason: 'Cab bills do not add up' }), 200)).item;
  assert.equal(back.status, 'In Review');
  assert.equal((await is(verify('billsmember', trip._id), 200)).item.status, 'Verified');
  await is(decide('finance', path, { decision: 'approve' }), 200);
  assert.equal((await is(edit('billsmember', path, { status: 'Paid' }), 200)).item.paidOn, today());
  await is(edit('billsmember', path, { expenses: { food: 1 } }), 409, /already paid/);
  await is(verify('billsmember', trip._id, { food: false }), 409);
  await is(edit('billsmember', path, { status: 'Approved' }), 403);
  await is(edit('billsmember', path, { status: 'Closed' }), 200);
});

test('a client claim on an approved trip that changes what the client covers needs approval again', async () => {
  const trip = (await is(post('billsmember', '/trips', newTrip({ location: 'Chennai', advance: 5000, expenses: { hotel: 4000, food: 500 }, billsSubmitted: true })), 201)).item;
  const claim = (await is(post('billsmember', '/client-claims', { tripId: trip._id, hospitality: 'Yes', items: ['Accommodation'] }), 201)).item;
  await is(verify('billsmember', trip._id), 200);
  await is(decide('finance', `/trips/${trip._id}`, { decision: 'approve' }), 200);
  await is(edit('billsmember', `/client-claims/${claim._id}`, { hospitality: 'No' }), 200);
  assert.equal((await record('finance', `/trips/${trip._id}`)).status, 'Verified');
  await is(decide('finance', `/trips/${trip._id}`, { decision: 'approve' }), 200);
});

test('client claims: hospitality, raising with a server number, and closing only after payment', async () => {
  const path = `/client-claims/${ids.client}`;
  await is(post('billsmember', '/client-claims', { employeeName: 'A' }), 400, /client/);
  await is(post('billsmember', '/client-claims', { client: 'Acme' }), 400, /employee/);
  await is(post('billsmember', '/client-claims', { employeeName: 'A', client: 'Acme', hospitality: 'Yes' }), 400, /hospitality/);
  await is(edit('billsmember', path, { status: 'Closed' }), 409, /after its payment/);
  await is(edit('billsmember', path, { paymentStatus: 'Paid' }), 409, /not approved/);
  await is(edit('billsmember', path, { approvalStatus: 'Approved' }), 403);
  const raised = (await is(edit('billsmember', path, { status: 'Raised' }), 200)).item;
  assert.match(raised.number, /^DT\/RC\/\d\d-\d\d\/0001$/);
  assert.equal(raised.raisedOn, today());
  await is(edit('billsmember', path, { approvalStatus: 'In Review' }), 200);
  await is(decide('billsmember', path, { decision: 'approve' }), 403);
  await is(decide('finance', path, { decision: 'approve' }), 200);
  await is(edit('billsmember', path, { paymentStatus: 'Paid' }), 200);
  await is(edit('billsmember', path, { status: 'Closed' }), 200);
});

test('claims: approval, approved amount limits, pay-by and overdue', async () => {
  const list = await is(get('billsmember', '/claims'), 200);
  assert.match(list.nextNumber, /^DT\/EC\/\d\d-\d\d\/0001$/);
  const claim = (await is(post('billsmember', '/claims', newClaim({ amount: 4600 })), 201)).item;
  ids.claim = claim._id;
  const path = `/claims/${claim._id}`;
  assert.equal(claim.submittedOn, today());
  assert.ok((await is(get('finance', '/log?tab=bills'), 200)).items.some((r) => r.reference === claim.number && r.pendingApproval && r.latest.byName === 'Sneha Kulkarni'));
  await is(post('billsmember', '/claims', newClaim({ number: claim.number })), 409);
  await is(post('billsmember', '/claims', newClaim({ employeeName: '' })), 400, /employee name/);
  await is(post('billsmember', '/claims', newClaim({ approvalStatus: 'Approved', approvedAmount: 10 })), 403);

  await is(decide('billsmember', path, { decision: 'approve', approvedAmount: 4600 }), 403);
  await is(edit('billsmember', path, { approvalStatus: 'Approved' }), 403);
  await is(edit('billsmember', path, { approvedAmount: 4600 }), 403, /Finance Head/);
  await is(edit('billsmember', path, { paymentStatus: 'Paid' }), 409, /not approved/);
  await is(edit('billsmember', path, { approvalStatus: 'In Review' }), 200);
  assert.ok((await bell('finance')).some((n) => n.title === `Claim ${claim.number} is waiting for your approval`));
  await is(decide('finance', path, { decision: 'approve' }), 400, /approved amount/);
  await is(decide('finance', path, { decision: 'approve', approvedAmount: 4601 }), 400, /cannot be more than/);
  await is(edit('ed', path, { approvalStatus: 'Approved', approvedAmount: 9000 }), 400, /cannot be more than/);
  const approved = (await is(decide('finance', path, { decision: 'approve', approvedAmount: 4200 }), 200)).item;
  assert.deepEqual([approved.approvedAmount, approved.payBy], [4200, day(7)]);
  assert.ok((await bell('billsmember')).some((n) => n.title === `Claim ${claim.number} approved`));

  await is(edit('billsmember', path, { payBy: day(-1) }), 200);
  const view = await bills();
  assert.equal(view.claims.find((x) => x._id === claim._id).v.daysOverdue, 1);
  const overdue = cardsOf(rules.billCards(view)).overdue;
  assert.deepEqual([overdue.count, overdue.total], [1, 4200]);
  assert.equal(rules.billNeedsAction(view)[0].title, 'Reimbursement payment overdue by 1 day');
  assert.equal((await is(get('finance', '/log?tab=bills'), 200)).items.find((r) => r.id === claim._id).late, 'Payment 1 day overdue');

  const again = (await is(edit('billsmember', path, { amount: 5000 }), 200)).item;
  assert.deepEqual([again.approvalStatus, again.approvedAmount, again.payBy], ['In Review', null, '']);
  await is(decide('finance', path, { decision: 'reject' }), 400, /reason/);
  await is(decide('finance', path, { decision: 'approve', approvedAmount: 4200 }), 200);
  assert.equal((await is(edit('billsmember', path, { paymentStatus: 'Paid' }), 200)).item.paidOn, today());
  await is(edit('billsmember', path, { amount: 6000 }), 409, /already paid/);
});

test('a trip linked to a claim is counted only once in the amount payable', async () => {
  const trip = (await is(post('billsmember', '/trips', newTrip({ location: 'Mumbai', expenses: { food: 1200 }, billsSubmitted: true })), 201)).item;
  await is(verify('billsmember', trip._id), 200);
  await is(decide('finance', `/trips/${trip._id}`, { decision: 'approve' }), 200);
  const before = cardsOf(rules.billCards(await bills())).topay;
  const claim = (await is(post('billsmember', '/claims', { tripId: trip._id, expenseType: 'Travel balance', amount: 1200 }), 201)).item;
  assert.equal(claim.employeeName, 'Test engineer Workflow');
  assert.equal(claim.projectName, 'Assigned workflow project');
  await is(decide('finance', `/claims/${claim._id}`, { decision: 'approve', approvedAmount: 1200 }), 200);
  const view = await bills();
  const after = cardsOf(rules.billCards(view)).topay;
  assert.deepEqual([after.count, after.total], [before.count, before.total]);
  await is(edit('billsmember', `/trips/${trip._id}`, { status: 'Paid' }), 409, /through claim/);

  const sheets = billSheets(view);
  assert.deepEqual(sheets.map((s) => s.name), ['Travel expenses', 'Bill verification', 'Reimbursements', 'Client claims', 'Transactions', 'By employee', 'By project']);
  const cards = cardsOf(rules.billCards(view));
  const total = (i, heading) => sheets[i].rows.at(-1)[sheets[i].header.indexOf(heading)];
  assert.equal(total(0, 'Total claimed (₹)'), cards.travel.total);
  assert.equal(total(2, 'Submitted (₹)'), cards.claims.total);
  const some = rules.filterBills(view, { q: 'mumbai' });
  assert.equal(some.trips.length, 1);
  assert.equal(billSheets(some)[0].rows.length, 2);
  for (const tab of ['summary', 'travel', 'verify', 'claims', 'client', 'transactions', 'log']) assert.ok(toCsv(billTabTables(tab, view)), tab);
});

test('a DT-MIS travel booking is copied into a trip only once', async () => {
  const booking = await f.models.TravelBooking.create({ employee: f.cast.engineer.employee, project: f.project, toCity: 'Pune', departureDate: new Date(day(3)), returnDate: new Date(day(4)), mode: 'Flight', status: 'Booked', transportFare: '5000', createdBy: f.cast.finance.user });
  const list = await is(get('billsmember', '/travel-bookings'), 200);
  const b = list.items.find((x) => x._id === String(booking._id));
  assert.deepEqual([b.location, b.travelFrom, b.mode, b.tickets, b.client], ['Pune', day(3), 'Flight', 5000, 'Acme Developers']);
  const trip = (await is(post('billsmember', '/trips', newTrip({ travelBookingId: b._id, location: 'Pune' })), 201)).item;
  assert.equal(trip.travelBooking, b._id);
  await is(post('billsmember', '/trips', newTrip({ travelBookingId: b._id })), 409, /already been copied/);
  assert.ok(!(await is(get('billsmember', '/travel-bookings'), 200)).items.some((x) => x._id === b._id));
});

test('Access & Permissions: member, switch, permissions and limits, each written to the history', async () => {
  const start = await is(get('finance', '/settings'), 200);
  assert.equal(start.po.name, 'Nikhil Bhosale');
  assert.equal(start.po.approve, false);
  const found = await is(get('finance', '/settings/users?q=spare@datum'), 200);
  assert.deepEqual(found.items.map((u) => u.email), [f.cast.spare.email]);
  assert.equal((await is(get('finance', '/settings/users?q=nobody@nowhere'), 200)).items.length, 0);

  const moved = await is(put('finance', '/settings', { po: { userId: f.cast.spare.user, designation: 'Accounts Officer' }, limits: { poApprovalDays: 10 } }), 200);
  assert.equal(moved.po.name, 'Spare Member');
  assert.equal(moved.limits.poApprovalDays, 10);
  assert.ok(moved.history.some((h) => /PO|Purchase order member changed from Nikhil/.test(h.action) && h.byName === 'Test finance'));
  assert.ok(moved.history.some((h) => /PO approval limit changed from 3 to 10 days/.test(h.action)));
  await is(get('pomember', '/po'), 403);
  await is(get('spare', '/po'), 200);
  await is(get('spare', '/trips'), 403);

  await is(put('finance', '/settings', { po: { approve: true } }), 200);
  const po = (await is(post('spare', '/po', newPo()), 201)).item;
  await is(decide('spare', `/po/${po._id}`, { decision: 'approve' }), 200);
  await is(put('finance', '/settings', { po: { approve: false, edit: false, download: false } }), 200);
  await is(post('spare', '/po', newPo()), 403);
  await is(get('spare', '/download-check?area=po'), 403);
  await is(put('finance', '/settings', { po: { active: false } }), 200);
  await is(get('spare', '/po'), 403);
  await is(get('spare', '/meta'), 403);
  await is(put('finance', '/settings', { po: { userId: '0123456789abcdef01234567' } }), 400, /HR or Admin/);
  await is(put('finance', '/settings', { limits: { paymentDays: 0 } }), 400, /at least 1/);
});

test('the Finance Head approves, verifies, pays and downloads but cannot enter or edit records; directors still can', async () => {
  // 29 Dec 2026: Finance Head login has no entry permission; Access & Permissions (manage) stays.
  const meta = await is(get('finance', '/meta'), 200);
  assert.deepEqual(['edit', 'approve', 'pay', 'download', 'verify'].map((k) => meta.access.po[k]), [false, true, true, true, true]);
  assert.deepEqual(['edit', 'approve', 'pay', 'download', 'verify'].map((k) => meta.access.bills[k]), [false, true, true, true, true]);
  assert.equal(meta.access.manage, true);
  for (const who of ['ed']) assert.ok((await is(get(who, '/meta'), 200)).access.po.edit && (await is(get(who, '/meta'), 200)).access.bills.edit, who);

  // Nothing can be entered by the Finance Head.
  await is(post('finance', '/po', newPo()), 403, /permission/);
  await is(post('finance', '/trips', newTrip()), 403, /permission/);
  await is(post('finance', '/claims', newClaim()), 403, /permission/);
  await is(post('finance', '/client-claims', { employeeName: 'A', client: 'Acme' }), 403, /permission/);

  // A director can, and the member's records stay editable by the member.
  const po = (await is(post('ed', '/po', newPo({ vendorName: 'Head Test Vendor' })), 201)).item;
  const trip = (await is(post('ed', '/trips', newTrip({ location: 'Nagpur', expenses: { food: 900 }, billsSubmitted: true })), 201)).item;
  const claim = (await is(post('ed', '/claims', newClaim({ amount: 3000 })), 201)).item;
  const clientClaim = (await is(post('ed', '/client-claims', { employeeName: 'Kavya Shetty', client: 'Acme', status: 'Raised' }), 201)).item;

  // Editing, completing and attachments are entry, so they are refused too.
  const poPath = `/po/${po._id}`;
  await is(edit('finance', poPath, { remarks: 'changed' }), 403, /edit purchase orders/);
  await is(edit('finance', `/trips/${trip._id}`, { location: 'Elsewhere' }), 403, /edit trips/);
  await is(edit('finance', `/claims/${claim._id}`, { remarks: 'changed' }), 403, /edit claims/);
  await is(edit('finance', `/client-claims/${clientClaim._id}`, { remarks: 'changed' }), 403, /edit client claims/);
  await is(edit('finance', `/trips/${trip._id}`, { status: 'In Review' }), 403, /edit trips/);
  await is(post('finance', `${poPath}/complete`), 403, /completed/);
  await is(upload('finance', poPath, 'quote.pdf', 'application/pdf'), 403, /attach/);
  assert.equal((await record('ed', poPath)).remarks ?? '', '');

  // Approving and paying a PO, saving the way the form does (every field sent, only the payment changed).
  await is(decide('finance', poPath, { decision: 'approve' }), 200);
  const saved = await record('finance', poPath);
  const formBody = {
    __v: saved.__v, number: saved.number, issueDate: saved.issueDate, dueDate: saved.dueDate ?? '', projectName: saved.projectName, department: saved.department ?? '',
    vendorName: saved.vendorName, vendorContact: saved.vendorContact ?? '', vendorPhone: saved.vendorPhone ?? '', vendorEmail: saved.vendorEmail ?? '', gstin: saved.gstin ?? '',
    amount: saved.amount, projectId: saved.project ?? '', requestedByName: saved.requestedByName ?? '', requestedById: saved.requestedBy ?? '', approvalStatus: 'Approved',
    paymentStatus: 'Paid', completedOn: saved.completedOn ?? '', remarks: saved.remarks ?? '', reason: '',
  };
  const paid = (await is(put('finance', poPath, formBody), 200)).item;
  assert.equal(paid.paymentStatus, 'Paid');
  assert.equal(paid.approvalStatus, 'Approved');

  // Verifying, approving and paying a trip.
  const tripPath = `/trips/${trip._id}`;
  assert.equal((await is(verify('finance', trip._id), 200)).item.status, 'Verified');
  assert.equal((await is(decide('finance', tripPath, { decision: 'approve' }), 200)).item.status, 'Approved');
  // The trip form sends every field; only the status differs.
  const tripNow = await record('finance', tripPath);
  const tripForm = {
    __v: tripNow.__v, status: 'Paid', employeeId: tripNow.employee, projectId: tripNow.project ?? '', advance: tripNow.advance ?? 0, billsSubmitted: !!tripNow.billsSubmitted, hardcopyReceived: !!tripNow.hardcopyReceived,
    ...Object.fromEntries(['projectName', 'client', 'department', 'location', 'purpose', 'travelFrom', 'travelTo', 'mode', 'bookingRef', 'hotel', 'advanceDate', 'billsReceivedOn', 'remarks'].map((k) => [k, tripNow[k] ?? ''])),
    expenses: Object.fromEntries(['tickets', 'hotel', 'food', 'conveyance', 'cab', 'other'].map((k) => [k, tripNow.expenses?.[k] ?? 0])),
  };
  assert.equal((await is(put('finance', tripPath, tripForm), 200)).item.paidOn, today());
  await is(edit('finance', tripPath, { status: 'Closed' }), 200);
  // A trip sent back (Verified) can be approved again from the form's status.
  const second = (await is(post('ed', '/trips', newTrip({ location: 'Kochi', expenses: { food: 400 }, billsSubmitted: true })), 201)).item;
  await is(verify('finance', second._id), 200);
  assert.equal((await is(edit('finance', `/trips/${second._id}`, { status: 'Approved' }), 200)).item.status, 'Approved');

  // Approving and paying a claim; the form also carries the pay-by date.
  const claimPath = `/claims/${claim._id}`;
  await is(decide('finance', claimPath, { decision: 'approve', approvedAmount: 2800 }), 200);
  const c0 = await record('finance', claimPath);
  const claimForm = {
    __v: c0.__v, number: c0.number, submittedOn: c0.submittedOn, tripId: c0.trip ?? '', employeeId: c0.employee ?? '', projectId: c0.project ?? '', expenseType: c0.expenseType, amount: c0.amount,
    approvalStatus: c0.approvalStatus, paymentStatus: 'Paid', reason: '', ...Object.fromEntries(['employeeName', 'empId', 'projectName', 'department', 'description', 'payBy', 'paidOn', 'remarks'].map((k) => [k, c0[k] ?? ''])),
  };
  const claimPaid = (await is(put('finance', claimPath, claimForm), 200)).item;
  assert.deepEqual([claimPaid.paymentStatus, claimPaid.paidOn, claimPaid.approvedAmount], ['Paid', today(), 2800]);
  const rejected = (await is(post('ed', '/claims', newClaim({ amount: 500 })), 201)).item;
  assert.equal((await is(decide('finance', `/claims/${rejected._id}`, { decision: 'reject', reason: 'Not eligible' }), 200)).item.approvalStatus, 'Rejected');

  // Approving and paying a client claim.
  const clientPath = `/client-claims/${clientClaim._id}`;
  await is(decide('finance', clientPath, { decision: 'approve' }), 200);
  const k0 = await record('finance', clientPath);
  const clientForm = {
    __v: k0.__v, tripId: k0.trip ?? '', employeeId: k0.employee ?? '', projectId: k0.project ?? '', hospitality: k0.hospitality, items: k0.items ?? [], eligibleAmount: k0.eligibleAmount ?? 0,
    status: k0.status, approvalStatus: k0.approvalStatus, paymentStatus: 'Paid', reason: '',
    ...Object.fromEntries(['employeeName', 'empId', 'client', 'projectName', 'department', 'travelFrom', 'travelTo', 'paidOn', 'remarks'].map((k) => [k, k0[k] ?? ''])),
  };
  const clientPaid = (await is(put('finance', clientPath, clientForm), 200)).item;
  assert.deepEqual([clientPaid.paymentStatus, clientPaid.paidOn], ['Paid', today()]);

  // Downloads and the log still work.
  await is(get('finance', '/download-check?area=po'), 200);
  await is(get('finance', '/download-check?area=bills'), 200);
  await is(get('finance', '/log?tab=bills'), 200);
});
