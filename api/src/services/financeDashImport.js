// 24 Dec 2026: checks uploaded rows (parsed in the browser) and says what each one would do.
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { TravelBooking } from '../models/TravelBooking.js';
import { FinEmployeeCost } from '../models/finance/FinEmployeeCost.js';
import { FinExpense } from '../models/finance/FinExpense.js';
import { FinInvoiceLine } from '../models/finance/FinInvoiceLine.js';
import { FinTravelEdit } from '../models/finance/FinTravelEdit.js';
import { FEE_KEYS, normName, splitInvoice, supportCost, toNumber } from '../utils/financeCalc.js';
import { departmentKey, id } from './financeDash.js';
import { bookingShape } from './financeDashShapes.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');
const text = (v) => String(v ?? '').trim();
const year = (y) => (y < 100 ? 2000 + y : y);
const realDay = (y, m, d) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : '';
};
// ISO, dd/mm/yyyy, "05 Apr 2026" or an Excel serial number.
export function parseDay(value) {
  if (typeof value === 'number') return value > 20000 && value < 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 10) : '';
  const s = text(value);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return realDay(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) return realDay(year(+m[3]), +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3,9})[ -,]*(\d{2,4})$/);
  if (m) return realDay(year(+m[3]), MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]);
  return '';
}
export function parseMonth(value) {
  const s = text(value);
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return s;
  const m = s.match(/^([A-Za-z]{3,9})[ -]*(\d{2}|\d{4})$/);
  const n = m ? MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1 : 0;
  return n ? `${year(+m[2])}-${pad(n)}` : parseDay(value).slice(0, 7);
}

const bad = (message) => ({ status: 'error', message });
const number = (value, label, fallback) => {
  if (text(value) === '' && fallback !== undefined) return fallback;
  const n = toNumber(value);
  if (!Number.isFinite(n)) throw bad(`${label} is not a number.`);
  return n;
};

async function projectFinder() {
  const projects = await Project.find({}).select('name code jobNumber clientName projectType').lean();
  const map = new Map();
  for (const p of projects) for (const k of [p.name, p.code, p.jobNumber]) if (k) map.set(normName(k), p);
  return (value) => (text(value) ? map.get(normName(value)) ?? null : null);
}
async function employeeFinder() {
  const employees = await Employee.find({}).select('empId firstName middleName lastName').lean();
  const byCode = new Map(employees.map((e) => [normName(e.empId), e]));
  const byName = new Map();
  for (const e of employees) {
    for (const n of new Set([[e.firstName, e.middleName, e.lastName], [e.firstName, e.lastName]].map((p) => normName(p.filter(Boolean).join(' '))))) {
      byName.set(n, byName.has(n) ? null : e);
    }
  }
  return (row) => {
    const e = byCode.get(normName(row.empId)) ?? byName.get(normName(row.employee ?? row.name));
    if (!e) throw bad(`Employee "${text(row.empId || row.employee || row.name)}" is not in DT-MIS (or the name matches more than one person).`);
    return e;
  };
}

// "identical" / "differs" for every value the sheet carries.
const compareValues = (sheet, ours) => {
  const columns = {};
  for (const [key, value] of Object.entries(ours)) {
    if (sheet?.[key] === undefined || text(sheet[key]) === '') continue;
    const theirs = toNumber(sheet[key]) || 0;
    columns[key] = { sheet: theirs, ours: value, status: Math.abs(theirs - value) < 0.5 ? 'identical' : 'differs' };
  }
  return Object.keys(columns).length
    ? { columns, result: Object.values(columns).every((c) => c.status === 'identical') ? 'identical' : 'differs' }
    : undefined;
};

export const invoiceKey = (x) => `${normName(x.invoiceNo)}|${normName(x.service)}|${x.kind}`;

