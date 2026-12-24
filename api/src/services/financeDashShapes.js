// 24 Dec 2026: source records in the dashboard's shapes, and the adjustments laid over them.
import { minor } from '../utils/travelBooking.js';
import { istDayKey } from '../config/attendance.js';
import { monthlyCost } from '../utils/financeCalc.js';
import { id } from './financeDash.js';

export const invoiceShape = (d) => ({
  id: id(d), source: d.source, sourceId: d.sourceId ?? id(d), kind: d.kind, invoiceNo: d.invoiceNo, date: d.date,
  voucherType: d.voucherType ?? '', jobNo: d.jobNo ?? '', project: d.project ? id(d.project) : null, projectName: d.projectName ?? '',
  client: d.client ?? '', projectType: d.projectType ?? '', service: d.service ?? '', invoiceAmount: d.invoiceAmount ?? 0,
  salesAmount: d.salesAmount, stage: d.stage ?? '', teams: { ...d.teams }, feeOverride: { ...d.feeOverride },
  excluded: !!d.excluded, refInvoice: d.refInvoice ?? '', reason: d.reason ?? '', batch: d.batch ?? '',
});

export const orderShape = (d) => ({
  id: id(d), source: d.source, sourceId: d.sourceId ?? '', jobNo: d.jobNo ?? '', project: d.project ? id(d.project) : null,
  workOrderNo: d.workOrderNo ?? '', orderNo: d.orderNo ?? '', woValue: d.woValue ?? 0, service: d.service ?? '', fee: d.fee ?? 0,
  stages: (d.stages ?? []).map((s) => ({ stage: s.stage, pct: s.pct, dueMonth: s.dueMonth })), excluded: !!d.excluded,
});

export const expenseShape = (d) => ({
  id: id(d), kind: d.kind, month: d.month, category: d.category, description: d.description ?? '', amount: d.amount,
  allocation: d.allocation, department: d.department || null, project: d.project ? id(d.project) : null, region: d.region || null,
  source: d.source, batch: d.batch ?? '', excluded: !!d.excluded,
  files: (d.files ?? []).map((f) => ({ id: id(f), name: f.name, size: f.size ?? 0, at: f.at, by: f.byName ?? '' })),
});

const rupeesOf = (value) => {
  try {
    return minor(value) / 100;
  } catch {
    return 0;
  }
};
// Booking amount as the travel log totals it, plus reschedule fees. A cancelled booking costs only
// what was not refunded.
export function bookingAmount(b) {
  const extra = Number(b.extraCharges) || 0;
  if (b.status === 'Cancelled') {
    return ((b.cancellation?.notRefundedMinor || 0) + (b.cancellation?.previousFeesMinor || 0)) / 100 + extra;
  }
  return rupeesOf(b.transportFare) + (b.hotel ? rupeesOf(b.hotelAmount) : 0) + extra + (b.costs?.feesMinor || 0) / 100;
}

export function bookingShape(b) {
  const date = istDayKey(b.departureDate ?? b.createdAt);
  return {
    id: id(b), source: 'dtmis', employee: id(b.employee), project: b.project ? id(b.project) : null, service: '', date,
    month: date.slice(0, 7), from: b.fromCity ?? '', to: b.toCity ?? '', purpose: b.reason ?? '', mode: b.mode ?? '',
    booking: bookingAmount(b), actual: null, excluded: false,
  };
}
export const uploadedTripShape = (t) => ({
  id: id(t), source: 'upload', employee: id(t.employee), project: t.project ? id(t.project) : null, service: t.service ?? '',
  date: t.date, month: t.date.slice(0, 7), from: t.from ?? '', to: t.to ?? '', purpose: t.purpose ?? '', mode: t.mode ?? '',
  booking: t.booking ?? 0, actual: t.actual ?? null, excluded: false, batch: t.batch ?? '',
});

export const allocationId = (employee, project, stage, month) => `${employee}|${project}|${stage ?? ''}|${month}`;

const MERGED = new Set(['teams', 'feeOverride']);
const edit = (a, before, after) => ({ before, after, reason: a.reason, by: a.byName, at: a.at, adjustId: id(a) });

// Sets the adjusted values on the record and notes the source value of each changed field.
export function adjust(record, list = []) {
  const edited = {};
  for (const a of list) {
    for (const [field, value] of Object.entries(a.changes)) {
      const before = field in edited ? edited[field].before : (record[field] ?? null);
      if (MERGED.has(field)) {
        const merged = { ...record[field], ...value };
        for (const key of Object.keys(merged)) if (merged[key] === null || merged[key] === '') delete merged[key];
        record[field] = merged;
      } else record[field] = value;
      edited[field] = edit(a, before, record[field]);
    }
  }
  if (Object.keys(edited).length) record.edited = edited;
  return record;
}

// Employee changes: a monthly cost "effective from" a month, or the region.
export function adjustEmployee(employee, list = []) {
  const source = employee.costs.map((c) => ({ ...c }));
  const edited = {};
  for (const a of list) {
    const { monthly, from, region } = a.changes;
    if (monthly !== undefined) {
      employee.costs = [...employee.costs.filter((c) => c.from !== from), { from, monthly }].sort((x, y) => x.from.localeCompare(y.from));
      edited.monthly = { ...edit(a, monthlyCost(source, from), monthly), from };
    }
    if (region !== undefined) {
      edited.region = edit(a, edited.region?.before ?? employee.region, region);
      employee.region = region;
    }
  }
  if (Object.keys(edited).length) employee.edited = edited;
  return employee;
}

export function byRecord(adjustments) {
  const map = new Map();
  for (const a of adjustments) {
    const key = `${a.recordType}|${a.recordId}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(a);
  }
  return (type, recordId) => map.get(`${type}|${recordId}`) ?? [];
}
