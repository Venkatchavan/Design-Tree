import { TravelBooking } from '../models/TravelBooking.js';
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { TravelImportLog } from '../models/TravelImportLog.js';
import {
  bookingSchema,
  bookingImportSchema,
  bookingUpdateSchema,
  bookingRescheduleSchema,
  bookingCancelSchema,
} from '../validation/phase3.schema.js';
import {
  day,
  validDate,
  minor,
  rupees,
  upcoming,
  bookingStatus,
  RESCHEDULE_REASONS,
  CANCEL_REASONS,
  MODES,
  SEATS,
  rescheduleCost,
  cancellationCost,
  hasStayCosts,
  sameTravelDetail,
} from '../utils/travelBooking.js';
const populate = [
  {
    path: 'employee',
    select: 'firstName lastName empId designation department',
  },
  { path: 'project', select: 'name code jobNumber' },
];
const snapshotKeys = [
  'fromCity',
  'toCity',
  'departureDate',
  'returnDate',
  'mode',
  'preferredSeat',
  'hotel',
  'location',
  'checkIn',
  'checkOut',
  'hotelDatesSameAsTravel',
];
const snapshot = (b) =>
  Object.fromEntries(
    snapshotKeys.map((k) => [
      k,
      ['departureDate', 'returnDate'].includes(k) ? day(b[k]) : (b[k] ?? null),
    ]),
  );
