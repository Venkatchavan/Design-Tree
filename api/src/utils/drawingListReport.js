// Drawing List report (QTY vs R0), 15 Dec 2026 specification. Pure functions:
// the controller loads the Transmittal Log rows and the employee roster, this
// module maps them to the branch / section / engineer layout and totals.

export const BRANCH_ORDER = ['Bangalore', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata'];

// Raw branch names (as stored on Employee / Project) and city names -> label.
export const BRANCH_LABELS = {
  'DT-Karnataka': 'Bangalore',
  'DT-Telangana': 'Hyderabad',
  'DT-Tamil Nadu': 'Chennai',
  'DT-Maharashtra': 'Pune',
  'DT-West Bengal': 'Kolkata',
};

const branchKey = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const BRANCH_LOOKUP = new Map();
for (const [raw, label] of Object.entries(BRANCH_LABELS)) BRANCH_LOOKUP.set(branchKey(raw), label);
for (const label of BRANCH_ORDER) BRANCH_LOOKUP.set(branchKey(label), label);
BRANCH_LOOKUP.set('bengaluru', 'Bangalore');

// Display label for a stored branch; unknown branches keep their own name.
// Empty string when the branch is missing.
export function branchLabel(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  return BRANCH_LOOKUP.get(branchKey(text)) ?? text;
}
export const isKnownBranch = (label) => BRANCH_ORDER.includes(label);

export const SECTIONS = [
  { key: 'STRUCTURES', name: 'STRUCTURES', dept: 'STR', consolidated: 'STR' },
  { key: 'ELECTRICAL', name: 'ELECTRICAL', dept: 'ELE', consolidated: 'ELEC' },
  { key: 'FLS', name: 'FLS', dept: 'FIRE', consolidated: 'FLS' },
  { key: 'PHE', name: 'PHE', dept: 'PHE', consolidated: 'PHE' },
  { key: 'HVAC', name: 'HVAC', dept: 'HVAC', consolidated: 'HVAC' },
  { key: 'MEP', name: 'MEP', dept: 'MEP', consolidated: null },
];

const DEPT_SECTION = {
  STR: 'STRUCTURES', STRUCTURE: 'STRUCTURES', STRUCTURES: 'STRUCTURES', STRUCTURAL: 'STRUCTURES',
  ELE: 'ELECTRICAL', ELEC: 'ELECTRICAL', ELECTRICAL: 'ELECTRICAL',
  FIRE: 'FLS', FLS: 'FLS',
  PHE: 'PHE',
  HVAC: 'HVAC',
  MEP: 'MEP', SMEP: 'MEP', SMEPF: 'MEP',
};
const MEP_SERVICES = new Set(['MEP', 'MEPF']);

const up = (v) => String(v ?? '').trim().toUpperCase();

// Section key for a log row, or null when the Dept is not recognised.
export function sectionOf(row) {
  if (MEP_SERVICES.has(up(row?.service))) return 'MEP';
  return DEPT_SECTION[up(row?.dept)] ?? null;
}

export const OTHER_CODE_ORDER = ['R1', 'R2', 'R3', 'R4', 'R5', 'AMD', 'ADV', 'SAN', 'APV', 'Tender'];
const DOC_TYPE_CODE = {
  TENDER: 'Tender',
  SAN: 'SAN', SANCTION: 'SAN',
  ADV: 'ADV', ADVANCE: 'ADV',
  APR: 'APV', APV: 'APV', APPROVAL: 'APV',
  AMD: 'AMD',
};

// Revision code of a row: special document types override the revision value.
export function revisionCode(row) {
  const special = DOC_TYPE_CODE[up(row?.docType)];
  if (special) return special;
  const rev = up(row?.rev ?? row?.revision);
  if (!rev) return 'R0';
  const n = rev.match(/^(?:REV(?:ISION)?[\s.-]*)?R?[\s.-]*(\d+)$/);
  if (n) return `R${Number(n[1])}`;
  if (rev === 'AMD' || rev === 'AMENDMENT') return 'AMD';
  return rev;
}

// Drawings counted: TOTAL, else QTY x SET, else QTY.
export function drawingsOf(row) {
  const total = Number(row?.total) || 0;
  if (total > 0) return total;
  const qty = Number(row?.qty) || 0;
  const sets = Number(row?.sets ?? row?.set) || 0;
  if (qty * sets > 0) return qty * sets;
  return qty;
}

export function monthBounds(month) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(month ?? ''));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  return {
    start: new Date(Date.UTC(y, mo, 1)),
    end: new Date(Date.UTC(y, mo + 1, 1)),
    windowStart: new Date(Date.UTC(y, mo - 5, 1)),
    key: `${y}-${String(mo + 1).padStart(2, '0')}`,
  };
}

