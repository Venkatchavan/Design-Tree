// 24 Dec 2026: one financial year of source data for the engine, read live from DT-MIS and the
// finance records, with adjustments applied.
import { istDayKey } from '../config/attendance.js';
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { Team } from '../models/Team.js';
import { TravelBooking } from '../models/TravelBooking.js';
import { User } from '../models/User.js';
import { WorkEntry } from '../models/WorkEntry.js';
import { FinAdjustment } from '../models/finance/FinAdjustment.js';
import { FinEmployeeCost } from '../models/finance/FinEmployeeCost.js';
import { FinExpense } from '../models/finance/FinExpense.js';
import { FinInvoiceLine } from '../models/finance/FinInvoiceLine.js';
import { FinOrder } from '../models/finance/FinOrder.js';
import { FinSnapshot } from '../models/finance/FinSnapshot.js';
import { FinTravelEdit } from '../models/finance/FinTravelEdit.js';
import { employeeOwnership } from '../utils/directorTeams.js';
import { INTERNAL_PROJECT, NOT_MAPPED, buildLines, fyMonths, normName } from '../utils/financeCalc.js';
import { departmentKey, id, loadMasters, regionKey } from './financeDash.js';
import {
  adjust, adjustEmployee, allocationId, byRecord, bookingShape, expenseShape, invoiceShape, orderShape, uploadedTripShape,
} from './financeDashShapes.js';