const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status });
function parse(schema, body) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    if (schema === bookingSchema && !body?.employee)
      throw fail('Select an employee.');
    if (schema === bookingRescheduleSchema && !body?.reason)
      throw fail('Choose a reason for the reschedule.');
    if (schema === bookingCancelSchema && !body?.reason)
      throw fail('Choose a reason for cancelling.');
    if (schema === bookingImportSchema)
      throw fail(
        Array.isArray(body?.rows) && body.rows.length > 500
          ? 'Import at most 500 rows at a time.'
          : 'Invalid import data.',
      );
    throw fail('Invalid booking data.', 400);
  }
  return parsed.data;
}
// oneWayOk: an imported trip may have no return date.
function validateDetails(before, changes, creating = false, oneWayOk = false) {
  const next = { ...before, ...changes };
  if (creating && !next.employee) throw fail('Select an employee.');
  if ((creating || 'toCity' in changes) && !next.toCity?.trim())
    throw fail('Add the To city.');
  const oneWay = oneWayOk && !changes.returnDate;
  if (creating || 'departureDate' in changes || 'returnDate' in changes) {
    if (
      !validDate(day(next.departureDate)) ||
      (!oneWay && !validDate(day(next.returnDate))) ||
      ('departureDate' in changes && !validDate(changes.departureDate)) ||
      (!oneWay && 'returnDate' in changes && !validDate(changes.returnDate))
    )
      throw fail(
        oneWayOk
          ? 'Add the travel date.'
          : 'Add both the travel and return dates.',
      );
    if (!oneWay && day(next.returnDate) < day(next.departureDate))
      throw fail('Return date cannot be before the travel date.');
  }
  if (
    changes.mode &&
    !MODES.includes(changes.mode) &&
    changes.mode !== before.mode
  )
    throw fail('Select Flight, Train, Bus or Car.');
  if (
    changes.preferredSeat &&
    !SEATS.includes(changes.preferredSeat) &&
    changes.preferredSeat !== before.preferredSeat
  )
    throw fail('Select a preferred seat.');
  if (
    next.hotelDatesSameAsTravel &&
    !oneWay &&
    (creating ||
      ['departureDate', 'returnDate', 'hotelDatesSameAsTravel', 'hotel'].some(
        (k) => k in changes,
      ))
  ) {
    changes.checkIn = day(next.departureDate);
    changes.checkOut = day(next.returnDate);
  }
  Object.assign(next, changes);
  if (
    (next.hotel || next.checkIn || next.checkOut) &&
    (creating ||
      [
        'checkIn',
        'checkOut',
        'hotel',
        'hotelDatesSameAsTravel',
        'departureDate',
        'returnDate',
      ].some((k) => k in changes))
  ) {
    if (
      !validDate(next.checkIn) ||
      !validDate(next.checkOut) ||
      next.checkOut < next.checkIn
    )
      throw fail('Check the hotel check-in and check-out dates.');
    changes.nights = next.hotel
      ? (Date.parse(next.checkOut) - Date.parse(next.checkIn)) / 86400000
      : 0;
  } else if ('hotel' in changes && !next.hotel) changes.nights = 0;
  for (const k of ['transportFare', 'hotelAmount', 'extraCharges'])
    if (k in changes)
      changes[k] =
        k === 'extraCharges'
          ? minor(changes[k]) / 100
          : rupees(minor(changes[k]));
  return changes;
}
async function references(data, creating) {
  if (creating) {
    const employee = await Employee.findById(data.employee);
    if (!employee) throw fail('Select an employee.');
    data.department = employee.department || '';
  }
  if (data.project) {
    const p = await Project.findById(data.project);
    if (!p) throw fail('Select an existing project.');
  }
}
const present = (b) => ({
  ...b,
  displayStatus: bookingStatus(b),
  canReschedule: upcoming(b),
  canCancel: upcoming(b),
});
async function responseDoc(id) {
  const b = await TravelBooking.findById(id).populate(populate).lean();
  return present(b);
}
async function current(id, version) {
  const b = await TravelBooking.findById(id).lean();
  if (!b) throw fail('Not found.', 404);
  if ((b.__v ?? 0) !== version)
    throw fail('This booking changed. Reload it before saving.', 409);
  return b;
}
async function persist(b, changes, event) {
  const update = { $set: changes, $inc: { __v: 1 } };
  if (event) update.$push = { history: event };
  const version =
    b.__v == null
      ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] }
      : { __v: b.__v };
  const saved = await TravelBooking.findOneAndUpdate(
    { _id: b._id, ...version },
    update,
    { returnDocument: 'after', runValidators: true },
  );
  if (!saved) throw fail('This booking changed. Reload it before saving.', 409);
  return responseDoc(b._id);
}
function handler(fn) {
  return async (req, res, next) => {
    try {
      return await fn(req, res);
    } catch (error) {
      if (error.status)
        return res.status(error.status).json({ message: error.message });
      if (error.name === 'CastError')
        return res.status(400).json({ message: 'Invalid booking id.' });
      return next(error);
    }
  };
}
export const bookings = {
  list: handler(async (req, res) => {
    const filter = {};
    for (const k of ['employee', 'project', 'status'])
      if (req.query[k]) filter[k] = req.query[k];
    if (req.travelScope) {
      if (filter.employee && !req.travelScope.includes(String(filter.employee)))
        filter.employee = { $in: [] };
      else if (!filter.employee) filter.employee = { $in: req.travelScope };
    }
    const page = Number(req.query.page ?? 1),
      requestedLimit = Number(req.query.limit ?? 200);
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(requestedLimit) ||
      requestedLimit < 1 ||
      !Number.isSafeInteger((page - 1) * Math.min(requestedLimit, 500))
    )
      throw fail('Invalid booking pagination.');
    const limit = Math.min(500, requestedLimit);
    const [items, total] = await Promise.all([
      TravelBooking.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate(populate)
        .lean(),
      TravelBooking.countDocuments(filter),
    ]);
    return res.json({
      items: items.map(present),
      total,
      page,
      limit,
      hasMore: page * limit < total,
    });
  }),
  get: handler(async (req, res) => {
    const b = await TravelBooking.findById(req.params.id)
      .populate(populate)
      .lean();
    if (!b) throw fail('Not found.', 404);
    if (
      req.travelScope &&
      !req.travelScope.includes(String(b.employee?._id ?? b.employee))
    )
      throw fail('Not found.', 404);
    return res.json({ item: present(b) });
  }),
  update: handler(async (req, res) => {
    const { expectedVersion, ...changes } = parse(
        bookingUpdateSchema,
        req.body,
      ),
      b = await current(req.params.id, expectedVersion);
    if (
      (b.history?.length || b.status === 'Cancelled') &&
      ['transportFare', 'hotelAmount'].some(
        (k) => k in changes && String(changes[k]) !== String(b[k] ?? ''),
      )
    )
      throw fail('Use the reschedule workflow to change recorded fares.');
    validateDetails(b, changes);
    await references(changes, false);
    return res.json({ item: await persist(b, changes) });
  }),
};
export const createBooking = handler(async (req, res) => {
  const data = parse(bookingSchema, req.body);
  if (data.hotelDatesSameAsTravel == null) data.hotelDatesSameAsTravel = true;
  validateDetails({}, data, true);
  await references(data, true);
  const b = await TravelBooking.create({
    ...data,
    status: 'Booked',
    createdBy: req.user.id,
  });
  return res.status(201).json({ item: await responseDoc(b._id) });
});

