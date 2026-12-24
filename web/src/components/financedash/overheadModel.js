// The category × month grid: one row per line (category + description), one box per month.
import { byText, num, unique } from './finFormat.js';

export const cellKey = (category, line, month) => `${category}\u0001${line}\u0001${month}`;
export const lineKey = (category, line) => `${category}\u0001${line}`;

// Typed text -> number, null for an emptied box, NaN when it is not a number.
export function typedAmount(text) {
  const s = String(text ?? '').replace(/[,\s₹]/g, '');
  if (!s) return null;
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

export function gridModel(entries, masterCategories, months) {
  const live = entries.filter((x) => !x.excluded && months.includes(x.month));
  const categories = unique([...(masterCategories ?? []), ...live.map((x) => x.category)]);
  const cells = new Map();
  const lines = new Map();
  for (const x of live) {
    const key = cellKey(x.category, x.description ?? '', x.month);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(x);
    const lk = lineKey(x.category, x.description ?? '');
    if (!lines.has(lk)) lines.set(lk, { category: x.category, line: x.description ?? '', entries: [] });
    lines.get(lk).entries.push(x);
  }
  const groups = categories.map((category) => {
    const own = [...lines.values()].filter((l) => l.category === category).sort((a, b) => byText(a.line, b.line));
    // An empty category still gets one row to type into.
    return { category, lines: own.length ? own : [{ category, line: '', entries: [] }] };
  });
  return { groups, cells, months };
}

export function cellState(model, changes, category, line, month) {
  const key = cellKey(category, line, month);
  const entries = model.cells.get(key) ?? [];
  const saved = entries.length ? entries.reduce((s, x) => s + num(x.amount), 0) : null;
  const changed = changes[key] !== undefined && typedAmount(changes[key]) !== saved;
  const typed = changes[key] !== undefined ? typedAmount(changes[key]) : saved;
  return { key, entries, saved, changed, invalid: Number.isNaN(typed), value: Number.isFinite(typed) ? typed : 0, text: changes[key] ?? (saved === null ? '' : String(saved)) };
}

// Totals of what is in the boxes right now.
export function liveTotals(model, changes) {
  const byMonth = Object.fromEntries(model.months.map((m) => [m, 0]));
  const byCategory = {};
  const byLine = {};
  const byCategoryMonth = {};
  let total = 0;
  for (const group of model.groups) {
    for (const l of group.lines) {
      for (const month of model.months) {
        const { value } = cellState(model, changes, l.category, l.line, month);
        byMonth[month] += value;
        byCategory[group.category] = (byCategory[group.category] ?? 0) + value;
        byLine[lineKey(l.category, l.line)] = (byLine[lineKey(l.category, l.line)] ?? 0) + value;
        byCategoryMonth[`${group.category}\u0001${month}`] = (byCategoryMonth[`${group.category}\u0001${month}`] ?? 0) + value;
        total += value;
      }
    }
  }
  return { byMonth, byCategory, byLine, byCategoryMonth, total };
}

export function monthlySummary(totals, months) {
  let running = 0;
  return months.map((m, i) => {
    const amount = totals.byMonth[m] ?? 0;
    running += amount;
    return { key: m, month: m, amount, change: i ? amount - (totals.byMonth[months[i - 1]] ?? 0) : null, ytd: running };
  });
}

export function categorySummary(totals, months) {
  const used = months.filter((m) => totals.byMonth[m]).length;
  return Object.entries(totals.byCategory)
    .filter(([, v]) => v)
    .map(([category, total]) => ({ key: category, category, total, average: used ? total / used : 0, share: totals.total ? total / totals.total : null }))
    .sort((a, b) => b.total - a.total);
}
