// "Identical / Differs": the master sheets recalculated with the dashboard's engine and parameters.
import { DEFAULT_SPLIT, DEFAULT_SUPPORT, FEE_KEYS, splitInvoice, supportCost } from '../../lib/financeCalc.js';
import { cellText, columnIndex, norm, toNumber } from './importRead.js';
import { salesRow } from './importSpecs.js';
import { SPLIT_COLUMN, SPLIT_ROWS } from './exportMasters.js';
import { FEE_LABEL } from './invoiceFields.js';

const near = (a, b) => Math.abs(a - b) < 0.5;
const num = (v) => {
  const n = toNumber(v);
  return Number.isFinite(n) ? n : 0;
};

// Each line: sheet fee columns, Total billed and RECO against ours. map says which columns exist.
export function checkSales(values, map, split = DEFAULT_SPLIT) {
  const row = salesRow(values);
  const ours = splitInvoice({ ...row, salesAmount: num(row.salesAmount) }, split);
  const pairs = [
    ...FEE_KEYS.map((k) => [`fee_${k}`, FEE_LABEL[k], ours.fees[k]]),
    ['total', 'Total billed', ours.total],
    ['reco', 'RECO', ours.reco],
  ].filter(([key]) => map[key] >= 0);
  const differences = pairs.filter(([key, , value]) => !near(num(values[key]), value)).map(([key, label, value]) => ({ label, sheet: num(values[key]), ours: value }));
  return { checked: pairs.length, identical: pairs.length > 0 && !differences.length, differences, total: ours.total, sheetTotal: num(values.total) };
}

// The master shows factors as Excel fractions (0.175); the dashboard keeps percent numbers (17.5).
const asPercent = (values) => (values.every((v) => v === null || Math.abs(v) <= 1.000001) ? values.map((v) => (v === null ? null : Math.round(v * 1e8) / 1e6)) : values);

export function readSplitTable(rows) {
  const names = { STR: ['str'], PHE: ['phe'], FIRE: ['fire'], ELE: ['ele'], HVAC: ['hvac', 'mvac', 'hvacmvac'], BIMSTR: ['sbim', 'bimstr'], BIMMEP: ['bimmep'], IGBC: ['igbc'], MEP: ['mep'] };
  const headAt = rows.slice(0, 6).findIndex((r) => ['str', 'igbc'].every((n) => r.some((c) => norm(c) === n)));
  const first = headAt >= 0 ? headAt + 1 : 1;
  const column = Object.fromEntries(Object.entries(SPLIT_COLUMN).map(([key, letter]) => {
    const found = headAt >= 0 ? rows[headAt].findIndex((c) => names[key].includes(norm(c))) : -1;
    return [key, found >= 0 ? found : columnIndex(letter)];
  }));
  const raw = SPLIT_ROWS.map((_, i) => Object.keys(column).map((key) => {
    const cell = rows[first + i]?.[column[key]];
    return cellText(cell) === '' ? null : toNumber(cell);
  }));
  const flat = asPercent(raw.flat().map((v) => (Number.isFinite(v) ? v : null)));
  const width = Object.keys(column).length;
  return Object.fromEntries(SPLIT_ROWS.map(([key], i) => [key, Object.fromEntries(Object.keys(column).map((k, j) => [k, flat[i * width + j]]))]));
}

export function compareSplit(sheet, split = DEFAULT_SPLIT) {
  return SPLIT_ROWS.flatMap(([key, label]) => Object.keys(SPLIT_COLUMN).filter((k) => k !== 'MEP').map((column) => ({
    key: `${key}.${column}`,
    row: label,
    column,
    sheet: sheet[key]?.[column],
    current: Number(split[key]?.[column] ?? DEFAULT_SPLIT[key][column]),
  }))).filter((r) => r.sheet !== null && r.sheet !== undefined)
    .map((r) => ({ ...r, result: Math.abs(r.sheet - r.current) < 1e-6 ? 'Identical' : 'Differs' }));
}

// Parameter rows 3-5 of the Team Wise master under each department's column.
export function readSupport(rows, map, current = DEFAULT_SUPPORT) {
  return current.rows.map((r) => {
    const at = map[r.key];
    const cell = (i) => {
      const v = at >= 0 ? rows[i]?.[at] : '';
      const n = cellText(v) === '' ? NaN : toNumber(String(v).replace('%', ''));
      return Number.isFinite(n) ? n : null;
    };
    const pct = (i) => {
      const v = cell(i);
      if (v === null) return null;
      // A percent cell reads as a fraction unless the sheet holds it as text with a % sign.
      return String(rows[i][at]).includes('%') ? v : Math.round(v * 1e10) / 1e8;
    };
    return { key: r.key, name: r.name, fixedPct: pct(2), percent: pct(3), annual: cell(4) };
  });
}

export function compareSupport(sheet, current = DEFAULT_SUPPORT) {
  return sheet.flatMap((s) => {
    const row = current.rows.find((r) => r.key === s.key);
    const out = [];
    if (row.use === 'fixed' && s.fixedPct !== null) out.push({ key: `${s.key}.fixed`, row: row.name, column: 'Fixed % (row 3)', sheet: s.fixedPct, current: row.fixedPct, result: Math.abs(s.fixedPct - row.fixedPct) <= 0.0005 ? 'Identical' : 'Differs' });
    if (s.annual !== null) out.push({ key: `${s.key}.annual`, row: row.name, column: 'Annual cost (row 5)', sheet: s.annual, current: row.annual, result: near(s.annual, row.annual) ? 'Identical' : 'Differs' });
    return out;
  });
}

export function checkTeam(values, map, support = DEFAULT_SUPPORT) {
  const direct = num(values.direct);
  const ours = supportCost(direct, support);
  const pairs = [
    ...support.rows.map((r) => [r.key, r.name, ours.parts[r.key]]),
    ['b', 'B', ours.b],
    ['ePrime', 'E′', ours.ePrime],
  ].filter(([key]) => map[key] >= 0);
  const differences = pairs.filter(([key, , value]) => !near(num(values[key]), value)).map(([key, label, value]) => ({ label, sheet: num(values[key]), ours: value }));
  return { direct, b: ours.b, ePrime: ours.ePrime, identical: pairs.length > 0 && !differences.length, checked: pairs.length, differences };
}
