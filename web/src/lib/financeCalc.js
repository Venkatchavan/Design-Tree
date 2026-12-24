// Finance & Management Dashboard calculation engine (24 Dec 2026, spec section 7).
// Kept byte-identical in api/src/utils/financeCalc.js and web/src/lib/financeCalc.js. No imports.
// Split and support percentages are percent numbers (17.5 means 17.5%).
// buildLines(data) -> { costLines, feeLines }; every figure is a sum of these lines.
// params = { split, support }. filters = { month, department, service, project, hod, lead, employee, stage, region }
// (each a value or an array; empty means all). Row = { name, A, direct, B, E, F, C, G, T, O, H, parts }.

export const FEE_KEYS = ['STR', 'PHE', 'FIRE', 'ELE', 'HVAC', 'IGBC', 'BIMSTR', 'BIMMEP'];
export const FEE_SERVICE = { STR: 'STR', PHE: 'PHE', FIRE: 'FIRE', ELE: 'ELE', HVAC: 'HVAC', IGBC: 'IGBC', BIMSTR: 'BIM STR', BIMMEP: 'BIM MEP' };
export const COLUMN_DEPARTMENT = { STR: 'Structural', PHE: 'Plumbing', FIRE: 'Fire', ELE: 'Electrical', HVAC: 'Mechanical', IGBC: 'GBS', BIMSTR: 'BIM', BIMMEP: 'BIM' };
export const INTERNAL_PROJECT = { id: 'DT-INT', jobNo: 'DT-INT', name: 'Internal / Non-billable' };
export const NOT_MAPPED = 'Not mapped';
export const UNALLOCATED = 'Unallocated (no team cost)';
const TYPED_AMOUNT = 'Amount typed in a team column';

const splitRow = (STR, MEP, PHE, FIRE, ELE, HVAC, BIMSTR, BIMMEP, IGBC) => ({ STR, MEP, PHE, FIRE, ELE, HVAC, BIMSTR, BIMMEP, IGBC });
export const DEFAULT_SPLIT = {
  res: splitRow(100, 100, 30, 20, 35, 15, 100, 100, 100),
  resSmep: splitRow(50, 50, 15, 10, 17.5, 7.5, 50, 50, 100),
  com: splitRow(100, 100, 25, 15, 35, 25, 100, 100, 100),
  comSmep: splitRow(50, 50, 12.5, 7.5, 17.5, 12.5, 50, 50, 100),
};

// use 'annual' = annual / total employee cost (exact quotient, not the printed 3 decimals);
// use 'fixed' = the % typed in row 3 of the master.
// The master's check value (2,40,00,000 -> B 2,91,89,618, E' 3,00,84,652) only comes out when the two
// typed percentages carry more decimals than the 11.536 / 2.852 the specification prints: with exactly
// those, B is 131 short. 11.5363 and 2.852246 print as 11.536 / 2.852 and reproduce the check value.
// Confirm the real cells I3 and L3 with the client; Admin can change them in Settings.
export const DEFAULT_SUPPORT = {
  totalEmployeeCost: 536292418,
  rows: [
    { key: 'admin', name: 'Admin', annual: 2300000, fixedPct: null, use: 'annual' },
    { key: 'qaqc', name: 'QAQC', annual: 2500000, fixedPct: 11.5363, use: 'fixed' },
    { key: 'marketing', name: 'Marketing', annual: 1500000, fixedPct: null, use: 'annual' },
    { key: 'designMgmt', name: 'Design Management', annual: 20000000, fixedPct: null, use: 'annual' },
    { key: 'qs', name: 'QS', annual: 1500000, fixedPct: 2.852246, use: 'fixed' },
    { key: 'bd', name: 'Business Development', annual: 15000000, fixedPct: null, use: 'annual' },
    { key: 'director', name: 'Director (management)', annual: 20000000, fixedPct: null, use: 'annual' },
  ],
};

// Excel ROUND(x, 0): halves away from zero, judged on 15 significant digits as Excel does.
export function excelRound(x) {
  const n = Number(x) || 0;
  const r = Math.round(Number(Math.abs(n).toPrecision(15)));
  return n < 0 && r ? -r : r;
}
const clean = (x) => Math.round(x * 1e6) / 1e6 || 0;
export const normName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
export function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  const s = String(v ?? '').replace(/[,\s₹]/g, '');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

