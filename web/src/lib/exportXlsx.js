import * as XLSX from 'xlsx';

// Download rows as an Excel workbook. `rows` are plain objects (one sheet row
// each, keys become the headers); pass `columns` ([{ key, label }]) to fix the
// column order and headings. `name` is the file name without ".xlsx".
export function exportXlsx(rows, name, { sheet = 'Sheet1', columns } = {}) {
  const data = columns
    ? rows.map((r) => Object.fromEntries(columns.map((c) => [c.label ?? c.key, r[c.key] ?? ''])))
    : rows;
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, String(sheet).slice(0, 31));
  XLSX.writeFile(wb, `${name}.xlsx`);
}
