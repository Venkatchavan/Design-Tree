// Excel downloads of the finance dashboard. exceljs is loaded only when a download is asked for.
// Builders return a workbook (so they can be checked in node); saveWorkbook downloads it.
export const BLUE = 'FF1F4E79';
export const DEPT_FILL = 'FFD6E4F0';
export const HOD_FILL = 'FFEDEDED';
export const MONEY_FMT = '#,##0;-#,##0;0';

export async function newWorkbook() {
  const mod = await import('exceljs');
  const ExcelJS = mod.default ?? mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DesignTree DT-MIS';
  wb.calcProperties = { fullCalcOnLoad: true };
  return wb;
}

export async function saveWorkbook(wb, name) {
  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${String(name).replace(/[\\/:*?"<>|]+/g, '-')}.xlsx`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function colLetter(n) {
  let s = '';
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

export function sheetName(wb, wanted) {
  const base = String(wanted || 'Sheet').replace(/[[\]*?:\\/]/g, ' ').slice(0, 31).trim() || 'Sheet';
  let name = base;
  for (let i = 2; wb.getWorksheet(name); i += 1) name = `${base.slice(0, 27)} ${i}`;
  return name;
}

export const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

export function headerRow(ws, values) {
  const row = ws.addRow(values);
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.fill = fill(BLUE);
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  return row;
}

export function markEdited(cell, note) {
  cell.fill = fill('FFFCE4D6');
  cell.font = { ...cell.font, color: { argb: 'FFC65911' } };
  if (note) cell.note = note;
}

export function editNote(info) {
  if (!info) return '';
  return `Edited. Original: ${info.before === null || info.before === undefined || info.before === '' ? 'blank' : info.before}. Reason: ${info.reason ?? 'not recorded'}${info.by ? ` (${info.by})` : ''}`;
}

const finite = (v) => (typeof v === 'number' ? (Number.isFinite(v) ? v : null) : v);
export const cellValue = (col, row) => finite(col.value ? col.value(row) : row[col.key]);

function excelValue(col, row) {
  const v = cellValue(col, row);
  if (v === null || v === undefined || v === '') return null;
  if (col.type === 'date') {
    const d = new Date(`${String(v).slice(0, 10)}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? String(v) : d;
  }
  return v;
}

export const isSummable = (col) => col.total ?? col.type === 'money';

// One flat table: heading rows, header, rows, and a SUBTOTAL total row.
export function addTableSheet(wb, { sheet, title, subtitle, columns, rows, totals = true }) {
  const ws = wb.addWorksheet(sheetName(wb, sheet ?? title));
  ws.addRow([title]).font = { bold: true, size: 14 };
  if (subtitle) ws.addRow([subtitle]).font = { italic: true, color: { argb: 'FF5C6470' } };
  const header = headerRow(ws, columns.map((c) => c.label));
  const first = header.number + 1;
  for (const row of rows) {
    const added = ws.addRow(columns.map((c) => excelValue(c, row)));
    columns.forEach((c, i) => {
      const info = c.edit?.(row);
      if (info) markEdited(added.getCell(i + 1), editNote(info));
    });
  }
  const last = first + rows.length - 1;
  if (totals && rows.length && columns.some(isSummable)) {
    const total = ws.addRow(columns.map((c, i) => (isSummable(c)
      ? { formula: `SUBTOTAL(9,${colLetter(i + 1)}${first}:${colLetter(i + 1)}${last})`, result: rows.reduce((t, r) => t + (Number(cellValue(c, r)) || 0), 0) }
      : (i === 0 ? 'Total' : null))));
    total.font = { bold: true };
    total.eachCell({ includeEmpty: true }, (cell) => { cell.fill = fill(HOD_FILL); });
  }
  columns.forEach((c, i) => {
    const column = ws.getColumn(i + 1);
    column.width = c.width ?? (c.type === 'money' ? 16 : c.type === 'text' || !c.type ? 22 : 13);
    if (c.type === 'money') column.numFmt = MONEY_FMT;
    if (c.type === 'num') column.numFmt = '#,##0.##';
    if (c.type === 'pct') column.numFmt = '0.0%';
    if (c.type === 'date') column.numFmt = 'dd mmm yyyy';
  });
  ws.views = [{ state: 'frozen', ySplit: header.number }];
  return ws;
}

export async function exportTable(name, spec) {
  const wb = await newWorkbook();
  addTableSheet(wb, spec);
  await saveWorkbook(wb, name);
}

// Consolidated report columns in the order of the client's layout (section 6). 29 Dec 2026: travel has no column
// of its own any more (H still includes it) and Other Overheads reads Administrative Expenses.
export const REPORT_COLUMNS = [
  ['A', 'Sum of Fee Billed'],
  ['B', 'Sum of Team Cost with Supporting Dept Cost'],
  ['E', 'Sum of Team Cost with Supporting Dept & Mgmt Cost'],
  ['F', 'Net Fee After Total Manpower Cost'],
  ['C', 'Sum of Operating Expenses'],
  ['G', 'Net Fee after Manpower and OP Exp'],
  ['O', 'Administrative Expenses'],
  ['H', 'Net Fee after All Expenses'],
];

export const reportHeading = (key, label, fy) => (key === 'A' && fy ? `${label} ${fy}` : label);

function reportSheet(wb, { sheet, departments, total, title, subtitle, fy }) {
  const ws = wb.addWorksheet(sheetName(wb, sheet), { properties: { outlineLevelRow: 2 } });
  ws.properties.outlineProperties = { summaryBelow: true };
  ws.addRow([title]).font = { bold: true, size: 14 };
  ws.addRow([subtitle]).font = { italic: true, color: { argb: 'FF5C6470' } };
  const header = headerRow(ws, ['Department / Team HOD / Team', ...REPORT_COLUMNS.map(([k, l]) => reportHeading(k, l, fy))]);
  header.height = 46;
  const data = (label, row, level, style) => {
    const added = ws.addRow([label, ...REPORT_COLUMNS.map(([k]) => finite(row[k]) ?? 0)]);
    added.outlineLevel = level;
    added.getCell(1).alignment = { indent: level === 2 ? 3 : level === 1 ? 1 : 0 };
    if (style) added.eachCell({ includeEmpty: true }, (cell) => { cell.fill = fill(style); cell.font = { bold: true }; });
    return added;
  };
  const subtotal = (added, from, to, result) => {
    REPORT_COLUMNS.forEach(([k], i) => {
      const letter = colLetter(i + 2);
      added.getCell(i + 2).value = { formula: `SUBTOTAL(9,${letter}${from}:${letter}${to})`, result: finite(result[k]) ?? 0 };
    });
  };
  const start = header.number + 1;
  for (const dept of departments) {
    const deptStart = ws.rowCount + 1;
    for (const hod of dept.hods) {
      const hodStart = ws.rowCount + 1;
      for (const team of hod.teams) data(team.name, team, 2);
      const end = ws.rowCount;
      const row = data(`${hod.name} — total`, hod.total, 1, HOD_FILL);
      if (end >= hodStart) subtotal(row, hodStart, end, hod.total);
    }
    const end = ws.rowCount;
    const row = data(`${dept.name} — total`, dept.total, 0, DEPT_FILL);
    if (end >= deptStart) subtotal(row, deptStart, end, dept.total);
  }
  const end = ws.rowCount;
  const grand = data('Grand Total', total, 0, BLUE);
  if (end >= start) subtotal(grand, start, end, total);
  grand.eachCell((cell) => { cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; });
  ws.getColumn(1).width = 40;
  REPORT_COLUMNS.forEach((_, i) => {
    ws.getColumn(i + 2).width = 19;
    ws.getColumn(i + 2).numFmt = MONEY_FMT;
  });
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: header.number }];
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return ws;
}

// report = the engine's consolidated() result.
export async function consolidatedWorkbook(report, { fy, subtitle, perDepartment = false }) {
  const wb = await newWorkbook();
  const title = `DesignTree — Consolidated Report ${fy}`;
  if (!perDepartment) {
    reportSheet(wb, { sheet: 'Consolidated Report', departments: report.departments, total: report.total, title, subtitle, fy });
    return wb;
  }
  for (const dept of report.departments) {
    reportSheet(wb, { sheet: dept.name, departments: [dept], total: dept.total, title: `${title} — ${dept.name}`, subtitle, fy });
  }
  return wb;
}