const prepare = {
  sales: async ({ split: used }) => {
    const project = await projectFinder();
    const existing = new Set((await FinInvoiceLine.find({}).select('dedupKey').lean()).map((d) => d.dedupKey));
    return (row, params) => {
      const invoiceNo = text(row.invoiceNo);
      if (!invoiceNo) throw bad('Invoice No. is missing.');
      const date = parseDay(row.date);
      if (!date) throw bad('Invoice date is missing or not a date.');
      const service = text(row.service);
      if (!service) throw bad('Service is missing.');
      const p = project(row.jobNo) ?? project(row.projectName);
      const hint = `${row.kind ?? ''} ${row.voucherType ?? ''}`.toLowerCase();
      const kind = hint.includes('credit') ? 'credit' : hint.includes('debit') ? 'debit' : 'invoice';
      const signed = (n) => (kind === 'credit' ? -Math.abs(n) : n);
      const teams = {};
      for (const k of FEE_KEYS) if (text(row.teams?.[k])) teams[k] = row.teams[k];
      const feeOverride = {};
      for (const k of FEE_KEYS) if (Number.isFinite(toNumber(row.feeOverride?.[k]))) feeOverride[k] = toNumber(row.feeOverride[k]);
      const data = {
        kind, invoiceNo, date, service, voucherType: text(row.voucherType), jobNo: text(row.jobNo) || p?.jobNumber || '',
        project: p ? id(p) : null, projectName: text(row.projectName) || p?.name || '', client: text(row.client) || p?.clientName || '',
        projectType: text(row.projectType) || p?.projectType || '', invoiceAmount: signed(number(row.invoiceAmount, 'Invoice Amount', 0)),
        salesAmount: signed(number(row.salesAmount, 'Sales Amount')), stage: text(row.stage), teams, feeOverride,
        refInvoice: text(row.refInvoice), reason: text(row.reason), sourceId: text(row.sourceId),
      };
      const computed = splitInvoice(data, used ?? params.split);
      const compare = compareValues({ ...row.sheet?.fees, total: row.sheet?.total, reco: row.sheet?.reco }, { ...computed.fees, total: computed.total, reco: computed.reco });
      const key = invoiceKey(data);
      const duplicate = existing.has(key);
      existing.add(key);
      return {
        status: duplicate ? 'duplicate' : 'new', data, computed, compare,
        message: duplicate ? 'This Invoice No. and Service is already recorded.' : p ? '' : 'JOB is not in the project list.',
      };
    };
  },

  teamcost: async () => (row, params) => {
    const E = number(row.direct ?? row.E, 'Teamwise cost of manpower');
    const s = supportCost(E, params.support);
    const sheet = { ...row, ...row.sheet, b: row.sheet?.b ?? row.b ?? row.B, ePrime: row.sheet?.ePrime ?? row.ePrime };
    return {
      status: 'new', message: '', data: { team: text(row.team), direct: E },
      computed: { ...s.parts, b: s.b, ePrime: s.ePrime }, compare: compareValues(sheet, { ...s.parts, b: s.b, ePrime: s.ePrime }),
    };
  },

  opex: (context) => prepareExpense('opex', context),
  overheads: (context) => prepareExpense('overhead', context),

  employeecost: async () => {
    const employee = await employeeFinder();
    const saved = new Map((await FinEmployeeCost.find({}).lean()).map((c) => [`${id(c.employee)}|${c.from}`, c.monthly]));
    return (row) => {
      const e = employee(row);
      const from = parseMonth(row.from ?? row.month);
      if (!from) throw bad('"Effective from" month is missing or not a month.');
      const monthly = number(row.monthly, 'Monthly cost');
      if (monthly < 0) throw bad('Monthly cost cannot be negative.');
      const key = `${id(e)}|${from}`;
      if (saved.has(key) && saved.get(key) !== monthly) throw bad(`A different monthly cost is already recorded from ${from}. Change it with Edit and give a reason.`);
      const duplicate = saved.has(key);
      saved.set(key, monthly);
      return { status: duplicate ? 'duplicate' : 'new', message: duplicate ? 'Already recorded.' : '', data: { employee: id(e), empId: e.empId, from, monthly } };
    };
  },

  travel: async () => {
    const [employee, project, uploads, bookings] = await Promise.all([
      employeeFinder(), projectFinder(),
      FinTravelEdit.find({}).select('employee date booking actual').lean(),
      TravelBooking.find({ status: { $ne: 'Rejected' } }).select('employee departureDate createdAt status hotel transportFare hotelAmount extraCharges costs cancellation').lean(),
    ]);
    // Same employee, date and amount is the same trip (spec 2.4).
    const key = (who, date, amount) => `${who}|${date}|${amount}`;
    const seen = new Set([...uploads.map((t) => key(id(t.employee), t.date, t.actual ?? t.booking)), ...bookings.map(bookingShape).map((t) => key(t.employee, t.date, t.booking))]);
    return (row) => {
      const e = employee(row);
      const date = parseDay(row.date);
      if (!date) throw bad('Travel date is missing or not a date.');
      const booking = number(row.booking, 'Booking amount', 0);
      const actual = number(row.actual, 'Actual expense', null);
      if (booking < 0 || actual < 0) throw bad('Amounts cannot be negative.');
      const p = project(row.jobNo ?? row.project);
      if (text(row.jobNo ?? row.project) && !p) throw bad(`Project "${text(row.jobNo ?? row.project)}" is not in DT-MIS.`);
      const k = key(id(e), date, actual ?? booking);
      const duplicate = seen.has(k);
      seen.add(k);
      return {
        status: duplicate ? 'duplicate' : 'new', message: duplicate ? 'A trip with this employee, date and amount is already recorded.' : '',
        data: {
          employee: id(e), project: p ? id(p) : undefined, service: text(row.service), date, from: text(row.from), to: text(row.to),
          purpose: text(row.purpose), mode: text(row.mode), booking, actual: actual ?? undefined,
        },
      };
    };
  },
};

