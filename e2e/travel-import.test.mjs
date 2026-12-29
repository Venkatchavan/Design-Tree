// 29 Dec 2026: Excel import and export of travel bookings (Receptionist only).
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalFixture } from './local-fixture.mjs';
import { ROLE_KEYS } from '../api/src/config/roles.js';
import { TravelBooking } from '../api/src/models/TravelBooking.js';
import { TravelImportLog } from '../api/src/models/TravelImportLog.js';
import { TRAVEL_FIELDS, TRAVEL_EXPORT_COLUMNS, TRAVEL_IMPORT_TYPES, bookingExportRows } from '../web/src/pages/travelBookingSheet.js';
import { autoMap, findHeader, toDay, toNumber } from '../web/src/components/financedash/importRead.js';

let f;
const cookies = {};
const people = {};
before(async () => {
  f = await startLocalFixture();
  const sample = await f.models.User.findById(f.cast.admin.user).select('+passwordHash').lean();
  for (const role of ROLE_KEYS) {
    const user = await f.models.User.create({ name: role, email: role + '@travel-import.example', role, passwordHash: sample.passwordHash, employee: f.cast.admin.employee });
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email, password: f.password }) });
    cookies[role] = r.headers.get('set-cookie').split(';')[0];
    people[role] = user;
  }
  const add = (empId, firstName, middleName, lastName, extra = {}) =>
    f.models.Employee.create({ empId, firstName, middleName, lastName, department: 'Structural', branch: 'Test HQ', designation: 'Engineer', ...extra });
  await add('DT-24-1001', 'Asha', undefined, 'Rao');
  await add('DT-24-1002', 'Ravi', 'Kumar', 'Shetty');
  await add('DT-24-1003', 'Priya', undefined, 'Nair');
  await add('DT-24-1004', 'Priya', undefined, 'Nair');
  await add('DT-24-1005', 'Gone', undefined, 'Person', { status: 'Exited' });
  await f.models.Project.updateOne({ _id: f.project }, { jobNumber: 'JOB-77' });
});
after(async () => f?.stop());

