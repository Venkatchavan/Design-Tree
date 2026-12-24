// Section navigation of the page (section 4 of the specification).
export const SECTIONS = [
  { key: 'dashboard', label: 'Management Dashboard' },
  { key: 'consolidated', label: 'Consolidated Report' },
  { key: 'revenue', label: 'Revenue & Billing', tabs: [['orders', 'Salesforce Billing Data'], ['project', 'Project-wise'], ['service', 'Service-wise'], ['stage', 'Stage-wise'], ['invoices', 'Invoice-wise (Sales Distribution)'], ['teamfee', 'Team-wise Fee'], ['pending', 'Pending Billing'], ['notes', 'Credit / Debit Notes'], ['region', 'Region-wise Revenue'], ['feelog', 'Fee Edit Log']] },
  { key: 'manpower', label: 'Manpower Cost', tabs: [['department', 'Department-wise'], ['hod', 'Team Head-wise'], ['team', 'Team-wise (Lead)'], ['project', 'Project-wise'], ['working', 'Team Cost Working (B)'], ['supporting', 'Supporting Dept Cost'], ['management', 'Management Supporting Cost'], ['total', 'Total Manpower Cost'], ['region', 'Region-wise Cost'], ['employees', 'Employees'], ['allocations', 'Allocations']] },
  { key: 'travel', label: 'Travel Management', tabs: [['bookings', 'Travel bookings (DT-MIS)'], ['employee', 'Employee-wise'], ['project', 'Project-wise'], ['service', 'Service-wise']] },
  { key: 'opex', label: 'Operating Expenses', tabs: [['entries', 'Expense Entries'], ['category', 'Category × Month'], ['region', 'Region-wise Admin & Operating'], ['allocation', 'Department / Project Allocation']] },
  { key: 'overheads', label: 'Other Overheads' },
  { key: 'profitability', label: 'Profitability', tabs: [['department', 'Department'], ['service', 'Service'], ['project', 'Project'], ['team', 'Team'], ['monthly', 'Monthly comparison'], ['annual', 'Annual comparison'], ['trend', 'Revenue vs Expenditure']] },
  { key: 'recon', label: 'Data Reconciliation', hideDept: true, tabs: [['controls', 'Control totals'], ['exceptions', 'Exceptions'], ['sources', 'Records by source'], ['adjustments', 'Manual adjustments']] },
  { key: 'import', label: 'Import & Export', tabs: [['sales', 'Sales Distribution upload & check', 'edit'], ['teamcost', 'Team Cost (B) upload & check', 'edit'], ['other', 'Other uploads', 'edit'], ['export', 'Export Centre']] },
  { key: 'audit', label: 'Audit Trail', hideDept: true },
  { key: 'settings', label: 'Settings & Access', hideDept: true, tabs: [['masters', 'Masters'], ['roles', 'Roles'], ['snapshots', 'Monthly snapshots'], ['calculation', 'Calculation logic'], ['sources', 'Data sources']] },
];

export function sectionsFor(level) {
  return SECTIONS
    .filter((s) => !(s.hideDept && level === 'dept'))
    .map((s) => (s.tabs ? { ...s, tabs: s.tabs.filter((t) => t[2] !== 'edit' || level === 'admin' || level === 'finance') } : s));
}