export const expenseKey = (x) => [x.kind, x.month, normName(x.category), normName(x.description), x.amount, x.department ?? '', x.project ? String(x.project) : '', x.region ?? ''].join('|');

async function prepareExpense(kind, { masters }) {
  const project = await projectFinder();
  const seen = new Set((await FinExpense.find({ kind }).lean()).map(expenseKey));
  const list = kind === 'overhead' ? masters.overheadCategories : masters.opexCategories;
  return (row) => {
    const month = parseMonth(row.month ?? row.date);
    if (!month) throw bad('Month is missing or not a month.');
    const category = list.find((c) => normName(c) === normName(row.category));
    if (!category) throw bad(`Unknown category "${text(row.category)}". Add it first or correct the sheet.`);
    const amount = number(row.amount, 'Amount');
    let department = null;
    if (text(row.department)) {
      department = masters.departments.find((d) => d.key === departmentKey(row.department, masters.departments))?.key;
      if (!department) throw bad(`Unknown department "${text(row.department)}".`);
    }
    const ref = text(row.project ?? row.jobNo);
    const p = project(ref);
    if (ref && !p) throw bad(`Project "${ref}" is not in DT-MIS.`);
    const region = text(row.region) ? masters.regions.find((r) => [r.key, r.name, r.office, ...(r.branches ?? [])].some((n) => normName(n) === normName(row.region)))?.key : null;
    if (text(row.region) && !region) throw bad(`Unknown region "${text(row.region)}".`);
    const allocation = p ? 'project' : department ? 'department' : 'common';
    const data = {
      kind, month, category, description: text(row.description), amount, allocation,
      department: allocation === 'department' ? department : undefined, project: p ? id(p) : undefined, region: region ?? undefined,
    };
    const key = expenseKey(data);
    const duplicate = seen.has(key);
    seen.add(key);
    return { status: duplicate ? 'duplicate' : 'new', message: duplicate ? 'The same entry is already recorded.' : '', data };
  };
}

export async function checkRows(body, masters, params) {
  const check = await prepare[body.type]({ ...body, masters });
  return body.rows.map((row, index) => {
    try {
      return { index, ...check(row, params) };
    } catch (err) {
      if (err.status !== 'error') throw err;
      return { index, ...err };
    }
  });
}

// Differences between the sheet's split % table / supporting cost rows and the saved ones.
export function compareParams(body, params) {
  const out = [];
  for (const [row, values] of Object.entries(body.split ?? {})) {
    for (const [column, value] of Object.entries(values)) {
      const ours = params.split[row]?.[column];
      if (ours !== undefined && Math.abs(toNumber(value) - ours) > 1e-9) out.push({ table: 'split', row, column, sheet: toNumber(value), current: ours });
    }
  }
  const support = body.support ?? {};
  if (support.totalEmployeeCost !== undefined && support.totalEmployeeCost !== params.support.totalEmployeeCost) {
    out.push({ table: 'support', row: 'totalEmployeeCost', sheet: support.totalEmployeeCost, current: params.support.totalEmployeeCost });
  }
  for (const given of support.rows ?? []) {
    const current = params.support.rows.find((r) => r.key === given.key);
    if (!current) continue;
    for (const column of ['annual', 'fixedPct']) {
      if (given[column] == null || current[column] == null) continue;
      // The sheet shows the typed percentages at three decimals.
      if (Math.abs(toNumber(given[column]) - current[column]) > (column === 'fixedPct' ? 0.0005 : 0.5)) {
        out.push({ table: 'support', row: given.key, column, sheet: toNumber(given[column]), current: current[column] });
      }
    }
  }
  return out;
}