const EMPLOYEE_FIELDS = 'empId firstName middleName lastName shortName email designation department branch reportingManager headOfDepartments status dateOfJoining leavingDate';
const PROJECT_FIELDS = 'name code jobNumber clientName branch state projectType location.city location.state';
const TOP = /\b(founding|working|executive|managing)\s+director\b/i;
const HEAD = /\b(head|principal|hod)\b|\b(associate|technical)\b.*\bdirector\b/i;
const month = (date) => (date ? istDayKey(date).slice(0, 7) : null);
const fullName = (e) => [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ').trim() || e.empId;

export const projectShape = (p, regions) => {
  const state = p.location?.state || p.state || '';
  const city = p.location?.city || '';
  return {
    id: id(p), jobNo: p.jobNumber || p.code || '', code: p.code ?? '', name: p.name, client: p.clientName ?? '', city, state,
    projectType: p.projectType ?? '', region: regionKey(regions, { state, city, branch: p.branch }),
  };
};

function typeOf(employee, department, departments) {
  if (TOP.test(employee.designation ?? '')) return 'Management';
  return departments.find((d) => d.key === department)?.type ?? 'Billable';
}

// HOD and lead from the reporting chain; a team's lead stands in when no manager is recorded.
function hierarchy(employees, users, teams) {
  const { resolve } = employeeOwnership({ id: '' }, employees, users);
  const byId = new Map(employees.map((e) => [id(e), e]));
  const teamLead = new Map();
  for (const t of teams) {
    for (const m of t.members ?? []) if (t.lead && id(t.lead) !== id(m.employee) && !teamLead.has(id(m.employee))) teamLead.set(id(m.employee), id(t.lead));
  }
  const manager = (e) => {
    const hit = byId.get(resolve(e.reportingManager));
    return hit && hit !== e ? hit : null;
  };
  const isHead = (e) => !TOP.test(e.designation ?? '') && (!!e.headOfDepartments?.length || HEAD.test(e.designation ?? ''));
  return (e) => {
    const chain = [];
    const seen = new Set([id(e)]);
    for (let cur = manager(e); cur && !seen.has(id(cur)); cur = manager(cur)) {
      chain.push(cur);
      seen.add(id(cur));
    }
    const fallback = byId.get(teamLead.get(id(e)));
    const lead = chain[0] ?? fallback;
    const hod = [e, ...chain].find(isHead) ?? [...chain].reverse().find((x) => !TOP.test(x.designation ?? ''));
    return { lead: lead ? fullName(lead) : NOT_MAPPED, hod: hod ? fullName(hod) : NOT_MAPPED };
  };
}

export function employeeShape(e, { departments, regions, costs = [], chain }) {
  const department = departmentKey(e.department, departments);
  const names = [e.shortName, [e.firstName, e.lastName].filter(Boolean).join(' ')].filter(Boolean);
  const exited = e.status === 'Exited';
  return {
    id: id(e), empId: e.empId, name: fullName(e), aliases: names, department, designation: e.designation ?? '',
    ...(chain ? chain(e) : { hod: NOT_MAPPED, lead: NOT_MAPPED }), region: regionKey(regions, { branch: e.branch }),
    type: typeOf(e, department, departments), employedFrom: month(e.dateOfJoining),
    employedTo: month(e.leavingDate) ?? (exited ? '0000-00' : null),
    costs: costs.map((c) => ({ from: c.from, monthly: c.monthly })).sort((a, b) => a.from.localeCompare(b.from)),
  };
}

// Hours per employee, project, stage and IST month; "other project" hours sit on their own project.
export async function loadHours(match) {
  const rows = await WorkEntry.aggregate([
    { $match: match },
    {
      $project: {
        employee: 1,
        month: { $dateToString: { format: '%Y-%m', date: '$date', timezone: 'Asia/Kolkata' } },
        rows: {
          $concatArrays: [
            [{ project: '$project', stage: '$stage', hours: '$hours' }],
            { $map: { input: { $ifNull: ['$otherHours', []] }, as: 'o', in: { project: '$$o.project', stage: '', hours: '$$o.hours' } } },
          ],
        },
      },
    },
    { $unwind: '$rows' },
    { $match: { 'rows.hours': { $gt: 0 }, 'rows.project': { $ne: null } } },
    { $group: { _id: { e: '$employee', p: '$rows.project', s: '$rows.stage', m: '$month' }, hours: { $sum: '$rows.hours' } } },
    { $sort: { _id: 1 } },
  ]).allowDiskUse(true);
  return rows.map(({ _id: k, hours }) => ({
    id: allocationId(k.e, k.p, k.s, k.m), employee: id(k.e), project: id(k.p), stage: k.s ?? '', month: k.m,
    hours: Math.round(hours * 1e4) / 1e4,
  }));
}

const istStart = (m) => new Date(`${m}-01T00:00:00+05:30`);
const nextMonth = (m) => {
  const [y, n] = m.split('-').map(Number);
  return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`;
};
export const monthRange = (first, last = first) => ({ $gte: istStart(first), $lt: istStart(nextMonth(last)) });

export async function loadData(fy) {
  const months = fyMonths(fy);
  const [first, last] = [months[0], months[11]];
  const period = monthRange(first, last);
  const { masters, params, roles, syncedAt } = await loadMasters();
  const adjustments = await FinAdjustment.find({ active: true }).sort({ at: 1, _id: 1 }).lean();
  const of = byRecord(adjustments);
  const adjustedIds = (type, field) => adjustments.filter((a) => a.recordType === type && field in a.changes).map((a) => a.recordId);
  const [projects, employees, users, teams, hours, costs, invoices, orders, bookings, uploads, expenses, snapshots] = await Promise.all([
    Project.find({}).select(PROJECT_FIELDS).lean(),
    Employee.find({}).select(EMPLOYEE_FIELDS).lean(),
    User.find({}).select('name email employee').lean(),
    Team.find({ active: { $ne: false } }).select('name lead members.employee').lean(),
    loadHours({ date: period }),
    FinEmployeeCost.find({}).select('employee from monthly').lean(),
    FinInvoiceLine.find({ $or: [{ date: { $gte: `${first}-01`, $lte: `${last}-31` } }, { _id: { $in: adjustedIds('invoice', 'date') } }] }).sort({ date: 1, invoiceNo: 1 }).lean(),
    FinOrder.find({}).lean(),
    TravelBooking.find({ status: { $ne: 'Rejected' }, $or: [{ departureDate: period }, { departureDate: null, createdAt: period }] })
      .select('employee project fromCity toCity departureDate createdAt mode reason hotel transportFare hotelAmount extraCharges status costs cancellation').lean(),
    FinTravelEdit.find({ date: { $gte: `${first}-01`, $lte: `${last}-31` } }).lean(),
    FinExpense.find({ $or: [{ month: { $gte: first, $lte: last } }, { _id: { $in: adjustedIds('expense', 'month') } }] }).sort({ month: 1, category: 1 }).lean(),
    FinSnapshot.find({ month: { $gte: first, $lte: last } }).sort({ month: 1, at: 1 }).lean(),
  ]);

  const costsOf = new Map();
  for (const c of costs) {
    if (!costsOf.has(id(c.employee))) costsOf.set(id(c.employee), []);
    costsOf.get(id(c.employee)).push(c);
  }
  const chain = hierarchy(employees, users, teams);
  const people = employees.map((e) => adjustEmployee(
    employeeShape(e, { ...masters, costs: costsOf.get(id(e)) ?? [], chain }), of('employee', id(e)),
  ));
  const departmentOf = new Map(people.map((e) => [e.id, e.department]));
  const serviceOf = (employee) => masters.departments.find((d) => d.key === departmentOf.get(employee))?.service ?? '';

  const allocations = hours.map((a) => adjust(a, of('allocation', a.id)));
  const travel = [...bookings.map(bookingShape), ...uploads.map(uploadedTripShape)]
    .map((t) => adjust({ ...t, service: t.service || serviceOf(t.employee) }, of('travel', t.id)))
    .filter((t) => months.includes(t.month)).sort((a, b) => a.date.localeCompare(b.date));

  const inYear = (day) => months.includes(String(day).slice(0, 7));
  return {
    fy, syncedAt: { salesforce: null, dtmis: new Date().toISOString() }, lastSync: syncedAt, asOf: istDayKey().slice(0, 7),
    masters: { ...masters, roles }, params,
    projects: [{ ...INTERNAL_PROJECT, client: '', city: '', state: '', projectType: '', region: NOT_MAPPED }, ...projects.map((p) => projectShape(p, masters.regions))],
    employees: people,
    teamAliases: teams.filter((t) => t.lead).map((t) => ({ name: normName(t.name), employee: id(t.lead) })),
    allocations,
    invoices: invoices.map((d) => adjust(invoiceShape(d), of('invoice', id(d)))).filter((i) => inYear(i.date)),
    orders: orders.map((d) => adjust(orderShape(d), of('order', id(d)))),
    travel,
    expenses: expenses.map((d) => adjust(expenseShape(d), of('expense', id(d)))).filter((x) => inYear(x.month)),
    snapshots: snapshots.map((s) => ({ id: id(s), month: s.month, at: s.at, by: s.byName ?? '', figures: s.figures })),
    lines: null,
  };
}

// A department login: its own finished lines and source rows only. Lines are computed on the full
// data here, so shared costs are right without sending anyone else's salaries or billing.
export function scopeToDepartment(data, department) {
  const all = buildLines(data);
  const lines = {
    costLines: all.costLines.filter((l) => l.department === department),
    feeLines: all.feeLines.filter((l) => l.department === department),
  };
  const employees = data.employees.filter((e) => e.department === department);
  const own = new Set(employees.map((e) => e.id));
  const allocations = data.allocations.filter((a) => own.has(a.employee));
  const travel = data.travel.filter((t) => own.has(t.employee));
  const expenses = data.expenses.filter((x) => x.allocation === 'department' && x.department === department);
  const used = new Set([INTERNAL_PROJECT.id, ...[...lines.costLines, ...lines.feeLines, ...allocations, ...travel, ...expenses].map((x) => x.project)]);
  return {
    ...data, employees, allocations, travel, expenses, lines,
    invoices: [], orders: [], teamAliases: [],
    projects: data.projects.filter((p) => used.has(p.id)),
    masters: { ...data.masters, roles: [] },
    snapshots: data.snapshots.map((s) => ({ ...s, figures: { departments: (s.figures.departments ?? []).filter((d) => d.name === department) } })),
  };
}
