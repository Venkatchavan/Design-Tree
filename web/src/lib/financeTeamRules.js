// 24 Dec 2026: shared rules for Purchase Order Management and Travel, Bills & Reimbursements.
// Kept byte-identical in api/src/utils and web/src/lib. No imports.
export const DEPARTMENTS = ['Structural', 'MEP', 'Plumbing & Fire', 'BIM', 'Admin'];
export const APPROVAL_STATUSES = ['Pending', 'In Review', 'Approved', 'Rejected'];
export const PO_PAYMENTS = ['Pending', 'Raised', 'Paid', 'Closed'];
export const CLAIM_PAYMENTS = ['Pending', 'Paid'];
export const TRIP_STATUSES = ['Pending', 'In Review', 'Verified', 'Approved', 'Paid', 'Closed'];
export const CLIENT_STATUSES = ['Pending', 'Raised', 'Closed'];
export const TRAVEL_MODES = ['Flight', 'Train', 'Bus', 'Car', 'Other'];
// [key, label, wording in "still to verify"]
export const EXPENSE_TYPES = [
  ['tickets', 'Travel tickets', 'travel tickets'], ['hotel', 'Hotel', 'hotel bills'], ['food', 'Food', 'food bills'],
  ['conveyance', 'Local conveyance', 'local conveyance'], ['cab', 'Cab', 'cab bills'], ['other', 'Other supporting bills', 'other supporting bills'],
];
export const CLAIM_TYPES = ['Travel balance', 'Local conveyance', 'Food', 'Accommodation', 'Printing & stationery', 'Site expenses', 'Communication', 'Other'];
// Trip expense types a client "already provided" for each hospitality choice.
export const HOSPITALITY = { Accommodation: ['hotel'], Food: ['food'], 'Local Transport': ['conveyance', 'cab'], Other: ['other'] };
export const DEFAULT_LIMITS = { poApprovalDays: 3, claimApprovalDays: 3, billVerifyDays: 5, paymentDays: 7 };
export const PO_STATUS_FILTERS = ['Pending approval', 'Open', 'Awaiting payment', 'Overdue', 'Completed', 'Rejected'];
export const BILL_STATUS_FILTERS = ['Pending verification', 'Pending approval', 'Awaiting payment', 'Overdue payment', 'Paid / closed'];
export const FILE_TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

