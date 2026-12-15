import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build, branchLabel, drawingsOf, othersText, revisionCode, sectionOf } from './drawingListReport.js';
import { EXPECTED, KA, octoberRows } from '../../../e2e/helpers/drawing-list-fixture.mjs';

const OCT = '2026-10';
const NOV_15 = new Date('2026-11-15T00:00:00Z');
const trip = (t) => [t.qty, t.r0, t.others];
const blockOf = (m, label) => m.branches.find((b) => b.label === label);
const sec = (m, label, key) => blockOf(m, label).sections.find((s) => s.key === key);

test('spec section 10 totals are reproduced from the fixture rows', () => {
  const m = build({ month: OCT, rows: octoberRows(), today: NOV_15 });
  assert.deepEqual(m.branches.map((b) => b.label), ['Bangalore', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata']);
  assert.deepEqual(trip(blockOf(m, 'Bangalore').total), EXPECTED.bangalore);
  assert.deepEqual(trip(blockOf(m, 'Bangalore').totalIncludingMep), EXPECTED.bangaloreInclMep);
  assert.deepEqual(trip(blockOf(m, 'Hyderabad').total), EXPECTED.hyderabad);
  assert.deepEqual(trip(blockOf(m, 'Chennai').total), EXPECTED.chennai);
  assert.deepEqual(trip(blockOf(m, 'Pune').total), EXPECTED.pune);
  assert.deepEqual(trip(blockOf(m, 'Kolkata').totalIncludingMep), EXPECTED.kolkataInclMep);
  assert.deepEqual(trip(m.grandTotal), EXPECTED.grand);
  assert.deepEqual(trip(m.mep.total), EXPECTED.mep);
  assert.deepEqual(trip(m.totalIncludingMep), EXPECTED.grandInclMep);
  for (const [dept, expected] of Object.entries(EXPECTED.consolidated)) {
    assert.deepEqual(trip(m.consolidated.rows.find((c) => c.dept === dept)), expected, dept);
  }
  assert.deepEqual(trip(m.consolidated.total), EXPECTED.grand);
  assert.deepEqual(m.issues, []);
  assert.deepEqual(m.warnings, []);
  assert.equal(m.title, 'DRAWING LIST-QTY VS R0-OCT 2026-ALL BRANCHES');
});

test('total rows follow the spec visibility rules and the SL NO runs across the report', () => {
  const m = build({ month: OCT, rows: octoberRows(), today: NOV_15 });
  assert.equal(blockOf(m, 'Bangalore').showTotal, true);
  assert.equal(blockOf(m, 'Hyderabad').showTotal, true);
  for (const label of ['Chennai', 'Pune', 'Kolkata']) assert.equal(blockOf(m, label).showTotal, false, label);
  assert.ok(blockOf(m, 'Bangalore').totalIncludingMep && blockOf(m, 'Kolkata').totalIncludingMep);
  assert.equal(blockOf(m, 'Hyderabad').totalIncludingMep, null);
  assert.equal(sec(m, 'Bangalore', 'STRUCTURES').showSubtotal, true);
  assert.equal(sec(m, 'Bangalore', 'PHE').showSubtotal, false);
  assert.deepEqual(m.branches.flatMap((b) => b.sections.map((s) => s.key)).slice(0, 6), ['STRUCTURES', 'ELECTRICAL', 'FLS', 'PHE', 'HVAC', 'MEP']);
  const sl = m.branches.flatMap((b) => b.sections.flatMap((s) => s.engineers.map((e) => e.slNo)));
  assert.deepEqual(sl, sl.map((_, i) => i + 1));
});

test('an engineer row shows the worked example and QTY = R0 + others on every row', () => {
  const m = build({ month: OCT, rows: octoberRows(), today: NOV_15 });
  const karthik = sec(m, 'Bangalore', 'STRUCTURES').engineers.find((e) => e.name === 'Karthik');
  assert.deepEqual([karthik.qty, karthik.r0], [383, 335]);
  assert.equal(karthik.othersText, 'R1-25; R2-10; R3-6; AMD-7');
  for (const b of m.branches) for (const s of b.sections) for (const e of s.engineers) {
    const fromCodes = Object.entries(e.codes).reduce((a, [, n]) => a + n, 0);
    assert.equal(e.qty, fromCodes, `${e.name} codes add to QTY`);
    assert.equal(e.qty, e.r0 + e.others, `${e.name} QTY = R0 + others`);
  }
  assert.equal(othersText({}), '0');
});

test('a Tender row of QTY 4 x SET 2 adds 8 to QTY and shows Tender-8', () => {
  const rows = [...octoberRows(), { date: new Date('2026-10-20T00:00:00Z'), branch: KA, dept: 'STR', service: 'STR', team: 'Karthik', docType: 'TENDER', rev: 'R0', qty: 4, sets: 2, total: 8, status: 'Issued' }];
  const m = build({ month: OCT, rows, today: NOV_15 });
  const karthik = sec(m, 'Bangalore', 'STRUCTURES').engineers.find((e) => e.name === 'Karthik');
  assert.equal(karthik.qty, 391);
  assert.equal(karthik.r0, 335);
  assert.equal(karthik.othersText, 'R1-25; R2-10; R3-6; AMD-7; Tender-8');
  assert.equal(karthik.codes.Tender, 8);
});

test('Draft and Cancelled rows change nothing; a missing status counts as Issued', () => {
  const base = build({ month: OCT, rows: octoberRows(), today: NOV_15 });
  const extra = ['Draft', 'Cancelled'].map((status) => ({ date: new Date('2026-10-02T00:00:00Z'), branch: KA, dept: 'STR', service: 'STR', team: 'Karthik', rev: 'R0', qty: 99, sets: 1, total: 99, status }));
  assert.deepEqual(trip(build({ month: OCT, rows: [...octoberRows(), ...extra], today: NOV_15 }).grandTotal), trip(base.grandTotal));
  const legacy = octoberRows().map(({ status, ...rest }) => rest);
  assert.deepEqual(trip(build({ month: OCT, rows: legacy, today: NOV_15 }).grandTotal), EXPECTED.grand);
});

test('Service MEP / MEPF routes to the MEP section whatever the Dept', () => {
  assert.equal(sectionOf({ dept: 'STR', service: 'MEP' }), 'MEP');
  assert.equal(sectionOf({ dept: 'ELE', service: 'MEPF' }), 'MEP');
  assert.equal(sectionOf({ dept: 'SMEPF', service: '' }), 'MEP');
  assert.equal(sectionOf({ dept: 'FIRE', service: '' }), 'FLS');
  assert.equal(sectionOf({ dept: 'Design', service: '' }), null);
  const m = build({ month: OCT, rows: octoberRows(), today: NOV_15 });
  assert.deepEqual(trip(sec(m, 'Bangalore', 'MEP').subtotal), [67, 64, 3]);
  assert.deepEqual(trip(sec(m, 'Bangalore', 'STRUCTURES').subtotal), [2074, 1689, 385]);
});

test('Branch = Hyderabad shows only that block, its consolidated figures and its grand total', () => {
  const m = build({ month: OCT, branch: 'Hyderabad', rows: octoberRows(), today: NOV_15 });
  assert.deepEqual(m.branches.map((b) => b.label), ['Hyderabad']);
  assert.deepEqual(trip(m.grandTotal), EXPECTED.hyderabad);
  assert.deepEqual(trip(m.consolidated.rows.find((c) => c.dept === 'STR')), [1000, 950, 50]);
  assert.deepEqual(trip(m.consolidated.rows.find((c) => c.dept === 'ELEC')), [393, 356, 37]);
  assert.equal(m.mep, null);
  assert.equal(m.totalIncludingMep, null);
  assert.equal(m.title, 'DRAWING LIST-QTY VS R0-OCT 2026-HYDERABAD');
  assert.deepEqual(trip(build({ month: OCT, branch: 'DT-Telangana', rows: octoberRows(), today: NOV_15 }).grandTotal), EXPECTED.hyderabad);
});

test('issues list rows with a missing branch or unknown department; unknown branches get a warning', () => {
  const d = new Date('2026-10-05T00:00:00Z');
  const rows = [
    ...octoberRows(),
    { date: d, branch: '', dept: 'STR', service: 'STR', team: 'Karthik', rev: 'R0', qty: 5, sets: 1, total: 5, trNo: 'TR-NOBRANCH' },
    { date: d, branch: KA, dept: 'Design', service: 'STR', team: 'Karthik', rev: 'R0', qty: 7, sets: 1, total: 7, trNo: 'TR-BADDEPT' },
    { date: d, branch: 'DT-Goa', dept: 'STR', service: 'STR', team: 'Goan', rev: 'R0', qty: 3, sets: 1, total: 3, trNo: 'TR-GOA' },
  ];
  const m = build({ month: OCT, rows, today: NOV_15 });
  assert.deepEqual(m.issues.map((i) => i.trNo).sort(), ['TR-BADDEPT', 'TR-NOBRANCH']);
  assert.match(m.issues.find((i) => i.trNo === 'TR-NOBRANCH').reason, /Branch is missing/);
  assert.match(m.issues.find((i) => i.trNo === 'TR-BADDEPT').reason, /not recognised/);
  assert.deepEqual(m.branches.map((b) => b.label), ['Bangalore', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata', 'DT-Goa']);
  assert.equal(m.warnings.length, 1);
  assert.match(m.warnings[0], /DT-Goa/);
  // unplaced rows are not counted
  assert.deepEqual(trip(sec(m, 'Bangalore', 'STRUCTURES').subtotal), [2074, 1689, 385]);
});

test('revision codes: document types override, revisions are normalised, blank is R0', () => {
  assert.equal(revisionCode({ docType: 'TENDER', rev: 'R2' }), 'Tender');
  assert.equal(revisionCode({ docType: 'SAN' }), 'SAN');
  assert.equal(revisionCode({ docType: 'Sanction' }), 'SAN');
  assert.equal(revisionCode({ docType: 'ADV' }), 'ADV');
  assert.equal(revisionCode({ docType: 'APR' }), 'APV');
  assert.equal(revisionCode({ docType: 'AMD', rev: 'R0' }), 'AMD');
  assert.equal(revisionCode({ docType: 'GFC', rev: 'r1' }), 'R1');
  assert.equal(revisionCode({ docType: 'GFC', rev: '1' }), 'R1');
  assert.equal(revisionCode({ docType: 'GFC', rev: 'Rev-1' }), 'R1');
  assert.equal(revisionCode({ docType: 'GFC', rev: 'amd' }), 'AMD');
  assert.equal(revisionCode({ docType: 'GFC', rev: '' }), 'R0');
  assert.equal(revisionCode({ docType: 'GFC' }), 'R0');
  assert.equal(othersText({ AMD: 2, R3: 1, Tender: 4, APV: 1, SAN: 5, ADV: 6, R1: 9 }), 'R1-9; R3-1; AMD-2; ADV-6; SAN-5; APV-1; Tender-4');
});

test('drawings counted: total, else qty x sets, else qty', () => {
  assert.equal(drawingsOf({ total: 12, qty: 3, sets: 2 }), 12);
  assert.equal(drawingsOf({ qty: 3, sets: 4 }), 12);
  assert.equal(drawingsOf({ total: 0, qty: 3, sets: 0 }), 3);
  assert.equal(drawingsOf({ qty: 5 }), 5);
});

test('branch labels accept the DT- names and city names', () => {
  assert.equal(branchLabel('DT-Karnataka'), 'Bangalore');
  assert.equal(branchLabel('dt-tamil nadu'), 'Chennai');
  assert.equal(branchLabel('DT-Maharashtra'), 'Pune');
  assert.equal(branchLabel('DT-West Bengal'), 'Kolkata');
  assert.equal(branchLabel('Hyderabad'), 'Hyderabad');
  assert.equal(branchLabel('Bengaluru'), 'Bangalore');
  assert.equal(branchLabel('DT-Goa'), 'DT-Goa');
  assert.equal(branchLabel(''), '');
});

test('engineer list: zero rows only for current / future months and only for active engineers', () => {
  // Sep rows: Karthik, Old Hand (exited) and Thirupathi; Oct rows: Karthik only.
  const sep = new Date('2026-09-10T00:00:00Z');
  const row = (team, date) => ({ date, branch: KA, dept: 'STR', service: 'STR', team, rev: 'R0', qty: 10, sets: 1, total: 10, status: 'Issued' });
  const rows = [row('Karthik', sep), row('Old Hand', sep), row('Thirupathi', sep), row('Karthik', new Date('2026-10-12T00:00:00Z'))];
  const roster = [{ name: 'Karthik', status: 'Active' }, { name: 'Old Hand', status: 'Exited' }, { name: 'Thirupathi', status: 'Active' }];
  const names = (m) => sec(m, 'Bangalore', 'STRUCTURES').engineers.map((e) => e.name);
  // Current month: active engineers with 0, alphabetical, exited excluded.
  const current = build({ month: OCT, rows, roster, today: new Date('2026-10-20T00:00:00Z') });
  assert.deepEqual(names(current), ['Karthik', 'Thirupathi']);
  assert.deepEqual(trip(sec(current, 'Bangalore', 'STRUCTURES').engineers[1]), [0, 0, 0]);
  assert.equal(sec(current, 'Bangalore', 'STRUCTURES').engineers[1].othersText, '0');
  // Past month: only engineers with rows in the month.
  assert.deepEqual(names(build({ month: OCT, rows, roster, today: NOV_15 })), ['Karthik']);
  // Future month: the 6-month window up to it still lists active engineers.
  assert.deepEqual(names(build({ month: '2026-11', rows, roster, today: new Date('2026-10-20T00:00:00Z') })), ['Karthik', 'Thirupathi']);
  // Rows older than 6 months do not make an engineer appear.
  const old = [row('Ancient', new Date('2026-03-10T00:00:00Z')), ...rows];
  assert.deepEqual(names(build({ month: OCT, rows: old, roster, today: new Date('2026-10-20T00:00:00Z') })), ['Karthik', 'Thirupathi']);
  // An engineer with rows in the month is shown even when exited.
  const exitedWithRows = build({ month: OCT, rows: [...rows, row('Old Hand', new Date('2026-10-03T00:00:00Z'))], roster, today: new Date('2026-10-20T00:00:00Z') });
  assert.deepEqual(names(exitedWithRows), ['Karthik', 'Old Hand', 'Thirupathi']);
});

test('month must be YYYY-MM', () => {
  assert.throws(() => build({ month: '2026-13', rows: [] }), /YYYY-MM/);
  assert.throws(() => build({ month: 'Oct 2026', rows: [] }), /YYYY-MM/);
  const empty = build({ month: OCT, rows: [] });
  assert.deepEqual(empty.branches, []);
  assert.deepEqual(trip(empty.grandTotal), [0, 0, 0]);
  assert.equal(empty.mep, null);
});