const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const monthLabel = (month) => {
  const b = monthBounds(month);
  return b ? `${MONTH_NAMES[b.start.getUTCMonth()]} ${b.start.getUTCFullYear()}` : String(month ?? '');
};

const nameKey = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const cleanName = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
const UNASSIGNED = 'Unassigned';

const zero = () => ({ qty: 0, r0: 0, others: 0 });
function addTo(target, part) {
  target.qty += part.qty;
  target.r0 += part.r0;
  target.others += part.others;
  return target;
}

export function othersText(codes) {
  const known = OTHER_CODE_ORDER.filter((c) => codes[c] > 0);
  const extra = Object.keys(codes).filter((c) => !OTHER_CODE_ORDER.includes(c) && c !== 'R0' && codes[c] > 0).sort();
  const parts = [...known, ...extra].map((c) => `${c}-${codes[c]}`);
  return parts.length ? parts.join('; ') : '0';
}

const issueOf = (row, reason) => ({
  id: row._id ? String(row._id) : undefined,
  date: row.date ? new Date(row.date).toISOString().slice(0, 10) : '',
  trNo: row.trNo ?? '',
  project: row.projectName ?? '',
  team: row.team ?? '',
  branch: row.branch ?? '',
  dept: row.dept ?? '',
  service: row.service ?? '',
  reason,
});