export function fyMonths(fy) {
  const start = Number(String(fy).slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => `${i < 9 ? start : start + 1}-${String(i < 9 ? i + 4 : i - 8).padStart(2, '0')}`);
}
export function fyOf(value) {
  const [y, m] = String(value ?? '').split('-').map(Number);
  if (!y || !m) return '';
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
// Monthly cost in force: the latest "effective from" not after the month.
export function monthlyCost(costs, month) {
  let best = null;
  for (const c of costs ?? []) if (c.from <= month && (!best || c.from >= best.from)) best = c;
  return best ? Number(best.monthly) || 0 : 0;
}

// Section 7.2: nested IF per fee column, first match wins. [service, type, factor]; a factor is a
// literal percent or "row.column" of the split table. Unreachable branches are kept as in the master.
const R = 'residential';
const C = 'commercial';
const mepRules = (key) => [
  ['smep', R, `resSmep.${key}`], ['mep', R, `res.${key}`], [key.toLowerCase(), R, 100],
  ['smep', C, `comSmep.${key}`], ['mep', C, `com.${key}`], [key.toLowerCase(), C, 100],
];
const RULES = {
  STR: [['smep', R, 'resSmep.STR'], ['str', R, 'res.STR'], ['mep', R, 0], ['smep', C, 'resSmep.STR'], ['str', C, 'com.STR'],
    ['mep', C, 0], ['phe', R, 0], ['mep', C, 'comSmep.PHE'], ['phe', C, 0]],
  PHE: mepRules('PHE'),
  FIRE: mepRules('FIRE'),
  ELE: mepRules('ELE'),
  HVAC: mepRules('HVAC'),
  IGBC: [['smep', R, 0], ['igbc', R, 'res.IGBC'], ['smep', C, 0], ['igbc', C, 'com.IGBC']],
  BIMSTR: [['smep', R, 0], ['bim str', R, 'res.BIMSTR'], ['smep', C, 0], ['bim str', C, 100]],
  BIMMEP: [['smep', R, 0], ['bim mep', R, 'res.BIMMEP'], ['smep', C, 0], ['bim mep', C, 100]],
};

export function splitInvoice(line, split = DEFAULT_SPLIT) {
  const service = normName(line.service);
  const type = normName(line.projectType);
  const sales = toNumber(line.salesAmount) || 0;
  const fees = {};
  let total = 0;
  let matched = false;
  let manual = false;
  for (const key of FEE_KEYS) {
    const rule = RULES[key].find((r) => r[0] === service && r[1] === type);
    if (rule) matched = true;
    let pct = rule ? rule[2] : 0;
    if (typeof pct === 'string') {
      const [row, column] = pct.split('.');
      pct = Number((split[row] ?? DEFAULT_SPLIT[row])[column] ?? DEFAULT_SPLIT[row][column]);
    }
    const override = toNumber(line.feeOverride?.[key]);
    if (Number.isFinite(override)) manual = true;
    fees[key] = Number.isFinite(override) ? override : clean((sales * pct) / 100);
    total += fees[key];
    // SUM(N:AB) in the master also picks up numbers typed in the team columns.
    const typed = toNumber(line.teams?.[key]);
    if (Number.isFinite(typed)) total += typed;
  }
  const label = `${String(line.service ?? '').trim()} · ${String(line.projectType ?? '').trim()}`;
  return { fees, total: clean(total), reco: clean(sales - total), rule: matched ? label : manual ? 'Manual fee' : '' };
}

export function supportCost(E, support = DEFAULT_SUPPORT) {
  const parts = {};
  let others = 0;
  let director = 0;
  for (const row of support.rows) {
    const share = row.use === 'fixed' ? [Number(row.fixedPct), 100] : [Number(row.annual), Number(support.totalEmployeeCost)];
    const value = share[1] ? excelRound((E * share[0]) / share[1]) : 0;
    parts[row.key] = value;
    if (row.key === 'director') director = value;
    else others += value;
  }
  const b = E + others;
  return { parts, b, ePrime: b + director, director };
}

function people(data) {
  const byId = new Map();
  const names = new Map();
  const add = (name, id) => {
    const key = normName(name);
    if (!key) return;
    if (!names.has(key)) names.set(key, new Set());
    names.get(key).add(id);
  };
  for (const e of data.employees ?? []) {
    byId.set(e.id, e);
    for (const n of [e.name, e.empId, ...(e.aliases ?? [])]) add(n, e.id);
  }
  const teams = new Map((data.teamAliases ?? []).map((t) => [normName(t.name), t.employee]));
  return {
    byId,
    // An ambiguous name matches nobody.
    find(name) {
      const hit = names.get(normName(name));
      if (hit) return hit.size === 1 ? byId.get([...hit][0]) : null;
      return byId.get(teams.get(normName(name))) ?? null;
    },
  };
}

function base(data, person, employee) {
  const e = person.byId.get(employee);
  const department = e?.department || NOT_MAPPED;
  const service = data.masters?.departments?.find((d) => d.key === department)?.service || department;
  return {
    employee: e ? e.id : (employee ?? null), name: e?.name || 'Unknown employee', department,
    hod: e?.hod || NOT_MAPPED, lead: e?.lead || NOT_MAPPED, region: e?.region || NOT_MAPPED, service,
  };
}
const costLine = (fields) => ({ stage: '', hours: 0, direct: 0, opex: 0, travel: 0, overhead: 0, ...fields });
export const travelAmount = (t) => Number(t.actual ?? t.booking) || 0;

function manpowerLines(data, person, months) {
  const hours = new Map();
  for (const a of data.allocations ?? []) {
    if (!months.includes(a.month) || !(Number(a.hours) > 0)) continue;
    const key = `${a.employee}|${a.month}`;
    if (!hours.has(key)) hours.set(key, new Map());
    const slot = `${a.project}|${a.stage ?? ''}`;
    const list = hours.get(key);
    const row = list.get(slot) ?? { project: a.project, stage: a.stage ?? '', hours: 0 };
    row.hours += Number(a.hours);
    list.set(slot, row);
  }
  const asOf = data.asOf || String(data.syncedAt?.dtmis || new Date().toISOString()).slice(0, 7);
  const lines = [];
  for (const e of data.employees ?? []) {
    // Supporting and management salaries are recovered by the support percentages, not as direct cost.
    if (e.type && e.type !== 'Billable') continue;
    for (const month of months) {
      const rows = [...(hours.get(`${e.id}|${month}`)?.values() ?? [])];
      const employed = (!e.employedFrom || month >= e.employedFrom) && (!e.employedTo || month <= e.employedTo);
      const monthly = monthlyCost(e.costs, month);
      const who = base(data, person, e.id);
      if (!rows.length) {
        if (monthly && employed && month <= asOf) lines.push(costLine({ ...who, project: INTERNAL_PROJECT.id, month, direct: monthly }));
        continue;
      }
      const total = rows.reduce((s, r) => s + r.hours, 0);
      let used = 0;
      rows.forEach((r, i) => {
        const direct = i === rows.length - 1 ? monthly - used : (monthly * r.hours) / total;
        used += direct;
        lines.push(costLine({ ...who, project: r.project, stage: r.stage, month, hours: r.hours, direct }));
      });
    }
  }
  return lines;
}

function addTravel(data, person, months, lines) {
  const slots = new Map();
  for (const l of lines) {
    const key = `${l.employee}|${l.month}|${l.project}`;
    if (!slots.has(key)) slots.set(key, []);
    slots.get(key).push(l);
  }
  for (const t of data.travel ?? []) {
    const amount = travelAmount(t);
    if (t.excluded || !amount || !months.includes(t.month)) continue;
    const project = t.project || INTERNAL_PROJECT.id;
    const targets = slots.get(`${t.employee}|${t.month}|${project}`);
    if (!targets) {
      const line = costLine({ ...base(data, person, t.employee), project, month: t.month, travel: amount });
      slots.set(`${t.employee}|${t.month}|${project}`, [line]);
      lines.push(line);
      continue;
    }
    const hours = targets.reduce((s, l) => s + l.hours, 0);
    let used = 0;
    targets.forEach((l, i) => {
      const share = i === targets.length - 1 ? amount - used : hours ? (amount * l.hours) / hours : 0;
      used += share;
      l.travel += share;
    });
  }
}

// Section 7.4 / 7.6: project entries to the project, department entries to the department, common
// entries over the month's billable lines, all in proportion to direct cost. An amount with nowhere
// to go gets its own line, so the month always totals the source entries.
function addExpenses(data, months, lines) {
  const byMonth = new Map(months.map((m) => [m, []]));
  for (const l of lines) if (l.direct > 0) byMonth.get(l.month)?.push(l);
  for (const x of data.expenses ?? []) {
    const amount = Number(x.amount) || 0;
    if (x.excluded || !amount || !byMonth.has(x.month)) continue;
    const field = x.kind === 'overhead' ? 'overhead' : 'opex';
    let pool = byMonth.get(x.month);
    if (x.allocation === 'project') pool = pool.filter((l) => l.project === x.project);
    if (x.allocation === 'department') pool = pool.filter((l) => l.department === x.department);
    const billable = pool.filter((l) => l.project !== INTERNAL_PROJECT.id);
    const targets = billable.length ? billable : pool;
    if (!targets.length) {
      lines.push(costLine({
        employee: null, name: UNALLOCATED, department: (x.allocation === 'department' && x.department) || NOT_MAPPED,
        hod: NOT_MAPPED, lead: NOT_MAPPED, region: x.region || NOT_MAPPED, service: '', month: x.month,
        project: (x.allocation === 'project' && x.project) || INTERNAL_PROJECT.id, unallocated: true, [field]: amount,
      }));
      continue;
    }
    const total = targets.reduce((s, l) => s + l.direct, 0);
    let used = 0;
    targets.forEach((l, i) => {
      const share = i === targets.length - 1 ? amount - used : (amount * l.direct) / total;
      used += share;
      l[field] += share;
    });
  }
}

function feeLinesOf(data, person, months) {
  const split = data.params?.split ?? DEFAULT_SPLIT;
  const projects = new Map((data.projects ?? []).map((p) => [p.id, p]));
  const columnDepartment = { ...COLUMN_DEPARTMENT };
  for (const d of data.masters?.departments ?? []) for (const key of d.columns ?? []) columnDepartment[key] = d.key;
  const out = [];
  for (const inv of data.invoices ?? []) {
    const month = String(inv.date ?? '').slice(0, 7);
    if (inv.excluded || !months.includes(month)) continue;
    const { fees } = splitInvoice(inv, split);
    const common = {
      invoice: inv.id, invoiceNo: inv.invoiceNo ?? '', date: inv.date, project: inv.project ?? null, stage: inv.stage ?? '', month,
      region: projects.get(inv.project)?.region || NOT_MAPPED, invoiceService: inv.service ?? '',
    };
    const push = (column, team, employee, amount, label) => out.push({
      ...common, column, service: FEE_SERVICE[column], team, amount, inDtmis: !!employee,
      employee: employee?.id ?? null, name: employee?.name || label,
      department: employee?.department || columnDepartment[column],
      hod: employee?.hod || NOT_MAPPED, lead: employee?.lead || NOT_MAPPED,
    });
    for (const column of FEE_KEYS) {
      const raw = inv.teams?.[column];
      const typed = toNumber(raw);
      const team = Number.isFinite(typed) ? '' : String(raw ?? '').trim();
      if (fees[column]) push(column, team || NOT_MAPPED, team ? person.find(team) : null, fees[column], team || NOT_MAPPED);
      if (typed) push(column, NOT_MAPPED, null, typed, TYPED_AMOUNT);
    }
  }
  return out;
}

export function buildLines(data) {
  if (data.lines) return data.lines;
  const person = people(data);
  const months = fyMonths(data.fy);
  const costLines = manpowerLines(data, person, months);
  addTravel(data, person, months, costLines);
  addExpenses(data, months, costLines);
  return { costLines, feeLines: feeLinesOf(data, person, months) };
}

export function applyFilters(lines, filters = {}) {
  const wanted = [];
  for (const key of ['month', 'department', 'service', 'project', 'hod', 'lead', 'employee', 'stage', 'region']) {
    const values = [filters[key] ?? []].flat().filter((v) => v !== '' && v != null);
    if (values.length) wanted.push([key, new Set(values)]);
  }
  // "BIM" also covers the BIM STR and BIM MEP fee columns.
  const keep = (l) => wanted.every(([key, set]) => set.has(l[key]) || (key === 'service' && set.has('BIM') && String(l[key]).startsWith('BIM')));
  return { costLines: lines.costLines.filter(keep), feeLines: lines.feeLines.filter(keep) };
}

const SUMS = ['A', 'direct', 'B', 'E', 'F', 'C', 'G', 'T', 'O', 'H'];
const teamKey = (l) => l.employee || `name:${normName(l.name)}`;

// One bucket per department / team HOD / team member (the rows of the master sheet).
function buckets(lines) {
  const map = new Map();
  const bucket = (l) => {
    const key = `${l.department}|${l.hod}|${teamKey(l)}`;
    if (!map.has(key)) {
      map.set(key, {
        key: teamKey(l), employee: l.employee ?? null, name: l.name, department: l.department, hod: l.hod,
        notInDtmis: false, A: 0, direct: 0, C: 0, T: 0, O: 0, cost: [], fee: [],
      });
    }
    return map.get(key);
  };
  for (const l of lines.costLines) {
    const b = bucket(l);
    b.direct += l.direct; b.C += l.opex; b.T += l.travel; b.O += l.overhead;
    b.cost.push(l);
  }
  for (const l of lines.feeLines) {
    const b = bucket(l);
    b.A += l.amount;
    if (!l.inDtmis && l.team !== NOT_MAPPED) b.notInDtmis = true;
    b.fee.push(l);
  }
  return [...map.values()];
}

function net(row) {
  row.F = row.A - row.E;
  row.G = row.F - row.C;
  row.H = row.G - row.T - row.O;
  return row;
}
function finishRow(b, support) {
  const s = supportCost(b.direct, support);
  return net({
    key: b.key, employee: b.employee, name: b.name, notInDtmis: b.notInDtmis,
    A: b.A, direct: b.direct, B: s.b, E: s.ePrime, C: b.C, T: b.T, O: b.O, parts: s.parts,
  });
}
function totalOf(name, rows) {
  const total = { name, parts: {} };
  for (const k of SUMS) total[k] = 0;
  for (const r of rows) {
    for (const k of SUMS) total[k] += r[k];
    for (const [k, v] of Object.entries(r.parts)) total.parts[k] = (total.parts[k] ?? 0) + v;
  }
  return total;
}
const byName = (a, b) => (a.name === NOT_MAPPED) - (b.name === NOT_MAPPED) || String(a.name).localeCompare(String(b.name));

export function consolidated(lines, params = {}) {
  const tree = new Map();
  for (const b of buckets(lines)) {
    if (!tree.has(b.department)) tree.set(b.department, new Map());
    const hods = tree.get(b.department);
    if (!hods.has(b.hod)) hods.set(b.hod, []);
    hods.get(b.hod).push(finishRow(b, params.support ?? DEFAULT_SUPPORT));
  }
  const departments = [...tree].map(([name, hods]) => {
    const list = [...hods].map(([hod, teams]) => ({ name: hod, teams: teams.sort(byName), total: totalOf(hod, teams) })).sort(byName);
    return { name, hods: list, total: totalOf(name, list.map((h) => h.total)) };
  }).sort(byName);
  return { departments, total: totalOf('Grand Total', departments.map((d) => d.total)) };
}

export function summary(lines, params = {}) {
  const t = consolidated(lines, params).total;
  return { ...t, supporting: t.B - t.direct, management: t.E - t.B, margin: t.A ? (t.H / t.A) * 100 : 0 };
}

// Rows by any line field. A team row's rounded support cost is shared over its lines by direct cost,
// so every grouping adds up to the consolidated grand total.
export function groupBy(lines, params = {}, key = 'project') {
  const groups = new Map();
  const group = (l) => {
    const k = key === 'employee' ? teamKey(l) : (l[key] ?? NOT_MAPPED);
    if (!groups.has(k)) groups.set(k, { key: k, name: key === 'employee' ? l.name : k, A: 0, direct: 0, B: 0, E: 0, C: 0, T: 0, O: 0, hours: 0 });
    return groups.get(k);
  };
  for (const b of buckets(lines)) {
    const s = supportCost(b.direct, params.support ?? DEFAULT_SUPPORT);
    for (const l of b.cost) {
      const g = group(l);
      const share = b.direct ? l.direct / b.direct : 0;
      g.direct += l.direct;
      g.B += l.direct + (s.b - b.direct) * share;
      g.E += l.direct + (s.ePrime - b.direct) * share;
      g.C += l.opex; g.T += l.travel; g.O += l.overhead; g.hours += l.hours;
    }
    for (const l of b.fee) group(l).A += l.amount;
  }
  return [...groups.values()].map(net).sort(byName);
}

const sum = (list, pick) => list.reduce((s, x) => s + pick(x), 0);

export function reconcile(data, lines) {
  const months = fyMonths(data.fy);
  const full = !data.lines;
  const invoices = (data.invoices ?? []).filter((i) => !i.excluded && months.includes(String(i.date ?? '').slice(0, 7)));
  const splits = invoices.map((i) => ({ i, s: splitInvoice(i, data.params?.split ?? DEFAULT_SPLIT) }));
  const expenses = (kind) => sum((data.expenses ?? []).filter((x) => !x.excluded && x.kind === kind && months.includes(x.month)), (x) => Number(x.amount) || 0);
  const check = (key, label, source, allocated) => ({
    key, label, source: full ? source : null, allocated, difference: full ? clean(allocated - source) : null,
    status: !full ? 'Not checked' : Math.abs(allocated - source) < 0.5 ? 'Reconciled' : 'Difference',
  });
  let salary = 0;
  if (full) {
    const costs = new Map((data.employees ?? []).map((e) => [e.id, e.costs]));
    const worked = new Set(lines.costLines.filter((l) => l.direct > 0).map((l) => `${l.employee}|${l.month}`));
    for (const key of worked) {
      const [employee, month] = key.split('|');
      salary += monthlyCost(costs.get(employee), month);
    }
  }
  const checks = [
    check('feeBilled', 'Fee Billed (A) = Total billed of invoice lines', sum(splits, (x) => x.s.total), sum(lines.feeLines, (l) => l.amount)),
    check('manpower', 'Teamwise cost of manpower', salary, sum(lines.costLines, (l) => l.direct)),
    check('opex', 'Operating expenses', expenses('opex'), sum(lines.costLines, (l) => l.opex)),
    check('travel', 'Travel', sum((data.travel ?? []).filter((t) => !t.excluded && months.includes(t.month)), travelAmount), sum(lines.costLines, (l) => l.travel)),
    check('overheads', 'Other overheads', expenses('overhead'), sum(lines.costLines, (l) => l.overhead)),
  ];
  const why = ({ i, s }) => {
    if (!Number.isFinite(toNumber(i.salesAmount))) return 'Sales Amount is not a number';
    if (normName(i.service) === 'peer review') return 'Peer Review has no fee column';
    if (!s.rule) return 'No split rule matched this Service and Project Type';
    return s.reco > 0 ? 'Split percentages leave part of the amount unbilled' : 'Fees typed are more than the Sales Amount';
  };
  const reco = splits.filter((x) => Math.abs(x.s.reco) >= 0.5).map((x) => ({
    invoice: x.i.id, invoiceNo: x.i.invoiceNo, service: x.i.service, salesAmount: toNumber(x.i.salesAmount) || 0,
    total: x.s.total, reco: x.s.reco, why: why(x),
  }));
  return { checks, reco, ok: checks.every((c) => c.status !== 'Difference') };
}

export function exceptions(data, lines) {
  const out = [];
  const add = (code, message, ref = null, extra = {}) => out.push({ code, message, ref, ...extra });
  const months = fyMonths(data.fy);
  const projects = new Map((data.projects ?? []).map((p) => [p.id, p]));
  const employees = new Map((data.employees ?? []).map((e) => [e.id, e]));
  const jobNames = (id) => projects.get(id)?.jobNo || projects.get(id)?.name || id;
  const who = (id) => employees.get(id)?.name || id;
  const seen = new Set();
  for (const i of data.invoices ?? []) {
    if (i.excluded || !months.includes(String(i.date ?? '').slice(0, 7))) continue;
    const s = splitInvoice(i, data.params?.split ?? DEFAULT_SPLIT);
    const key = `${normName(i.invoiceNo)}|${normName(i.service)}|${i.kind ?? 'invoice'}`;
    if (seen.has(key)) add('duplicate-invoice', `${i.invoiceNo} ${i.service} appears more than once.`, i.id);
    seen.add(key);
    if (!Number.isFinite(toNumber(i.salesAmount))) add('sales-not-number', `${i.invoiceNo}: Sales Amount is not a number.`, i.id);
    if (!s.rule) add('no-split-rule', `${i.invoiceNo}: no split rule for "${i.service}" / "${i.projectType ?? ''}".`, i.id);
    if (Math.abs(s.reco) >= 0.5) add('reco', `${i.invoiceNo}: RECO is ${s.reco}.`, i.id, { amount: s.reco });
    if (!i.project) add('job-not-found', `${i.invoiceNo}: JOB "${i.jobNo ?? ''}" is not in the project list.`, i.id);
  }
  const unmatched = new Set();
  const unnamed = new Set();
  for (const l of lines.feeLines) {
    if (l.inDtmis) continue;
    if (l.team === NOT_MAPPED) unnamed.add(`${l.invoiceNo}|${l.column}`);
    else unmatched.add(`${l.team}|${l.department}`);
  }
  for (const v of unmatched) add('team-not-in-dtmis', `Team not in DT-MIS: ${v.split('|')[0]} (${v.split('|')[1]}).`, v.split('|')[0]);
  for (const v of unnamed) add('no-team-named', `${v.split('|')[0]}: no team named for the ${v.split('|')[1]} fee.`, v.split('|')[0]);
  for (const x of lines.costLines) {
    if (!x.unallocated) continue;
    const label = x.department !== NOT_MAPPED ? x.department : x.project !== INTERNAL_PROJECT.id ? jobNames(x.project) : 'common entries';
    add('expense-unallocated', `${x.month}: no team cost to carry the ${x.opex ? 'operating expense' : 'overhead'} of ${label}.`, x.project, { amount: x.opex || x.overhead });
  }
  // Without the full source rows (department view) the checks below are only for what was sent.
  for (const e of data.employees ?? []) {
    if ((e.type && e.type !== 'Billable') || e.employedTo < months[0]) continue;
    const missing = !(e.costs ?? []).length;
    if (missing) add('no-monthly-cost', `${e.name}: no monthly cost recorded, counted as 0.`, e.id);
  }
  const teamHours = new Set(lines.costLines.filter((l) => l.hours > 0).map((l) => l.project));
  const billed = new Map();
  for (const i of data.invoices ?? []) {
    if (i.excluded || !i.project) continue;
    const key = `${i.project}|${normName(i.service)}`;
    billed.set(key, (billed.get(key) ?? 0) + (toNumber(i.salesAmount) || 0));
  }
  const orderProjects = new Set();
  for (const o of data.orders ?? []) {
    if (o.excluded) continue;
    orderProjects.add(o.project);
    const amount = billed.get(`${o.project}|${normName(o.service)}`) ?? 0;
    if (!teamHours.has(o.project)) add('order-without-hours', `${o.orderNo || o.workOrderNo} ${o.service}: no team hours on ${jobNames(o.project)}.`, o.id);
    if (Number(o.fee) && amount > Number(o.fee) + 0.5) add('billed-over-order', `${o.orderNo || o.workOrderNo} ${o.service}: billed more than the order item value.`, o.id);
    for (const st of o.stages ?? []) {
      const invoiced = (data.invoices ?? []).some((i) => i.project === o.project && normName(i.stage) === normName(st.stage));
      if (st.dueMonth && st.dueMonth < (data.asOf ?? '') && !invoiced) add('stage-not-invoiced', `${jobNames(o.project)}: ${st.stage} was due ${st.dueMonth} and is not invoiced.`, o.id);
    }
  }
  if (orderProjects.size) {
    for (const id of teamHours) if (id !== INTERNAL_PROJECT.id && !orderProjects.has(id)) add('hours-without-order', `${jobNames(id)}: hours booked but no order.`, id);
  }
  for (const t of data.travel ?? []) {
    if (t.excluded || !months.includes(t.month)) continue;
    if (t.actual == null) add('travel-not-settled', `${who(t.employee)} ${t.date}: travel not settled.`, t.id);
    else if (Number(t.booking) && Math.abs(t.actual - t.booking) / t.booking > 0.25) add('travel-variance', `${who(t.employee)} ${t.date}: actual differs from booking by more than 25%.`, t.id);
    const key = `${t.employee}|${t.date}|${travelAmount(t)}`;
    if (seen.has(key)) add('duplicate-travel', `${who(t.employee)} ${t.date}: possible duplicate travel entry.`, t.id);
    seen.add(key);
  }
  for (const x of data.expenses ?? []) {
    if (x.excluded || !months.includes(x.month)) continue;
    const key = `x|${x.kind}|${x.month}|${normName(x.category)}|${normName(x.description)}|${x.amount}|${x.department ?? ''}|${x.project ?? ''}|${x.region ?? ''}`;
    if (seen.has(key)) add('duplicate-expense', `${x.month} ${x.category}: possible duplicate expense entry.`, x.id);
    seen.add(key);
  }
  return out;
}
