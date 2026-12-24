// Reads .xlsx / .csv in the browser: sheets as rows of cells, header detection and value parsing.
import * as XLSX from 'xlsx';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');

export const norm = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
export const cellText = (v) => (v === null || v === undefined ? '' : String(v).trim());
export const columnIndex = (letter) => [...letter].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export async function readSheets(file) {
  const csv = /\.csv$/i.test(file.name);
  const book = csv
    ? XLSX.read(await file.text(), { type: 'string', raw: true })
    : XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return book.SheetNames.map((name) => {
    const ws = book.Sheets[name];
    if (!ws?.['!ref']) return { name, rows: [] };
    // Start at A1 so column letters mean what they say.
    const range = XLSX.utils.decode_range(ws['!ref']);
    range.s = { r: 0, c: 0 };
    return { name, rows: XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', range }) };
  });
}

// '' -> null, anything that is not a number -> NaN.
export function toNumber(v) {
  if (typeof v === 'number') return v;
  const raw = cellText(v).replace(/₹|rs\.?|inr|,|\s/gi, '');
  if (!raw || raw === '-') return null;
  const negative = /^\(.*\)$/.test(raw);
  const n = Number(raw.replace(/[()]/g, ''));
  return Number.isFinite(n) ? (negative ? -n : n) : NaN;
}

const day = (y, m, d) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};
const fullYear = (y) => (String(y).length === 2 ? 2000 + Number(y) : Number(y));

// Returns 'YYYY-MM-DD', '' for a blank cell, or null when it cannot be read. Indian day-first order.
export function toDay(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (v instanceof Date) return day(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === 'number') {
    const d = XLSX.SSF.parse_date_code(v);
    return d && v > 20000 ? day(d.y, d.m, d.d) : null;
  }
  const s = cellText(v);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return day(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/.exec(s);
  if (m) return day(fullYear(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[-/. ]([a-z]{3,})[-/. ,]+(\d{2}|\d{4})$/i.exec(s);
  if (m) return day(fullYear(m[3]), MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, Number(m[1]));
  return null;
}

export function toMonth(v) {
  if (v === '' || v === null || v === undefined) return '';
  const s = cellText(v);
  let m = typeof v === 'string' && /^(\d{4})-(\d{1,2})$/.exec(s);
  if (m) return Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${m[1]}-${pad(m[2])}` : null;
  m = typeof v === 'string' && /^([a-z]{3,})[-/ ']+(\d{2}|\d{4})$/i.exec(s);
  if (m) {
    const at = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    return at < 0 ? null : `${fullYear(m[2])}-${pad(at + 1)}`;
  }
  const d = toDay(v);
  return d ? d.slice(0, 7) : null;
}

// The header row is the one that names the most wanted columns in the first 20 rows.
export function findHeader(rows, fields) {
  const names = new Set(fields.flatMap((f) => [f.label, ...(f.aliases ?? [])].map(norm)));
  let best = { at: 0, hits: 0 };
  rows.slice(0, 20).forEach((row, at) => {
    const hits = row.filter((cell) => names.has(norm(cell))).length;
    if (hits > best.hits) best = { at, hits };
  });
  return best;
}

// { fieldKey: column number or -1 }. Header text first, then the letter the specification gives.
export function autoMap(header, fields, { letters = false } = {}) {
  const heads = header.map(norm);
  const used = new Set();
  const map = {};
  for (const f of fields) {
    const wanted = [f.label, ...(f.aliases ?? [])].map(norm);
    const at = heads.findIndex((h, i) => h && !used.has(i) && wanted.includes(h));
    if (at >= 0) used.add(at);
    map[f.key] = at;
  }
  if (letters) {
    for (const f of fields) {
      if (map[f.key] >= 0 || !f.letter) continue;
      const at = columnIndex(f.letter);
      // A sheet that stops before that column does not have the field at all.
      if (at < header.length && !used.has(at)) {
        map[f.key] = at;
        used.add(at);
      }
    }
  }
  return map;
}