// ---- money and days (calendar days are 'YYYY-MM-DD' strings in IST) --------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const num = (v) => Number(v) || 0;
export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const sum = (list, fn) => round2(list.reduce((total, x) => total + num(fn(x)), 0));
export const money = (n) => `${num(n) < 0 ? '-' : ''}₹${Math.abs(num(n)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const istDay = (at = new Date()) => new Date(new Date(at).getTime() + 19800000).toISOString().slice(0, 10);
export const daysBetween = (from, to) => (from && to ? Math.round((Date.parse(to) - Date.parse(from)) / 86400000) : 0);
export const addDays = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
export const fmtDate = (day) => (day ? `${day.slice(8, 10)} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}` : '');
export function fmtDateTime(at) {
  if (!at) return '';
  const ist = new Date(new Date(at).getTime() + 19800000).toISOString();
  const hour = Number(ist.slice(11, 13));
  return `${fmtDate(ist.slice(0, 10))}, ${String(hour % 12 || 12).padStart(2, '0')}:${ist.slice(14, 16)} ${hour < 12 ? 'am' : 'pm'}`;
}
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// Financial year runs April to March: 2026-12-24 -> '26-27'.
export function fyCode(day) {
  const start = Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) >= 4 ? 0 : 1);
  return `${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
}
export const refPrefix = (code, day) => `DT/${code}/${fyCode(day)}/`;
const same = (a, b) => !!a && !!b && String(a) === String(b);
const has = (text, q) => String(text ?? '').toLowerCase().includes(q);
const inRange = (day, f) => (!f.from || (!!day && day >= f.from)) && (!f.to || (!!day && day <= f.to));
export function totalsBy(list, nameOf, valueOf) {
  const map = new Map();
  for (const x of list) {
    const name = nameOf(x) || 'Not recorded';
    const row = map.get(name) ?? { name, count: 0, total: 0 };
    row.count += 1;
    row.total = round2(row.total + num(valueOf(x)));
    map.set(name, row);
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

// ---- purchase orders -------------------------------------------------------
export function poState(po, today, limits = DEFAULT_LIMITS) {
  const approved = po.approvalStatus === 'Approved';
  const rejected = po.approvalStatus === 'Rejected';
  const pending = !approved && !rejected;
  const completed = approved && (!!po.completedOn || po.paymentStatus === 'Closed');
  const open = approved && !completed;
  const daysOverdue = po.dueDate && (pending || open) ? Math.max(0, daysBetween(po.dueDate, today)) : 0;
  const waitDays = pending ? Math.max(0, daysBetween(po.issueDate, today)) : 0;
  return {
    approved, rejected, pending, open, completed, daysOverdue, overdue: daysOverdue > 0, waitDays,
    waitingLong: pending && waitDays > limits.poApprovalDays,
    awaitingPayment: approved && ['Pending', 'Raised'].includes(po.paymentStatus),
    status: rejected ? 'Rejected' : completed ? 'Completed' : approved ? 'Open' : 'Pending approval',
  };
}
export const withPoState = (pos, today, limits) => pos.map((po) => ({ ...po, s: poState(po, today, limits) }));

export const PO_BUCKETS = {
  all: () => true, pending: (p) => p.s.pending, open: (p) => p.s.open, overdue: (p) => p.s.overdue,
  awaiting: (p) => p.s.awaitingPayment, completed: (p) => p.s.completed, rejected: (p) => p.s.rejected,
};
const PO_STATUS_BUCKET = { 'Pending approval': 'pending', Open: 'open', 'Awaiting payment': 'awaiting', Overdue: 'overdue', Completed: 'completed', Rejected: 'rejected' };

export function filterPos(list, f = {}) {
  const q = String(f.q ?? '').trim().toLowerCase();
  return list.filter((p) => inRange(p.issueDate, f)
    && (!f.project || p.projectName === f.project) && (!f.vendor || p.vendorName === f.vendor)
    && (!f.requestedBy || p.requestedByName === f.requestedBy)
    && (!f.status || PO_BUCKETS[PO_STATUS_BUCKET[f.status]]?.(p))
    && (!q || [p.number, p.vendorName, p.projectName, p.department, p.requestedByName, p.vendorContact, p.gstin, p.amount, money(p.amount), p.remarks]
      .some((x) => has(x, q))));
}

export function poCards(list) {
  const card = (key, label, note, tone) => {
    const rows = list.filter(PO_BUCKETS[key]);
    return { key, label, note, tone, count: rows.length, total: sum(rows, (p) => p.amount) };
  };
  return [
    card('all', 'All purchase orders', 'Total PO value'),
    card('pending', 'Pending approval', `${list.filter((p) => p.s.waitingLong).length} waiting beyond the approval limit`),
    card('open', 'Approved, open', 'Work or delivery in progress'),
    card('overdue', 'Overdue', 'Past the due date', 'rust'),
    card('awaiting', 'Awaiting payment', 'Approved, vendor not paid'),
    card('completed', 'Completed', 'Work or delivery done'),
  ];
}

// Most urgent first; each PO appears once, under its most urgent reason.
export function poNeedsAction(list) {
  const groups = [
    [(p) => p.s.overdue, (p) => `Overdue by ${plural(p.s.daysOverdue, 'day')}`, (p) => p.s.daysOverdue, 'rust'],
    [(p) => p.s.waitingLong, (p) => `Pending approval · ${plural(p.s.waitDays, 'day')}`, (p) => p.s.waitDays, 'rust'],
    [(p) => p.s.pending, (p) => `Pending approval · ${plural(p.s.waitDays, 'day')}`, (p) => p.s.waitDays, 'amber'],
    [(p) => p.s.awaitingPayment, (p) => `Vendor payment ${p.paymentStatus === 'Raised' ? 'raised, not paid' : 'not raised'}`, () => 0, 'amber'],
    [(p) => p.s.open && !p.dueDate, () => 'Approved, no due date', () => 0, 'amber'],
  ];
  const seen = new Set();
  const out = [];
  for (const [test, title, rank, tone] of groups) {
    for (const p of list.filter((x) => !seen.has(x) && test(x)).sort((a, b) => rank(b) - rank(a))) {
      seen.add(p);
      out.push({ po: p, tone, title: title(p) });
    }
  }
  return out;
}
export const poChart = (list, key) => totalsBy(list.filter((p) => !p.s.rejected), (p) => p[key], (p) => p.amount);

// ---- trips, claims, client claims -----------------------------------------
export function tripAmounts(trip, clientClaims = []) {
  const e = trip.expenses ?? {};
  const keys = new Set(clientClaims.filter((c) => c.hospitality === 'Yes' && same(c.trip, trip._id))
    .flatMap((c) => (c.items ?? []).flatMap((i) => HOSPITALITY[i] ?? [])));
  const total = sum(EXPENSE_TYPES, ([k]) => e[k]);
  const covered = sum([...keys], (k) => e[k]);
  const bookings = round2(num(e.tickets) + num(e.hotel));
  const eligible = round2(total - covered);
  const balance = round2(num(trip.advance) - eligible);
  return { bookings, other: round2(total - bookings), total, covered, eligible, balance, recover: Math.max(0, balance), payable: Math.max(0, -balance) };
}
// A claim linked to a trip replaces the trip's payable balance (no double payment).
export const linkedClaims = (trip, claims = []) => claims.filter((c) => same(c.trip, trip._id) && c.approvalStatus !== 'Rejected');

export function checklist(trip) {
  const ticks = trip.checks ?? {};
  const items = EXPENSE_TYPES.filter(([k]) => num(trip.expenses?.[k]) > 0)
    .map(([key, label, short]) => ({ key, label, done: !!ticks[key], left: `${short} unchecked` }));
  items.push(
    { key: 'hardcopyReceived', label: 'Hardcopy bills received', done: !!trip.hardcopyReceived, left: 'hardcopy not received' },
    { key: 'originalReceived', label: 'Original hardcopy received', done: !!ticks.originalReceived, left: 'original not confirmed' },
    { key: 'amountMatches', label: 'Bill amount matches the submitted amount', done: !!ticks.amountMatches, left: 'amount match not confirmed' },
    { key: 'verifiedBy', label: 'Verified by', done: !!ticks.verifiedBy, left: 'verifier blank' },
    { key: 'verifiedOn', label: 'Verification date', done: !!ticks.verifiedOn, left: 'verification date blank' },
  );
  const done = items.filter((i) => i.done).length;
  const left = items.filter((i) => !i.done).map((i) => i.left);
  if (!trip.billsSubmitted) left.unshift('bills not submitted');
  return { items, done, total: items.length, left, complete: !!trip.billsSubmitted && done === items.length };
}

export function tripView(trip, { claims = [], clientClaims = [] }, today, limits = DEFAULT_LIMITS) {
  const amounts = tripAmounts(trip, clientClaims);
  const linked = linkedClaims(trip, claims);
  const check = checklist(trip);
  const payableDue = linked.length ? 0 : amounts.payable;
  const billsPending = !!trip.billsSubmitted && !check.complete;
  const waitDays = billsPending ? Math.max(0, daysBetween(trip.billsReceivedOn, today)) : 0;
  const toPay = trip.status === 'Approved' && payableDue > 0;
  return {
    ...amounts, linked, check, payableDue, billsPending, waitDays, toPay,
    verification: check.complete ? 'Verified' : check.done ? 'In Review' : 'Pending',
    waitingLong: billsPending && waitDays > limits.billVerifyDays,
    pendingApproval: trip.status === 'Verified',
    daysOverdue: toPay && trip.payBy ? Math.max(0, daysBetween(trip.payBy, today)) : 0,
    paid: ['Paid', 'Closed'].includes(trip.status),
    state: trip.status === 'Pending' && !trip.billsSubmitted ? 'Bills awaited' : trip.status,
  };
}

export function claimView(claim, today, limits = DEFAULT_LIMITS) {
  const approved = claim.approvalStatus === 'Approved';
  const pendingApproval = ['Pending', 'In Review'].includes(claim.approvalStatus);
  const paid = claim.paymentStatus === 'Paid';
  const toPay = approved && !paid;
  const waitDays = pendingApproval ? Math.max(0, daysBetween(claim.submittedOn, today)) : 0;
  return {
    approved, pendingApproval, paid, toPay, waitDays,
    waitingLong: pendingApproval && waitDays > limits.claimApprovalDays,
    cost: approved ? num(claim.approvedAmount) : num(claim.amount),
    daysOverdue: toPay && claim.payBy ? Math.max(0, daysBetween(claim.payBy, today)) : 0,
  };
}
export const clientView = (c) => ({ raised: c.status !== 'Pending', paid: c.paymentStatus === 'Paid' || c.status === 'Closed', pendingApproval: c.approvalStatus === 'In Review' });

export function billsView({ trips = [], claims = [], clientClaims = [] }, today, limits = DEFAULT_LIMITS) {
  return {
    trips: trips.map((t) => ({ ...t, v: tripView(t, { claims, clientClaims }, today, limits) })),
    claims: claims.map((c) => ({ ...c, v: claimView(c, today, limits) })),
    clientClaims: clientClaims.map((c) => ({ ...c, v: clientView(c) })),
  };
}

export const tripRef = (t) => [t.location || 'Trip', fmtDate(t.travelFrom)].filter(Boolean).join(', ');
export const recordRef = (kind, r) => (kind === 'trip' ? tripRef(r) : kind === 'claim' ? r.number : r.number || 'Not raised');

const BILL_STATUS_TEST = {
  'Pending verification': (r) => !!r.v.billsPending,
  'Pending approval': (r, kind) => kind !== 'client' && r.v.pendingApproval,
  'Awaiting payment': (r) => !!r.v.toPay,
  'Overdue payment': (r) => r.v.daysOverdue > 0,
  'Paid / closed': (r) => r.v.paid,
};
export function filterBills(view, f = {}) {
  const q = String(f.q ?? '').trim().toLowerCase();
  const keep = (kind, dayKey, fields) => (r) => inRange(r[dayKey], f)
    && (!f.employee || r.employeeName === f.employee) && (!f.project || r.projectName === f.project)
    && (!f.department || r.department === f.department)
    && (!f.status || !!BILL_STATUS_TEST[f.status]?.(r, kind))
    && (!q || fields.some((k) => has(r[k], q)));
  return {
    trips: view.trips.filter(keep('trip', 'travelFrom', ['employeeName', 'empId', 'projectName', 'client', 'location', 'purpose', 'bookingRef', 'remarks'])),
    claims: view.claims.filter(keep('claim', 'submittedOn', ['employeeName', 'empId', 'number', 'projectName', 'description', 'remarks'])),
    clientClaims: view.clientClaims.filter(keep('client', 'travelFrom', ['employeeName', 'empId', 'number', 'projectName', 'client', 'remarks'])),
  };
}

// Claims and travel settlements in one list: what needs approval, what is to be paid, what is late.
export function payables({ trips, claims }) {
  const line = (kind, rec, amount) => ({ kind, rec, amount });
  return {
    pending: [
      ...claims.filter((c) => c.v.pendingApproval).map((c) => line('claim', c, c.amount)),
      ...trips.filter((t) => t.v.pendingApproval).map((t) => line('trip', t, t.v.linked.length ? 0 : t.v.total)),
    ],
    topay: [
      ...claims.filter((c) => c.v.toPay).map((c) => line('claim', c, c.approvedAmount)),
      ...trips.filter((t) => t.v.toPay).map((t) => line('trip', t, t.v.payableDue)),
    ],
    overdue: [
      ...claims.filter((c) => c.v.daysOverdue > 0).map((c) => line('claim', c, c.approvedAmount)),
      ...trips.filter((t) => t.v.daysOverdue > 0).map((t) => line('trip', t, t.v.payableDue)),
    ],
  };
}

export function billCards(view) {
  const p = payables(view);
  const split = (rows) => `${plural(rows.filter((x) => x.kind === 'claim').length, 'claim')} · ${plural(rows.filter((x) => x.kind === 'trip').length, 'settlement')}`;
  const toVerify = view.trips.filter((t) => t.v.billsPending);
  const card = (key, label, rows, value, note, tone) => ({ key, label, count: rows.length, total: sum(rows, value), note, tone });
  return [
    card('travel', 'Travel expenses', view.trips, (t) => t.v.total, 'Claimed across trips'),
    card('verify', 'Bills pending verification', toVerify, (t) => t.v.total, `${toVerify.filter((t) => t.v.waitingLong).length} waiting beyond the limit`),
    card('claims', 'Reimbursement claims', view.claims, (c) => c.amount, 'Submitted by employees'),
    card('pending', 'Pending approval', p.pending, (x) => x.amount, split(p.pending)),
    card('topay', 'Approved, to be paid', p.topay, (x) => x.amount, split(p.topay)),
    card('overdue', 'Overdue payments', p.overdue, (x) => x.amount, split(p.overdue), 'rust'),
  ];
}

// Overdue payments, then waiting too long, other approvals, no bills, coming due, client claims to raise.
export function billNeedsAction(view) {
  const p = payables(view);
  const item = (tone, title, kind, rec, amount, action, rank = 0) => ({ tone, title, kind, rec, amount, action, rank });
  const byRank = (list) => list.sort((a, b) => b.rank - a.rank);
  const verify = (t, tone) => item(tone, `Bills pending verification · ${plural(t.v.waitDays, 'day')}`, 'trip', t, t.v.total, 'Verify', t.v.waitDays);
  const approve = (c, tone) => item(tone, `Reimbursement pending approval · ${plural(c.v.waitDays, 'day')}`, 'claim', c, c.amount, 'Open', c.v.waitDays);
  return [
    ...byRank(p.overdue.map((x) => item('rust', `${x.kind === 'claim' ? 'Reimbursement' : 'Travel settlement'} payment overdue by ${plural(x.rec.v.daysOverdue, 'day')}`, x.kind, x.rec, x.amount, 'Update', x.rec.v.daysOverdue))),
    ...byRank([
      ...view.trips.filter((t) => t.v.waitingLong).map((t) => verify(t, 'rust')),
      ...view.claims.filter((c) => c.v.waitingLong).map((c) => approve(c, 'rust')),
    ]),
    ...view.trips.filter((t) => t.v.billsPending && !t.v.waitingLong).map((t) => verify(t, 'amber')),
    ...view.claims.filter((c) => c.v.pendingApproval && !c.v.waitingLong).map((c) => approve(c, 'amber')),
    ...view.trips.filter((t) => t.v.pendingApproval).map((t) => item('amber', 'Verified settlement pending approval', 'trip', t, t.v.linked.length ? 0 : t.v.total, 'Open')),
    ...view.trips.filter((t) => !t.billsSubmitted && !t.v.paid).map((t) => item('amber', 'Bills not submitted yet', 'trip', t, t.advance, 'Update')),
    ...p.topay.filter((x) => !x.rec.v.daysOverdue).map((x) => item('amber', `${x.kind === 'claim' ? 'Reimbursement' : 'Travel settlement'} payment due${x.rec.payBy ? ` ${fmtDate(x.rec.payBy)}` : ''}`, x.kind, x.rec, x.amount, 'Update')),
    ...view.clientClaims.filter((c) => c.status === 'Pending').map((c) => item('amber', 'Client claim not yet raised', 'client', c, c.eligibleAmount, 'Open')),
  ];
}

// Trip totals plus claims that are not part of a trip; rejected claims are left out.
export function expensesBy(view, key) {
  const rows = [
    ...view.trips.map((t) => ({ name: t[key], value: t.v.total })),
    ...view.claims.filter((c) => !c.trip && c.approvalStatus !== 'Rejected').map((c) => ({ name: c[key], value: c.v.cost })),
  ].filter((r) => r.value > 0);
  return totalsBy(rows, (r) => r.name, (r) => r.value);
}

// Every advance, bill, claim and payment as its own line, newest first.
export function billTransactions(view) {
  const out = [];
  const add = (date, type, kind, r, amount, detail) => out.push({
    date: date || '', type, kind, id: r._id, reference: recordRef(kind, r), employee: r.employeeName, project: r.projectName, amount: num(amount), detail,
  });
  for (const t of view.trips) {
    if (num(t.advance) > 0) add(t.advanceDate || t.travelFrom, 'Advance', 'trip', t, t.advance, 'Travel advance');
    for (const [k, label] of EXPENSE_TYPES) if (num(t.expenses?.[k]) > 0) add(t.billsReceivedOn || t.travelFrom, 'Bill', 'trip', t, t.expenses[k], label);
    if (t.v.paid && !t.v.linked.length && t.v.balance !== 0) {
      add(t.paidOn, 'Payment', 'trip', t, Math.abs(t.v.balance), t.v.balance > 0 ? 'Recovered from employee' : 'Paid to employee');
    }
  }
  for (const c of view.claims) {
    add(c.submittedOn, 'Claim', 'claim', c, c.amount, c.expenseType);
    if (c.v.paid) add(c.paidOn, 'Payment', 'claim', c, c.approvedAmount, 'Reimbursement paid');
  }
  for (const c of view.clientClaims) {
    add(c.raisedOn || c.travelFrom, 'Client claim', 'client', c, c.eligibleAmount, `${c.client} · ${c.status === 'Pending' ? 'to be raised' : c.status.toLowerCase()}`);
    if (c.paymentStatus === 'Paid') add(c.paidOn, 'Payment', 'client', c, c.eligibleAmount, 'Received from client');
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

// ---- history ---------------------------------------------------------------
export const historyText = (h) => (h.field ? `${h.action}: ${h.oldValue || 'blank'} → ${h.newValue || 'blank'}` : h.action);
export function activityRows(groups) {
  return groups.flatMap(([kind, list]) => list.flatMap((r) => (r.history ?? []).map((h, i) => ({
    at: h.at, order: i, byName: h.byName, kind, id: r._id, reference: kind === 'po' ? r.number : recordRef(kind, r), text: historyText(h),
  })))).sort((a, b) => String(b.at).localeCompare(String(a.at)) || b.order - a.order);
}
