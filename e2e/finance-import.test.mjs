import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../web/src/lib/financeTeamRules.js';
import { autoMap, findHeader, toDay, toNumber } from '../web/src/components/financedash/importRead.js';
import { BILL_TYPES, CLAIM_FIELDS, CLIENT_FIELDS, PO_FIELDS, PO_TYPES, TRIP_FIELDS } from '../web/src/components/financeteam/importFields.js';
import { billSheets, poSheets } from '../web/src/components/financeteam/sheets.js';
import { startLocalFixture } from './local-fixture.mjs';

// 29 Dec 2026: Excel import on Purchase Order Management and Travel, Bills & Reimbursements.
let f;
let Counter;
const cookies = {};
const call = async (who, path, { method = 'GET', body } = {}) => {
  const r = await fetch(f.base + path, { method, headers: { Cookie: cookies[who], 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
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
const listAll = async () => {
  const [po, trips, claims, clientClaims] = await Promise.all(['/po', '/trips', '/claims', '/client-claims'].map((p) => is(get('finance', p), 200)));
  return { po: po.items, trips: trips.items, claims: claims.items, clientClaims: clientClaims.items };
};
const KINDS = ['po', 'trips', 'claims', 'client-claims'];

// The rows as the import window sends them: { row, values }, the first data row being row 2.
const importOf = (who, kind, rows, { dryRun = false, fileName = 'april-2026.xlsx' } = {}) => post(who, `/${kind}/import`, { fileName, dryRun, rows: rows.map((values, i) => ({ row: i + 2, values })) });
const imp = async (who, kind, rows, options) => is(importOf(who, kind, rows, options), 200);
const messages = (body) => body.results.map((r) => (r.ok ? 'ok' : r.message));
const oks = (body) => body.results.map((r) => r.ok);

const po = (extra = {}) => ({ projectName: 'Assigned workflow project', vendorName: 'Import Vendor', amount: 50000, ...extra });
const trip = (extra = {}) => ({ employeeName: 'Test engineer Workflow', projectName: 'Assigned workflow project', location: 'Hyderabad', travelFrom: day(-10), travelTo: day(-6), ...extra });
const claim = (extra = {}) => ({ employeeName: 'Kavya Shetty', projectName: 'Head Office', expenseType: 'Food', amount: 2000, ...extra });
const client = (extra = {}) => ({ employeeName: 'Kavya Shetty', client: 'Acme Developers', ...extra });
const sample = { po, trips: trip, claims: claim, 'client-claims': client };

before(async () => {
  process.env.RESTRICT_PUBLIC_ENTRY = 'false';
  f = await startLocalFixture();
  const { User, Employee } = f.models;
  const hash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
  for (const [key, first, last] of [['pomember', 'Nikhil', 'Bhosale'], ['billsmember', 'Sneha', 'Kulkarni'], ['spare', 'Spare', 'Member']]) {
    const e = await Employee.create({ empId: `TEST-${key}`, firstName: first, lastName: last, department: 'Admin', designation: 'Finance Executive', branch: 'Test HQ' });
    const u = await User.create({ name: `${first} ${last}`, email: `${key}@datum-test.example`, role: 'finance_member', employee: e._id, passwordHash: hash });
    f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
  }
  // Names for the matching checks: two people with one name, someone who has left, and a middle name.
  for (const [empId, firstName, middleName, lastName, status] of [
    ['TEST-dup1', 'Dup', '', 'Person'], ['TEST-dup2', 'Dup', '', 'Person'], ['TEST-gone', 'Gone', '', 'Away', 'Exited'], ['TEST-meera', 'Meera', 'K', 'Joshi'],
  ]) f.cast[empId] = { employee: String((await Employee.create({ empId, firstName, middleName, lastName, status, department: 'MEP', designation: 'Engineer', branch: 'Test HQ' }))._id) };
  const api2 = (p) => import(new URL(`../api/src/${p}`, import.meta.url).href);
  const { FinanceTeamConfig } = await api2('models/finance/FinanceTeamConfig.js');
  await FinanceTeamConfig.create({ po: { user: f.cast.pomember.user, designation: 'Accounts Executive' }, bills: { user: f.cast.billsmember.user, designation: 'Finance Executive' } });
  const models = await Promise.all(['PurchaseOrder', 'FinanceTrip', 'Reimbursement', 'ClientClaim'].map(async (n) => (await api2(`models/finance/${n}.js`))[n]));
  await Promise.all(models.map((m) => m.init()));
  ({ Counter } = await api2('models/Counter.js'));
  await f.models.Project.updateOne({ _id: f.project }, { clientName: 'Acme Developers', jobNumber: 'JN-77/26' });
  for (const key of ['finance', 'md', 'wd', 'ed', 'engineer', 'pomember', 'billsmember', 'spare']) await login(key);
});
after(async () => { await f?.stop(); });

test('who may import: members with entry, directors and the Finance Head; everyone else is refused', async () => {
  const head = await is(get('finance', '/meta'), 200);
  for (const area of ['po', 'bills']) assert.deepEqual(['edit', 'import'].map((k) => head.access[area][k]), [false, true], area);
  for (const who of ['md', 'wd', 'ed']) {
    const m = await is(get(who, '/meta'), 200);
    assert.ok(m.access.po.import && m.access.bills.import, who);
  }
  const member = await is(get('pomember', '/meta'), 200);
  assert.equal(member.access.po.import, true);
  assert.equal(member.access.bills, null);

  // Checked only (dry run), so nothing is saved by this test.
  for (const who of ['finance', 'md', 'wd', 'ed']) for (const kind of KINDS) await imp(who, kind, [sample[kind]()], { dryRun: true });
  await imp('pomember', 'po', [po()], { dryRun: true });
  for (const kind of ['trips', 'claims', 'client-claims']) {
    await is(importOf('pomember', kind, [sample[kind]()], { dryRun: true }), 403);
    await imp('billsmember', kind, [sample[kind]()], { dryRun: true });
  }
  await is(importOf('billsmember', 'po', [po()], { dryRun: true }), 403);
  for (const who of ['engineer', 'spare']) for (const kind of KINDS) await is(importOf(who, kind, [sample[kind]()], { dryRun: true }), 403, /do not have access/);

  // A member whose entry permission is switched off cannot import either.
  await is(put('finance', '/settings', { po: { edit: false } }), 200);
  assert.equal((await is(get('pomember', '/meta'), 200)).access.po.import, false);
  await is(importOf('pomember', 'po', [po()], { dryRun: true }), 403, /permission to import purchase orders/);
  await is(put('finance', '/settings', { po: { edit: true } }), 200);
  assert.equal((await is(get('pomember', '/meta'), 200)).access.po.import, true);

  // The Finance Head still cannot add or edit single records.
  await is(post('finance', '/po', po()), 403, /permission/);
  await is(post('finance', '/trips', { employeeId: f.cast.engineer.employee }), 403, /permission/);
  await is(post('finance', '/claims', claim()), 403, /permission/);
  await is(post('finance', '/client-claims', client()), 403, /permission/);
  const made = (await is(post('md', '/po', { projectName: 'Assigned workflow project', vendorName: 'Plain Vendor', amount: 10 }), 201)).item;
  await is(put('finance', `/po/${made._id}`, { __v: made.__v, remarks: 'x' }), 403, /edit purchase orders/);
});

test('a dry run saves nothing, uses no number and sends no alert', async () => {
  const before = await listAll();
  const counters = await Counter.countDocuments({ name: /^finance-/ });
  const nextNumber = (await is(get('pomember', '/po'), 200)).nextNumber;
  const bells = (await bell('finance')).length;
  const rows = { po: [po({ vendorName: 'Dry A' }), po({ vendorName: 'Dry B', approvalStatus: 'In Review' })], trips: [trip({ location: 'Dry city' })], claims: [claim({ description: 'Dry' }), claim({ description: 'Dry 2', approvalStatus: 'In Review' })], 'client-claims': [client({ status: 'Raised' }), client({ client: 'Other client', status: 'Raised', approvalStatus: 'In Review' })] };
  for (const [kind, list] of Object.entries(rows)) {
    const body = await imp(kind === 'po' ? 'pomember' : 'billsmember', kind, list, { dryRun: true });
    assert.equal(body.imported, 0, kind);
    assert.deepEqual(oks(body), list.map(() => true), `${kind} ${JSON.stringify(messages(body))}`);
    assert.deepEqual(body.results.map((r) => r.row), list.map((_, i) => i + 2));
  }
  const after = await listAll();
  for (const k of Object.keys(before)) assert.equal(after[k].length, before[k].length, k);
  assert.equal(await Counter.countDocuments({ name: /^finance-/ }), counters, 'no counter was started');
  assert.equal((await is(get('pomember', '/po'), 200)).nextNumber, nextNumber);
  assert.equal((await bell('finance')).length, bells);
  // Duplicates and bad rows are found by the dry run too.
  const again = await imp('pomember', 'po', [po({ vendorName: 'Dry C' }), po({ vendorName: 'dry c' }), po({ amount: 0 })], { dryRun: true });
  assert.deepEqual(messages(again), ['ok', 'Repeats row 2.', 'The PO amount must be more than zero.']);
});

test('good and bad rows together: the good ones are saved in file order, each bad one says why', async () => {
  const rows = [
    po({ vendorName: 'Mixed A', amount: 1000 }),
    po({ vendorName: '' }),
    po({ vendorName: 'Mixed bad amount', amount: 'abc' }),
    po({ vendorName: 'Mixed B', approvalStatus: 'in review' }),
    po({ vendorName: 'Mixed bad status', approvalStatus: 'Bogus' }),
    po({ vendorName: 'Mixed bad dates', issueDate: day(0), dueDate: day(-3) }),
    po({ vendorName: 'Mixed C', number: 'dt/po/26-27/0900' }),
    po({ vendorName: 'Mixed no project', projectName: '' }),
  ];
  const next = (await is(get('pomember', '/po'), 200)).nextNumber;
  const dry = await imp('pomember', 'po', rows, { dryRun: true });
  assert.equal((await is(get('pomember', '/po'), 200)).nextNumber, next);
  const body = await imp('pomember', 'po', rows);
  assert.deepEqual(oks(body), [true, false, false, true, false, false, true, false]);
  assert.deepEqual(oks(dry), oks(body));
  assert.equal(body.imported, 3);
  assert.match(body.results[1].message, /vendor/);
  assert.match(body.results[2].message, /PO amount as a number/);
  assert.match(body.results[4].message, /Select the approval status/);
  assert.match(body.results[5].message, /before the issue date/);
  assert.match(body.results[7].message, /project/);
  assert.equal(body.results[0].label, 'Mixed A · Assigned workflow project');
  assert.equal(body.results[6].label, 'DT/PO/26-27/0900');
  const saved = (await listAll()).po.filter((p) => p.vendorName.startsWith('Mixed'));
  assert.deepEqual(saved.map((p) => p.vendorName).sort(), ['Mixed A', 'Mixed B', 'Mixed C']);
  const [a, b, c] = ['Mixed A', 'Mixed B', 'Mixed C'].map((v) => saved.find((p) => p.vendorName === v));
  assert.equal(a.number, next);
  assert.equal(b.number, `${next.slice(0, -4)}${String(Number(next.slice(-4)) + 1).padStart(4, '0')}`, 'numbers follow the file order');
  assert.equal(c.number, 'DT/PO/26-27/0900');
  assert.equal(b.approvalStatus, 'In Review');
  assert.equal(a.issueDate, today());
});

test('importing the same file twice adds nothing the second time', async () => {
  const first = [po({ vendorName: 'Twice A', dueDate: day(5) }), po({ vendorName: 'Twice B' }), po({ vendorName: 'Twice C', number: 'DT/PO/26-27/0950' })];
  const body = await imp('pomember', 'po', first);
  assert.deepEqual([body.imported, ...oks(body)], [3, true, true, true]);
  const second = await imp('pomember', 'po', [{ ...first[0], vendorName: 'TWICE a' }, first[1], first[2]]);
  assert.deepEqual([second.imported, ...messages(second).map((m) => m.slice(0, 20))], [0, 'Already in DT-MIS.', 'Already in DT-MIS.', 'PO number DT/PO/26-2']);
  // Repeats inside one file.
  const within = await imp('pomember', 'po', [po({ vendorName: 'Within' }), po({ vendorName: 'Within' }), po({ vendorName: 'N one', number: 'DT/PO/26-27/0960' }), po({ vendorName: 'N two', number: 'dt/po/26-27/0960' })]);
  assert.deepEqual(messages(within), ['ok', 'Repeats row 2.', 'ok', 'Repeats row 4.']);
  assert.equal(within.imported, 2);

  const others = { trips: [trip({ location: 'Twice city' })], claims: [claim({ description: 'Twice claim' })], 'client-claims': [client({ client: 'Twice client' })] };
  for (const [kind, rows] of Object.entries(others)) {
    const once = await imp('billsmember', kind, [...rows, ...rows]);
    assert.deepEqual(messages(once), ['ok', 'Repeats row 2.'], kind);
    const twice = await imp('billsmember', kind, rows);
    assert.deepEqual([twice.imported, ...messages(twice)], [0, 'Already in DT-MIS.'], kind);
  }
  // A claim sent with today's date written out is the same claim as one that took the default.
  const dated = await imp('billsmember', 'claims', [claim({ description: 'Twice claim', submittedOn: today() })]);
  assert.deepEqual(messages(dated), ['Already in DT-MIS.']);
  const { po: pos, trips, claims, clientClaims } = await listAll();
  assert.equal(pos.filter((p) => p.vendorName === 'Twice A').length, 1);
  assert.equal(trips.filter((t) => t.location === 'Twice city').length, 1);
  assert.equal(claims.filter((x) => x.description === 'Twice claim').length, 1);
  assert.equal(clientClaims.filter((x) => x.client === 'Twice client').length, 1);
});

test('the same rules as the form: only the Finance Head approves, and nothing is paid before approval', async () => {
  const body = await imp('pomember', 'po', [
    po({ vendorName: 'Rule A', approvalStatus: 'Approved' }), po({ vendorName: 'Rule B', paymentStatus: 'Paid' }), po({ vendorName: 'Rule C', approvalStatus: 'In Review' }),
    po({ vendorName: 'Rule D', approvalStatus: 'Rejected' }),
  ]);
  assert.match(body.results[0].message, /Only the Finance Head can mark this Approved/);
  assert.match(body.results[1].message, /not approved yet/);
  assert.equal(body.results[2].ok, true);
  assert.match(body.results[3].message, /Only the Finance Head can mark this Rejected/);

  const head = await imp('finance', 'po', [po({ vendorName: 'Rule A', approvalStatus: 'Approved' }), po({ vendorName: 'Rule E', approvalStatus: 'Rejected' }), po({ vendorName: 'Rule F', approvalStatus: 'Rejected', reason: 'No budget' })]);
  assert.equal(head.results[0].ok, true, head.results[0].message);
  assert.equal(head.results[1].message, 'Give the reason for rejecting.');
  assert.equal(head.results[2].ok, true);
  const saved = (await listAll()).po.find((p) => p.vendorName === 'Rule A');
  assert.equal(saved.approvalStatus, 'Approved');
  assert.equal(saved.approval.byName, 'Test finance');
  assert.equal(saved.history[0].byName, 'Test finance');
  assert.equal(saved.createdByName, 'Test finance');

  const claims = await imp('billsmember', 'claims', [
    claim({ description: 'Rule 1', approvalStatus: 'Approved', approvedAmount: 500 }), claim({ description: 'Rule 2', approvalStatus: 'Approved' }), claim({ description: 'Rule 3', paymentStatus: 'Paid' }),
  ]);
  assert.match(claims.results[0].message, /Only the Finance Head can enter an approved amount/);
  assert.match(claims.results[1].message, /Only the Finance Head can mark this Approved/);
  assert.match(claims.results[2].message, /not approved yet/);
  const headClaims = await imp('finance', 'claims', [
    claim({ description: 'Rule 1', approvalStatus: 'Approved', approvedAmount: 500 }), claim({ description: 'Rule 2', approvalStatus: 'Approved' }), claim({ description: 'Rule 4', approvalStatus: 'Approved', approvedAmount: 5000 }),
  ]);
  assert.deepEqual(oks(headClaims), [true, false, false]);
  assert.match(headClaims.results[1].message, /Enter the approved amount/);
  assert.match(headClaims.results[2].message, /cannot be more than/);
  const approved = (await listAll()).claims.find((x) => x.description === 'Rule 1');
  assert.deepEqual([approved.approvalStatus, approved.approvedAmount, approved.payBy], ['Approved', 500, day(7)]);

  const trips = await imp('billsmember', 'trips', [trip({ location: 'Rule 1', status: 'Approved' }), trip({ location: 'Rule 2', status: 'Verified' }), trip({ location: 'Rule 3', status: 'In Review' }), trip({ location: 'Rule 4', travelFrom: day(0), travelTo: day(-2) })]);
  assert.match(trips.results[0].message, /Only the Finance Head can approve a settlement/);
  assert.match(trips.results[1].message, /checklist/);
  assert.equal(trips.results[2].ok, true);
  assert.match(trips.results[3].message, /Travel to cannot be before travel from/);
});

test('the first history line names the file and the person; the Activity log reads it', async () => {
  const fileName = 'vendors-dec.xlsx';
  const rows = { po: [po({ vendorName: 'History PO', amount: 50000 })], trips: [trip({ location: 'History city' })], claims: [claim({ description: 'History claim' })], 'client-claims': [client({ client: 'History client' })] };
  for (const [kind, list] of Object.entries(rows)) assert.equal((await imp(kind === 'po' ? 'pomember' : 'billsmember', kind, list, { fileName })).imported, 1, kind);
  const all = await listAll();
  const first = (record) => record.history[0];
  const p = all.po.find((x) => x.vendorName === 'History PO');
  assert.equal(first(p).action, `Imported from ${fileName} (${rules.money(50000)}, Pending)`);
  assert.equal(first(p).byName, 'Nikhil Bhosale');
  assert.ok(first(p).at);
  assert.equal(first(all.trips.find((x) => x.location === 'History city')).action, `Imported from ${fileName}`);
  assert.equal(first(all.claims.find((x) => x.description === 'History claim')).action, `Imported from ${fileName} (${rules.money(2000)}, Pending)`);
  const k = all.clientClaims.find((x) => x.client === 'History client');
  assert.equal(first(k).action, `Imported from ${fileName}`);
  assert.equal(first(k).byName, 'Sneha Kulkarni');
  const log = await is(get('finance', '/log?tab=po'), 200);
  assert.ok(log.items.some((r) => r.reference === p.number && r.latest.byName === 'Nikhil Bhosale'));
  // A normal save still says Created.
  const plain = (await is(post('md', '/po', { projectName: 'Assigned workflow project', vendorName: 'Plain History', amount: 5 }), 201)).item;
  assert.equal(plain.history[0].action, `Created (${rules.money(5)}, Pending)`);
});

test('one alert for the whole file, to the Finance Head, only when records wait for approval', async () => {
  const fresh = async (who, work) => {
    const seen = new Set((await bell(who)).map((n) => n.id));
    const out = await work();
    return { out, news: (await bell(who)).filter((n) => !seen.has(n.id)) };
  };
  const review = (n, base) => Array.from({ length: n }, (_, i) => po({ vendorName: `${base} ${i}`, approvalStatus: 'In Review' }));
  const a = await fresh('finance', () => imp('pomember', 'po', [...review(3, 'Alert'), po({ vendorName: 'Alert plain' }), po({ vendorName: '' })]));
  assert.equal(a.out.imported, 4);
  assert.equal(a.news.length, 1, JSON.stringify(a.news));
  assert.equal(a.news[0].title, '3 purchase orders were imported and are waiting for your approval');
  assert.equal(a.news[0].link.view, 'finance-po');
  const first = (await listAll()).po.find((x) => x.vendorName === 'Alert 0');
  assert.equal(a.news[0].link.id, first._id);

  const one = await fresh('finance', () => imp('pomember', 'po', review(1, 'Alert single')));
  assert.deepEqual(one.news.map((n) => n.title), ['1 purchase order was imported and is waiting for your approval']);
  const dry = await fresh('finance', () => imp('pomember', 'po', review(2, 'Alert dry'), { dryRun: true }));
  assert.equal(dry.news.length, 0);
  const none = await fresh('finance', () => imp('pomember', 'po', [po({ vendorName: 'Alert none' })]));
  assert.equal(none.news.length, 0);
  const self = await fresh('finance', () => imp('finance', 'po', review(2, 'Alert head')));
  assert.equal(self.news.length, 0, 'the Finance Head is not told about their own import');

  const claims = await fresh('finance', () => imp('billsmember', 'claims', [claim({ description: 'Alert 1', approvalStatus: 'In Review' }), claim({ description: 'Alert 2', approvalStatus: 'In Review' })]));
  assert.deepEqual(claims.news.map((n) => n.title), ['2 reimbursement claims were imported and are waiting for your approval']);
  assert.equal(claims.news[0].link.view, 'finance-bills');
  const clients = await fresh('finance', () => imp('billsmember', 'client-claims', [client({ client: 'Alert client', approvalStatus: 'In Review' })]));
  assert.deepEqual(clients.news.map((n) => n.title), ['1 client claim was imported and is waiting for your approval']);
  const trips = await fresh('finance', () => imp('billsmember', 'trips', [trip({ location: 'Alert trip', status: 'In Review' })]));
  assert.equal(trips.news.length, 0);
});

test('employees and projects are found by their text', async () => {
  const eng = f.cast.engineer.employee;
  const body = await imp('billsmember', 'trips', [
    trip({ employeeName: undefined, empId: 'test-engineer', location: 'T1' }),
    trip({ employeeName: ' test   ENGINEER  workflow ', location: 'T2' }),
    trip({ employeeName: 'Totally Wrong', empId: 'TEST-ENGINEER', location: 'T3' }),
    trip({ employeeName: undefined, empId: 'NOPE-1', location: 'T4' }),
    trip({ employeeName: 'Nobody Here', location: 'T5' }),
    trip({ employeeName: 'Dup Person', location: 'T6' }),
    trip({ employeeName: 'Gone Away', location: 'T7' }),
    trip({ employeeName: 'Meera Joshi', location: 'T8' }),
    trip({ employeeName: 'meera k joshi', location: 'T9' }),
    trip({ employeeName: undefined, location: 'T10' }),
    trip({ employeeName: 'Dup Person', empId: 'TEST-dup2', location: 'T11' }),
  ]);
  assert.deepEqual(oks(body), [true, true, true, false, false, false, false, true, true, false, true]);
  assert.equal(body.results[3].message, 'Employee ID NOPE-1 is not in DT-MIS.');
  assert.equal(body.results[4].message, 'No employee named Nobody Here in DT-MIS.');
  assert.equal(body.results[5].message, 'More than one employee is named Dup Person. Add the Employee ID.');
  assert.equal(body.results[6].message, 'No employee named Gone Away in DT-MIS.');
  assert.match(body.results[9].message, /Select the employee/);
  assert.equal(body.results[0].label, 'Test engineer Workflow · Assigned workflow project');
  const trips = (await listAll()).trips;
  const at = (location) => trips.find((t) => t.location === location);
  for (const l of ['T1', 'T2', 'T3']) assert.deepEqual([at(l).employee, at(l).employeeName, at(l).empId], [eng, 'Test engineer Workflow', 'TEST-ENGINEER'], l);
  assert.deepEqual([at('T8').employee, at('T8').employeeName], [f.cast['TEST-meera'].employee, 'Meera K Joshi']);
  assert.equal(at('T9').employee, f.cast['TEST-meera'].employee);
  assert.equal(at('T11').employee, f.cast['TEST-dup2'].employee);

  // Claims: an unknown or repeated name stays as typed; an unknown ID is an error.
  const claims = await imp('billsmember', 'claims', [
    claim({ employeeName: undefined, empId: 'test-qs', description: 'C1' }),
    claim({ employeeName: 'Unknown Person', description: 'C2' }),
    claim({ employeeName: 'Dup Person', description: 'C3' }),
    claim({ employeeName: 'Unknown Person', empId: 'NOPE', description: 'C4' }),
    claim({ employeeName: 'Meera Joshi', description: 'C5' }),
    claim({ employeeName: undefined, description: 'C6' }),
  ]);
  assert.deepEqual(oks(claims), [true, true, true, false, true, false]);
  assert.equal(claims.results[3].message, 'Employee ID NOPE is not in DT-MIS.');
  assert.match(claims.results[5].message, /Enter the employee name/);
  const saved = (await listAll()).claims;
  const claimAt = (d) => saved.find((x) => x.description === d);
  assert.equal(claimAt('C1').employee, f.cast.qs.employee);
  assert.deepEqual([claimAt('C2').employee, claimAt('C2').employeeName], [null, 'Unknown Person']);
  assert.deepEqual([claimAt('C3').employee, claimAt('C3').employeeName], [null, 'Dup Person']);
  assert.equal(claimAt('C5').employee, f.cast['TEST-meera'].employee);
  const clients = await imp('billsmember', 'client-claims', [client({ employeeName: 'Unknown Person' }), client({ employeeName: undefined, empId: 'NOPE', client: 'Another' })]);
  assert.deepEqual(messages(clients), ['ok', 'Employee ID NOPE is not in DT-MIS.']);

  // Purchase orders: the requester.
  const pos = await imp('pomember', 'po', [po({ vendorName: 'R1', requestedByName: 'test engineer workflow' }), po({ vendorName: 'R2', requestedByName: 'Someone Else' }), po({ vendorName: 'R3', requestedByName: 'Dup Person' })]);
  assert.deepEqual(oks(pos), [true, true, true]);
  const list = (await listAll()).po;
  const r = (v) => list.find((p) => p.vendorName === v);
  assert.deepEqual([r('R1').requestedBy, r('R1').requestedByName], [eng, 'Test engineer Workflow']);
  assert.deepEqual([r('R2').requestedBy ?? null, r('R2').requestedByName], [null, 'Someone Else']);
  assert.deepEqual([r('R3').requestedBy ?? null, r('R3').requestedByName], [null, 'Dup Person']);

  // The Project column takes a name, a project code or a job number.
  const projects = await imp('pomember', 'po', ['ASSIGNED WORKFLOW PROJECT', 'test-assigned', 'jn-77/26', 'Some Other Site'].map((projectName, i) => po({ vendorName: `P${i}`, projectName })));
  assert.deepEqual(oks(projects), [true, true, true, true]);
  const byProject = (await listAll()).po;
  for (const i of [0, 1, 2]) assert.deepEqual([byProject.find((p) => p.vendorName === `P${i}`).project, byProject.find((p) => p.vendorName === `P${i}`).projectName], [f.project, 'Assigned workflow project'], `P${i}`);
  assert.deepEqual([byProject.find((p) => p.vendorName === 'P3').project ?? null, byProject.find((p) => p.vendorName === 'P3').projectName], [null, 'Some Other Site']);
});

test('choices ignore case, hospitality items split on commas and expense columns fill the trip', async () => {
  const body = await imp('billsmember', 'trips', [
    trip({ location: 'Choice 1', department: 'mep', mode: 'flight', tickets: 6500, hotelBill: 4000, hotel: 'Taj', food: 900, billsSubmitted: true }),
    trip({ location: 'Choice 2', mode: 'Teleport' }),
  ]);
  assert.deepEqual(oks(body), [true, false]);
  assert.equal(body.results[1].message, 'Select the travel mode.');
  const t = (await listAll()).trips.find((x) => x.location === 'Choice 1');
  assert.deepEqual([t.department, t.mode, t.hotel, t.billsSubmitted, t.client], ['MEP', 'Flight', 'Taj', true, 'Acme Developers']);
  assert.deepEqual([t.expenses.tickets, t.expenses.hotel, t.expenses.food, t.expenses.conveyance], [6500, 4000, 900, 0]);
  assert.equal(t.billsReceivedOn, today());

  const claims = await imp('billsmember', 'claims', [claim({ description: 'Choice claim', expenseType: 'local CONVEYANCE', department: 'plumbing & fire' }), claim({ description: 'Choice bad', expenseType: 'Holiday' })]);
  assert.deepEqual(oks(claims), [true, false]);
  assert.equal(claims.results[1].message, 'Select the expense type.');
  const c = (await listAll()).claims.find((x) => x.description === 'Choice claim');
  assert.deepEqual([c.expenseType, c.department], ['Local conveyance', 'Plumbing & Fire']);

  const clients = await imp('billsmember', 'client-claims', [
    client({ client: 'Choice A', hospitality: 'yes', items: 'accommodation, FOOD', eligibleAmount: 3000 }),
    client({ client: 'Choice B', hospitality: 'Yes', items: 'Spa' }),
    client({ client: 'Choice C', hospitality: 'Yes' }),
    client({ client: 'Choice D', hospitality: 'No', items: 'Food' }),
  ]);
  assert.deepEqual(oks(clients), [true, false, false, true]);
  assert.equal(clients.results[1].message, 'Unknown hospitality item.');
  assert.match(clients.results[2].message, /Choose at least one kind of hospitality/);
  const k = (await listAll()).clientClaims;
  assert.deepEqual([k.find((x) => x.client === 'Choice A').hospitality, k.find((x) => x.client === 'Choice A').items], ['Yes', ['Accommodation', 'Food']]);
  assert.deepEqual(k.find((x) => x.client === 'Choice D').items, []);
});

test('a bad request is refused whole: more than 500 rows, none, or the wrong shape', async () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ row: i + 2, values: po({ vendorName: `Bulk ${i}` }) }));
  await is(post('pomember', '/po/import', { fileName: 'x.xlsx', dryRun: true, rows: rows(501) }), 400, /at most 500/);
  const full = await is(post('pomember', '/po/import', { fileName: 'x.xlsx', dryRun: true, rows: rows(500) }), 200);
  assert.deepEqual([full.results.length, full.imported], [500, 0]);
  assert.ok(full.results.every((r) => r.ok));
  await is(post('pomember', '/po/import', { fileName: 'x.xlsx', dryRun: true, rows: [] }), 400, /no rows/);
  await is(post('pomember', '/po/import', { dryRun: true, rows: rows(1) }), 400, /file name/);
  await is(post('pomember', '/po/import', { fileName: 'x.xlsx', rows: rows(1) }), 400);
  await is(post('pomember', '/po/import', { fileName: 'x.xlsx', dryRun: 'yes', rows: rows(1) }), 400);
  await is(post('pomember', '/po/import', { fileName: 'x.xlsx', dryRun: true, rows: [{ row: 0, values: {} }] }), 400);
  await is(post('pomember', '/po/import', { fileName: 'x.xlsx', dryRun: true, rows: [{ row: 2, values: [] }] }), 400);
  await is(post('pomember', '/po/import', { fileName: 'x.xlsx', dryRun: true, rows: rows(1), extra: 1 }), 400);
  // A column the form does not have is reported on its row.
  const odd = await imp('pomember', 'po', [po({ vendorName: 'Odd', colour: 'red' })], { dryRun: true });
  assert.match(odd.results[0].message, /cannot be set: colour/);
});

