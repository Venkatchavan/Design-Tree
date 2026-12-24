// The rows behind the Excel report, the CSV of the open tab and the printed page, so all three agree.
import {
  PO_BUCKETS, activityRows, billNeedsAction, billTransactions, expensesBy, fmtDate, fmtDateTime, poChart, poNeedsAction,
  recordRef, sum, tripRef,
} from '../../lib/financeTeamRules.js';

// columns: [heading, value(record), isMoney]. A Total row is added under money columns.
function table(name, columns, records) {
  const rows = records.map((r) => columns.map(([, value]) => value(r) ?? ''));
  if (rows.length && columns.some(([, , isMoney]) => isMoney)) {
    rows.push(columns.map(([, value, isMoney], i) => (isMoney ? sum(records, value) : i === 0 ? 'Total' : '')));
  }
  return { name, header: columns.map(([label]) => label), rows };
}
const files = (r) => (r.files ?? []).map((f) => f.name).join(', ');
const groupTable = (name, label, groups) => table(name, [[label, (g) => g.name], ['Records', (g) => g.count], ['Amount (₹)', (g) => g.total, true]], groups);

const PO_COLUMNS = [
  ['PO number', (p) => p.number], ['Requested by', (p) => p.requestedByName], ['Project', (p) => p.projectName], ['Department', (p) => p.department],
  ['Vendor', (p) => p.vendorName], ['Contact', (p) => p.vendorContact], ['Phone', (p) => p.vendorPhone], ['Email', (p) => p.vendorEmail], ['GSTIN', (p) => p.gstin],
  ['Issue date', (p) => fmtDate(p.issueDate)], ['Due date', (p) => fmtDate(p.dueDate)], ['Days overdue', (p) => p.s.daysOverdue || ''],
  ['PO value (₹)', (p) => p.amount, true], ['Status', (p) => p.s.status], ['Approval status', (p) => p.approvalStatus],
  ['Vendor payment', (p) => p.paymentStatus], ['Completed on', (p) => fmtDate(p.completedOn)], ['Documents', files], ['Remarks', (p) => p.remarks],
];
export const poRegister = (name, list) => table(name, PO_COLUMNS, list);

export function poSheets(list) {
  return [
    poRegister('PO register', list),
    poRegister('Pending approval', list.filter(PO_BUCKETS.pending)),
    poRegister('Overdue', list.filter(PO_BUCKETS.overdue)),
    poRegister('Completed', list.filter(PO_BUCKETS.completed)),
    groupTable('By project', 'Project', poChart(list, 'projectName')),
    groupTable('By vendor', 'Vendor', poChart(list, 'vendorName')),
  ];
}
const activityTable = (groups) => table('Activity log', [
  ['Date and time', (a) => fmtDateTime(a.at)], ['User', (a) => a.byName], ['Reference', (a) => a.reference], ['Change', (a) => a.text],
], activityRows(groups));

// The tab currently open. `list` is the filtered POs, `shown` the rows of the register on screen.
export function poTabTables(tab, list, shown) {
  if (tab === 'summary') {
    return [
      table('Needs action', [['Why', (n) => n.title], ['PO number', (n) => n.po.number], ['Vendor', (n) => n.po.vendorName], ['Project', (n) => n.po.projectName], ['Amount (₹)', (n) => n.po.amount, true]], poNeedsAction(list)),
      groupTable('PO value by project', 'Project', poChart(list, 'projectName')),
      groupTable('PO value by vendor', 'Vendor', poChart(list, 'vendorName')),
    ];
  }
  if (tab === 'log') return [activityTable([['po', list]])];
  const names = { all: 'All purchase orders', pending: 'Pending approval', overdue: 'Overdue', completed: 'Completed' };
  return [poRegister(names[tab] ?? 'Purchase orders', shown)];
}

