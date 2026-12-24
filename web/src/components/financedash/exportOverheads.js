// Other Overheads workbook: Category × Month with formulas, monthly and category summaries, all entries.
import { addTableSheet, colLetter, fill, headerRow, HOD_FILL, MONEY_FMT, newWorkbook } from '../../lib/financeDashExport.js';
import { categorySummary, cellState, liveTotals, monthlySummary } from './overheadModel.js';
import { monthText } from './finFormat.js';

export async function overheadWorkbook({ model, entries, title, subtitle, entryColumns }) {
  const wb = await newWorkbook();
  const { months } = model;
  const totals = liveTotals(model, {});
  const grid = wb.addWorksheet('Category x Month');
  grid.addRow([title]).font = { bold: true, size: 14 };
  grid.addRow([subtitle]);
  const header = headerRow(grid, ['Category', 'Line', ...months.map(monthText), 'Total']);
  const first = header.number + 1;
  const lastCol = months.length + 2;
  const totalCol = colLetter(lastCol + 1);
  const rowSum = (row, result) => { row.getCell(lastCol + 1).value = { formula: `SUM(C${row.number}:${colLetter(lastCol)}${row.number})`, result }; };
  const columnSums = (row, from, to, resultOf) => {
    months.forEach((m, i) => {
      const c = colLetter(i + 3);
      row.getCell(i + 3).value = { formula: `SUBTOTAL(9,${c}${from}:${c}${to})`, result: resultOf(m) };
    });
  };
  const categoryRows = new Map();
  for (const group of model.groups) {
    const start = grid.rowCount + 1;
    for (const l of group.lines) {
      const values = months.map((m) => cellState(model, {}, l.category, l.line, m).value || null);
      const row = grid.addRow([l.category, l.line, ...values]);
      rowSum(row, values.reduce((s, v) => s + (v ?? 0), 0));
    }
    const end = grid.rowCount;
    const sub = grid.addRow([`${group.category} total`]);
    columnSums(sub, start, end, (m) => totals.byCategoryMonth[`${group.category}\u0001${m}`] ?? 0);
    rowSum(sub, totals.byCategory[group.category] ?? 0);
    sub.font = { bold: true };
    sub.eachCell({ includeEmpty: true }, (cell) => { cell.fill = fill(HOD_FILL); });
    categoryRows.set(group.category, sub.number);
  }
  const grandEnd = grid.rowCount;
  const grand = grid.addRow(['Grand Total']);
  if (grandEnd >= first) columnSums(grand, first, grandEnd, (m) => totals.byMonth[m]);
  rowSum(grand, totals.total);
  grand.font = { bold: true };
  grid.getColumn(1).width = 34;
  grid.getColumn(2).width = 30;
  for (let i = 3; i <= lastCol + 1; i += 1) {
    grid.getColumn(i).width = 13;
    grid.getColumn(i).numFmt = MONEY_FMT;
  }
  grid.views = [{ state: 'frozen', xSplit: 2, ySplit: header.number }];

  const ref = "'Category x Month'";
  const monthly = wb.addWorksheet('Monthly Summary');
  headerRow(monthly, ['Month', 'Amount', 'Change vs previous month', 'Year to date']);
  monthlySummary(totals, months).forEach((r, i) => {
    const n = i + 2;
    monthly.addRow([
      monthText(r.month),
      { formula: `${ref}!${colLetter(i + 3)}${grand.number}`, result: r.amount },
      i ? { formula: `B${n}-B${n - 1}`, result: r.change } : null,
      { formula: `SUM($B$2:B${n})`, result: r.ytd },
    ]);
  });
  monthly.columns.forEach((c, i) => { c.width = i ? 24 : 14; if (i) c.numFmt = MONEY_FMT; });

  const categories = wb.addWorksheet('Category Summary');
  headerRow(categories, ['Category', 'Total', 'Average per month with costs', 'Share']);
  const used = months.filter((m) => totals.byMonth[m]).length || 1;
  categorySummary(totals, months).forEach((r, i) => {
    const n = i + 2;
    categories.addRow([
      r.category,
      { formula: `${ref}!${totalCol}${categoryRows.get(r.category)}`, result: r.total },
      { formula: `B${n}/${used}`, result: r.total / used },
      { formula: `IF(${ref}!$${totalCol}$${grand.number}=0,0,B${n}/${ref}!$${totalCol}$${grand.number})`, result: r.share ?? 0 },
    ]);
  });
  categories.getColumn(1).width = 34;
  [2, 3].forEach((i) => { categories.getColumn(i).width = 28; categories.getColumn(i).numFmt = MONEY_FMT; });
  categories.getColumn(4).numFmt = '0.0%';

  addTableSheet(wb, { sheet: 'All Entries', title: 'All entries', subtitle, columns: entryColumns, rows: entries });
  return wb;
}
