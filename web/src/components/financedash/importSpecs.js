// What each upload reads: fields, header aliases, master-sheet letters and the row sent to the server.
import { FEE_KEYS } from '../../lib/financeCalc.js';
import { cellText, toDay, toMonth, toNumber } from './importRead.js';
import { FEE_LABEL, TEAM_LABEL } from './invoiceFields.js';
import { FEE_COLUMN, TEAM_COLUMN } from './exportMasters.js';

const text = (key, label, aliases = [], extra = {}) => ({ key, label, aliases, kind: 'text', ...extra });
const amount = (key, label, aliases = [], extra = {}) => ({ key, label, aliases, kind: 'amount', ...extra });
const day = (key, label, aliases = [], extra = {}) => ({ key, label, aliases, kind: 'day', ...extra });
const month = (key, label, aliases = [], extra = {}) => ({ key, label, aliases, kind: 'month', ...extra });

const TEAM_ALIASES = { STR: ['STR Team'], PHE: [], FIRE: [], ELE: ['ELE Team', 'Electrical Team'], HVAC: ['HVAC Team', 'MVAC Team', 'HVAC/MVAC Team'], IGBC: [], BIMSTR: [], BIMMEP: [] };
const FEE_ALIASES = { STR: ['STR Fee'], PHE: [], FIRE: [], ELE: ['Electrical Fee'], HVAC: ['HVAC Fee', 'MVAC Fee', 'HVAC/MVAC Fee'], IGBC: [], BIMSTR: [], BIMMEP: [] };

export const SALES_FIELDS = [
  text('invoiceNo', 'Invoice No.', ['Invoice Number', 'Vch No', 'Voucher No', 'Note No'], { required: true }),
  day('date', 'Invoice Date', ['Date'], { required: true }),
  text('voucherType', 'Voucher Type'),
  text('jobNo', 'JOB', ['Job No', 'Project No', 'Project Number', 'JOB No.']),
  text('projectName', 'Project Name', ['Project']),
  text('client', 'Client', ['Client Name', 'Company Name', 'Party Name', 'Particulars']),
  text('stage', 'Stage'),
  amount('invoiceAmount', 'Invoice Amount', ['Invoice Amount (with GST)', 'Gross Amount']),
  text('projectType', 'Project Type', [], { letter: 'I', required: true }),
  text('service', 'Service', ['Service Package', 'Package'], { letter: 'J', required: true }),
  amount('salesAmount', 'Sales Amount', ['Taxable Amount', 'Taxable Value'], { letter: 'L', required: true }),
  ...FEE_KEYS.map((k) => text(`team_${k}`, `${TEAM_LABEL[k]} Team`, TEAM_ALIASES[k], { letter: TEAM_COLUMN[k] })),
  ...FEE_KEYS.map((k) => amount(`fee_${k}`, FEE_LABEL[k], FEE_ALIASES[k], { letter: FEE_COLUMN[k], checkOnly: true })),
  amount('total', 'Total bIlled', ['Total Billed'], { letter: 'AC', checkOnly: true }),
  amount('reco', 'RECO', [], { letter: 'AD', checkOnly: true }),
];

export const OPEX_FIELDS = [
  month('month', 'Month', ['Date', 'Period'], { required: true }),
  text('category', 'Category', ['Ledger', 'Account', 'Head'], { required: true }),
  text('description', 'Description', ['Narration', 'Particulars', 'Line']),
  amount('amount', 'Amount', ['Debit', 'Value'], { required: true }),
  text('department', 'Department'),
  text('project', 'Project', ['Project No', 'JOB']),
  text('region', 'Region', ['Office', 'Branch']),
];

export const EMPLOYEE_FIELDS = [
  text('empId', 'Employee ID', ['Emp ID', 'Emp Code', 'Employee Code']),
  text('employee', 'Employee Name', ['Name', 'Employee']),
  month('from', 'Effective From', ['From Month', 'Month', 'Effective Month'], { required: true }),
  amount('monthly', 'Monthly Cost', ['Monthly CTC', 'Cost per Month', 'Monthly Salary'], { required: true }),
];

