// 29 Dec 2026: the columns an Excel file can carry into Purchase Orders and Travel, Bills & Reimbursements (see ExcelImportDialog).
// A label is the heading the matching Excel report prints, so a downloaded report can be read back; calculated columns are left out.
// The server (services/financeImport.js) matches people, projects and choices by their text.
const f = (key, label, extra = {}) => ({ key, label, type: 'text', ...extra });
const date = (key, label, extra) => f(key, label, { type: 'date', ...extra });
const money = (key, label, extra) => f(key, label, { type: 'number', ...extra });

const project = f('projectName', 'Project', { aliases: ['Project name', 'Job number', 'Project code'], required: true, sample: 'Sample project' });
const employee = f('employeeName', 'Employee', { aliases: ['Employee name', 'Name'], required: true, sample: 'Anita Rao' });
const empId = f('empId', 'Employee ID', { aliases: ['Emp ID', 'Employee code'], sample: 'DT-0123' });
const department = f('department', 'Department', { sample: 'MEP' });
const remarks = f('remarks', 'Remarks');

export const PO_FIELDS = [
  f('number', 'PO number', { aliases: ['PO no', 'PO #', 'Number'], sample: '' }),
  f('requestedByName', 'Requested by', { aliases: ['Requester'], sample: 'Anita Rao' }),
  project, department,
  f('vendorName', 'Vendor', { aliases: ['Vendor name', 'Supplier'], required: true, sample: 'Core Lab Testing' }),
  f('vendorContact', 'Contact', { aliases: ['Vendor contact'], sample: 'Ravi Kumar' }),
  f('vendorPhone', 'Phone', { aliases: ['Vendor phone'], sample: '9800000000' }),
  f('vendorEmail', 'Email', { aliases: ['Vendor email'], sample: 'accounts@vendor.example' }),
  f('gstin', 'GSTIN'),
  date('issueDate', 'Issue date', { aliases: ['PO date', 'Date'], sample: '24 Dec 2026' }),
  date('dueDate', 'Due date', { sample: '15 Jan 2027' }),
  money('amount', 'PO value (₹)', { aliases: ['PO amount', 'PO value', 'Amount', 'Value'], required: true, sample: 142500 }),
  f('approvalStatus', 'Approval status', { aliases: ['Approval'], sample: 'Pending' }),
  f('paymentStatus', 'Vendor payment', { aliases: ['Payment status', 'Payment'], sample: 'Pending' }),
  date('completedOn', 'Completed on'),
  remarks,
];

export const TRIP_FIELDS = [
  employee, empId, project,
  f('client', 'Client', { sample: 'Acme Developers' }),
  department,
  f('location', 'Location', { sample: 'Hyderabad' }),
  f('purpose', 'Purpose', { aliases: ['Travel purpose'], sample: 'Site visit' }),
  date('travelFrom', 'Travel from', { sample: '10 Dec 2026' }),
  date('travelTo', 'Travel to', { sample: '12 Dec 2026' }),
  f('mode', 'Mode', { aliases: ['Travel mode'], sample: 'Flight' }),
  f('bookingRef', 'Booking reference', { aliases: ['Booking ref'] }),
  f('hotel', 'Hotel', { aliases: ['Hotel name'] }),
  money('advance', 'Advance (₹)', { aliases: ['Advance', 'Advance amount'], sample: 10000 }),
  date('advanceDate', 'Advance date'),
  money('tickets', 'Travel tickets (₹)', { aliases: ['Tickets', 'Travel tickets'], sample: 6500 }),
  money('hotelBill', 'Hotel bill (₹)', { aliases: ['Hotel bill', 'Hotel amount', 'Hotel bills'], sample: 4000 }),
  money('food', 'Food (₹)', { aliases: ['Food'], sample: 900 }),
  money('conveyance', 'Local conveyance (₹)', { aliases: ['Local conveyance', 'Conveyance'] }),
  money('cab', 'Cab (₹)', { aliases: ['Cab'], sample: 1200 }),
  money('other', 'Other supporting bills (₹)', { aliases: ['Other supporting bills', 'Other'] }),
  f('billsSubmitted', 'Bills submitted', { type: 'yesno', sample: 'Yes' }),
  f('hardcopyReceived', 'Hardcopy bills received', { type: 'yesno', aliases: ['Hardcopy'], sample: 'No' }),
  date('billsReceivedOn', 'Bills received on'),
  remarks,
];

export const CLAIM_FIELDS = [
  f('number', 'Claim number', { aliases: ['Claim no', 'Number'] }),
  date('submittedOn', 'Submitted on', { aliases: ['Date'], sample: '24 Dec 2026' }),
  employee, empId, project, department,
  f('expenseType', 'Expense type', { aliases: ['Type'], sample: 'Local conveyance' }),
  f('description', 'Description', { sample: 'Auto fare to client office' }),
  money('amount', 'Submitted (₹)', { aliases: ['Submitted amount', 'Amount'], required: true, sample: 850 }),
  f('approvalStatus', 'Approval', { aliases: ['Approval status'], sample: 'Pending' }),
  money('approvedAmount', 'Approved (₹)', { aliases: ['Approved amount'] }),
  f('paymentStatus', 'Payment', { aliases: ['Payment status'], sample: 'Pending' }),
  date('payBy', 'Pay by'),
  date('paidOn', 'Paid on'),
  remarks,
];

export const CLIENT_FIELDS = [
  f('client', 'Client', { required: true, sample: 'Acme Developers' }),
  employee, empId, project, department,
  date('travelFrom', 'Travel from', { sample: '10 Dec 2026' }),
  date('travelTo', 'Travel to', { sample: '12 Dec 2026' }),
  f('hospitality', 'Hospitality', { aliases: ['Hospitality provided'], sample: 'Yes' }),
  f('items', 'Provided by client', { aliases: ['Hospitality items'], sample: 'Accommodation, Food' }),
  money('eligibleAmount', 'Eligible amount (₹)', { aliases: ['Eligible amount'], sample: 5000 }),
  f('status', 'Status', { sample: 'Pending' }),
  f('approvalStatus', 'Approval', { aliases: ['Approval status'], sample: 'Pending' }),
  f('paymentStatus', 'Payment', { aliases: ['Payment status'], sample: 'Pending' }),
  date('paidOn', 'Paid on'),
  remarks,
];

// `key` is the kind the server routes use (/api/finance-team/<key>/import).
export const PO_TYPES = [{ key: 'po', label: 'Purchase orders', fields: PO_FIELDS }];
export const BILL_TYPES = [
  { key: 'trips', label: 'Travel expenses', fields: TRIP_FIELDS },
  { key: 'claims', label: 'Reimbursements', fields: CLAIM_FIELDS },
  { key: 'client-claims', label: 'Client claims', fields: CLIENT_FIELDS },
];
