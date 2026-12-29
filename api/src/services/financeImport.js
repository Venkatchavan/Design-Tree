// 29 Dec 2026: Excel import for purchase orders, trips, reimbursement claims and client claims.
// The browser sends the rows as typed in the file ({ row, values }); each row is turned into the body the normal "add" uses and saved
// through the same make... function in the controller, so every rule (approval, payment, dates, double pay) is the same as on the form.
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { ClientClaim } from '../models/finance/ClientClaim.js';
import { FinanceTrip } from '../models/finance/FinanceTrip.js';
import { PurchaseOrder } from '../models/finance/PurchaseOrder.js';
import { Reimbursement } from '../models/finance/Reimbursement.js';
import {
  APPROVAL_STATUSES, CLAIM_PAYMENTS, CLAIM_TYPES, CLIENT_STATUSES, DEPARTMENTS, HOSPITALITY, PO_PAYMENTS, TRAVEL_MODES, TRIP_STATUSES, plural,
} from '../utils/financeTeamRules.js';
import { importSchema } from '../validation/financeTeam.schema.js';
import { areaContext, empName, fail, handle, need, parse, tellHead } from './financeTeam.js';

const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const squash = (s) => String(s).toLowerCase().replace(/\s+/g, '');
const blank = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim());
const named = (a, b) => [a, b].filter(Boolean).join(' · ');

// `same` is what makes two records the same record, so that importing a file twice adds nothing.
const KINDS = {
  po: {
    area: 'po', what: 'purchase orders', noun: 'purchase order', Model: PurchaseOrder, idKey: 'requestedById', nameKey: 'requestedByName', empId: false,
    same: ['vendorName', 'projectName', 'issueDate', 'amount', 'dueDate'],
    choices: { department: DEPARTMENTS, approvalStatus: APPROVAL_STATUSES, paymentStatus: PO_PAYMENTS },
    label: (r, number) => number || named(r.vendorName, r.projectName),
  },
  trips: {
    area: 'bills', what: 'trips', noun: 'trip', Model: FinanceTrip, idKey: 'employeeId', nameKey: 'employeeName', empId: true, mustMatch: true,
    same: ['employee', 'travelFrom', 'travelTo', 'projectName', 'location'],
    choices: { department: DEPARTMENTS, mode: TRAVEL_MODES, status: TRIP_STATUSES },
    label: (r) => named(r.employeeName, r.projectName),
  },
  claims: {
    area: 'bills', what: 'claims', noun: 'reimbursement claim', Model: Reimbursement, idKey: 'employeeId', nameKey: 'employeeName', empId: true,
    same: ['employeeName', 'submittedOn', 'expenseType', 'amount', 'projectName', 'description'],
    choices: { department: DEPARTMENTS, expenseType: CLAIM_TYPES, approvalStatus: APPROVAL_STATUSES, paymentStatus: CLAIM_PAYMENTS },
    label: (r) => named(r.employeeName, r.projectName),
  },
  'client-claims': {
    area: 'bills', what: 'client claims', noun: 'client claim', Model: ClientClaim, idKey: 'employeeId', nameKey: 'employeeName', empId: true,
    same: ['employeeName', 'client', 'travelFrom', 'travelTo', 'projectName', 'eligibleAmount'],
    choices: {
      department: DEPARTMENTS, hospitality: ['Yes', 'No'], status: CLIENT_STATUSES, approvalStatus: APPROVAL_STATUSES, paymentStatus: CLAIM_PAYMENTS,
    },
    label: (r) => named(r.employeeName, r.projectName || r.client),
  },
};
// The trip's expense columns in the file, and the expense each one fills.
const EXPENSE_COLUMNS = { tickets: 'tickets', hotelBill: 'hotel', food: 'food', conveyance: 'conveyance', cab: 'cab', other: 'other' };

// Everyone who is not Exited, found by Employee ID or by full name; and the projects, found by name, job number or code. Read once per request.
async function lookups() {
  const [employees, projects] = await Promise.all([
    Employee.find({ status: { $ne: 'Exited' } }).select('firstName middleName lastName empId').lean(),
    Project.find().select('name jobNumber code').lean(),
  ]);
  const byId = new Map();
  const byName = new Map();
  for (const e of employees) {
    if (e.empId) byId.set(e.empId.toLowerCase(), e);
    const keys = new Set([squash([e.firstName, e.middleName, e.lastName].filter(Boolean).join('')), squash([e.firstName, e.lastName].filter(Boolean).join(''))]);
    for (const k of keys) byName.set(k, [...(byName.get(k) ?? []), e]);
  }
  return { byId, byName, projects };
}

// Exactly one match gives the employee; no match or several give the name as typed, except where the employee must be one person.
function person(spec, body, people) {
  const empId = spec.empId ? text(body.empId) : '';
  const name = text(body[spec.nameKey]);
  let who = null;
  if (empId) {
    who = people.byId.get(empId.toLowerCase());
    if (!who) throw fail(400, `Employee ID ${empId} is not in DT-MIS.`);
  } else if (name) {
    const hits = people.byName.get(squash(name)) ?? [];
    if (hits.length === 1) [who] = hits;
    else if (spec.mustMatch) throw fail(400, hits.length ? `More than one employee is named ${name}. Add the Employee ID.` : `No employee named ${name} in DT-MIS.`);
  }
  if (spec.empId) delete body.empId;
  delete body[spec.nameKey];
  if (who) body[spec.idKey] = String(who._id);
  else if (name) body[spec.nameKey] = name;
  return who ? empName(who) : name;
}

