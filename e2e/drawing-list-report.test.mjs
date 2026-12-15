import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startLocalFixture } from './local-fixture.mjs';
import { EXPECTED, KA, octoberRows } from './helpers/drawing-list-fixture.mjs';

// 15 Dec 2026: Drawing List report (QTY vs R0) built from the Transmittal Log,
// with the October 2026 figures of the specification (section 10).
let f; const cookies = {};
const trip = (t) => [t.qty, t.r0, t.others];
async function raw(role, path, method = 'GET', body) {
  return fetch(f.base + path, { method, headers: { Cookie: cookies[role], ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
}
async function call(role, path, method = 'GET', body) {
  const r = await raw(role, path, method, body);
  return { status: r.status, data: await r.json() };
}
async function login(role) {
  const u = f.cast[role];
  const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password: f.password }) });
  assert.equal(r.status, 200); cookies[role] = r.headers.get('set-cookie').split(';')[0];
}
const report = async (role, query = 'month=2026-10') => {
  const res = await call(role, `/api/transmittal-register/reports/drawing-list?${query}`);
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data.report;
};
const block = (m, label) => m.branches.find((b) => b.label === label);
const section = (m, label, key) => block(m, label).sections.find((s) => s.key === key);
const TR = '/api/transmittal-register';

before(async () => {
  f = await startLocalFixture();
  const { Employee, TransmittalRecord } = f.models;
  // The TL works from the Bangalore branch; engineers exist as employees.
  await Employee.updateOne({ _id: f.cast.tl.employee }, { branch: KA });
  await Employee.create({ empId: 'DT-KARTHIK', firstName: 'Karthik', designation: 'Engineer', department: 'Structural', branch: KA });
  await TransmittalRecord.insertMany(octoberRows().map((r, i) => ({ ...r, trNo: `TR-OCT-${i}` })));
  for (const role of Object.keys(f.cast)) await login(role);
});
after(async () => f?.stop());

