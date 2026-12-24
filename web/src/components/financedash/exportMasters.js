// The two master sheets as live Excel: Sales Distribution (nested IF) and Team Wise (ROUND).
import { DEFAULT_SPLIT, DEFAULT_SUPPORT, FEE_KEYS, splitInvoice, supportCost, toNumber } from '../../lib/financeCalc.js';
import { colLetter, editNote, fill, headerRow, HOD_FILL, DEPT_FILL, markEdited, MONEY_FMT, newWorkbook, sheetName } from '../../lib/financeDashExport.js';
import { columnIndex } from './importRead.js';
import { FEE_LABEL, TEAM_LABEL } from './invoiceFields.js';

// Column letters of the master: team and fee column of each service (SUM(N:AB) spans them all).
export const FEE_COLUMN = { STR: 'N', PHE: 'P', FIRE: 'R', ELE: 'T', HVAC: 'V', IGBC: 'X', BIMSTR: 'Z', BIMMEP: 'AB' };
export const TEAM_COLUMN = { STR: 'M', PHE: 'O', FIRE: 'Q', ELE: 'S', HVAC: 'U', IGBC: 'W', BIMSTR: 'Y', BIMMEP: 'AA' };
// Split % table of rows 1-5.
export const SPLIT_COLUMN = { STR: 'O', MEP: 'P', PHE: 'Q', FIRE: 'R', ELE: 'S', HVAC: 'T', BIMSTR: 'U', BIMMEP: 'V', IGBC: 'W' };
export const SPLIT_ROWS = [['res', 'Residential', 2], ['resSmep', 'Residential – SMEP', 3], ['com', 'Commercial', 4], ['comSmep', 'Commercial – SMEP', 5]];

const R = 'Residential';
const C = 'Commercial';
const mep = (col) => [['SMEP', R, `$${col}$3`], ['MEP', R, `$${col}$2`], null, ['SMEP', C, `$${col}$5`], ['MEP', C, `$${col}$4`], null];
const withOwn = (col, own) => mep(col).map((rule, i) => rule ?? [own, i < 3 ? R : C, '1']);
// Tested in the order of the master; unmatched = 0.
export const FORMULA_RULES = {
  STR: [['SMEP', R, '$O$3'], ['STR', R, '$O$2'], ['MEP', R, '0'], ['SMEP', C, '$O$3'], ['STR', C, '$O$4'], ['MEP', C, '0'], ['PHE', R, '0'], ['MEP', C, '$Q$5'], ['PHE', C, '0']],
  PHE: withOwn('Q', 'PHE'),
  FIRE: withOwn('R', 'FIRE'),
  ELE: withOwn('S', 'ELE'),
  HVAC: withOwn('T', 'HVAC'),
  IGBC: [['SMEP', R, '0'], ['IGBC', R, '$W$2'], ['SMEP', C, '0'], ['IGBC', C, '$W$4']],
  BIMSTR: [['SMEP', R, '0'], ['BIM STR', R, '$U$2'], ['SMEP', C, '0'], ['BIM STR', C, '1']],
  BIMMEP: [['SMEP', R, '0'], ['BIM MEP', R, '$V$2'], ['SMEP', C, '0'], ['BIM MEP', C, '1']],
};

export function feeFormula(key, row) {
  return FORMULA_RULES[key].reduceRight(
    (rest, [service, type, factor]) => `IF(AND($J${row}="${service}",$I${row}="${type}"),${factor === '0' ? '0' : `$L${row}*${factor}`},${rest})`,
    '0',
  );
}