test('a downloaded report can be read back: its headings find the columns, and its rows are the records already there', async () => {
  const all = await listAll();
  const view = rules.billsView(all, today());
  const sheets = billSheets(view);
  const register = poSheets(rules.withPoState(all.po, today()))[0];
  const check = (sheet, fields, notInReport, calculated) => {
    const map = autoMap(sheet.header, fields);
    assert.deepEqual(fields.filter((x) => map[x.key] < 0).map((x) => x.key), notInReport, sheet.name);
    const used = new Set(Object.values(map));
    assert.deepEqual(sheet.header.filter((_, i) => !used.has(i)), calculated, sheet.name);
    assert.equal(findHeader([sheet.header, ...sheet.rows], fields).at, 0);
    return map;
  };
  const poMap = check(register, PO_FIELDS, [], ['Days overdue', 'Status', 'Documents']);
  check(sheets[0], TRIP_FIELDS, ['advanceDate', 'tickets', 'hotelBill', 'food', 'conveyance', 'cab', 'other', 'billsSubmitted', 'hardcopyReceived', 'billsReceivedOn'],
    ['Bookings (₹)', 'Other expenses (₹)', 'Total claimed (₹)', 'Client-covered (₹)', 'To recover (₹)', 'Payable to employee (₹)', 'Paid through claim', 'Status', 'Pay by', 'Days overdue']);
  check(sheets[2], CLAIM_FIELDS, [], ['Days overdue']);
  check(sheets[3], CLIENT_FIELDS, ['empId', 'department'], ['Reference', 'Raised on']);
  assert.deepEqual(PO_TYPES.map((t) => t.key).concat(BILL_TYPES.map((t) => t.key)), KINDS);
  assert.deepEqual(BILL_TYPES.map((t) => t.label), ['Travel expenses', 'Reimbursements', 'Client claims']);
  for (const x of [...PO_FIELDS, ...TRIP_FIELDS, ...CLAIM_FIELDS, ...CLIENT_FIELDS]) assert.ok(['text', 'date', 'number', 'yesno'].includes(x.type), x.key);

  // The report's own rows, read the way the import window reads them, are all "already in DT-MIS" once the PO numbers are left out.
  const rows = register.rows.slice(0, -1).map((cells, i) => ({
    row: i + 2,
    values: Object.fromEntries(PO_FIELDS.filter((x) => poMap[x.key] >= 0 && x.key !== 'number').map((x) => {
      const v = cells[poMap[x.key]];
      return [x.key, x.type === 'date' ? toDay(v) ?? v : x.type === 'number' ? toNumber(v) : String(v)];
    }).filter(([, v]) => v !== '' && v !== null)),
  }));
  assert.equal(rows.length, all.po.length);
  assert.ok(rows.length > 10);
  const body = await is(post('finance', '/po/import', { fileName: 'purchase-orders.xlsx', dryRun: true, rows }), 200);
  // A rejected PO cannot be entered without its reason, which the report does not carry.
  const rejected = all.po.filter((p) => p.approvalStatus === 'Rejected').length;
  assert.ok(rejected > 0);
  const rest = body.results.filter((r) => r.message !== 'Already in DT-MIS.').map((r) => r.message);
  assert.deepEqual(rest, Array(rejected).fill('Give the reason for rejecting.'), 'every other row of the report was read back as a record that exists');
  // And with their numbers kept, each is refused for that number.
  const numbered = rows.map((r, i) => ({ ...r, values: { ...r.values, number: register.rows[i][poMap.number] } }));
  const again = await is(post('finance', '/po/import', { fileName: 'purchase-orders.xlsx', dryRun: true, rows: numbered }), 200);
  assert.ok(again.results.every((r) => /already exists|Give the reason/.test(r.message)), JSON.stringify(messages(again)));
});