export const TRAVEL_FIELDS = [
  text('empId', 'Employee ID', ['Emp ID', 'Emp Code']),
  text('employee', 'Employee Name', ['Name', 'Employee']),
  day('date', 'Booking Date', ['Date', 'Travel Date'], { required: true }),
  text('jobNo', 'Project', ['Project No', 'JOB', 'Project Name']),
  text('service', 'Service'),
  text('from', 'From'),
  text('to', 'To'),
  text('purpose', 'Purpose', ['Reason']),
  text('mode', 'Mode'),
  amount('booking', 'Booking Amount', ['Booking']),
  amount('actual', 'Actual Expense', ['Actual', 'Actual Amount']),
];

// Team Wise master: E teamwise cost, F = B, G = E′, H to N the supporting departments and Director.
const PART_ALIASES = { admin: [], qaqc: ['QA/QC'], marketing: [], designMgmt: ['Design Mgmt'], qs: [], bd: ['BD'], director: ['Director', 'Director Cost'] };
const PART_LETTERS = { admin: 'H', qaqc: 'I', marketing: 'J', designMgmt: 'K', qs: 'L', bd: 'M', director: 'N' };

export const teamFields = (support) => [
  { key: 'department', label: 'Department', aliases: ['Dept'], kind: 'text' },
  { key: 'hod', label: 'Team HOD', aliases: ['Team Head', 'HOD'], kind: 'text' },
  { key: 'team', label: 'Team', aliases: ['Team Lead', 'Employee', 'Name', 'Employee Name'], kind: 'text' },
  { key: 'direct', label: 'Teamwise cost of manpower', aliases: ['Teamwise Cost', 'Cost of Manpower', 'Teamwise Cost of Man Power'], kind: 'amount', letter: 'E', required: true },
  { key: 'b', label: 'Team cost with supporting dept cost (B)', aliases: ['Team Cost with Supporting Dept Cost', 'B'], kind: 'amount', letter: 'F' },
  { key: 'ePrime', label: 'Team cost with supporting dept & mgmt cost (E)', aliases: ['Team Cost with Supporting Dept & Mgmt Cost', 'E', 'E′'], kind: 'amount', letter: 'G' },
  ...support.rows.map((r) => ({ key: r.key, label: r.name, aliases: PART_ALIASES[r.key] ?? [], kind: 'amount', letter: PART_LETTERS[r.key] })),
];

const PARSERS = { amount: toNumber, day: toDay, month: toMonth };

// One sheet row under the mapping. A value that cannot be read is passed on as typed, so the
// server's check names the problem.
export function readRow(cells, fields, map) {
  const out = {};
  for (const f of fields) {
    const raw = map[f.key] >= 0 ? cells[map[f.key]] ?? '' : '';
    const parse = PARSERS[f.kind];
    if (!parse) out[f.key] = cellText(raw);
    else {
      const value = parse(raw);
      out[f.key] = value === null || Number.isNaN(value) ? (cellText(raw) || (f.kind === 'amount' ? null : '')) : value;
    }
  }
  return out;
}

// Blank lines and the sheet's own total lines are not records.
export function dataRows(rows, headerAt, fields, map) {
  const wanted = fields.filter((f) => !f.checkOnly && map[f.key] >= 0);
  const out = [];
  for (let i = headerAt + 1; i < rows.length; i += 1) {
    const cells = rows[i];
    if (!wanted.some((f) => cellText(cells[map[f.key]]))) continue;
    if (cells.some((c) => /^(grand )?(sub ?)?total$/i.test(cellText(c)))) continue;
    out.push({ line: i + 1, values: readRow(cells, fields, map) });
  }
  return out;
}

export function salesRow(v) {
  const teams = {};
  for (const k of FEE_KEYS) if (v[`team_${k}`]) teams[k] = v[`team_${k}`];
  const { invoiceNo, date, voucherType, jobNo, projectName, client, stage, invoiceAmount, projectType, service, salesAmount } = v;
  return { invoiceNo, date, voucherType, jobNo, projectName, client, stage, invoiceAmount: invoiceAmount ?? '', projectType, service, salesAmount: salesAmount ?? '', teams };
}

export const plainRow = (v) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '' && x !== null));