const day = (v) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00Z`) : null);
const clean = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
const HEAD = [['A', 'Invoice No.'], ['B', 'Invoice Date'], ['C', 'Voucher Type'], ['D', 'JOB'], ['E', 'Project Name'], ['F', 'Client'], ['G', 'Stage'], ['H', 'Invoice Amount'], ['I', 'Project Type'], ['J', 'Service'], ['K', 'Source'], ['L', 'Sales Amount'], ['AC', 'Total bIlled'], ['AD', 'RECO']];

export async function salesRegisterWorkbook(invoices, { split = DEFAULT_SPLIT, fy, subtitle = '' }) {
  const wb = await newWorkbook();
  const ws = wb.addWorksheet('Sales Report - Summary');
  const at = (letter, row) => ws.getCell(`${letter}${row}`);
  at('A', 1).value = `DesignTree — Sales Distribution ${fy}`;
  at('A', 1).font = { bold: true, size: 14 };
  at('A', 2).value = subtitle;
  at('N', 1).value = 'Project Type';
  for (const [key, column] of Object.entries(SPLIT_COLUMN)) at(column, 1).value = key === 'BIMSTR' ? 'SBIM' : key === 'BIMMEP' ? 'BIM MEP' : key;
  for (const [key, label, row] of SPLIT_ROWS) {
    at('N', row).value = label;
    const factors = { ...DEFAULT_SPLIT[key], ...split[key] };
    for (const [column, letter] of Object.entries(SPLIT_COLUMN)) {
      const cell = at(letter, row);
      cell.value = column === 'MEP'
        ? { formula: `SUM(Q${row}:T${row})`, result: ['PHE', 'FIRE', 'ELE', 'HVAC'].reduce((s, k) => s + Number(factors[k]), 0) / 100 }
        : Number(factors[column]) / 100;
      cell.numFmt = '0.0%';
    }
  }
  const HEADER_ROW = 7;
  const headers = [];
  for (const [letter, label] of HEAD) headers[columnIndex(letter)] = label;
  for (const k of FEE_KEYS) {
    headers[columnIndex(TEAM_COLUMN[k])] = `${k === 'ELE' ? 'Electrical' : TEAM_LABEL[k]} Team`;
    headers[columnIndex(FEE_COLUMN[k])] = FEE_LABEL[k];
  }
  ws.getRow(HEADER_ROW - 1); // the blank row under the split table, so the header lands on row 7
  headerRow(ws, Array.from(headers, (h) => h ?? ''));

  const first = HEADER_ROW + 1;
  const lines = invoices.filter((v) => !v.excluded);
  lines.forEach((v, i) => {
    const r = first + i;
    const computed = splitInvoice(v, split);
    const sales = toNumber(v.salesAmount) || 0;
    const values = { A: v.invoiceNo, B: day(v.date), C: v.voucherType, D: v.jobNo, E: v.projectName, F: v.client, G: v.stage, H: Number(v.invoiceAmount) || 0, I: clean(v.projectType), J: clean(v.service), K: v.source, L: sales };
    for (const [letter, value] of Object.entries(values)) at(letter, r).value = value ?? null;
    for (const k of FEE_KEYS) {
      const team = v.teams?.[k];
      at(TEAM_COLUMN[k], r).value = team === undefined || team === '' ? null : Number.isFinite(toNumber(team)) ? toNumber(team) : team;
      const override = toNumber(v.feeOverride?.[k]);
      const cell = at(FEE_COLUMN[k], r);
      if (Number.isFinite(override)) {
        cell.value = override;
        markEdited(cell, v.edited?.feeOverride ? editNote(v.edited.feeOverride) : 'Fee typed in place of the formula.');
      } else cell.value = { formula: feeFormula(k, r), result: computed.fees[k] };
    }
    at('AC', r).value = { formula: `SUM(N${r}:AB${r})`, result: computed.total };
    at('AD', r).value = { formula: `L${r}-AC${r}`, result: computed.reco };
    for (const [field, letter] of [['date', 'B'], ['stage', 'G'], ['projectType', 'I'], ['service', 'J'], ['salesAmount', 'L']]) {
      if (v.edited?.[field]) markEdited(at(letter, r), editNote(v.edited[field]));
    }
    if (v.edited?.teams) for (const k of FEE_KEYS) {
      if (String(v.edited.teams.before?.[k] ?? '') !== String(v.teams?.[k] ?? '')) markEdited(at(TEAM_COLUMN[k], r), editNote({ ...v.edited.teams, before: v.edited.teams.before?.[k] }));
    }
  });
  const last = first + lines.length - 1;
  const moneyColumns = ['H', 'L', ...FEE_KEYS.map((k) => FEE_COLUMN[k]), 'AC', 'AD'];
  if (lines.length) {
    const total = last + 1;
    at('A', total).value = 'Total';
    for (const letter of moneyColumns) {
      const result = lines.reduce((s, _v, i) => {
        const value = at(letter, first + i).value;
        return s + (Number(value?.result ?? value) || 0);
      }, 0);
      at(letter, total).value = { formula: `SUBTOTAL(9,${letter}${first}:${letter}${last})`, result };
    }
    ws.getRow(total).font = { bold: true };
    ws.getRow(total).eachCell({ includeEmpty: true }, (cell) => { cell.fill = fill(HOD_FILL); });
  }
  for (let i = 1; i <= columnIndex('AD') + 1; i += 1) ws.getColumn(i).width = 14;
  ws.getColumn(5).width = 30;
  ws.getColumn(columnIndex('N') + 1).width = 20;
  ws.getColumn(2).numFmt = 'dd mmm yyyy';
  for (const letter of moneyColumns) for (let r = first; r <= last + 1; r += 1) at(letter, r).numFmt = MONEY_FMT;
  ws.views = [{ state: 'frozen', ySplit: HEADER_ROW }];
  teamFeeSheet(wb, lines, split, first, last);
  return wb;
}

// Team-wise fee pivot, live over the register with SUMIF.
function teamFeeSheet(wb, lines, split, first, last) {
  const ws = wb.addWorksheet('Team-wise Fee');
  headerRow(ws, ['Team', ...FEE_KEYS.map((k) => FEE_LABEL[k]), 'Total']);
  const totals = new Map();
  for (const v of lines) {
    const { fees } = splitInvoice(v, split);
    for (const k of FEE_KEYS) {
      const name = String(v.teams?.[k] ?? '').trim();
      if (!name || Number.isFinite(toNumber(name))) continue;
      const key = name.toLowerCase();
      if (!totals.has(key)) totals.set(key, { name, fees: {} });
      totals.get(key).fees[k] = (totals.get(key).fees[k] ?? 0) + fees[k];
    }
  }
  const source = "'Sales Report - Summary'";
  [...totals.values()].sort((a, b) => a.name.localeCompare(b.name)).forEach((t, i) => {
    const r = i + 2;
    ws.addRow([
      t.name,
      ...FEE_KEYS.map((k) => ({
        formula: `SUMIF(${source}!$${TEAM_COLUMN[k]}$${first}:$${TEAM_COLUMN[k]}$${last},$A${r},${source}!$${FEE_COLUMN[k]}$${first}:$${FEE_COLUMN[k]}$${last})`,
        result: t.fees[k] ?? 0,
      })),
      { formula: `SUM(B${r}:I${r})`, result: Object.values(t.fees).reduce((s, x) => s + x, 0) },
    ]);
  });
  ws.getColumn(1).width = 28;
  for (let i = 2; i <= FEE_KEYS.length + 2; i += 1) {
    ws.getColumn(i).width = 17;
    ws.getColumn(i).numFmt = MONEY_FMT;
  }
}

// report = consolidated(); names in it are already display names.
export async function teamCostWorkbook(report, { support = DEFAULT_SUPPORT, fy, subtitle = '' }) {
  const wb = await newWorkbook();
  const ws = wb.addWorksheet(sheetName(wb, 'Summ_Sales Report Team Wise'));
  const others = support.rows.filter((r) => r.key !== 'director');
  const director = support.rows.find((r) => r.key === 'director');
  const columns = [...others, director].filter(Boolean);
  const letterOf = (i) => colLetter(8 + i);
  ws.getCell('A1').value = `Team cost with supporting department cost — ${fy}`;
  ws.getCell('A1').font = { bold: true, size: 14 };
  ws.getCell('A2').value = 'Total employee cost';
  ws.getCell('B2').value = Number(support.totalEmployeeCost);
  ws.getCell('B2').numFmt = MONEY_FMT;
  ws.getCell('C2').value = subtitle;
  ['Fixed % typed in the sheet (row 3)', '% of total employee cost (row 4)', 'Annual cost (row 5)'].forEach((label, i) => { ws.getCell(`G${3 + i}`).value = label; });
  columns.forEach((row, i) => {
    const col = letterOf(i);
    if (row.use === 'fixed') Object.assign(ws.getCell(`${col}3`), { value: Number(row.fixedPct) / 100, numFmt: '0.000%' });
    ws.getCell(`${col}5`).value = Number(row.annual) || 0;
    ws.getCell(`${col}5`).numFmt = MONEY_FMT;
    Object.assign(ws.getCell(`${col}4`), { value: { formula: `IF($B$2=0,0,${col}5/$B$2)`, result: support.totalEmployeeCost ? row.annual / support.totalEmployeeCost : 0 }, numFmt: '0.000%' });
  });
  const lastLetter = letterOf(columns.length - 1);
  const supportingEnd = letterOf(others.length - 1);
  headerRow(ws, ['Department', 'Team HOD', 'Team', '', 'Teamwise cost of manpower', 'Team cost with supporting dept cost (B)', 'Team cost with supporting dept & mgmt cost (E)', ...columns.map((r) => r.name)]).height = 40;
  const header = ws.rowCount;
  const numeric = ['E', 'F', 'G', ...columns.map((_, i) => letterOf(i))];
  const resultOf = (row) => ({ E: row.direct, F: row.B, G: row.E, ...Object.fromEntries(columns.map((c, i) => [letterOf(i), row.parts?.[c.key] ?? 0])) });
  const subtotal = (label, at, from, total, argb) => {
    const row = ws.addRow(label);
    const values = resultOf(total);
    for (const col of numeric) row.getCell(col).value = from <= at ? { formula: `SUBTOTAL(9,${col}${from}:${col}${at})`, result: values[col] } : values[col];
    row.font = { bold: true };
    row.eachCell({ includeEmpty: true }, (cell) => { cell.fill = fill(argb); });
  };
  for (const dept of report.departments) {
    const deptStart = ws.rowCount + 1;
    for (const hod of dept.hods) {
      const hodStart = ws.rowCount + 1;
      for (const team of hod.teams.filter((t) => t.direct)) {
        const row = ws.addRow([dept.name, hod.name, team.name]);
        const r = row.number;
        const calculated = supportCost(team.direct, support);
        row.getCell('E').value = team.direct;
        columns.forEach((c, i) => {
          const col = letterOf(i);
          row.getCell(col).value = { formula: `ROUND($E${r}*${col}$${c.use === 'fixed' ? 3 : 4},0)`, result: calculated.parts[c.key] };
        });
        row.getCell('F').value = { formula: `E${r}+SUM(H${r}:${supportingEnd}${r})`, result: calculated.b };
        row.getCell('G').value = { formula: director ? `F${r}+${lastLetter}${r}` : `F${r}`, result: calculated.ePrime };
      }
      if (ws.rowCount >= hodStart) subtotal([dept.name, `${hod.name} — total`], ws.rowCount, hodStart, hod.total, HOD_FILL);
    }
    if (ws.rowCount >= deptStart) subtotal([`${dept.name} — total`], ws.rowCount, deptStart, dept.total, DEPT_FILL);
  }
  if (ws.rowCount > header) subtotal(['Grand Total'], ws.rowCount, header + 1, report.total, DEPT_FILL);
  [18, 24, 30, 2].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  for (let i = 5; i <= 7 + columns.length; i += 1) ws.getColumn(i).width = i === 7 ? 30 : 17;
  for (let r = header + 1; r <= ws.rowCount; r += 1) for (const col of numeric) ws.getCell(`${col}${r}`).numFmt = MONEY_FMT;
  ws.views = [{ state: 'frozen', xSplit: 3, ySplit: header }];
  return wb;
}