// 29 Dec 2026: the Receptionist imports the booking agent's Excel file. The browser reads the file and
// sends each row's values; every row is checked here with the same rules as a booking typed in by hand.
const text = (v) => (v == null ? '' : String(v).trim());
const squash = (v) => text(v).toLowerCase().replace(/[^a-z0-9]/g, '');
const lower = (v) => text(v).toLowerCase();
const MODE_NAMES = {
  ...Object.fromEntries(MODES.map((m) => [lower(m), m])),
  air: 'Flight',
  airline: 'Flight',
  aeroplane: 'Flight',
  plane: 'Flight',
  rail: 'Train',
  railway: 'Train',
  cab: 'Car',
  taxi: 'Car',
};
const SEAT_NAMES = {
  ...Object.fromEntries(SEATS.map((s) => [lower(s), s])),
  lower: 'Lower berth',
  upper: 'Upper berth',
};
const TITLE = /^(mrs|mr|ms|miss|dr)(\.\s*|\s+)/i;
// "Mr. Asha Rao" and the airline style "RAO/ASHA MS" both become "asharao".
function nameKey(raw) {
  let name = text(raw).replace(/\s+/g, ' ');
  if (name.includes('/')) {
    const [surname, ...given] = name
      .replace(/\s+(mrs|mr|ms|miss|dr)\.?$/i, '')
      .split('/');
    name = `${given.join(' ')} ${surname}`;
  }
  return squash(name.replace(TITLE, ''));
}
const fullName = (e) => [e.firstName, e.lastName].filter(Boolean).join(' ');
async function loadPeople() {
  const all = await Employee.find({})
    .select('empId firstName middleName lastName department status')
    .lean();
  const people = { byId: new Map(), byName: new Map() };
  for (const e of all) {
    people.byId.set(lower(e.empId), e);
    if (e.status === 'Exited') continue;
    for (const key of new Set([
      nameKey(fullName(e)),
      nameKey([e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ')),
    ])) {
      if (!people.byName.has(key)) people.byName.set(key, []);
      people.byName.get(key).push(e);
    }
  }
  return people;
}
function findEmployee(values, people) {
  const id = text(values.empId),
    name = text(values.employeeName);
  if (id) {
    const e = people.byId.get(lower(id));
    if (!e) throw fail(`Employee ID ${id} is not in DT-MIS.`);
    return e;
  }
  if (!name) throw fail('Add the Employee ID or name.');
  const found = people.byName.get(nameKey(name)) ?? [];
  if (!found.length) throw fail(`No employee named ${name} in DT-MIS.`);
  if (found.length > 1)
    throw fail(`More than one employee is named ${name}. Add the Employee ID.`);
  return found[0];
}
function dateValue(values, key, label) {
  const raw = values[key];
  if (text(raw) === '') return '';
  if (typeof raw === 'string' && validDate(raw.trim())) return raw.trim();
  throw fail(`${label} "${text(raw)}" is not a date. Use a date like 12 Jan 2027.`);
}
function amountValue(values, key, label) {
  const raw = values[key];
  if (text(raw) === '') return undefined;
  const n = typeof raw === 'string' ? Number(raw.trim()) : raw;
  if (typeof n !== 'number' || !Number.isFinite(n))
    throw fail(`${label} "${text(raw)}" is not an amount.`);
  return String(Math.round((n + Number.EPSILON) * 100) / 100);
}
// One row of the file as a booking ready to save. Throws the reason when it cannot be.
async function importData(values, people, projects, found) {
  const employee = (found.employee = findEmployee(values, people));
  const data = { employee: String(employee._id) };
  const project = lower(values.project);
  if (project) {
    const p = projects.find((x) =>
      [x.name, x.jobNumber, x.code].some((n) => lower(n) === project),
    );
    if (!p) throw fail(`Project ${text(values.project)} is not in DT-MIS.`);
    data.project = String(p._id);
  }
  for (const k of ['fromCity', 'toCity', 'hotel', 'location', 'reason'])
    if (text(values[k])) data[k] = text(values[k]);
  if (text(values.mode))
    data.mode = MODE_NAMES[lower(values.mode)] ?? text(values.mode);
  if (text(values.preferredSeat))
    data.preferredSeat =
      SEAT_NAMES[lower(values.preferredSeat)] ?? text(values.preferredSeat);
  for (const [k, label] of [
    ['departureDate', 'Departure date'],
    ['returnDate', 'Return date'],
    ['checkIn', 'Check-in date'],
    ['checkOut', 'Check-out date'],
  ]) {
    const d = dateValue(values, k, label);
    if (d) data[k] = d;
  }
  if (data.checkIn || data.checkOut) data.hotelDatesSameAsTravel = false;
  else {
    if (data.hotel && data.departureDate && !data.returnDate)
      throw fail('Add the hotel check-in and check-out dates.');
    data.hotelDatesSameAsTravel = true;
  }
  for (const [k, label] of [
    ['transportFare', 'Transport fare'],
    ['hotelAmount', 'Hotel amount'],
    ['extraCharges', 'Extra charges'],
  ]) {
    const a = amountValue(values, k, label);
    if (a !== undefined) data[k] = a;
  }
  const parsed = parse(bookingSchema, data);
  validateDetails({}, parsed, true, true);
  await references(parsed, true);
  return parsed;
}
const tripKey = (employee, b) =>
  [String(employee), day(b.departureDate), lower(b.fromCity), lower(b.toCity)].join('|');
const showDay = (d) =>
  `${Number(d.slice(8))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const showRupees = (v) => {
  const n = Number(v);
  return `₹${new Intl.NumberFormat('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n)}`;
};
// The trip in words, for the activity log.
function tripText(employee, d) {
  const parts = [`${fullName(employee)} (${employee.empId})`];
  if (d.fromCity || d.toCity)
    parts.push([d.fromCity, d.toCity].filter(Boolean).join(' → '));
  parts.push(
    d.returnDate
      ? `${showDay(d.departureDate)} – ${showDay(d.returnDate)}`
      : `${showDay(d.departureDate)} (no return date)`,
  );
  if (d.mode) parts.push(d.mode);
  if (d.hotel)
    parts.push(
      (/^hotel\b/i.test(d.hotel) ? '' : 'Hotel ') +
        [d.hotel, d.location].filter(Boolean).join(', '),
    );
  if (Number(d.transportFare)) parts.push(`Fare ${showRupees(d.transportFare)}`);
  if (d.hotel && Number(d.hotelAmount))
    parts.push(`Hotel bill ${showRupees(d.hotelAmount)}`);
  if (d.extraCharges > 0) parts.push(`Extra charges ${showRupees(d.extraCharges)}`);
  return parts.join(' · ');
}
export const importBookings = handler(async (req, res) => {
  const { fileName, dryRun, rows } = parse(bookingImportSchema, req.body);
  const people = await loadPeople();
  const projects = rows.some((r) => lower(r.values.project))
    ? await Project.find({}).select('name code jobNumber').lean()
    : [];
  const checked = [];
  for (const { row, values } of rows) {
    const found = {};
    try {
      const data = await importData(values, people, projects, found);
      checked.push({
        row,
        values,
        found,
        data,
        ok: true,
        message: data.returnDate ? 'Ready.' : 'Ready. No return date in the file.',
      });
    } catch (error) {
      if (!error.status) throw error;
      checked.push({ row, values, found, ok: false, message: error.message });
    }
  }
  // Importing the same file twice must be harmless.
  const ids = [...new Set(checked.filter((c) => c.ok).map((c) => c.data.employee))];
  const existing = ids.length
    ? await TravelBooking.find({ employee: { $in: ids } })
        .select('employee departureDate fromCity toCity status')
        .lean()
    : [];
  // A cancelled trip does not come back as booked through a file (an exported list has them too).
  const cancelled = new Set(existing.filter((b) => b.status === 'Cancelled').map((b) => tripKey(b.employee, b)));
  const known = new Set(existing.filter((b) => b.status !== 'Cancelled').map((b) => tripKey(b.employee, b)));
  const seen = new Map();
  for (const c of checked.filter((x) => x.ok)) {
    const key = tripKey(c.data.employee, c.data);
    if (known.has(key)) Object.assign(c, { ok: false, message: 'Already in DT-MIS.' });
    else if (cancelled.has(key))
      Object.assign(c, { ok: false, message: 'This trip was cancelled in DT-MIS. If it was booked again, add it with + Add travel booking.' });
    else if (seen.has(key))
      Object.assign(c, { ok: false, message: `Repeats row ${seen.get(key)}.` });
    else seen.set(key, c.row);
  }
  const results = checked.map((c) => ({
    row: c.row,
    ok: c.ok,
    label: [
      c.found.employee
        ? fullName(c.found.employee)
        : text(c.values.employeeName) || text(c.values.empId),
      [text(c.values.fromCity), text(c.values.toCity)].filter(Boolean).join(' → '),
    ]
      .filter(Boolean)
      .join(' · '),
    message: c.message,
  }));
  if (dryRun) return res.json({ results, imported: 0 });
  // Rows are saved in file order. If one fails unexpectedly, the ones already saved are still logged.
  const lines = [];
  let failure;
  try {
    for (const c of checked.filter((x) => x.ok)) {
      const b = await TravelBooking.create({
        ...c.data,
        status: 'Booked',
        createdBy: req.user.id,
      });
      lines.push({ booking: b._id, row: c.row, text: tripText(c.found.employee, c.data) });
    }
  } catch (error) {
    failure = error;
  }
  if (lines.length) {
    const user = await User.findById(req.user.id).select('name').lean();
    await TravelImportLog.create({
      at: new Date(),
      by: req.user.id,
      byName: user?.name ?? '',
      fileName,
      count: lines.length,
      lines,
    });
  }
  if (failure) throw failure;
  return res.json({ results, imported: lines.length });
});
export const importLog = handler(async (_req, res) => {
  const items = await TravelImportLog.find({})
    .sort({ at: -1, _id: -1 })
    .limit(200)
    .lean();
  return res.json({ items });
});
export const rescheduleBooking = handler(async (req, res) => {
  const data = parse(bookingRescheduleSchema, req.body),
    b = await current(req.params.id, data.expectedVersion);
  if (b.status === 'Cancelled')
    throw fail('A cancelled booking cannot be rescheduled.', 409);
  if (!upcoming(b))
    throw fail('Only trips with a future departure date may be rescheduled.');
  if (!RESCHEDULE_REASONS.includes(data.reason))
    throw fail('Choose a reason for the reschedule.');
  // Ignore semantically unchanged optional fields without writing unknowns as empty strings.
  for (const key of Object.keys(data.changes)) {
    if (sameTravelDetail(key, b[key], data.changes[key]))
      delete data.changes[key];
  }
  const changes = validateDetails(b, data.changes),
    after = { ...b, ...changes };
  if (snapshotKeys.every((key) => sameTravelDetail(key, b[key], after[key])))
    throw fail('Nothing has changed yet. Update the dates or details first.');
  if (!upcoming(after)) throw fail('Revised departure must be in the future.');
  let transport, stay;
  try {
    transport = rescheduleCost(data.transport, b.transportFare);
    stay = rescheduleCost(data.stay, b.hotelAmount);
  } catch (e) {
    throw fail(e.message);
  }
  if (
    !hasStayCosts(b) &&
    !after.hotel &&
    (stay.feeMinor || stay.originalMinor || stay.newMinor)
  )
    throw fail('Stay amounts require a hotel.');
  const costs = {
    feesMinor: (b.costs?.feesMinor || 0) + transport.feeMinor + stay.feeMinor,
    differenceMinor:
      (b.costs?.differenceMinor || 0) +
      transport.differenceMinor +
      stay.differenceMinor,
    extraCostMinor:
      (b.costs?.extraCostMinor || 0) +
      transport.extraCostMinor +
      stay.extraCostMinor,
  };
  if (Object.values(costs).some((x) => !Number.isSafeInteger(x)))
    throw fail('Accumulated cost is too large.');
  const event = {
    type: 'reschedule',
    actor: req.user.id,
    at: new Date(),
    reason: data.reason,
    note: data.note,
    before: snapshot(b),
    after: snapshot(after),
    transport,
    stay,
  };
  return res.json({
    item: await persist(
      b,
      {
        ...changes,
        status: 'Rescheduled',
        transportFare: rupees(transport.newMinor),
        hotelAmount: rupees(stay.newMinor),
        costs,
      },
      event,
    ),
  });
});
export const cancelBooking = handler(async (req, res) => {
  const data = parse(bookingCancelSchema, req.body),
    b = await current(req.params.id, data.expectedVersion);
  if (b.status === 'Cancelled')
    throw fail('This booking is already cancelled.', 409);
  if (!upcoming(b))
    throw fail('Only trips with a future departure date may be cancelled.');
  if (!CANCEL_REASONS.includes(data.reason))
    throw fail('Choose a reason for cancelling.');
  let transport, stay;
  try {
    transport = cancellationCost(data.transport, b.transportFare);
    stay = cancellationCost(data.stay, b.hotelAmount);
  } catch (e) {
    throw fail(e.message);
  }
  if (!hasStayCosts(b) && (stay.paidMinor || stay.feeMinor))
    throw fail('Stay amounts require a hotel.');
  const cancellation = {
    transport,
    stay,
    totalRefundMinor: transport.refundMinor + stay.refundMinor,
    totalFeesMinor: transport.feeMinor + stay.feeMinor,
    notRefundedMinor:
      transport.paidMinor +
      stay.paidMinor -
      transport.refundMinor -
      stay.refundMinor,
    previousFeesMinor: b.costs?.feesMinor || 0,
  };
  const event = {
    type: 'cancel',
    actor: req.user.id,
    at: new Date(),
    reason: data.reason,
    note: data.note,
    before: snapshot(b),
    after: snapshot(b),
    transport,
    stay,
  };
  return res.json({
    item: await persist(b, { status: 'Cancelled', cancellation }, event),
  });
});
export const bookingSummary = handler(async (req, res) => {
  const rows = await TravelBooking.find(
    req.travelScope ? { employee: { $in: req.travelScope } } : {},
  ).lean();
  const summary = {
    total: rows.length,
    nights: 0,
    booked: 0,
    rescheduled: 0,
    cancelled: 0,
    travelled: 0,
    upcoming: 0,
  };
  for (const b of rows) {
    summary.nights += b.nights || 0;
    const key = bookingStatus(b).toLowerCase();
    if (key in summary) summary[key]++;
    if (upcoming(b)) summary.upcoming++;
  }
  return res.json(summary);
});