test('October 2026 totals match the specification for every branch, MEP and the consolidated table', async () => {
  const m = await report('md');
  assert.equal(m.title, 'DRAWING LIST-QTY VS R0-OCT 2026-ALL BRANCHES');
  assert.deepEqual(m.branches.map((b) => b.label), ['Bangalore', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata']);
  assert.deepEqual(trip(block(m, 'Bangalore').total), EXPECTED.bangalore);
  assert.deepEqual(trip(block(m, 'Bangalore').totalIncludingMep), EXPECTED.bangaloreInclMep);
  assert.deepEqual(trip(block(m, 'Hyderabad').total), EXPECTED.hyderabad);
  assert.deepEqual(trip(block(m, 'Chennai').total), EXPECTED.chennai);
  assert.deepEqual(trip(block(m, 'Pune').total), EXPECTED.pune);
  assert.deepEqual(trip(block(m, 'Kolkata').totalIncludingMep), EXPECTED.kolkataInclMep);
  assert.deepEqual(trip(m.grandTotal), EXPECTED.grand);
  assert.deepEqual(trip(m.mep.total), EXPECTED.mep);
  assert.deepEqual(trip(m.totalIncludingMep), EXPECTED.grandInclMep);
  for (const [dept, expected] of Object.entries(EXPECTED.consolidated)) assert.deepEqual(trip(m.consolidated.rows.find((c) => c.dept === dept)), expected, dept);
  assert.deepEqual(trip(m.consolidated.total), EXPECTED.grand);
  assert.deepEqual(m.issues, []);
  // Worked example, MEP routing and QTY = R0 + others on every engineer row.
  const karthik = section(m, 'Bangalore', 'STRUCTURES').engineers.find((e) => e.name === 'Karthik');
  assert.deepEqual([karthik.qty, karthik.r0], [383, 335]);
  assert.equal(karthik.othersText, 'R1-25; R2-10; R3-6; AMD-7');
  assert.deepEqual(trip(section(m, 'Bangalore', 'MEP').subtotal), [67, 64, 3]);
  assert.deepEqual(trip(section(m, 'Bangalore', 'STRUCTURES').subtotal), [2074, 1689, 385]);
  for (const b of m.branches) for (const s of b.sections) for (const e of s.engineers) assert.equal(e.qty, e.r0 + e.others, e.name);
});

test('every allowed role reads the report; engineer, coordinator, admin and others get 403', async () => {
  for (const role of ['tl', 'atd', 'td', 'associate', 'ed', 'md', 'wd', 'dmh']) {
    assert.equal((await call(role, `${TR}/reports/drawing-list?month=2026-10`)).status, 200, role);
  }
  for (const role of ['engineer', 'spoc', 'admin', 'finance', 'qs', 'outsider']) {
    assert.equal((await call(role, `${TR}/reports/drawing-list?month=2026-10`)).status, 403, role);
  }
  assert.equal((await call('md', `${TR}/reports/drawing-list?month=October`)).status, 400);
  assert.equal((await call('md', `${TR}/reports/drawing-list?month=2026-10&format=csv`)).status, 400);
});

test('Branch = Hyderabad shows only the Hyderabad block, its consolidated figures and grand total', async () => {
  const m = await report('md', 'month=2026-10&branch=Hyderabad');
  assert.deepEqual(m.branches.map((b) => b.label), ['Hyderabad']);
  assert.deepEqual(trip(m.grandTotal), EXPECTED.hyderabad);
  assert.deepEqual(trip(m.consolidated.rows.find((c) => c.dept === 'STR')), [1000, 950, 50]);
  assert.deepEqual(trip(m.consolidated.rows.find((c) => c.dept === 'ELEC')), [393, 356, 37]);
  assert.equal(m.mep, null);
});

test('a TL gets only their own branch, whatever branch is asked for', async () => {
  for (const q of ['month=2026-10', 'month=2026-10&branch=ALL', 'month=2026-10&branch=Hyderabad']) {
    const m = await report('tl', q);
    assert.deepEqual(m.branches.map((b) => b.label), ['Bangalore'], q);
    assert.deepEqual(trip(m.grandTotal), EXPECTED.bangalore, q);
    assert.deepEqual(trip(block(m, 'Bangalore').totalIncludingMep), EXPECTED.bangaloreInclMep, q);
  }
  // A TL with no branch on the employee record is refused rather than shown everything.
  await f.models.Employee.updateOne({ _id: f.cast.tl.employee }, { $unset: { branch: 1 } });
  assert.equal((await call('tl', `${TR}/reports/drawing-list?month=2026-10`)).status, 403);
  await f.models.Employee.updateOne({ _id: f.cast.tl.employee }, { branch: KA });
});

test('a logged transmittal stores the TL branch and status; Tender 4 x 2 adds 8; Cancel and Draft change nothing', async () => {
  const body = { project: f.project, date: '2026-10-20', dept: 'STR', print: 'Blue Prints', docType: 'TENDER', service: 'STR', team: 'Karthik', trNo: 'TR-TENDER-1', qty: 4, sets: 2, rev: 'R0' };
  const bad = await call('tl', TR, 'POST', { ...body, trNo: 'TR-BAD', rev: 'R9' });
  assert.equal(bad.status, 400, 'revision must be R0-R5 or AMD on create');
  assert.equal((await call('tl', TR, 'POST', { ...body, trNo: 'TR-BAD', status: 'Cancelled' })).status, 400, 'cannot be created Cancelled');
  assert.equal((await call('tl', TR, 'POST', { ...body, trNo: 'TR-BAD', branch: 'DT-Goa' })).status, 400, 'branch is never typed');

  const created = await call('tl', TR, 'POST', body);
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.equal(created.data.item.branch, KA, 'branch comes from the TL employee record');
  assert.equal(created.data.item.status, 'Issued');
  assert.equal(created.data.item.total, 8);
  const id = created.data.item._id;

  let karthik = section(await report('md'), 'Bangalore', 'STRUCTURES').engineers.find((e) => e.name === 'Karthik');
  assert.equal(karthik.qty, 391);
  assert.equal(karthik.r0, 335);
  assert.equal(karthik.othersText, 'R1-25; R2-10; R3-6; AMD-7; Tender-8');

  // Only the creator (or Admin) may change the status.
  assert.equal((await call('atd', `${TR}/${id}/status`, 'PATCH', { status: 'Cancelled', reason: 'x' })).status, 403);
  assert.equal((await call('tl', `${TR}/${id}/status`, 'PATCH', { status: 'Bogus' })).status, 400);
  const cancelled = await call('tl', `${TR}/${id}/status`, 'PATCH', { status: 'Cancelled', reason: 'Issued to the wrong project' });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.item.status, 'Cancelled');
  karthik = section(await report('md'), 'Bangalore', 'STRUCTURES').engineers.find((e) => e.name === 'Karthik');
  assert.deepEqual([karthik.qty, karthik.r0], [383, 335], 'Cancelled row changes nothing');
  assert.equal(karthik.othersText, 'R1-25; R2-10; R3-6; AMD-7');

  // Draft stays out until it is issued.
  const draft = await call('tl', TR, 'POST', { ...body, trNo: 'TR-DRAFT-1', status: 'Draft' });
  assert.equal(draft.status, 201);
  assert.equal(draft.data.item.status, 'Draft');
  assert.deepEqual(trip((await report('md')).grandTotal), EXPECTED.grand, 'Draft changes nothing');
  assert.equal((await call('admin', `${TR}/${draft.data.item._id}/status`, 'PATCH', { status: 'Issued' })).status, 200, 'Admin may issue');
  karthik = section(await report('md'), 'Bangalore', 'STRUCTURES').engineers.find((e) => e.name === 'Karthik');
  assert.equal(karthik.qty, 391);
  await call('tl', `${TR}/${draft.data.item._id}/status`, 'PATCH', { status: 'Cancelled', reason: 'test clean-up' });
  assert.deepEqual(trip((await report('md')).grandTotal), EXPECTED.grand);
});

test('the project branch is used when the TL has no branch; teamEmployee is stored', async () => {
  const { Employee, Project, TransmittalRecord } = f.models;
  await Employee.updateOne({ _id: f.cast.tl.employee }, { $unset: { branch: 1 } });
  await Project.updateOne({ _id: f.project }, { branch: 'DT-Telangana' });
  const karthik = await Employee.findOne({ empId: 'DT-KARTHIK' });
  const res = await call('tl', TR, 'POST', { project: f.project, date: '2026-09-02', dept: 'ELE', print: 'Blue Prints', docType: 'GFC', team: 'Karthik', teamEmployee: String(karthik._id), trNo: 'TR-FALLBACK', qty: 2, sets: 1, rev: '' });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.equal(res.data.item.branch, 'DT-Telangana');
  assert.equal(String(res.data.item.teamEmployee), String(karthik._id));
  await Employee.updateOne({ _id: f.cast.tl.employee }, { branch: KA });
  await Project.updateOne({ _id: f.project }, { branch: 'Test HQ' });
  await TransmittalRecord.deleteOne({ trNo: 'TR-FALLBACK' });
});

test('rows that cannot be placed are listed; a missing status counts as Issued; TLs do not see other people\'s unplaced rows', async () => {
  const { TransmittalRecord } = f.models;
  const d = new Date('2026-09-10T00:00:00Z');
  await TransmittalRecord.insertMany([
    { date: d, branch: '', dept: 'STR', service: 'STR', team: 'Nobody', rev: 'R0', qty: 5, sets: 1, total: 5, trNo: 'TR-NOBRANCH' },
    { date: d, branch: KA, dept: 'Design', service: 'STR', team: 'Nobody', rev: 'R0', qty: 7, sets: 1, total: 7, trNo: 'TR-BADDEPT' },
    { date: d, branch: 'DT-Goa', dept: 'STR', service: 'STR', team: 'Goan', rev: 'R0', qty: 3, sets: 1, total: 3, trNo: 'TR-GOA' },
  ]);
  // A legacy row stored before the status field existed.
  await TransmittalRecord.collection.insertOne({ date: d, branch: 'DT-Maharashtra', dept: 'STR', service: 'STR', team: 'SAGAR', rev: 'R0', qty: 4, sets: 1, total: 4, trNo: 'TR-LEGACY' });
  const m = await report('md', 'month=2026-09');
  assert.deepEqual(m.issues.map((i) => i.trNo).sort(), ['TR-BADDEPT', 'TR-NOBRANCH']);
  assert.match(m.issues.find((i) => i.trNo === 'TR-NOBRANCH').reason, /Branch is missing/);
  assert.match(m.issues.find((i) => i.trNo === 'TR-BADDEPT').reason, /not recognised/);
  assert.deepEqual(m.branches.map((b) => b.label), ['Pune', 'DT-Goa']);
  assert.ok(m.warnings.some((w) => /DT-Goa/.test(w)));
  assert.deepEqual(trip(block(m, 'Pune').total), [4, 4, 0]);
  const tl = await report('tl', 'month=2026-09');
  assert.deepEqual(tl.issues.map((i) => i.trNo), ['TR-BADDEPT'], 'TL sees only issues inside their own branch');
  await TransmittalRecord.deleteMany({ date: d });
});

test('PDF and Excel downloads return the right content types and the same figures', async () => {
  const pdf = await raw('md', `${TR}/reports/drawing-list?month=2026-10&format=pdf`);
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get('content-type'), /application\/pdf/);
  assert.match(pdf.headers.get('content-disposition'), /drawing-list-2026-10-all\.pdf/);
  const pdfBytes = Buffer.from(await pdf.arrayBuffer());
  assert.equal(pdfBytes.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdfBytes.length > 2000);

  const xlsx = await raw('md', `${TR}/reports/drawing-list?month=2026-10&format=xlsx`);
  assert.equal(xlsx.status, 200);
  assert.match(xlsx.headers.get('content-type'), /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
  const XLSX = await import(pathToFileURL(resolve(import.meta.dirname, '../api/node_modules/xlsx/xlsx.mjs')).href);
  const wb = XLSX.read(Buffer.from(await xlsx.arrayBuffer()), { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
  assert.equal(rows[0][0], 'DRAWING LIST-QTY VS R0-OCT 2026-ALL BRANCHES');
  const find = (label) => rows.find((r) => r.includes(label));
  assert.deepEqual(find('GRAND TOTAL-ALL BRANCHES').slice(3, 6), EXPECTED.grand);
  assert.deepEqual(find('TOTAL INCLUDING MEP').filter((v) => typeof v === 'number').length, 3);
  assert.ok(rows.some((r) => r[2] === 'Karthik' && r[3] === 383 && r[4] === 335 && r[5] === 'R1-25; R2-10; R3-6; AMD-7'));
  assert.equal(rows.filter((r) => r[2] === 'SUBTOTAL').length, 2, 'Bangalore Structures and Electrical have more than one engineer');

  // A TL's download is restricted to their branch too.
  const tlPdf = await raw('tl', `${TR}/reports/drawing-list?month=2026-10&format=xlsx&branch=Hyderabad`);
  const tlRows = XLSX.utils.sheet_to_json(XLSX.read(Buffer.from(await tlPdf.arrayBuffer()), { type: 'buffer' }).Sheets['Drawing List'], { header: 1 });
  assert.match(tlRows[0][0], /BANGALORE$/);
  assert.equal((await raw('engineer', `${TR}/reports/drawing-list?month=2026-10&format=pdf`)).status, 403);
});

test('the backfill script fills missing branches from the creator, then the project, and lists the rest', async () => {
  const { TransmittalRecord } = f.models;
  const d = new Date('2026-08-05T00:00:00Z');
  await TransmittalRecord.insertMany([
    { date: d, dept: 'STR', team: 'A', qty: 1, sets: 1, trNo: 'TR-BF-USER', createdBy: f.cast.tl.user, project: f.other },
    { date: d, dept: 'STR', team: 'B', qty: 1, sets: 1, trNo: 'TR-BF-PROJECT', project: f.project },
    { date: d, dept: 'STR', team: 'C', qty: 1, sets: 1, trNo: 'TR-BF-NONE' },
  ]);
  const run = (flag) => spawnSync(process.execPath, ['src/scripts/backfill-transmittal-branch.js', flag], { cwd: resolve(import.meta.dirname, '../api'), env: process.env, encoding: 'utf8' });
  const dry = run('--dry-run');
  assert.equal(dry.status, 0, dry.stderr);
  const plan = JSON.parse(dry.stdout.slice(dry.stdout.indexOf('{'))).plan;
  assert.equal(plan.willFill, 2);
  assert.deepEqual(plan.unfilled.map((u) => u.trNo), ['TR-BF-NONE']);
  assert.equal((await TransmittalRecord.findOne({ trNo: 'TR-BF-USER' })).branch, undefined, 'dry run changes nothing');
  const applied = run('--apply');
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal((await TransmittalRecord.findOne({ trNo: 'TR-BF-USER' })).branch, KA, 'creator employee branch wins over the project');
  assert.equal((await TransmittalRecord.findOne({ trNo: 'TR-BF-PROJECT' })).branch, 'Test HQ');
  assert.equal((await TransmittalRecord.findOne({ trNo: 'TR-BF-NONE' })).branch, undefined);
  await TransmittalRecord.deleteMany({ date: d });
});