const TRIP_COLUMNS = [
  ['Employee', (t) => t.employeeName], ['Employee ID', (t) => t.empId], ['Project', (t) => t.projectName], ['Client', (t) => t.client], ['Department', (t) => t.department],
  ['Location', (t) => t.location], ['Purpose', (t) => t.purpose], ['Travel from', (t) => fmtDate(t.travelFrom)], ['Travel to', (t) => fmtDate(t.travelTo)],
  ['Mode', (t) => t.mode], ['Booking reference', (t) => t.bookingRef], ['Hotel', (t) => t.hotel], ['Bookings (₹)', (t) => t.v.bookings, true],
  ['Other expenses (₹)', (t) => t.v.other, true], ['Total claimed (₹)', (t) => t.v.total, true], ['Client-covered (₹)', (t) => t.v.covered, true],
  ['Advance (₹)', (t) => t.advance, true], ['To recover (₹)', (t) => t.v.recover, true], ['Payable to employee (₹)', (t) => t.v.payableDue, true],
  ['Paid through claim', (t) => t.v.linked.map((c) => c.number).join(', ')], ['Status', (t) => t.v.state], ['Pay by', (t) => (t.v.toPay ? fmtDate(t.payBy) : '')],
  ['Days overdue', (t) => t.v.daysOverdue || ''], ['Remarks', (t) => t.remarks],
];
const VERIFY_COLUMNS = [
  ['Employee', (t) => t.employeeName], ['Employee ID', (t) => t.empId], ['Trip', tripRef], ['Project', (t) => t.projectName],
  ['Bills received on', (t) => fmtDate(t.billsReceivedOn)], ['Days waiting', (t) => (t.v.billsPending ? t.v.waitDays : '')],
  ['Hardcopy', (t) => (t.hardcopyReceived ? 'Yes' : 'No')], ['Claimed (₹)', (t) => t.v.total, true], ['Verification', (t) => t.v.verification],
  ['Checks done', (t) => `${t.v.check.done} of ${t.v.check.total}`], ['Still to verify', (t) => t.v.check.left.join(', ')],
  ['Remarks', (t) => t.checks?.remarks || t.remarks], ['Documents', files],
];
const CLAIM_COLUMNS = [
  ['Claim number', (c) => c.number], ['Submitted on', (c) => fmtDate(c.submittedOn)], ['Employee', (c) => c.employeeName], ['Employee ID', (c) => c.empId],
  ['Project', (c) => c.projectName], ['Department', (c) => c.department], ['Expense type', (c) => c.expenseType], ['Description', (c) => c.description],
  ['Submitted (₹)', (c) => c.amount, true], ['Approval', (c) => c.approvalStatus], ['Approved (₹)', (c) => c.approvedAmount ?? '', true],
  ['Payment', (c) => c.paymentStatus], ['Pay by', (c) => fmtDate(c.payBy)], ['Paid on', (c) => fmtDate(c.paidOn)],
  ['Days overdue', (c) => c.v.daysOverdue || ''], ['Remarks', (c) => c.remarks],
];
const CLIENT_COLUMNS = [
  ['Reference', (c) => recordRef('client', c)], ['Raised on', (c) => fmtDate(c.raisedOn)], ['Client', (c) => c.client], ['Employee', (c) => c.employeeName],
  ['Project', (c) => c.projectName], ['Travel from', (c) => fmtDate(c.travelFrom)], ['Travel to', (c) => fmtDate(c.travelTo)],
  ['Hospitality', (c) => c.hospitality], ['Provided by client', (c) => (c.items ?? []).join(', ')], ['Eligible amount (₹)', (c) => c.eligibleAmount, true],
  ['Status', (c) => c.status], ['Approval', (c) => c.approvalStatus], ['Payment', (c) => c.paymentStatus], ['Paid on', (c) => fmtDate(c.paidOn)], ['Remarks', (c) => c.remarks],
];
const travelTable = (rows) => table('Travel expenses', TRIP_COLUMNS, rows);
const verifyTable = (rows) => table('Bill verification', VERIFY_COLUMNS, rows);
const claimTable = (rows) => table('Reimbursements', CLAIM_COLUMNS, rows);
const clientTable = (rows) => table('Client claims', CLIENT_COLUMNS, rows);
const transactionTable = (view) => table('Transactions', [
  ['Date', (x) => fmtDate(x.date)], ['Type', (x) => x.type], ['Reference', (x) => x.reference], ['Employee', (x) => x.employee],
  ['Project', (x) => x.project], ['Details', (x) => x.detail], ['Amount (₹)', (x) => x.amount],
], billTransactions(view));

// Bills waiting to be checked (and, on request, the verified ones), longest wait first.
export const verifyRows = (view, showVerified) => view.trips
  .filter((t) => t.v.billsPending || (showVerified && t.v.check.complete))
  .sort((a, b) => Number(b.v.billsPending) - Number(a.v.billsPending) || b.v.waitDays - a.v.waitDays);

export function billSheets(view) {
  return [
    travelTable(view.trips),
    verifyTable(verifyRows(view, true)),
    claimTable(view.claims),
    clientTable(view.clientClaims),
    transactionTable(view),
    groupTable('By employee', 'Employee', expensesBy(view, 'employeeName')),
    groupTable('By project', 'Project', expensesBy(view, 'projectName')),
  ];
}

// `listed` is the combined claims-and-settlements list opened from a card.
export function billTabTables(tab, view, { showVerified = false, listed = [], listName = '' } = {}) {
  if (tab === 'travel') return [travelTable(view.trips)];
  if (tab === 'verify') return [verifyTable(verifyRows(view, showVerified))];
  if (tab === 'claims') return [claimTable(view.claims)];
  if (tab === 'client') return [clientTable(view.clientClaims)];
  if (tab === 'transactions') return [transactionTable(view)];
  if (tab === 'log') return [activityTable([['trip', view.trips], ['claim', view.claims], ['client', view.clientClaims]])];
  if (tab === 'list') {
    return [table(listName, [['Type', (x) => (x.kind === 'claim' ? 'Reimbursement' : 'Travel settlement')], ['Reference', (x) => recordRef(x.kind, x.rec)],
      ['Employee', (x) => x.rec.employeeName], ['Project', (x) => x.rec.projectName], ['Amount (₹)', (x) => x.amount, true]], listed)];
  }
  return [
    table('Needs action', [['Why', (n) => n.title], ['Reference', (n) => recordRef(n.kind, n.rec)], ['Employee', (n) => n.rec.employeeName], ['Project', (n) => n.rec.projectName], ['Amount (₹)', (n) => n.amount]], billNeedsAction(view)),
    groupTable('Expenses by employee', 'Employee', expensesBy(view, 'employeeName')),
    groupTable('Expenses by project', 'Project', expensesBy(view, 'projectName')),
  ];
}

// Text that a spreadsheet would run as a formula is kept as text.
const csvCell = (v) => {
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export const toCsv = (tables) => tables
  .map((t) => [...(tables.length > 1 ? [[t.name]] : []), t.header, ...t.rows].map((row) => row.map(csvCell).join(',')).join('\r\n'))
  .join('\r\n\r\n');
