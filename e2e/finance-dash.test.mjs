import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as calc from '../api/src/utils/financeCalc.js';
import { startLocalFixture } from './local-fixture.mjs';

// 24 Dec 2026: Finance & Management Dashboard engine and API (client specification section 7).
const near = (actual, expected, note = '') => assert.ok(Math.abs(actual - expected) < 0.01, `${note} expected ${expected}, got ${actual}`);
const fees = (service, projectType, extra = {}, split) => calc.splitInvoice({ service, projectType, salesAmount: 100000, ...extra }, split);
const nonZero = (r) => Object.fromEntries(Object.entries(r.fees).filter(([, v]) => v));
const sum = (list, key) => list.reduce((s, x) => s + x[key], 0);

describe('engine', () => {
  test('the web copy is byte-identical', () => {
    const read = (p) => readFileSync(resolve(import.meta.dirname, '..', p));
    assert.ok(read('api/src/utils/financeCalc.js').equals(read('web/src/lib/financeCalc.js')));
  });

  test('every row of the split table and every rule', () => {
    const cases = {
      'SMEP|Residential': { STR: 50000, PHE: 15000, FIRE: 10000, ELE: 17500, HVAC: 7500 },
      'STR|Residential': { STR: 100000 },
      'MEP|Residential': { PHE: 30000, FIRE: 20000, ELE: 35000, HVAC: 15000 },
      'PHE|Residential': { PHE: 100000 }, 'FIRE|Residential': { FIRE: 100000 }, 'ELE|Residential': { ELE: 100000 },
      'HVAC|Residential': { HVAC: 100000 }, 'IGBC|Residential': { IGBC: 100000 },
      'BIM STR|Residential': { BIMSTR: 100000 }, 'BIM MEP|Residential': { BIMMEP: 100000 },
      'SMEP|Commercial': { STR: 50000, PHE: 12500, FIRE: 7500, ELE: 17500, HVAC: 12500 },
      'STR|Commercial': { STR: 100000 },
      'MEP|Commercial': { PHE: 25000, FIRE: 15000, ELE: 35000, HVAC: 25000 },
      'PHE|Commercial': { PHE: 100000 }, 'FIRE|Commercial': { FIRE: 100000 }, 'ELE|Commercial': { ELE: 100000 },
      'HVAC|Commercial': { HVAC: 100000 }, 'IGBC|Commercial': { IGBC: 100000 },
      'BIM STR|Commercial': { BIMSTR: 100000 }, 'BIM MEP|Commercial': { BIMMEP: 100000 },
    };
    for (const [key, expected] of Object.entries(cases)) {
      const [service, type] = key.split('|');
      const r = fees(service, type);
      assert.deepEqual(nonZero(r), expected, key);
      near(r.total, 100000, key);
      assert.equal(r.reco, 0, key);
      assert.deepEqual(nonZero(fees(service.toLowerCase(), type.toUpperCase())), expected, `${key} ignores case`);
    }
    for (const [service, type] of [['Peer Review', 'Residential'], ['SMEP', 'Industrial'], ['Other', 'Commercial'], ['', '']]) {
      const r = fees(service, type);
      assert.deepEqual([r.total, r.reco, r.rule], [0, 100000, ''], `${service} ${type}`);
    }
    // Rows 2-5 of the table, each column.
    assert.deepEqual(calc.DEFAULT_SPLIT.resSmep, { STR: 50, MEP: 50, PHE: 15, FIRE: 10, ELE: 17.5, HVAC: 7.5, BIMSTR: 50, BIMMEP: 50, IGBC: 100 });
    for (const row of Object.values(calc.DEFAULT_SPLIT)) assert.equal(row.MEP, row.PHE + row.FIRE + row.ELE + row.HVAC);
  });

  test('order of the rules: SMEP Commercial structure uses O3; typed fees and typed team numbers', () => {
    const split = structuredClone(calc.DEFAULT_SPLIT);
    split.resSmep.STR = 40; split.comSmep.STR = 60; split.res.IGBC = 70;
    assert.equal(fees('SMEP', 'Commercial', {}, split).fees.STR, 40000);
    assert.equal(fees('IGBC', 'Residential', {}, split).fees.IGBC, 70000);
    const manual = fees('MEP', 'Residential', { feeOverride: { PHE: 1000, FIRE: '' } });
    assert.deepEqual([manual.fees.PHE, manual.fees.FIRE, manual.total, manual.reco], [1000, 20000, 71000, 29000]);
    const typed = fees('STR', 'Residential', { teams: { STR: 'Asha', PHE: 2500, FIRE: '500' } });
    assert.deepEqual([typed.total, typed.reco], [103000, -3000]);
    const credit = calc.splitInvoice({ service: 'MEP', projectType: 'Residential', salesAmount: -100000 });
    assert.deepEqual([credit.fees.PHE, credit.total], [-30000, -100000]);
  });

  test('supporting department cost: the check value of the master and Excel rounding', () => {
    const s = calc.supportCost(24000000);
    assert.deepEqual([s.b, s.ePrime], [29189618, 30084652]);
    assert.equal(s.director, 895034);
    assert.equal(s.parts.admin, 102929);
    assert.equal(Number(calc.DEFAULT_SUPPORT.rows[1].fixedPct.toFixed(3)), 11.536);
    assert.equal(Number(calc.DEFAULT_SUPPORT.rows[4].fixedPct.toFixed(3)), 2.852);
    assert.deepEqual([calc.excelRound(2.5), calc.excelRound(-2.5), calc.excelRound(1.005 * 100), calc.excelRound(0)], [3, -3, 101, 0]);
  });

  const masters = { departments: [{ key: 'Structural', service: 'STR' }, { key: 'Plumbing', service: 'PHE' }] };
  const person = (id, name, department, monthly, extra = {}) => ({
    id, empId: id.toUpperCase(), name, department, hod: 'Head One', lead: 'Lead One', region: 'Karnataka (HQ)', type: 'Billable',
    costs: monthly ? [{ from: '2026-04', monthly }, { from: '2026-06', monthly: 0 }] : [], ...extra,
  });
  const data = {
    fy: '2026-27', asOf: '2026-12', masters,
    projects: [{ id: 'p1', jobNo: 'J1', name: 'One' }, { id: 'p2', jobNo: 'J2', name: 'Two' }],
    employees: [
      person('a', 'Asha Rao', 'Structural', 100000), person('b', 'Bina Das', 'Plumbing', 60000),
      person('c', 'No Cost', 'Plumbing', 0), person('q', 'QS Person', 'QS', 50000, { type: 'Supporting' }),
    ],
    allocations: [
      { id: '1', employee: 'a', project: 'p1', stage: 'CD', month: '2026-04', hours: 60 },
      { id: '2', employee: 'a', project: 'p2', stage: 'CD', month: '2026-04', hours: 100 },
      { id: '3', employee: 'a', project: 'p2', stage: 'DD', month: '2026-04', hours: 40 },
      { id: '4', employee: 'b', project: 'p1', stage: 'CD', month: '2026-04', hours: 7 },
      { id: '5', employee: 'q', project: 'p1', stage: 'CD', month: '2026-04', hours: 10 },
      { id: '6', employee: 'c', project: 'p1', stage: 'CD', month: '2026-04', hours: 10 },
    ],
    invoices: [
      { id: 'i1', invoiceNo: 'INV-1', date: '2026-04-10', service: 'SMEP', projectType: 'Residential', salesAmount: 1000000, project: 'p1', teams: { STR: 'asha rao', PHE: 'Bina Das', FIRE: 'Ghost Team' } },
      { id: 'i2', invoiceNo: 'INV-2', date: '2026-05-10', service: 'Peer Review', projectType: 'Residential', salesAmount: 5000, project: null, jobNo: 'J9', teams: {} },
      { id: 'i3', invoiceNo: 'INV-3', date: '2026-04-12', service: 'STR', projectType: 'Commercial', salesAmount: 900, excluded: true, teams: {} },
    ],
    orders: [],
    travel: [
      { id: 't1', employee: 'a', project: 'p2', month: '2026-04', date: '2026-04-03', booking: 1000, actual: 1400 },
      { id: 't2', employee: 'b', project: 'p2', month: '2026-07', date: '2026-07-03', booking: 500, actual: null },
      { id: 't3', employee: 'b', project: 'p1', month: '2026-04', date: '2026-04-04', booking: 99, actual: null, excluded: true },
    ],
    expenses: [
      { id: 'x1', kind: 'opex', month: '2026-04', category: 'Training', amount: 10000, allocation: 'common' },
      { id: 'x2', kind: 'opex', month: '2026-04', category: 'Training', amount: 700, allocation: 'department', department: 'Plumbing' },
      { id: 'x3', kind: 'overhead', month: '2026-04', category: 'Insurance', amount: 3333.33, allocation: 'project', project: 'p2' },
      { id: 'x4', kind: 'opex', month: '2026-04', category: 'Training', amount: 250, allocation: 'department', department: 'Fire' },
      { id: 'x5', kind: 'overhead', month: '2027-02', category: 'Insurance', amount: 800, allocation: 'common' },
      { id: 'x6', kind: 'opex', month: '2026-04', category: 'Training', amount: 1, allocation: 'common', excluded: true },
    ],
  };

  test('cost lines by hours, DT-INT, travel and allocations total the source entries', () => {
    const lines = calc.buildLines(data);
    const of = (employee, month) => lines.costLines.filter((l) => l.employee === employee && l.month === month);
    assert.deepEqual(of('a', '2026-04').map((l) => [l.project, l.stage, l.direct]), [['p1', 'CD', 30000], ['p2', 'CD', 50000], ['p2', 'DD', 20000]]);
    near(sum(of('a', '2026-04'), 'travel'), 1400, 'actual, not booking');
    assert.deepEqual(of('a', '2026-05').map((l) => [l.project, l.direct]), [['DT-INT', 100000]]);
    assert.equal(of('a', '2026-06').length, 0);
    assert.equal(of('q', '2026-04').length, 0, 'supporting salaries are recovered by the support %');
    near(sum(of('c', '2026-04'), 'direct'), 0);
    assert.deepEqual(of('b', '2026-07').map((l) => [l.project, l.direct, l.travel]), [['p2', 0, 500]]);
    const month = (m, key) => sum(lines.costLines.filter((l) => l.month === m), key);
    near(month('2026-04', 'opex'), 10950, 'opex control total');
    near(month('2026-04', 'overhead'), 3333.33, 'overhead control total');
    near(month('2027-02', 'overhead'), 800, 'a month without any cost line');
    assert.ok(lines.costLines.filter((l) => l.month === '2026-04' && l.project === 'DT-INT').every((l) => l.unallocated), 'common entries avoid DT-INT');
    near(sum(lines.costLines.filter((l) => l.department === 'Fire'), 'opex'), 250, 'a department without cost lines keeps its entry');
    const rec = calc.reconcile(data, lines);
    assert.ok(rec.ok, JSON.stringify(rec.checks));
    assert.deepEqual(rec.reco.map((r) => [r.invoiceNo, r.reco]), [['INV-2', 5000]]);
    const codes = calc.exceptions(data, lines).map((e) => e.code);
    for (const code of ['team-not-in-dtmis', 'no-team-named', 'no-monthly-cost', 'expense-unallocated', 'no-split-rule', 'reco', 'travel-variance', 'travel-not-settled', 'job-not-found']) assert.ok(codes.includes(code), code);
  });

  test('consolidated totals are the sum of the rounded team rows; every grouping agrees', () => {
    const lines = calc.buildLines(data);
    const report = calc.consolidated(lines);
    const rows = report.departments.flatMap((d) => d.hods.flatMap((h) => h.teams));
    for (const key of ['A', 'direct', 'B', 'E', 'F', 'C', 'G', 'T', 'O', 'H']) near(report.total[key], sum(rows, key), key);
    near(report.total.A, 1000000, 'A = total billed of all lines');
    const asha = rows.find((r) => r.name === 'Asha Rao');
    const s = calc.supportCost(asha.direct);
    near(asha.A, 500000);
    assert.deepEqual([asha.B, asha.E], [s.b, s.ePrime]);
    near(asha.F, asha.A - asha.E);
    near(asha.H, asha.F - asha.C - asha.T - asha.O);
    assert.equal(rows.find((r) => r.name === 'Ghost Team').notInDtmis, true);
    const cards = calc.summary(lines);
    near(cards.E, report.total.E);
    near(cards.supporting, cards.B - cards.direct);
    near(cards.management, cards.E - cards.B);
    for (const key of ['month', 'project', 'service', 'department', 'stage', 'region', 'employee', 'hod', 'lead']) {
      const groups = calc.groupBy(lines, {}, key);
      for (const k of ['A', 'B', 'E', 'C', 'T', 'O', 'H']) near(sum(groups, k), report.total[k], `${key} ${k}`);
    }
    const plumbing = calc.applyFilters(lines, { department: 'Plumbing', month: ['2026-04'] });
    near(sum(plumbing.feeLines, 'amount'), 150000);
    near(sum(calc.applyFilters(lines, { service: 'PHE', project: '' }).feeLines, 'amount'), 150000);
    assert.equal(calc.buildLines({ ...data, lines }), lines, 'finished lines are used as they are');
  });

  test('900 employees and 750 projects stay quick', () => {
    const many = Array.from({ length: 900 }, (_, i) => person(`e${i}`, `Person ${i}`, 'Structural', 50000, { costs: [{ from: '2026-04', monthly: 50000 }] }));
    const months = calc.fyMonths('2026-27').slice(0, 9);
    const allocations = many.flatMap((e, i) => months.flatMap((month) => [0, 1, 2].map((n) => ({ employee: e.id, project: `p${(i + n * 7) % 750}`, stage: 'CD', month, hours: 50 }))));
    const expenses = months.flatMap((month) => Array.from({ length: 30 }, (_, i) => ({ id: `x${month}${i}`, kind: 'opex', month, amount: 1000, allocation: 'common' })));
    const big = { ...data, employees: many, allocations, expenses, travel: [] };
    const started = Date.now();
    const lines = calc.buildLines(big);
    const report = calc.consolidated(lines);
    calc.reconcile(big, lines);
    calc.exceptions(big, lines);
    near(report.total.C, 270000);
    assert.ok(Date.now() - started < 8000, `took ${Date.now() - started} ms`);
  });
});

