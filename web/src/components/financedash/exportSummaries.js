// Summary workbook: service, project, Team HOD, month, year, travel and expenses.
import { addTableSheet, newWorkbook } from '../../lib/financeDashExport.js';
import { grouped, groupNames, LABELS, money } from './finCols.js';
import { fyMonths, monthText } from './finFormat.js';
import { travelAmount } from './travelAmount.js';

const KEYS = ['A', 'direct', 'B', 'E', 'F', 'C', 'G', 'T', 'O', 'H'];
const COLUMNS = (label) => [{ key: 'label', label, width: 36 }, ...KEYS.map((k) => money(k))];

export async function summaryWorkbook({ view, calc, names, fy, subtitle }) {
  const wb = await newWorkbook();
  const nameOf = groupNames(names);
  const add = (sheet, label, rows) => addTableSheet(wb, { sheet, title: sheet, subtitle, columns: COLUMNS(label), rows });
  add('Service-wise', 'Service', grouped(view, calc, 'service', nameOf.service));
  add('Project-wise', 'Project', grouped(view, calc, 'project', nameOf.project));
  add('Team HOD-wise', 'Team HOD', grouped(view, calc, 'hod', nameOf.hod));
  const byMonth = new Map(grouped(view, calc, 'month').map((r) => [r.key, r]));
  const months = fyMonths(fy).map((m) => ({ label: monthText(m), ...Object.fromEntries(KEYS.map((k) => [k, byMonth.get(m)?.[k] ?? 0])) }));
  add('Monthly summary', 'Month', months);
  addTableSheet(wb, {
    sheet: 'Annual summary',
    title: `Annual summary ${fy}`,
    subtitle,
    totals: false,
    columns: [{ key: 'name', label: 'Figure', width: 40 }, { key: 'value', label: fy, type: 'money' }],
    rows: KEYS.map((k) => ({ name: LABELS[k], value: months.reduce((s, m) => s + m[k], 0) })),
  });
  addTableSheet(wb, {
    sheet: 'Travel',
    title: 'Travel',
    subtitle,
    columns: [
      { key: 'date', label: 'Booking date', type: 'date' },
      { key: 'employee', label: 'Employee', value: (t) => names.person(t.employee) },
      { key: 'project', label: 'Project', width: 36, value: (t) => names.project(t.project) },
      { key: 'purpose', label: 'Purpose', width: 36 },
      { key: 'booking', label: 'Booking amount', type: 'money' },
      { key: 'actual', label: 'Actual expense', type: 'money' },
      { key: 'counted', label: 'Counted (T)', type: 'money', value: travelAmount, edit: (t) => t.edited?.actual },
    ],
    rows: view.travel,
  });
  addTableSheet(wb, {
    sheet: 'Expenses',
    title: 'Operating expenses and other overheads',
    subtitle,
    columns: [
      { key: 'month', label: 'Month', value: (x) => monthText(x.month) },
      { key: 'kind', label: 'Type', value: (x) => (x.kind === 'opex' ? 'Operating expense' : 'Other overhead') },
      { key: 'category', label: 'Category' },
      { key: 'description', label: 'Description', width: 36 },
      { key: 'amount', label: 'Amount', type: 'money', value: (x) => (x.excluded ? 0 : x.amount), edit: (x) => x.edited?.amount },
    ],
    rows: view.expenses,
  });
  return wb;
}
