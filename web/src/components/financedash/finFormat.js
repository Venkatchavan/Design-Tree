// Formatting shared by the finance dashboard. Nothing here ever prints NaN or Infinity.
const MONEY = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function money(v) {
  if (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) return '—';
  const n = Math.round(Number(v));
  return `${n < 0 ? '−' : ''}₹${MONEY.format(Math.abs(n))}`;
}

// Short axis / bar labels: lakh and crore, as the client reads them.
export function shortMoney(v) {
  if (!Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  const a = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (a >= 1e7) return `${sign}₹${DECIMAL.format(a / 1e7)} Cr`;
  if (a >= 1e5) return `${sign}₹${DECIMAL.format(a / 1e5)} L`;
  if (a >= 1e3) return `${sign}₹${DECIMAL.format(a / 1e3)} K`;
  return `${sign}₹${MONEY.format(Math.round(a))}`;
}

export const decimal = (v) => (Number.isFinite(Number(v)) ? DECIMAL.format(Number(v)) : '—');

export function percent(part, whole, digits = 1) {
  const p = Number(part);
  const w = Number(whole);
  if (!Number.isFinite(p) || !Number.isFinite(w) || w === 0) return '—';
  return `${((p / w) * 100).toFixed(digits)}%`.replace('-', '−');
}

export function dateText(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

export function dateTimeText(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return `${dateText(v)}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`;
}

export function monthText(m) {
  const hit = /^(\d{4})-(\d{2})/.exec(String(m ?? ''));
  return hit ? `${MONTHS[Number(hit[2]) - 1] ?? ''} ${hit[1]}` : '—';
}

export const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

// Financial year runs April to March: '2026-27' -> ['2026-04', ... '2027-03'].
export function fyOf(day = todayIst()) {
  const y = Number(day.slice(0, 4));
  const start = Number(day.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function fyMonths(fy) {
  const start = Number(String(fy).slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => {
    const month = ((i + 3) % 12) + 1;
    return `${i < 9 ? start : start + 1}-${String(month).padStart(2, '0')}`;
  });
}

export function fyChoices(selected) {
  const now = Number(fyOf().slice(0, 4));
  const list = [now + 1, now, now - 1, now - 2, now - 3].map((y) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`);
  return selected && !list.includes(selected) ? [selected, ...list] : list;
}

export const sumBy = (rows, get) => (rows ?? []).reduce((t, r) => t + num(typeof get === 'function' ? get(r) : r[get]), 0);

export function groupRows(rows, keyOf) {
  const map = new Map();
  for (const row of rows ?? []) {
    const key = keyOf(row);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

export const byText = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'en-IN', { numeric: true, sensitivity: 'base' });
export const unique = (list) => [...new Set(list.filter((v) => v !== null && v !== undefined && v !== ''))].sort(byText);

export function editedTitle(info) {
  const before = info?.before === null || info?.before === undefined || info?.before === '' ? 'blank' : info.before;
  return `Original: ${typeof before === 'object' ? JSON.stringify(before) : before}\nReason: ${info?.reason ?? 'not recorded'}${info?.by ? `\nBy ${info.by}${info.at ? `, ${dateTimeText(info.at)}` : ''}` : ''}`;
}

export const SOURCE_TAGS = {
  salesforce: ['Salesforce', 'sf'],
  dtmis: ['DT-MIS', 'mis'],
  ledger: ['Accounts ledger', 'ledger'],
  excel: ['Excel upload', 'manual'],
  upload: ['Excel upload', 'manual'],
  manual: ['Manual', 'manual'],
};