async function call(role, path, method = 'GET', body) {
  const r = await fetch(f.base + '/api/travel-bookings' + path, {
    method,
    headers: { Cookie: cookies[role], 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, data: await r.json() };
}
const importAs = (role, rows, { dryRun = false, fileName = 'agent.xlsx' } = {}) => call(role, '/import', 'POST', { fileName, dryRun, rows });
const log = () => call('receptionist', '/import-log').then((r) => r.data.items);

// A date a few days apart for each call, so rows from different tests never look like the same trip.
let dayNo = 0;
const iso = (offset) => new Date(Date.UTC(2030, 0, 1 + offset)).toISOString().slice(0, 10);
const trip = (over = {}) => {
  dayNo += 10;
  return { empId: 'DT-24-1001', fromCity: 'Bengaluru', toCity: 'Hyderabad', departureDate: iso(dayNo), returnDate: iso(dayNo + 2), mode: 'Flight', ...over };
};
const rows = (...list) => list.map((values, i) => ({ row: i + 2, values }));
const run = async (...list) => {
  const r = await importAs('receptionist', rows(...list));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
};
const saved = (query) => TravelBooking.find(query).sort({ _id: 1 }).lean();
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

test('only the Receptionist can import or read the activity log', async () => {
  const before = await TravelBooking.countDocuments();
  for (const role of ['finance', 'hr', 'founding_director', 'engineer_drafter', 'admin_billing', 'team_lead']) {
    assert.equal((await importAs(role, rows(trip()))).status, 403, role + ' import');
    assert.equal((await importAs(role, rows(trip()), { dryRun: true })).status, 403, role + ' dry run');
    assert.equal((await call(role, '/import-log')).status, 403, role + ' log');
  }
  assert.equal(await TravelBooking.countDocuments(), before);
  assert.equal((await call('receptionist', '/import-log')).status, 200);
  // The log is not mistaken for a booking id.
  assert.equal((await call('receptionist', '/import-log')).data.items.length, 0);
});

test('a dry run checks every row and saves nothing', async () => {
  const before = await TravelBooking.countDocuments();
  const r = await importAs('receptionist', rows(trip(), trip({ toCity: '' })), { dryRun: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.results.map((x) => x.ok), [true, false]);
  assert.equal(r.data.imported, 0);
  assert.equal(await TravelBooking.countDocuments(), before);
  assert.equal((await log()).length, 0);
});

test('good and bad rows together: the bad ones are named and the good ones are saved in file order', async () => {
  const a = trip({ employeeName: 'x', empId: 'DT-24-1001' }),
    c = trip({ mode: 'Rocket' }),
    d = trip({ toCity: '' }),
    e = trip({ empId: 'DT-99-0000' }),
    g = trip({ empId: 'DT-24-1002', preferredSeat: 'Sofa' }),
    h = trip({ empId: 'DT-24-1002' }),
    i = trip({ returnDate: iso(1), departureDate: iso(5000) }),
    j = trip({ transportFare: 'abc' }),
    k = trip({ departureDate: '12th of never' }),
    l = trip({ transportFare: -5 });
  const before = await TravelBooking.countDocuments();
  const r = await run(a, c, d, e, g, h, i, j, k, l);
  const by = (n) => r.results[n - 1];
  assert.equal(by(1).ok, true);
  assert.equal(by(1).label, 'Asha Rao · Bengaluru → Hyderabad');
  assert.equal(by(2).message, 'Select Flight, Train, Bus or Car.');
  assert.equal(by(3).message, 'Add the To city.');
  assert.equal(by(4).message, 'Employee ID DT-99-0000 is not in DT-MIS.');
  assert.equal(by(5).message, 'Select a preferred seat.');
  assert.equal(by(6).ok, true);
  assert.equal(by(7).message, 'Return date cannot be before the travel date.');
  assert.equal(by(8).message, 'Transport fare "abc" is not an amount.');
  assert.equal(by(9).message, 'Departure date "12th of never" is not a date. Use a date like 12 Jan 2027.');
  assert.equal(by(10).message, 'Amounts must be non-negative with at most two decimal places.');
  assert.deepEqual(r.results.map((x) => x.row), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(r.imported, 2);
  assert.equal(await TravelBooking.countDocuments(), before + 2);
  const [first, second] = await saved({ departureDate: { $in: [new Date(a.departureDate), new Date(h.departureDate)] } });
  assert.equal(String(first.employee), String((await f.models.Employee.findOne({ empId: 'DT-24-1001' }))._id));
  assert.equal(String(second.employee), String((await f.models.Employee.findOne({ empId: 'DT-24-1002' }))._id));
});

test('every field lands in the right place, as a typed booking would', async () => {
  const values = {
    empId: 'dt-24-1002', employeeName: 'ignored', fromCity: ' Bengaluru ', toCity: 'Hyderabad',
    departureDate: '2031-01-12', returnDate: '2031-01-14', mode: 'air', preferredSeat: 'Lower',
    hotel: 'Taj', location: 'Hyderabad', checkIn: '2031-01-12', checkOut: '2031-01-13',
    project: 'jOb-77', reason: 'Site visit', transportFare: 5400.000000001, hotelAmount: 7000, extraCharges: 0.1 + 0.2,
  };
  const r = await run(values);
  assert.equal(r.imported, 1, JSON.stringify(r));
  const [b] = await saved({ departureDate: new Date('2031-01-12') });
  assert.equal(String(b.employee), String((await f.models.Employee.findOne({ empId: 'DT-24-1002' }))._id));
  assert.equal(b.department, 'Structural');
  assert.equal(String(b.project), f.project);
  assert.equal(b.fromCity, 'Bengaluru');
  assert.equal(b.toCity, 'Hyderabad');
  assert.equal(day(b.departureDate), '2031-01-12');
  assert.equal(day(b.returnDate), '2031-01-14');
  assert.equal(b.mode, 'Flight');
  assert.equal(b.preferredSeat, 'Lower berth');
  assert.equal(b.hotel, 'Taj');
  assert.equal(b.location, 'Hyderabad');
  assert.equal(b.checkIn, '2031-01-12');
  assert.equal(b.checkOut, '2031-01-13');
  assert.equal(b.nights, 1);
  assert.equal(b.hotelDatesSameAsTravel, false);
  assert.equal(b.reason, 'Site visit');
  assert.equal(b.transportFare, '5400.00');
  assert.equal(b.hotelAmount, '7000.00');
  assert.equal(b.extraCharges, 0.3);
  assert.equal(b.status, 'Booked');
  assert.equal(String(b.createdBy), String(people.receptionist._id));
  for (const project of ['Assigned workflow project', 'test-assigned']) {
    const x = await run(trip({ project }));
    assert.equal(x.imported, 1, project);
  }
  const unknown = await run(trip({ project: 'Nowhere' }));
  assert.equal(unknown.results[0].message, 'Project Nowhere is not in DT-MIS.');
});

test('a trip with no return date is saved as one-way', async () => {
  const plain = trip({ returnDate: undefined });
  const r = await run(plain);
  assert.equal(r.results[0].ok, true);
  assert.equal(r.results[0].message, 'Ready. No return date in the file.');
  const [b] = await saved({ departureDate: new Date(plain.departureDate) });
  assert.equal(b.returnDate, undefined);
  assert.equal(b.hotelDatesSameAsTravel, true);
  assert.equal(b.checkIn, undefined);
  assert.equal(b.nights, 0);
  const listed = (await call('receptionist', '/?limit=500')).data.items.find((x) => String(x._id) === String(b._id));
  assert.equal(listed.displayStatus, 'Booked');
  // Without a return date a hotel needs its own dates; with them it is saved.
  const bad = await run(trip({ returnDate: undefined, hotel: 'Taj' }));
  assert.equal(bad.results[0].message, 'Add the hotel check-in and check-out dates.');
  const own = trip({ returnDate: undefined, hotel: 'Taj' });
  const ok = await run({ ...own, checkIn: own.departureDate, checkOut: iso(dayNo + 1) });
  assert.equal(ok.results[0].ok, true);
  assert.equal(ok.results[0].message, 'Ready. No return date in the file.');
  // A missing travel date is still an error.
  const none = await run(trip({ departureDate: undefined }));
  assert.equal(none.results[0].message, 'Add the travel date.');
});

test('hotel dates: the travel dates when none are given, the given ones otherwise', async () => {
  const same = trip({ hotel: 'Taj', location: 'Hyderabad' }),
    own = trip({ hotel: 'Lemon Tree' });
  own.checkIn = own.departureDate;
  own.checkOut = iso(dayNo + 1);
  const reversed = trip({ hotel: 'Lemon Tree' });
  reversed.checkIn = iso(dayNo + 2);
  reversed.checkOut = iso(dayNo + 1);
  const noHotel = trip();
  const r = await run(same, own, reversed, noHotel);
  assert.deepEqual(r.results.map((x) => x.ok), [true, true, false, true], JSON.stringify(r.results));
  assert.equal(r.results[2].message, 'Check the hotel check-in and check-out dates.');
  const [s] = await saved({ departureDate: new Date(same.departureDate), hotel: 'Taj' });
  assert.equal(s.checkIn, same.departureDate);
  assert.equal(s.checkOut, same.returnDate);
  assert.equal(s.nights, 2);
  assert.equal(s.hotelDatesSameAsTravel, true);
  const [o] = await saved({ hotel: 'Lemon Tree' });
  assert.equal(o.hotelDatesSameAsTravel, false);
  assert.equal(o.nights, 1);
  const [n] = await saved({ departureDate: new Date(noHotel.departureDate) });
  assert.equal(n.hotelDatesSameAsTravel, true);
  assert.equal(n.checkIn, noHotel.departureDate);
  assert.equal(n.nights, 0);
});

test('employees are found by ID or by name in the usual forms; an unclear name is refused', async () => {
  const forms = ['asha rao', 'ASHA   RAO', 'Mr. Asha Rao', 'Ms Asha Rao', 'Mrs.Asha Rao', 'Miss Asha Rao', 'Dr Asha Rao', 'RAO/ASHA MS', 'RAO/ASHA'];
  const r = await run(...forms.map((employeeName) => trip({ empId: undefined, employeeName })));
  assert.deepEqual(r.results.map((x) => x.ok), forms.map(() => true), JSON.stringify(r.results));
  assert.ok(r.results.every((x) => x.label.startsWith('Asha Rao · ')));
  const middle = await run(...['Ravi Shetty', 'ravi kumar shetty', 'SHETTY/RAVI KUMAR MR', 'Dr. Ravi Shetty'].map((employeeName) => trip({ empId: undefined, employeeName })));
  assert.deepEqual(middle.results.map((x) => x.ok), [true, true, true, true], JSON.stringify(middle.results));
  const odd = await run(
    trip({ empId: undefined, employeeName: 'Priya Nair' }),
    trip({ empId: 'DT-24-1004', employeeName: 'Priya Nair' }),
    trip({ empId: undefined, employeeName: 'Gone Person' }),
    trip({ empId: undefined, employeeName: 'Nobody Here' }),
    trip({ empId: undefined, employeeName: undefined }),
    trip({ empId: 'DT-24-1005' }),
  );
  assert.equal(odd.results[0].message, 'More than one employee is named Priya Nair. Add the Employee ID.');
  assert.equal(odd.results[1].ok, true);
  assert.equal(odd.results[1].label, 'Priya Nair · Bengaluru → Hyderabad');
  assert.equal(odd.results[2].message, 'No employee named Gone Person in DT-MIS.');
  assert.equal(odd.results[3].message, 'No employee named Nobody Here in DT-MIS.');
  assert.equal(odd.results[4].message, 'Add the Employee ID or name.');
  assert.equal(odd.results[5].ok, true);
});

test('modes and seats are read in any case, with the usual alternative words', async () => {
  const modes = { FLIGHT: 'Flight', Air: 'Flight', airline: 'Flight', Aeroplane: 'Flight', plane: 'Flight', train: 'Train', Rail: 'Train', railway: 'Train', bus: 'Bus', CAR: 'Car', cab: 'Car', Taxi: 'Car' };
  const list = Object.keys(modes).map((mode) => trip({ mode }));
  const r = await run(...list);
  assert.equal(r.imported, list.length, JSON.stringify(r.results));
  for (const [i, want] of Object.values(modes).entries()) {
    const [b] = await saved({ departureDate: new Date(list[i].departureDate) });
    assert.equal(b.mode, want, Object.keys(modes)[i]);
  }
  const seats = { window: 'Window', AISLE: 'Aisle', lower: 'Lower berth', Upper: 'Upper berth', 'front seat': 'Front seat', 'no preference': 'No preference' };
  const withSeats = Object.keys(seats).map((preferredSeat) => trip({ preferredSeat }));
  await run(...withSeats);
  for (const [i, want] of Object.values(seats).entries()) {
    const [b] = await saved({ departureDate: new Date(withSeats[i].departureDate) });
    assert.equal(b.preferredSeat, want);
  }
});

test('importing the same file twice changes nothing; repeats inside a file and cancelled trips are handled', async () => {
  const a = trip(), b = trip({ empId: undefined, employeeName: 'Ravi Shetty' });
  const first = await run(a, b);
  assert.equal(first.imported, 2);
  const count = await TravelBooking.countDocuments(), logs = (await log()).length;
  const again = await run(a, b);
  assert.equal(again.imported, 0);
  assert.deepEqual(again.results.map((x) => x.message), ['Already in DT-MIS.', 'Already in DT-MIS.']);
  assert.equal(await TravelBooking.countDocuments(), count);
  assert.equal((await log()).length, logs, 'nothing saved, nothing logged');
  // The same trip twice in one file, whatever the case of the cities.
  const c = trip(), shout = { ...c, fromCity: 'BENGALURU', toCity: 'hyderabad' }, other = { ...c, toCity: 'Chennai' };
  const dup = await run(c, shout, other);
  assert.deepEqual(dup.results.map((x) => x.ok), [true, false, true]);
  assert.equal(dup.results[1].message, 'Repeats row 2.');
  assert.equal(dup.imported, 2);
  // A cancelled trip does not come back as booked through a file.
  const made = await call('receptionist', '', 'POST', { employee: String((await f.models.Employee.findOne({ empId: 'DT-24-1003' }))._id), toCity: 'Pune', fromCity: 'Mysuru', departureDate: '2035-05-05', returnDate: '2035-05-06' });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const row = { empId: 'DT-24-1003', fromCity: 'mysuru', toCity: 'PUNE', departureDate: '2035-05-05', returnDate: '2035-05-06' };
  assert.equal((await run(row)).results[0].message, 'Already in DT-MIS.');
  const cancelled = await call('receptionist', '/' + made.data.item._id + '/cancel', 'POST', { expectedVersion: made.data.item.__v, reason: 'Booked by mistake' });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
  const recreated = await run(row);
  assert.equal(recreated.imported, 0);
  assert.match(recreated.results[0].message, /was cancelled in DT-MIS/);
});

test('the activity log records who, when, which file and each trip in words', async () => {
  const start = Date.now();
  const before = (await log()).length;
  const values = {
    empId: 'DT-24-1001', fromCity: 'Bengaluru', toCity: 'Hyderabad', departureDate: '2032-01-12', returnDate: '2032-01-14',
    mode: 'Flight', hotel: 'Taj', location: 'Hyderabad', transportFare: 5400,
  };
  const r = await importAs('receptionist', rows(values, { ...values, empId: 'nope' }, { ...values, empId: 'DT-24-1002', hotel: undefined, location: undefined, transportFare: 1250.5, returnDate: undefined, mode: undefined }), { fileName: 'IndiGo Jan.xlsx' });
  assert.equal(r.data.imported, 2);
  const items = await log();
  assert.equal(items.length, before + 1);
  const entry = items[0];
  assert.equal(entry.fileName, 'IndiGo Jan.xlsx');
  assert.equal(entry.count, 2);
  assert.equal(entry.byName, 'receptionist');
  assert.equal(String(entry.by), String(people.receptionist._id));
  assert.ok(Date.parse(entry.at) >= start - 1000 && Date.parse(entry.at) <= Date.now() + 1000);
  assert.deepEqual(entry.lines.map((l) => l.row), [2, 4]);
  assert.equal(entry.lines[0].text, 'Asha Rao (DT-24-1001) · Bengaluru → Hyderabad · 12 Jan 2032 – 14 Jan 2032 · Flight · Hotel Taj, Hyderabad · Fare ₹5,400');
  assert.equal(entry.lines[1].text, 'Ravi Shetty (DT-24-1002) · Bengaluru → Hyderabad · 12 Jan 2032 (no return date) · Fare ₹1,250.50');
  const ids = (await saved({ createdBy: people.receptionist._id, departureDate: new Date('2032-01-12') })).map((b) => String(b._id));
  assert.deepEqual(entry.lines.map((l) => String(l.booking)), ids);
  // Newest first.
  await importAs('receptionist', rows(trip()), { fileName: 'second.xlsx' });
  assert.equal((await log())[0].fileName, 'second.xlsx');
  // A file with nothing to save leaves no entry.
  const n = (await log()).length;
  await importAs('receptionist', rows(values));
  assert.equal((await log()).length, n);
});

test('if saving stops part way, the bookings already saved are still logged', async () => {
  const list = [trip(), trip(), trip()];
  const create = TravelBooking.create;
  let calls = 0;
  TravelBooking.create = function (...args) {
    calls += 1;
    if (calls === 3) throw new Error('disk full');
    return create.apply(this, args);
  };
  const before = (await log()).length;
  try {
    const r = await importAs('receptionist', rows(...list), { fileName: 'partial.xlsx' });
    assert.equal(r.status, 500);
  } finally {
    TravelBooking.create = create;
  }
  const items = await log();
  assert.equal(items.length, before + 1);
  assert.equal(items[0].fileName, 'partial.xlsx');
  assert.equal(items[0].count, 2);
  assert.equal(items[0].lines.length, 2);
  assert.equal((await saved({ departureDate: { $in: list.map((x) => new Date(x.departureDate)) } })).length, 2);
});

test('the request is limited to 1 to 500 rows and nothing else', async () => {
  const many = Array.from({ length: 501 }, (_, i) => ({ row: i + 2, values: trip() }));
  const before = await TravelBooking.countDocuments();
  const big = await importAs('receptionist', many);
  assert.equal(big.status, 400);
  assert.equal(big.data.message, 'Import at most 500 rows at a time.');
  assert.equal((await importAs('receptionist', [])).status, 400);
  assert.equal((await importAs('receptionist', [{ row: 0, values: trip() }])).status, 400);
  assert.equal((await importAs('receptionist', rows(trip()), { fileName: '' })).status, 400);
  assert.equal((await call('receptionist', '/import', 'POST', { fileName: 'a.xlsx', rows: rows(trip()) })).status, 400, 'dryRun is required');
  assert.equal((await call('receptionist', '/import', 'POST', { fileName: 'a.xlsx', dryRun: true, rows: rows(trip()), extra: 1 })).status, 400);
  assert.equal(await TravelBooking.countDocuments(), before);
  // Exactly 500 is allowed.
  const max = await importAs('receptionist', Array.from({ length: 500 }, (_, i) => ({ row: i + 2, values: { ...trip(), toCity: '' } })), { dryRun: true });
  assert.equal(max.status, 200);
  assert.equal(max.data.results.length, 500);
});

test('a booking typed in by hand behaves as before', async () => {
  const employee = String((await f.models.Employee.findOne({ empId: 'DT-24-1001' }))._id);
  const body = { employee, toCity: 'Mumbai', departureDate: '2098-11-03', returnDate: '2098-11-04', mode: 'Flight', hotel: 'Test hotel', hotelDatesSameAsTravel: true, transportFare: '100.10', hotelAmount: '50.20' };
  const ok = await call('receptionist', '', 'POST', body);
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  assert.equal(ok.data.item.checkIn, '2098-11-03');
  assert.equal(ok.data.item.checkOut, '2098-11-04');
  assert.equal(ok.data.item.nights, 1);
  assert.equal(ok.data.item.transportFare, '100.10');
  for (const [change, message] of [
    [{ returnDate: undefined }, 'Add both the travel and return dates.'],
    [{ departureDate: undefined }, 'Add both the travel and return dates.'],
    [{ toCity: '' }, 'Add the To city.'],
    [{ returnDate: '2098-11-02' }, 'Return date cannot be before the travel date.'],
    [{ hotelDatesSameAsTravel: false, checkIn: '2098-11-04', checkOut: '2098-11-03' }, 'Check the hotel check-in and check-out dates.'],
    [{ mode: 'Rocket' }, 'Select Flight, Train, Bus or Car.'],
    [{ employee: undefined }, 'Select an employee.'],
  ]) {
    const r = await call('receptionist', '', 'POST', { ...body, ...change });
    assert.equal(r.status, 400, JSON.stringify(change));
    assert.equal(r.data.message, message, JSON.stringify(change));
  }
  // Editing a saved one-way import still needs both dates once a date is touched, as before.
  const [oneWay] = await saved({ returnDate: { $exists: false } });
  const edit = await call('receptionist', '/' + oneWay._id, 'PUT', { expectedVersion: oneWay.__v ?? 0, reason: 'Edited' });
  assert.equal(edit.status, 200, JSON.stringify(edit.data));
});

test('an export can be read back by the import: same headings, readable dates and amounts', async () => {
  const mine = await run(
    trip({ empId: 'DT-24-1002', hotel: 'Taj', location: 'Hyderabad', project: 'TEST-ASSIGNED', reason: 'Site visit', transportFare: 5400, hotelAmount: 7000.5, extraCharges: 100, preferredSeat: 'Window' }),
    trip({ empId: 'DT-24-1001', mode: 'Train', returnDate: undefined }),
  );
  assert.equal(mine.imported, 2);
  const items = (await call('receptionist', '/?limit=500')).data.items;
  const exported = bookingExportRows(items);
  assert.equal(exported.length, items.length);
  const headings = TRAVEL_EXPORT_COLUMNS.map((c) => c.label);
  assert.deepEqual(headings.slice(0, TRAVEL_FIELDS.length), TRAVEL_FIELDS.map((x) => x.label));
  assert.deepEqual(headings.slice(TRAVEL_FIELDS.length), ['Department', 'Nights', 'Total', 'Status']);
  assert.equal(TRAVEL_IMPORT_TYPES[0].fields, TRAVEL_FIELDS);
  assert.equal(findHeader([headings], TRAVEL_FIELDS).at, 0);
  const map = autoMap(headings, TRAVEL_FIELDS);
  TRAVEL_FIELDS.forEach((field, i) => assert.equal(map[field.key], i, field.key));
  // Read the rows the way the import window does and send them back: every trip is a known one.
  const back = exported.map((r, i) => ({
    row: i + 2,
    values: Object.fromEntries(
      TRAVEL_FIELDS.map((x) => {
        const cell = r[x.key];
        const v = x.type === 'date' ? toDay(cell) ?? cell : x.type === 'number' ? toNumber(cell) ?? '' : String(cell);
        return [x.key, v];
      }).filter(([, v]) => v !== '' && v !== null),
    ),
  }));
  const a = items.find((b) => b.hotel === 'Taj' && b.project);
  const sent = back[items.indexOf(a)].values;
  assert.equal(sent.departureDate, day(a.departureDate));
  assert.equal(sent.checkOut, a.checkOut);
  assert.equal(sent.transportFare, 5400);
  assert.equal(sent.hotelAmount, 7000.5);
  assert.equal(sent.project, 'Assigned workflow project');
  const checked = await importAs('receptionist', back, { dryRun: true });
  assert.equal(checked.status, 200, JSON.stringify(checked.data));
  const stale = checked.data.results.filter((x) => !x.ok && !/^Already in DT-MIS|was cancelled in DT-MIS/.test(x.message));
  assert.deepEqual(stale, [], 'every exported trip reads back as one already in DT-MIS');
  assert.ok(exported.every((r) => /^\d{2} [A-Z][a-z]{2} \d{4}$/.test(r.departureDate)));
  const row = exported[items.indexOf(a)];
  assert.equal(row.total, 12500.5);
  assert.equal(row.nights, 2);
  assert.equal(row.status, 'Booked');
});

test('headings in a booking agent file are matched to the fields', async () => {
  const headings = ['S.No', 'Passenger Name', 'Emp Code', 'Sector From', 'Destination', 'Date of Journey', 'Return Journey Date', 'Class of Travel', 'Basic+Tax Total', 'Hotel Name', 'Check In', 'Check Out', 'Remarks'];
  const map = autoMap(headings, TRAVEL_FIELDS);
  const at = (key) => map[key];
  assert.equal(at('employeeName'), 1);
  assert.equal(at('empId'), 2);
  assert.equal(at('fromCity'), 3);
  assert.equal(at('toCity'), 4);
  assert.equal(at('departureDate'), 5);
  assert.equal(at('returnDate'), 6);
  assert.equal(at('transportFare'), 8);
  assert.equal(at('hotel'), 9);
  assert.equal(at('checkIn'), 10);
  assert.equal(at('checkOut'), 11);
  assert.equal(at('reason'), 12);
  assert.equal(Object.values(map).includes(7), false, 'class of travel is not a field');
  assert.deepEqual(TRAVEL_FIELDS.filter((x) => x.required).map((x) => x.key), ['toCity', 'departureDate']);
  assert.equal(findHeader([['Booking report'], [], headings], TRAVEL_FIELDS).at, 2);
});