// build({ month: 'YYYY-MM', branch: 'ALL' | label, rows, roster, today })
//  rows   - transmittal rows from the start of the 6 month window up to the
//           end of the report month (the month's own rows are picked here)
//  roster - [{ name, status }] employees; an engineer is inactive only when
//           every matching employee is Exited
export function build({ month, branch = 'ALL', rows = [], roster = [], today = new Date() } = {}) {
  const bounds = monthBounds(month);
  if (!bounds) throw new Error('Month must be YYYY-MM.');
  const wanted = String(branch ?? 'ALL').toUpperCase() === 'ALL' ? null : branchLabel(branch);
  const t = today instanceof Date ? today : new Date(today);
  const todayKey = `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
  const showZeroEngineers = bounds.key >= todayKey;

  const exited = new Map();
  for (const e of roster) {
    const k = nameKey(e?.name);
    if (!k) continue;
    const isExited = String(e.status ?? '') === 'Exited';
    exited.set(k, (exited.get(k) ?? true) && isExited);
  }

  const issues = [];
  const warnings = [];
  const unknownBranches = new Set();
  // label -> sectionKey -> Map(nameKey -> engineer)
  const blocks = new Map();
  const engineerOf = (label, sectionKey, name) => {
    if (!blocks.has(label)) blocks.set(label, new Map());
    const sections = blocks.get(label);
    if (!sections.has(sectionKey)) sections.set(sectionKey, new Map());
    const engineers = sections.get(sectionKey);
    const display = cleanName(name) || UNASSIGNED;
    const key = nameKey(display);
    if (!engineers.has(key)) engineers.set(key, { name: display, rowCount: 0, qty: 0, r0: 0, codes: {} });
    return engineers.get(key);
  };

  const dated = rows
    .filter((r) => r && r.date && !['Draft', 'Cancelled'].includes(r.status))
    .map((r) => ({ r, d: new Date(r.date) }))
    .filter(({ d }) => !Number.isNaN(d.getTime()) && d >= bounds.windowStart && d < bounds.end)
    .sort((a, b) => a.d - b.d);

  for (const { r, d } of dated) {
    const inMonth = d >= bounds.start;
    const label = branchLabel(r.branch);
    if (!label) {
      if (inMonth) issues.push(issueOf(r, 'Branch is missing on this row.'));
      continue;
    }
    if (wanted && label !== wanted) continue;
    const sectionKey = sectionOf(r);
    if (!sectionKey) {
      if (inMonth) issues.push(issueOf(r, r.dept ? `Department "${r.dept}" is not recognised.` : 'Department is missing on this row.'));
      continue;
    }
    if (!isKnownBranch(label)) unknownBranches.add(label);
    if (!cleanName(r.team)) {
      if (!inMonth) continue;
      issues.push(issueOf(r, 'Team member is missing on this row; counted under Unassigned.'));
    }
    const eng = engineerOf(label, sectionKey, r.team);
    if (!inMonth) continue;
    const n = drawingsOf(r);
    const code = revisionCode(r);
    eng.rowCount += 1;
    eng.qty += n;
    if (code === 'R0') eng.r0 += n;
    else eng.codes[code] = (eng.codes[code] ?? 0) + n;
  }
  for (const label of [...unknownBranches].sort()) warnings.push(`Branch "${label}" is not one of the five standard branches; it is shown after them.`);

  const branchLabels = [...blocks.keys()].sort((a, b) => {
    const ia = BRANCH_ORDER.indexOf(a);
    const ib = BRANCH_ORDER.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });

  let slNo = 0;
  const grandTotal = zero();
  const mepRows = [];
  const mepTotal = zero();
  const consolidated = new Map(SECTIONS.filter((s) => s.consolidated).map((s) => [s.consolidated, zero()]));
  const branchBlocks = [];

  for (const label of branchLabels) {
    const sectionMap = blocks.get(label);
    const sections = [];
    const nonMep = zero();
    let nonMepSections = 0;
    let mep = null;
    for (const def of SECTIONS) {
      const engMap = sectionMap.get(def.key);
      if (!engMap) continue;
      const list = [...engMap.values()]
        .filter((e) => {
          if (e.rowCount > 0) return true;
          if (!showZeroEngineers) return false;
          return exited.get(nameKey(e.name)) !== true;
        })
        .sort((a, b) => {
          if (a.name === UNASSIGNED) return 1;
          if (b.name === UNASSIGNED) return -1;
          return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
        });
      if (!list.length) continue;
      const subtotal = zero();
      const engineers = list.map((e) => {
        const line = { qty: e.qty, r0: e.r0, others: e.qty - e.r0 };
        addTo(subtotal, line);
        slNo += 1;
        return {
          slNo,
          branch: label,
          name: e.name,
          ...line,
          othersText: othersText(e.codes),
          codes: { ...(e.r0 ? { R0: e.r0 } : {}), ...e.codes },
        };
      });
      const section = {
        key: def.key,
        name: def.name,
        engineers,
        subtotal,
        showSubtotal: engineers.length > 1,
        showChart: engineers.length > 1,
      };
      sections.push(section);
      if (def.key === 'MEP') {
        mep = subtotal;
        mepRows.push({ branch: label, ...subtotal });
        addTo(mepTotal, subtotal);
      } else {
        nonMepSections += 1;
        addTo(nonMep, subtotal);
        addTo(consolidated.get(def.consolidated), subtotal);
      }
    }
    if (!sections.length) continue;
    addTo(grandTotal, nonMep);
    branchBlocks.push({
      label,
      sections,
      total: nonMep,
      showTotal: nonMepSections > 1,
      totalIncludingMep: mep ? addTo({ ...nonMep }, mep) : null,
    });
  }

  const branchName = wanted ? wanted.toUpperCase() : 'ALL BRANCHES';
  return {
    month: bounds.key,
    monthLabel: monthLabel(bounds.key),
    branch: wanted ?? 'ALL',
    title: `DRAWING LIST-QTY VS R0-${monthLabel(bounds.key)}-${branchName}`,
    branches: branchBlocks,
    grandTotal,
    consolidated: {
      rows: SECTIONS.filter((s) => s.consolidated).map((s) => ({ dept: s.consolidated, name: s.name, ...consolidated.get(s.consolidated) })),
      total: { ...grandTotal },
    },
    mep: mepRows.length ? { rows: mepRows, total: mepTotal } : null,
    totalIncludingMep: mepRows.length ? addTo({ ...grandTotal }, mepTotal) : null,
    issues,
    warnings,
  };
}
