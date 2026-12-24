// 24 Dec 2026: single records as they stand now, and recording an adjustment to one.
import mongoose from 'mongoose';
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { TravelBooking } from '../models/TravelBooking.js';
import { FinAdjustment } from '../models/finance/FinAdjustment.js';
import { FinEmployeeCost } from '../models/finance/FinEmployeeCost.js';
import { FinExpense } from '../models/finance/FinExpense.js';
import { FinInvoiceLine } from '../models/finance/FinInvoiceLine.js';
import { FinOrder } from '../models/finance/FinOrder.js';
import { FinTravelEdit } from '../models/finance/FinTravelEdit.js';
import { INTERNAL_PROJECT, monthlyCost, normName } from '../utils/financeCalc.js';
import { actor, audit, departmentKey, fail, id, isId, loadMasters } from './financeDash.js';
import { employeeShape, loadHours, monthRange } from './financeDashData.js';
import { adjust, adjustEmployee, bookingShape, expenseShape, invoiceShape, orderShape, uploadedTripShape } from './financeDashShapes.js';

const missing = () => fail('That record was not found. Reload the page.', 404);
const found = (doc) => {
  if (!doc) throw missing();
  return doc;
};
const employeeFor = async (employeeId, masters) => {
  const e = found(await Employee.findById(employeeId).lean());
  const costs = await FinEmployeeCost.find({ employee: e._id }).lean();
  return employeeShape(e, { ...masters, costs });
};

const loaders = {
  invoice: async (rid) => {
    const record = invoiceShape(found(await FinInvoiceLine.findById(rid).lean()));
    return { record, label: `${record.invoiceNo} ${record.service}` };
  },
  order: async (rid) => {
    const record = orderShape(found(await FinOrder.findById(rid).lean()));
    return { record, label: `${record.orderNo || record.workOrderNo} ${record.service}` };
  },
  expense: async (rid) => {
    const record = expenseShape(found(await FinExpense.findById(rid).lean()));
    return { record, label: `${record.category} ${record.month} ${record.description}`.trim() };
  },
  employee: async (rid, masters) => {
    const record = await employeeFor(rid, masters);
    return { record, label: record.name, department: record.department };
  },
  travel: async (rid, masters) => {
    const booking = await TravelBooking.findById(rid).lean();
    const record = booking ? bookingShape(booking) : uploadedTripShape(found(await FinTravelEdit.findById(rid).lean()));
    const who = await employeeFor(record.employee, masters);
    return { record, label: `${who.name} travel ${record.date}`, department: who.department };
  },
  allocation: async (rid, masters) => {
    const [employee, project, ...rest] = rid.split('|');
    const month = rest.pop();
    if (!isId(employee) || !isId(project) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '')) throw missing();
    const rows = await loadHours({
      employee: new mongoose.Types.ObjectId(employee),
      date: monthRange(month),
    });
    const record = found(rows.find((r) => r.id === rid));
    const who = await employeeFor(employee, masters);
    return { record, label: `${who.name} hours ${month}`, department: who.department };
  },
};

export async function loadRecord(recordType, rid) {
  if (recordType !== 'allocation' && !isId(rid)) throw missing();
  const { masters } = await loadMasters();
  const loaded = await loaders[recordType](rid, masters);
  const active = await FinAdjustment.find({ recordType, recordId: rid, active: true }).sort({ at: 1, _id: 1 }).lean();
  const record = recordType === 'employee' ? adjustEmployee(loaded.record, active) : adjust(loaded.record, active);
  const department = recordType === 'expense' ? (record.allocation === 'department' ? record.department : undefined) : loaded.department;
  return { ...loaded, record, department, masters, adjusted: active.length > 0 };
}

export const categoryOf = (masters, kind, name) => {
  const list = kind === 'overhead' ? masters.overheadCategories : masters.opexCategories;
  const hit = list.find((c) => normName(c) === normName(name));
  if (!hit) throw fail(`"${name}" is not in the category list. Add the category first (+ Category).`);
  return hit;
};