// The row as the normal "add" takes it. Values that are not recognised are left as they are for the schema to report.
function convert(kind, values, people) {
  const spec = KINDS[kind];
  const body = Object.fromEntries(Object.entries(values).filter(([, v]) => !blank(v)));
  for (const [key, list] of Object.entries(spec.choices)) {
    if (typeof body[key] === 'boolean' && key === 'hospitality') body[key] = body[key] ? 'Yes' : 'No';
    if (typeof body[key] === 'string') body[key] = list.find((x) => x.toLowerCase() === body[key].trim().toLowerCase()) ?? body[key];
  }
  // A job number or project code in the Project column names that project.
  const project = text(body.projectName).toLowerCase();
  if (project && !people.projects.some((p) => p.name.toLowerCase() === project)) {
    const hits = people.projects.filter((p) => [p.jobNumber, p.code].some((x) => x && x.toLowerCase() === project));
    if (hits.length === 1) body.projectName = hits[0].name;
  }
  const name = person(spec, body, people);
  if (kind === 'trips') {
    const expenses = body.expenses && typeof body.expenses === 'object' ? { ...body.expenses } : {};
    for (const [column, key] of Object.entries(EXPENSE_COLUMNS)) {
      if (column in body) expenses[key] = body[column];
      delete body[column];
    }
    if (Object.keys(expenses).length) body.expenses = expenses;
  }
  if (kind === 'client-claims' && body.items !== undefined) {
    const items = Array.isArray(body.items) ? body.items : String(body.items).split(',');
    body.items = items.map((x) => (typeof x === 'string' ? x.trim() : x)).filter((x) => x !== '')
      .map((x) => (typeof x === 'string' ? Object.keys(HOSPITALITY).find((k) => k.toLowerCase() === x.toLowerCase()) ?? x : x));
  }
  return { body, name };
}

const keyOf = (spec, record) => spec.same.map((k) => String(record[k] ?? '').trim().toLowerCase()).join('|');
// A row that fails on its own is reported; anything unexpected is left to the normal error handler.
function reason(err) {
  if (err?.expected) return err.message;
  if (err?.name === 'ValidationError') return Object.values(err.errors)[0]?.message ?? err.message;
  throw err;
}

// `make(c, body, options)` is the controller's own function for adding one record.
export const importer = (kind, make) => handle(async (req, res) => {
  const spec = KINDS[kind];
  const c = await areaContext(req.user, spec.area);
  need(c, 'import', `You do not have permission to import ${spec.what}.`);
  const { fileName, dryRun, rows } = parse(importSchema, req.body);
  const [people, existing] = await Promise.all([lookups(), spec.Model.find().select(spec.same.join(' ')).lean()]);
  const known = new Set(existing.map((r) => keyOf(spec, r)));
  const seenKeys = new Map();
  const seenNumbers = new Map();
  const waiting = [];
  const results = [];
  for (const { row, values } of rows) {
    const result = { row, ok: false, label: '', message: '' };
    let src = { vendorName: text(values.vendorName), projectName: text(values.projectName), client: text(values.client), employeeName: text(values.employeeName) || text(values.empId) };
    let typed = text(values.number).toUpperCase();
    try {
      const { body, name } = convert(kind, values, people);
      src = { ...src, projectName: text(body.projectName), employeeName: name || src.employeeName };
      typed = text(body.number).toUpperCase();
      if (typed && seenNumbers.has(typed)) throw fail(409, `Repeats row ${seenNumbers.get(typed)}.`);
      const before = (doc) => {
        if (typed) return;
        const key = keyOf(spec, doc);
        if (known.has(key)) throw fail(409, 'Already in DT-MIS.');
        if (seenKeys.has(key)) throw fail(409, `Repeats row ${seenKeys.get(key)}.`);
      };
      const doc = await make(c, body, { dry: dryRun, hold: true, note: `Imported from ${fileName}`, before });
      seenKeys.set(keyOf(spec, doc), row);
      if (typed) seenNumbers.set(typed, row);
      if (!dryRun && doc.approvalStatus === 'In Review') waiting.push(doc);
      result.ok = true;
    } catch (err) {
      result.message = reason(err);
    }
    result.label = spec.label(src, typed);
    results.push(result);
  }
  const imported = dryRun ? 0 : results.filter((r) => r.ok).length;
  // One alert for the whole file, not one for each row.
  if (waiting.length) {
    const n = waiting.length;
    await tellHead(c, waiting[0], `${plural(n, spec.noun)} ${n === 1 ? 'was' : 'were'} imported and ${n === 1 ? 'is' : 'are'} waiting for your approval`, `Imported from ${fileName}`);
  }
  res.json({ results, imported });
});