describe('API', () => {
  let f;
  const cookies = {};
  const call = async (who, path, { method = 'GET', body } = {}) => {
    const r = await fetch(`${f.base}/api/finance-dash${path}`, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const is = async (promise, status, note = '') => {
    const r = await promise;
    assert.equal(r.status, status, `${note} ${JSON.stringify(r.body).slice(0, 400)}`);
    return r.body;
  };
  const post = (who, path, body = {}) => call(who, path, { method: 'POST', body });
  const put = (who, path, body) => call(who, path, { method: 'PUT', body });
  const del = (who, path, body = {}) => call(who, path, { method: 'DELETE', body });
  const data = async (who = 'finance') => is(call(who, '/data?fy=2026-27'), 200);
  const report = (d) => calc.consolidated(calc.buildLines(d), d.params);
  const ids = {};

  before(async () => {
    // The office-network rule of a local .env is not what is under test here.
    process.env.RESTRICT_PUBLIC_ENTRY = 'false';
    f = await startLocalFixture();
    const { Employee, Project, User } = f.models;
    const api = (p) => import(new URL(`../api/${p}`, import.meta.url));
    const { WorkEntry } = await api('src/models/WorkEntry.js');
    const { TravelBooking } = await api('src/models/TravelBooking.js');
    ids.WorkEntry = WorkEntry;
    ids.TravelBooking = TravelBooking;
    ids.FinAudit = (await api('src/models/finance/FinAudit.js')).FinAudit;
    await (await api('src/models/finance/FinInvoiceLine.js')).FinInvoiceLine.init();
    await (await api('src/models/finance/FinEmployeeCost.js')).FinEmployeeCost.init();

    const passwordHash = (await User.findById(f.cast.tl.user).select('+passwordHash')).passwordHash;
    const extra = [
      ['phe', 'engineer_drafter', { firstName: 'Bina', lastName: 'Das', department: 'PHE', reportingManager: 'Vikram Head', branch: 'Hyderabad' }],
      ['phehead', 'team_lead', { firstName: 'Vikram', lastName: 'Head', department: 'Plumbing', designation: 'Principal Team Lead', branch: 'Hyderabad' }],
      ['fin2', 'engineer_drafter', { firstName: 'Second', lastName: 'Finance', department: 'Finance' }],
    ];
    for (const [key, role, fields] of extra) {
      const e = await Employee.create({ empId: `TEST-${key}`, ...fields });
      const u = await User.create({ name: `${fields.firstName} ${fields.lastName}`, email: `${key}@datum-test.example`, role, employee: e._id, passwordHash });
      f.cast[key] = { email: u.email, employee: String(e._id), user: String(u._id) };
    }
    await Employee.updateOne({ _id: f.cast.engineer.employee }, { firstName: 'Asha', lastName: 'Rao', reportingManager: 'Test tl Workflow' });
    await Employee.updateOne({ _id: f.cast.tl.employee }, { designation: 'Principal Team Lead' });
    await Project.updateOne({ _id: f.project }, { jobNumber: 'WO-1001', projectType: 'Residential', clientName: 'Acme', location: { city: 'Bengaluru', state: 'Karnataka' } });
    await WorkEntry.create({ refNo: 'WE-1', employee: f.cast.engineer.employee, project: f.project, stage: 'CD', date: new Date('2026-04-06'), hours: 6, otherHours: [{ project: f.other, hours: 2 }] });
    await WorkEntry.create({ refNo: 'WE-2', employee: f.cast.phe.employee, project: f.project, stage: 'DD', date: new Date('2026-04-30T19:00:00Z'), hours: 8 });
    await WorkEntry.create({ refNo: 'WE-3', employee: f.cast.phe.employee, project: f.project, stage: 'CD', date: new Date('2026-04-07'), hours: 8 });
    ids.booking = String((await TravelBooking.create({ employee: f.cast.phe.employee, project: f.project, departureDate: new Date('2026-04-09'), fromCity: 'Hyderabad', toCity: 'Bengaluru', transportFare: '4000.00', hotel: 'Inn', hotelAmount: '1500.00', extraCharges: 100, status: 'Booked' }))._id);
    for (const key of ['finance', 'md', 'ed', 'tl', 'outsider', 'fin2', 'engineer']) {
      const r = await fetch(`${f.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
      assert.equal(r.status, 200, `Login ${key}`);
      cookies[key] = r.headers.get('set-cookie').split(';')[0];
    }
  });
  after(async () => { await f?.stop(); });

  test('access levels: roles, read-only management and department logins', async () => {
    for (const who of ['outsider', 'tl', 'fin2']) await is(call(who, '/data'), 403, who);
    const admin = await data();
    assert.deepEqual(admin.access, { level: 'admin', department: null });
    assert.ok(admin.masters.users.some((u) => u.user === f.cast.fin2.user));
    await is(put('md', '/roles', { roles: [] }), 403);
    const roles = [{ user: f.cast.fin2.user, level: 'finance' }, { user: f.cast.tl.user, level: 'dept', department: 'Structural' }];
    await is(put('finance', '/roles', { roles: [{ user: f.cast.tl.user, level: 'dept' }] }), 400, 'a department login needs a department');
    await is(put('finance', '/roles', { roles }), 200);
    assert.equal((await data('fin2')).access.level, 'finance');
    assert.equal((await data('tl')).access.level, 'dept');
    assert.equal((await data('md')).access.level, 'management');
    await is(call('outsider', '/audit'), 403);

    const writes = [
      ['POST', '/sync'], ['POST', '/snapshots'], ['PUT', '/masters'], ['PUT', '/params'], ['POST', '/params/reset'], ['PUT', '/roles'],
      ['POST', '/adjust'], ['POST', '/adjust/x/revert'], ['PUT', '/expenses/grid'], ['POST', '/expenses'], ['PUT', '/expenses/x'],
      ['DELETE', '/expenses/x'], ['POST', '/expenses/x/files'], ['DELETE', '/expenses/x/files/y'], ['POST', '/import/preview'], ['POST', '/import/confirm'],
    ];
    for (const who of ['md', 'ed', 'tl']) for (const [method, path] of writes) await is(call(who, path, { method, body: {} }), 403, `${who} ${method} ${path}`);
    for (const [method, path] of [['PUT', '/params'], ['POST', '/params/reset'], ['PUT', '/roles']]) await is(call('fin2', path, { method, body: {} }), 403, `finance level ${path}`);
  });

  test('uploads: preview marks new, duplicate, error and identical / differs; confirm stores once', async () => {
    const costs = { type: 'employeecost', fileName: 'cost.xlsx', rows: [
      { empId: 'TEST-engineer', from: '2026-04', monthly: 80000 }, { empId: 'TEST-engineer', from: '2026-05', monthly: 0 },
      { empId: 'TEST-phe', from: 'Apr 2026', monthly: '60,000' }, { empId: 'TEST-phe', from: '2026-05', monthly: 0 },
      { empId: 'NOBODY', from: '2026-04', monthly: 1 },
    ] };
    const seen = await is(post('finance', '/import/preview', costs), 200);
    assert.deepEqual(seen.rows.map((r) => r.status), ['new', 'new', 'new', 'new', 'error']);
    assert.match(seen.rows[4].message, /not in DT-MIS/);
    assert.equal((await is(post('finance', '/import/confirm', costs), 201)).added, 4);

    const sale = { invoiceNo: 'INV-10', date: '15/04/2026', jobNo: 'WO-1001', service: 'SMEP', salesAmount: 1000000, invoiceAmount: 1180000, teams: { STR: 'Asha Rao', PHE: 'Bina Das' } };
    const rows = [
      { ...sale, sheet: { fees: { STR: 500000, PHE: 150000 }, total: 1000000, reco: 0 } },
      { ...sale, invoiceNo: 'INV-11', sheet: { total: 999000 } },
      sale,
      { ...sale, invoiceNo: 'INV-12', salesAmount: 'abc' },
    ];
    const split = { res: { PHE: 31 } };
    const preview = await is(post('fin2', '/import/preview', { type: 'sales', rows, split: calc.DEFAULT_SPLIT }), 200);
    assert.deepEqual(preview.rows.map((r) => r.status), ['new', 'new', 'duplicate', 'error']);
    assert.equal(preview.rows[0].compare.result, 'identical');
    assert.equal(preview.rows[1].compare.columns.total.status, 'differs');
    assert.deepEqual(preview.paramDifferences, []);
    assert.equal((await is(post('fin2', '/import/preview', { type: 'sales', rows: [sale], split }), 200)).paramDifferences[0].column, 'PHE');
    const done = await is(post('finance', '/import/confirm', { type: 'sales', fileName: 'sales.xlsx', rows }), 201);
    assert.deepEqual([done.added, done.duplicates, done.errors], [2, 1, 1]);
    const again = await is(post('finance', '/import/confirm', { type: 'sales', rows }), 201);
    assert.deepEqual([again.added, again.duplicates], [0, 3]);
    const credit = { type: 'sales', source: 'manual', rows: [{ invoiceNo: 'CN-1', date: '2026-04-20', jobNo: 'WO-1001', service: 'STR', kind: 'credit', salesAmount: 100000, teams: { STR: 'Asha Rao' } }] };
    assert.equal((await is(post('finance', '/import/confirm', credit), 201)).added, 1);

    const team = await is(post('finance', '/import/preview', { type: 'teamcost', rows: [{ team: 'Check row', direct: 24000000, b: 29189618, ePrime: 30084652 }, { direct: 24000000, admin: 1 }] }), 200);
    assert.deepEqual(team.rows.map((r) => r.compare.result), ['identical', 'differs']);

    const trip = { type: 'travel', rows: [{ empId: 'TEST-engineer', date: '2026-04-11', jobNo: 'WO-1001', booking: 900, actual: 950 }, { empId: 'TEST-phe', date: '2026-04-09', booking: 5600 }] };
    const trips = await is(post('finance', '/import/confirm', trip), 201);
    assert.deepEqual([trips.added, trips.duplicates], [1, 1], 'the DT-MIS booking is not counted twice');
    const bad = await is(post('finance', '/import/preview', { type: 'opex', rows: [{ month: '2026-04', category: 'Parties', amount: 5 }, { month: 'x', category: 'Training', amount: 5 }] }), 200);
    assert.deepEqual(bad.rows.map((r) => r.status), ['error', 'error']);
    const ledger = { type: 'opex', source: 'ledger', rows: [{ month: '2026-04', category: 'training', amount: 12000, description: 'Courses' }] };
    assert.equal((await is(post('finance', '/import/confirm', ledger), 201)).added, 1);
    assert.equal((await is(post('finance', '/import/confirm', ledger), 201)).duplicates, 1);
  });

  test('data: live DT-MIS hours and travel, masters, names and control totals', async () => {
    const d = await data();
    const phe = d.employees.find((e) => e.id === f.cast.phe.employee);
    assert.deepEqual([phe.department, phe.lead, phe.hod, phe.region, phe.type], ['Plumbing', 'Vikram Head', 'Vikram Head', 'Telangana & AP', 'Billable']);
    const own = d.allocations.filter((a) => a.employee === f.cast.phe.employee).map((a) => [a.month, a.stage, a.hours]).sort();
    assert.deepEqual(own, [['2026-04', 'CD', 8], ['2026-05', 'DD', 8]], 'IST calendar month');
    assert.equal(d.allocations.find((a) => a.project === f.other).hours, 2, 'other-project hours');
    const trip = d.travel.find((t) => t.id === ids.booking);
    assert.deepEqual([trip.booking, trip.actual, trip.date, trip.service], [5600, null, '2026-04-09', 'PHE']);
    assert.equal(d.projects.find((p) => p.id === f.project).region, 'Karnataka (HQ)');
    assert.equal(d.lines, null);
    assert.equal(d.syncedAt.salesforce, null);
    const lines = calc.buildLines(d);
    const rec = calc.reconcile(d, lines);
    assert.ok(rec.ok, JSON.stringify(rec.checks));
    near(report(d).total.A, 1900000);
    near(report(d).total.direct, 140000);
    near(report(d).total.T, 6550);
    near(report(d).total.C, 12000);
  });

  test('a change needs a reason, keeps the source value, is audited and can be reverted', async () => {
    const before = await data();
    const invoice = before.invoices.find((i) => i.invoiceNo === 'INV-10');
    const change = { recordType: 'invoice', id: invoice.id, changes: { salesAmount: 2000000, teams: { FIRE: 'Unknown Team' } } };
    await is(post('finance', '/adjust', change), 400, 'no reason');
    await is(post('finance', '/adjust', { ...change, reason: '  ' }), 400);
    await is(post('finance', '/adjust', { ...change, changes: { invoiceNo: 'X' }, reason: 'r' }), 400);
    await is(post('finance', '/adjust', { ...change, changes: { salesAmount: 1000000 }, reason: 'r' }), 400, 'nothing changed');
    const saved = await is(post('fin2', '/adjust', { ...change, reason: 'Revised invoice' }), 201);
    let d = await data('md');
    let now = d.invoices.find((i) => i.id === invoice.id);
    assert.deepEqual([now.salesAmount, now.teams.FIRE, now.teams.STR], [2000000, 'Unknown Team', 'Asha Rao']);
    assert.deepEqual([now.edited.salesAmount.before, now.edited.salesAmount.after, now.edited.salesAmount.reason, now.edited.salesAmount.by], [1000000, 2000000, 'Revised invoice', 'Second Finance']);
    near(report(d).total.A, 2900000);
    const stored = await (await import(new URL('../api/src/models/finance/FinInvoiceLine.js', import.meta.url))).FinInvoiceLine.findById(invoice.id).lean();
    assert.equal(stored.salesAmount, 1000000, 'the received line is untouched');
    await is(post('finance', `/adjust/${saved.id}/revert`, {}), 400);
    await is(post('finance', `/adjust/${saved.id}/revert`, { reason: 'Wrong revision' }), 200);
    d = await data();
    now = d.invoices.find((i) => i.id === invoice.id);
    assert.deepEqual([now.salesAmount, now.edited], [1000000, undefined]);
    await is(post('finance', `/adjust/${saved.id}/revert`, { reason: 'again' }), 404);

    const alloc = d.allocations.find((a) => a.employee === f.cast.phe.employee && a.stage === 'CD');
    await is(post('finance', '/adjust', { recordType: 'allocation', id: alloc.id, changes: { hours: 4, project: f.other }, reason: 'Booked on the wrong job' }), 201);
    await is(post('finance', '/adjust', { recordType: 'travel', id: ids.booking, changes: { actual: 6000 }, reason: 'Settled' }), 201);
    await is(post('finance', '/adjust', { recordType: 'employee', id: f.cast.phe.employee, changes: { monthly: 66000, from: '2026-04' }, reason: 'Revised CTC' }), 201);
    d = await data();
    const moved = d.allocations.find((a) => a.id === alloc.id);
    assert.deepEqual([moved.hours, moved.project, moved.edited.hours.before], [4, f.other, 8]);
    assert.equal(d.travel.find((t) => t.id === ids.booking).actual, 6000);
    assert.equal(d.employees.find((e) => e.id === f.cast.phe.employee).edited.monthly.before, 60000);
    near(report(d).total.direct, 146000);
    assert.equal((await ids.TravelBooking.findById(ids.booking).lean()).transportFare, '4000.00');
    await is(post('finance', `/adjust/${encodeURIComponent(alloc.id)}/revert`, { reason: 'Was right' }), 200);
    await is(post('finance', `/adjust/${f.cast.phe.employee}/revert`, { reason: 'Old CTC' }), 200);
    d = await data();
    assert.equal(d.allocations.find((a) => a.id === alloc.id).hours, 8);
    near(report(d).total.direct, 140000);

    const trail = await is(call('md', '/audit'), 200);
    for (const action of ['Edited', 'Reverted', 'Imported', 'Dashboard access changed']) assert.ok(trail.items.some((a) => a.action === action), action);
    const edit = trail.items.find((a) => a.action === 'Edited' && a.recordType === 'invoice');
    assert.deepEqual([edit.before.salesAmount, edit.after.salesAmount, edit.reason], [1000000, 2000000, 'Revised invoice']);
    assert.equal(trail.adjustments.length, 1, 'the travel adjustment is still in force');
    await assert.rejects(() => ids.FinAudit.updateMany({}, { reason: 'x' }), /cannot be changed/);
    await assert.rejects(() => ids.FinAudit.deleteMany({}), /cannot be changed/);
    const one = await ids.FinAudit.findOne();
    one.reason = 'changed';
    await assert.rejects(() => one.save(), /cannot be changed/);
  });

  test('expenses, the category grid, ledger amounts and supporting documents', async () => {
    const base = { kind: 'overhead', month: '2026-04', category: 'Insurance', description: 'Office policy', amount: 5000 };
    await is(post('finance', '/expenses', { ...base, category: 'Parties' }), 400);
    await is(post('finance', '/expenses', { ...base, allocation: 'department' }), 400);
    const made = await is(post('finance', '/expenses', { ...base, toMonth: '2026-06' }), 201);
    assert.deepEqual(made.items.map((x) => x.month), ['2026-04', '2026-05', '2026-06']);
    const own = (await is(post('finance', '/expenses', { kind: 'opex', month: '2026-04', category: 'Training', amount: 700, allocation: 'department', department: 'Structural' }), 201)).item;
    const other = (await is(post('finance', '/expenses', { kind: 'opex', month: '2026-04', category: 'Training', amount: 300, allocation: 'department', department: 'PHE' }), 201)).item;
    assert.equal(other.department, 'Plumbing');
    ids.own = own.id; ids.other = other.id;
    assert.equal((await is(put('finance', `/expenses/${made.item.id}`, { amount: 5500 }), 200)).item.amount, 5500);
    const ledger = (await data()).expenses.find((x) => x.source === 'ledger');
    await is(put('finance', `/expenses/${ledger.id}`, { amount: 9000 }), 400, 'ledger needs a reason');
    await is(del('finance', `/expenses/${ledger.id}`), 400);
    const adjusted = (await is(put('finance', `/expenses/${ledger.id}`, { amount: 9000, reason: 'Ledger correction' }), 200)).item;
    assert.deepEqual([adjusted.amount, adjusted.edited.amount.before], [9000, 12000]);

    const cells = (list, reason) => put('finance', '/expenses/grid', { fy: '2026-27', kind: 'overhead', cells: list, reason });
    const cell = (month, amount) => ({ category: 'Insurance', line: 'Office policy', month, amount });
    assert.deepEqual(await is(cells([cell('2026-04', 5500), cell('2026-05', 100), cell('2026-06', null), cell('2026-07', 250)]), 200), { ok: true, created: 1, updated: 1, removed: 1 });
    await is(cells([cell('2027-04', 1)]), 400);
    const overheads = (await data()).expenses.filter((x) => x.kind === 'overhead').map((x) => [x.month, x.amount]);
    assert.deepEqual(overheads, [['2026-04', 5500], ['2026-05', 100], ['2026-07', 250]]);

    const upload = async (who, expense, name) => {
      const form = new FormData();
      form.append('file', new Blob(['%PDF-1.4 test']), name);
      const r = await fetch(`${f.base}/api/finance-dash/expenses/${expense}/files`, { method: 'POST', headers: { Cookie: cookies[who] }, body: form });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    };
    await is(upload('finance', own.id, 'run.exe'), 400);
    await is(upload('md', own.id, 'bill.pdf'), 403);
    ids.ownFile = (await is(upload('finance', own.id, 'bill.pdf'), 201)).items[0].id;
    ids.otherFile = (await is(upload('finance', other.id, 'other.pdf'), 201)).items[0].id;
    assert.equal((await is(call('md', `/expenses/${own.id}/files`), 200)).items.length, 1);
    const download = await fetch(`${f.base}/api/finance-dash/expenses/${own.id}/files/${ids.ownFile}`, { headers: { Cookie: cookies.md } });
    assert.equal(download.status, 200);
    const spare = (await is(post('finance', '/expenses', { kind: 'opex', month: '2026-05', category: 'Training', amount: 1 }), 201)).item;
    await is(del('finance', `/expenses/${spare.id}`), 200);
    await is(put('finance', '/masters', { opexCategories: ['Training', 'training'] }), 400);
    await is(put('fin2', '/masters', { opexCategories: [...(await data()).masters.opexCategories, 'Canteen'] }), 200);
    await is(post('finance', '/expenses', { kind: 'opex', month: '2026-05', category: 'Canteen', amount: 10 }), 201);
  });

  test('a department login receives only its own department', async () => {
    const full = await data();
    const d = await data('tl');
    assert.ok(d.employees.length && d.employees.every((e) => e.department === 'Structural'));
    assert.ok(d.lines.costLines.length && [...d.lines.costLines, ...d.lines.feeLines].every((l) => l.department === 'Structural'));
    assert.deepEqual([d.invoices, d.orders, d.masters.roles, d.masters.users], [[], [], [], undefined]);
    assert.ok(d.expenses.every((x) => x.department === 'Structural'));
    const text = JSON.stringify(d);
    for (const secret of [f.cast.phe.employee, 'Bina Das', '"monthly":60000', ids.other]) assert.ok(!text.includes(secret), secret);
    const mine = report(d);
    assert.deepEqual(mine.departments.map((x) => x.name), ['Structural']);
    const theirs = report(full).departments.find((x) => x.name === 'Structural').total;
    for (const key of ['A', 'E', 'C', 'T', 'O', 'H']) near(mine.total[key], theirs[key], key);
    await is(call('tl', `/expenses/${ids.own}/files`), 200);
    await is(call('tl', `/expenses/${ids.other}/files`), 404);
    await is(call('tl', `/expenses/${ids.other}/files/${ids.otherFile}`), 404);
    const trail = await is(call('tl', '/audit'), 200);
    assert.deepEqual(trail.adjustments, []);
    assert.ok(trail.items.length && trail.items.every((a) => a.recordType === 'expense'));
    assert.ok(!JSON.stringify(trail).includes('salesAmount'));
  });

  test('parameters belong to the Admin; snapshots freeze figures; sync answers plainly', async () => {
    await is(put('finance', '/params', { split: { res: { PHE: 120 } } }), 400);
    const changed = await is(put('finance', '/params', { split: { res: { PHE: 40 } }, support: { rows: [{ key: 'qaqc', fixedPct: 12 }] } }), 200);
    assert.deepEqual([changed.params.split.res.PHE, changed.params.split.res.MEP], [40, 110]);
    assert.equal((await data('md')).params.support.rows[1].fixedPct, 12);
    await is(post('finance', '/params/reset', {}), 200);
    const d = await data();
    assert.deepEqual(d.params.split, calc.DEFAULT_SPLIT);
    assert.equal(d.params.support.rows[1].fixedPct, calc.DEFAULT_SUPPORT.rows[1].fixedPct);

    const snap = (await is(post('fin2', '/snapshots', { month: '2026-04' }), 201)).item;
    near(snap.figures.company.A, report({ ...d }).total.A);
    assert.ok(snap.figures.departments.length >= 2);
    assert.equal((await data()).snapshots.length, 1);
    const mine = (await data('tl')).snapshots[0].figures;
    assert.deepEqual([mine.company, mine.departments.map((x) => x.name)], [undefined, ['Structural']]);
    const synced = await is(post('finance', '/sync'), 200);
    assert.match(synced.message, /Salesforce billing is waiting/);
    assert.equal(synced.syncedAt.salesforce, null);
  });
});