// Checks an expense after the change and returns the tidy allocation fields.
export async function expenseFields(masters, x) {
  const out = {
    category: categoryOf(masters, x.kind, x.category), allocation: x.allocation || 'common',
    department: null, project: null, region: x.region || null,
  };
  if (out.allocation === 'department') {
    const key = departmentKey(x.department, masters.departments);
    out.department = masters.departments.find((d) => d.key === key)?.key;
    if (!out.department) throw fail('Select the department for this entry.');
  }
  if (out.allocation === 'project') {
    if (!isId(x.project) || !(await Project.exists({ _id: x.project }))) throw fail('Select the project for this entry.');
    out.project = String(x.project);
  }
  if (out.region && !masters.regions.some((r) => r.key === out.region)) throw fail('Select a region from the list.');
  return out;
}

// Validates the changes against the record, stores the adjustment and writes the audit entry.
export async function recordAdjustment(req, recordType, rid, changes, reason) {
  const current = await loadRecord(recordType, rid);
  const { record, masters } = current;
  const next = { ...changes };
  if (!Object.keys(next).length) throw fail('Nothing to change.');
  if (recordType === 'employee') {
    if ((next.monthly === undefined) !== (next.from === undefined)) throw fail('Give the monthly cost together with the month it is effective from.');
    if (next.region && !masters.regions.some((r) => r.key === next.region)) throw fail('Select a region from the list.');
  }
  if (next.project && next.project !== INTERNAL_PROJECT.id && !(await Project.exists({ _id: isId(next.project) ? next.project : null }))) {
    throw fail('Select an existing project.');
  }
  if (recordType === 'expense') {
    const fields = await expenseFields(masters, { ...record, ...next });
    for (const key of ['category', 'allocation', 'department', 'project', 'region']) if (key in next) next[key] = fields[key];
    if ('allocation' in next) Object.assign(next, { department: fields.department, project: fields.project });
  }
  const before = {};
  for (const [field, value] of Object.entries(next)) {
    if (field === 'teams' || field === 'feeOverride') {
      before[field] = Object.fromEntries(Object.keys(value).map((k) => [k, record[field]?.[k] ?? null]));
    } else if (field === 'monthly') before[field] = monthlyCost(record.costs, next.from);
    else if (field !== 'from') before[field] = record[field] ?? null;
  }
  const unchanged = Object.entries(before).every(([field, was]) => {
    if (field !== 'teams' && field !== 'feeOverride') return JSON.stringify(was ?? '') === JSON.stringify(next[field] ?? '');
    return Object.entries(next[field]).every(([k, v]) => String(was[k] ?? '') === String(v ?? ''));
  });
  if (unchanged) throw fail('Nothing has changed.');
  const saved = await FinAdjustment.create({ recordType, recordId: rid, changes: next, before, reason, ...(await actor(req)) });
  await audit(req, 'Edited', {
    recordType, recordId: rid, record: current.label, department: current.department, before, after: next, reason,
  });
  return { id: id(saved), record: (await loadRecord(recordType, rid)).record };
}

export async function revert(req, target, { reason, recordType }) {
  const byId = isId(target) ? await FinAdjustment.findOne({ _id: target, active: true }).lean() : null;
  const list = byId ? [byId] : await FinAdjustment.find({ recordId: target, active: true, ...(recordType && { recordType }) }).sort({ at: 1 }).lean();
  if (!list.length) throw fail('There is no edit to revert on this record. Reload the page.', 404);
  const who = await actor(req);
  const current = await loadRecord(list[0].recordType, list[0].recordId).catch(() => null);
  await FinAdjustment.updateMany(
    { _id: { $in: list.map((a) => a._id) } },
    { $set: { active: false, reverted: { at: new Date(), byName: who.byName, reason } } },
  );
  for (const a of list) {
    await audit(req, 'Reverted', {
      recordType: a.recordType, recordId: a.recordId, record: current?.label, department: current?.department,
      before: a.changes, after: a.before, reason,
    });
  }
  return { reverted: list.length };
}
