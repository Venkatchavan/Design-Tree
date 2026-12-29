// 24 Dec 2026: Travel, Bills & Reimbursements (Bills Payable Dashboard Specification).
import { TravelBooking } from '../models/TravelBooking.js';
import { ClientClaim } from '../models/finance/ClientClaim.js';
import { FinanceTrip } from '../models/finance/FinanceTrip.js';
import { Reimbursement } from '../models/finance/Reimbursement.js';
import {
  DONE, SETTLED, addLine, applyChanges, approveTrip, areaContext, checkApprovalChange, checkDoublePay, checkVersion, claimAlerts,
  clearApproval, createdLine, diff, eligibleNow, employeeFields, fail, findRecord, handle, headOfVerified, incomplete, keep, linkedTo, need, parse,
  partyFields, peekNumber, projectFields, reapprovalDue, refuseServerFields, reopenTrips, saveNumbered, sendBack, setStatus,
  settleClaim, settleClient, shape, stampApproval, store, tellMember, today, tripAbout, viewOf,
} from '../services/financeTeam.js';
import { importer } from '../services/financeImport.js';
import { EXPENSE_TYPES, checklist, fmtDate, money, tripAmounts } from '../utils/financeTeamRules.js';
import {
  claimSchema, claimUpdateSchema, clientSchema, clientUpdateSchema, decisionSchema, tripSchema, tripUpdateSchema, verifySchema,
} from '../validation/financeTeam.schema.js';

const FORWARD = { Approved: ['Paid', 'Closed'], Paid: ['Closed'] };
const LABELS = {
  employee: null, project: null, trip: null, employeeName: 'Employee', empId: 'Employee ID', projectName: 'Project', client: 'Client',
  department: 'Department', location: 'Location', purpose: 'Travel purpose', travelFrom: 'Travel from', travelTo: 'Travel to',
  mode: 'Travel mode', bookingRef: 'Booking reference', hotel: 'Hotel', advance: 'Advance amount', advanceDate: 'Advance date',
  billsSubmitted: 'Bills submitted', hardcopyReceived: 'Hardcopy bills received', billsReceivedOn: 'Bills received on',
  remarks: 'Remarks', number: 'Claim number', submittedOn: 'Submitted on', expenseType: 'Expense type', description: 'Description',
  amount: 'Submitted amount', approvalStatus: 'Approval status', approvedAmount: 'Approved amount', paymentStatus: 'Payment status',
  payBy: 'Pay by', paidOn: 'Paid on', hospitality: 'Hospitality provided', items: 'Hospitality items', eligibleAmount: 'Eligible amount',
  status: 'Status', raisedOn: 'Raised on',
  ...Object.fromEntries(EXPENSE_TYPES.flatMap(([k, label]) => [[`expenses.${k}`, label], [`checks.${k}`, `${label} checked`]])),
  'checks.originalReceived': 'Original hardcopy received', 'checks.amountMatches': 'Amount matches', 'checks.verifiedBy': 'Verified by',
  'checks.verifiedOn': 'Verification date', 'checks.remarks': 'Verification remarks',
};

// ---- lists -------------------------------------------------------------------
const lister = (Model, sort, code) => handle(async (req, res) => {
  await areaContext(req.user, 'bills');
  const [rows, nextNumber] = await Promise.all([Model.find().sort(sort).lean(), code ? peekNumber(Model, code) : undefined]);
  res.json({ items: rows.map(shape), nextNumber });
});
const getter = (Model, what) => handle(async (req, res) => {
  await areaContext(req.user, 'bills');
  res.json({ item: shape(await findRecord(Model, req.params.id, what)) });
});
export const listTrips = lister(FinanceTrip, { travelFrom: -1, createdAt: -1 });
export const getTrip = getter(FinanceTrip, 'Trip');
export const listClaims = lister(Reimbursement, { submittedOn: -1, number: -1 }, 'EC');
export const getClaim = getter(Reimbursement, 'Claim');
export const listClientClaims = lister(ClientClaim, { createdAt: -1 }, 'RC');
export const getClientClaim = getter(ClientClaim, 'Client claim');

// ---- trips -------------------------------------------------------------------
async function tripFields(body) {
  const { employeeId, projectId, projectName, client, expenses, ...out } = body;
  if (employeeId) Object.assign(out, await employeeFields(employeeId));
  const project = await projectFields(projectId, projectName);
  if (project) Object.assign(out, { project: project.project, projectName: project.projectName });
  if (client !== undefined || project?.client) out.client = client || project.client;
  for (const [k, v] of Object.entries(expenses ?? {})) if (v !== undefined) out[`expenses.${k}`] = v;
  return out;
}
function checkTrip(trip, c) {
  if (trip.travelFrom && trip.travelTo && trip.travelTo < trip.travelFrom) throw fail(400, 'Travel to cannot be before travel from.');
  if (trip.billsSubmitted && !trip.billsReceivedOn) {
    trip.billsReceivedOn = today();
    addLine(trip, c, 'Bills received on filled', { field: 'billsReceivedOn', oldValue: '', newValue: fmtDate(trip.billsReceivedOn) });
  }
}

// The make... functions save one new record. `options` is for an Excel import: dry (check only, save nothing), note (first
// history line), hold (no alert for this record) and before (called with the record just before it is saved).
async function makeTrip(c, input, options = {}) {
  const { travelBookingId, status, ...body } = parse(tripSchema, input);
  if (status === 'Approved' && !c.perms.approve) throw fail(403, 'Only the Finance Head can approve a settlement.');
  const trip = new FinanceTrip({ createdBy: c.userId, createdByName: c.name });
  for (const [k, v] of Object.entries(await tripFields(body))) trip.set(k, v);
  const used = 'That travel booking has already been copied into a trip.';
  if (travelBookingId) {
    if (!await TravelBooking.exists({ _id: travelBookingId })) throw fail(404, 'Travel booking not found.');
    if (await FinanceTrip.exists({ travelBooking: travelBookingId })) throw fail(409, used);
    trip.travelBooking = travelBookingId;
  }
  checkTrip(trip, c);
  const check = checklist(trip.toObject());
  if (DONE.includes(status)) throw incomplete(check, status);
  trip.status = status === 'In Review' || check.done > 0 ? 'In Review' : 'Pending';
  addLine(trip, c, travelBookingId ? 'Created from a DT-MIS travel booking' : createdLine(options));
  await options.before?.(trip);
  await keep(trip, options, used);
  return trip;
}

export const createTrip = handle(async (req, res) => {
  const c = await areaContext(req.user, 'bills');
  need(c, 'edit', 'You do not have permission to add trips.');
  refuseServerFields(c, req.body);
  res.status(201).json({ item: shape(await makeTrip(c, req.body)) });
});
export const importTrips = importer('trips', makeTrip);

export const updateTrip = handle(async (req, res) => {
  const c = await areaContext(req.user, 'bills');
  refuseServerFields(c, req.body);
  const { __v, status, ...body } = parse(tripUpdateSchema, req.body);
  const trip = await findRecord(FinanceTrip, req.params.id, 'Trip');
  const changes = diff(trip, await tripFields(body));
  const was = trip.status;
  const to = status !== undefined && status !== was ? status : null;
  if (changes.length) need(c, 'edit', 'You do not have permission to edit trips.');
  if (to) {
    if (SETTLED.includes(to)) need(c, 'pay', 'You do not have permission to record payments.');
    else if (to === 'Verified') need(c, 'verify', 'You do not have permission to verify bills.');
    // 29 Dec 2026: the Finance Head approves without the entry permission.
    else if (to === 'Approved') need(c, 'approve', 'Only the Finance Head can approve a settlement.');
    else need(c, 'edit', 'You do not have permission to edit trips.');
    if (!c.perms.approve) {
      if (to === 'Approved') throw fail(403, 'Only the Finance Head can approve a settlement.');
      if (['Approved', ...SETTLED].includes(was) && !FORWARD[was]?.includes(to)) throw fail(403, `Only the Finance Head can change a settlement that is ${was.toLowerCase()}.`);
    }
  }
  checkVersion(trip, __v);

  const moneyChanged = changes.some((x) => x.field === 'advance' || x.field.startsWith('expenses.'));
  if (!c.perms.approve && moneyChanged && SETTLED.includes(was)) {
    throw fail(409, `This settlement is already ${was.toLowerCase()}, so its expenses and advance cannot be changed. Record any difference as a new claim.`);
  }
  const linked = await linkedTo(trip._id);
  const wasComplete = checklist(trip.toObject()).complete;
  applyChanges(trip, c, changes, LABELS);
  checkTrip(trip, c);
  const view = viewOf(trip, linked);
  if (!c.perms.approve && moneyChanged && was === 'Approved') {
    clearApproval(trip);
    setStatus(trip, c, view.check.complete ? 'Verified' : 'In Review', 'Sent back for approval because the expenses or advance changed');
  }

  if (to) {
    if (DONE.includes(to) && !view.check.complete) throw incomplete(view.check, to);
    if (SETTLED.includes(to)) {
      if (view.payableDue > 0 && !trip.approval) throw fail(409, `This settlement is not approved yet, so it cannot be marked ${to}. It owes money to the employee and needs approval first.`);
      if (to === 'Paid' && view.linked.length && view.payable > 0) throw fail(409, `This trip is being paid through claim ${view.linked[0].number}. Record the payment on the claim.`);
      if (!trip.paidOn) trip.paidOn = today();
    } else {
      trip.paidOn = '';
      if (to === 'Approved') await approveTrip(trip, c);
      else clearApproval(trip);
    }
    setStatus(trip, c, to, `Marked ${to}`);
  } else if (!view.check.complete && DONE.includes(trip.status)) {
    clearApproval(trip);
    setStatus(trip, c, 'In Review', 'Back to In Review because the bill checklist is incomplete');
  } else if (!wasComplete && view.check.complete && ['Pending', 'In Review'].includes(trip.status)) {
    setStatus(trip, c, 'Verified', 'Bills verified');
  } else if (trip.status === 'Pending' && view.check.done > 0) {
    setStatus(trip, c, 'In Review', 'Checking started');
  }
  if (!changes.length && !to) addLine(trip, c, 'Saved with no changes');
  await store(trip);

  if (trip.status === 'Verified' && was !== 'Verified') await headOfVerified(c, trip);
  if (trip.status === 'Approved' && was !== 'Approved') await tellMember(c, trip, `Travel settlement approved: ${trip.employeeName}`, tripAbout(trip));
  res.json({ item: shape(trip) });
});

export const verifyTrip = handle(async (req, res) => {
  const c = await areaContext(req.user, 'bills');
  need(c, 'verify', 'You do not have permission to verify bills.');
  const { __v, hardcopyReceived, ...ticks } = parse(verifySchema, req.body);
  const trip = await findRecord(FinanceTrip, req.params.id, 'Trip');
  checkVersion(trip, __v);
  const was = trip.status;
  const input = Object.fromEntries(Object.entries(ticks).map(([k, v]) => [`checks.${k}`, v]));
  if (hardcopyReceived !== undefined) input.hardcopyReceived = hardcopyReceived;
  const changes = diff(trip, input);
  if (!c.perms.approve && SETTLED.includes(was) && changes.some((x) => x.field !== 'checks.remarks')) {
    throw fail(409, `This settlement is already ${was.toLowerCase()}, so its checklist can no longer be changed.`);
  }
  applyChanges(trip, c, changes, LABELS);
  const check = checklist(trip.toObject());
  if (check.complete) {
    if (['Pending', 'In Review'].includes(was)) setStatus(trip, c, 'Verified', 'Bills verified');
  } else if (DONE.includes(was)) {
    clearApproval(trip);
    setStatus(trip, c, 'In Review', 'Back to In Review because the bill checklist is incomplete');
  } else {
    setStatus(trip, c, check.done > 0 ? 'In Review' : 'Pending', 'Checklist updated');
  }
  if (!changes.length) addLine(trip, c, 'Checklist saved with no changes');
  await store(trip);
  if (trip.status === 'Verified' && was !== 'Verified') await headOfVerified(c, trip);
  res.json({ item: shape(trip) });
});

export const decideTrip = handle(async (req, res) => {
  const c = await areaContext(req.user, 'bills');
  need(c, 'approve', 'You do not have permission to approve or send back settlements.');
  const b = parse(decisionSchema, req.body);
  const trip = await findRecord(FinanceTrip, req.params.id, 'Trip');
  checkVersion(trip, b.__v);
  if (trip.status !== 'Verified') {
    throw fail(409, ['Pending', 'In Review'].includes(trip.status) ? 'The bills are not verified yet. Complete the checklist first.' : `This settlement is already ${trip.status.toLowerCase()}.`);
  }
  if (b.decision === 'approve') {
    const check = checklist(trip.toObject());
    if (!check.complete) throw incomplete(check, 'Approved');
    await approveTrip(trip, c, b.reason);
    setStatus(trip, c, 'Approved', b.reason ? `Approved: ${b.reason}` : 'Approved');
  } else {
    if (!b.reason) throw fail(400, 'Give the reason for sending it back.');
    // The member checks the amount again before it comes back.
    trip.set({ 'checks.amountMatches': false, 'checks.verifiedBy': '', 'checks.verifiedOn': '' });
    clearApproval(trip);
    setStatus(trip, c, 'In Review', `Sent back: ${b.reason}`);
  }
  await store(trip);
  const word = b.decision === 'approve' ? 'approved' : 'sent back';
  await tellMember(c, trip, `Travel settlement ${word}: ${trip.employeeName}`, [tripAbout(trip), b.reason].filter(Boolean).join(' · '));
  res.json({ item: shape(trip) });
});

async function makeClaim(c, input, options = {}) {
  const { number, reason, ...body } = parse(claimSchema, input);
  if (body.approvedAmount && !c.perms.approve) throw fail(403, 'Only the Finance Head can enter an approved amount.');
  const { out } = await partyFields(body, null, []);
  const doc = new Reimbursement({ ...out, submittedOn: out.submittedOn || today(), createdBy: c.userId, createdByName: c.name });
  checkApprovalChange(c, 'Pending', doc.approvalStatus);
  if (doc.paymentStatus !== 'Pending') need(c, 'pay', 'You do not have permission to record payments.');
  stampApproval(doc, c, doc.approvalStatus, reason);
  await settleClaim(c, doc, [{ field: 'paymentStatus' }, ...(out.approvedAmount ? [{ field: 'approvedAmount', to: out.approvedAmount }] : [])], 'Pending');
  await checkDoublePay(doc);
  addLine(doc, c, createdLine(options, `${money(doc.amount)}, ${doc.approvalStatus}`));
  await options.before?.(doc);
  await saveNumbered(Reimbursement, doc, 'EC', doc.submittedOn, number, 'Claim number', options.dry);
  if (!options.dry && !options.hold) await claimAlerts(c, doc, 'Pending', `Claim ${doc.number}`, doc.amount);
  return doc;
}

export const createClaim = handle(async (req, res) => {
  const c = await areaContext(req.user, 'bills');
  need(c, 'edit', 'You do not have permission to add claims.');
  refuseServerFields(c, req.body);
  res.status(201).json({ item: shape(await makeClaim(c, req.body)) });
});
export const importClaims = importer('claims', makeClaim);

export const updateClaim = handle(async (req, res) => {
  const c = await areaContext(req.user, 'bills');
  refuseServerFields(c, req.body);
  const { __v, number, reason, ...body } = parse(claimUpdateSchema, req.body);
  const doc = await findRecord(Reimbursement, req.params.id, 'Claim');
  const { out } = await partyFields(body, doc.toObject(), []);
  if (number && number.toUpperCase() !== doc.number) out.number = number.toUpperCase();
  const changes = diff(doc, out);
  const changed = (f) => changes.find((x) => x.field === f);
  const paymentFields = ['paymentStatus', 'paidOn'];
  if (changes.some((x) => ![...paymentFields, 'payBy'].includes(x.field))) need(c, 'edit', 'You do not have permission to edit claims.');
  if (changes.some((x) => paymentFields.includes(x.field))) need(c, 'pay', 'You do not have permission to record payments.');
  if (changed('payBy') && !c.perms.edit && !c.perms.pay) throw fail(403, 'You do not have permission to change the pay-by date.');
  if (changed('approvedAmount') && !c.perms.approve) throw fail(403, 'Only the Finance Head can enter an approved amount.');
  checkApprovalChange(c, doc.approvalStatus, changed('approvalStatus')?.to);
  checkVersion(doc, __v);
  const wasStatus = doc.approvalStatus;
  const reapprove = reapprovalDue(c, doc, changes, 'amount');
  if (out.number && await Reimbursement.exists({ number: out.number, _id: { $ne: doc._id } })) throw fail(409, `Claim number ${out.number} already exists. Use another number.`);
  applyChanges(doc, c, changes, LABELS);
  if (changed('approvalStatus')) stampApproval(doc, c, doc.approvalStatus, reason);
  if (reapprove) sendBack(c, doc);
  await settleClaim(c, doc, changes, wasStatus);
  if (changed('trip') || changed('expenseType')) await checkDoublePay(doc);
  if (!changes.length) addLine(doc, c, 'Saved with no changes');
  await store(doc, `Claim number ${doc.number} already exists. Use another number.`);
  await claimAlerts(c, doc, wasStatus, `Claim ${doc.number}`, doc.amount, reason);
  res.json({ item: shape(doc) });
});

export const decideClaim = handle(async (req, res) => {
  const c = await areaContext(req.user, 'bills');
  need(c, 'approve', 'You do not have permission to approve or reject claims.');
  const b = parse(decisionSchema, req.body);
  const doc = await findRecord(Reimbursement, req.params.id, 'Claim');
  checkVersion(doc, b.__v);
  const was = doc.approvalStatus;
  if (!['Pending', 'In Review'].includes(was)) throw fail(409, `This claim is already ${was.toLowerCase()}.`);
  const status = b.decision === 'approve' ? 'Approved' : 'Rejected';
  if (status === 'Approved' && !b.approvedAmount) throw fail(400, 'Enter the approved amount.');
  stampApproval(doc, c, status, b.reason);
  doc.approvalStatus = status;
  if (status === 'Approved') doc.approvedAmount = b.approvedAmount;
  await settleClaim(c, doc, [], was);
  const text = status === 'Approved' ? `Approved ${money(b.approvedAmount)}` : 'Rejected';
  addLine(doc, c, b.reason ? `${text}: ${b.reason}` : text, { field: 'approvalStatus', oldValue: was, newValue: status });
  await store(doc);
  await claimAlerts(c, doc, was, `Claim ${doc.number}`, doc.approvedAmount ?? doc.amount, b.reason);
  res.json({ item: shape(doc) });
});

const tripClient = ['client', 'travelFrom', 'travelTo'];

async function makeClientClaim(c, input, options = {}) {
  const { reason, ...body } = parse(clientSchema, input);
  const { out, project } = await partyFields(body, null, tripClient);
  out.client = out.client || project?.client;
  const doc = new ClientClaim({ ...out, createdBy: c.userId, createdByName: c.name });
  checkApprovalChange(c, 'Pending', doc.approvalStatus);
  if (doc.paymentStatus !== 'Pending') need(c, 'pay', 'You do not have permission to record payments.');
  stampApproval(doc, c, doc.approvalStatus, reason);
  const before = await eligibleNow([doc.trip]);
  if (out.eligibleAmount === undefined && doc.trip) {
    const trip = await FinanceTrip.findById(doc.trip).lean();
    const others = await ClientClaim.find({ trip: doc.trip }).lean();
    doc.eligibleAmount = tripAmounts(trip, [...others, doc.toObject()]).eligible;
  }
  addLine(doc, c, createdLine(options));
  await settleClient(c, doc, [{ field: 'paymentStatus' }], 'Pending', options.dry);
  await options.before?.(doc);
  await keep(doc, options, 'That client claim number already exists. Save again.');
  if (options.dry) return doc;
  await reopenTrips(c, before);
  if (!options.hold) await claimAlerts(c, doc, 'Pending', `Client claim for ${doc.client}`, doc.eligibleAmount);
  return doc;
}

export const createClientClaim = handle(async (req, res) => {
  const c = await areaContext(req.user, 'bills');
  need(c, 'edit', 'You do not have permission to add client claims.');
  refuseServerFields(c, req.body);
  res.status(201).json({ item: shape(await makeClientClaim(c, req.body)) });
});
export const importClientClaims = importer('client-claims', makeClientClaim);

export const updateClientClaim = handle(async (req, res) => {
  const c = await areaContext(req.user, 'bills');
  refuseServerFields(c, req.body);
  const { __v, reason, ...body } = parse(clientUpdateSchema, req.body);
  const doc = await findRecord(ClientClaim, req.params.id, 'Client claim');
  const { out } = await partyFields(body, doc.toObject(), tripClient);
  const changes = diff(doc, out);
  const changed = (f) => changes.find((x) => x.field === f);
  const paymentFields = ['paymentStatus', 'paidOn'];
  if (changes.some((x) => !paymentFields.includes(x.field))) need(c, 'edit', 'You do not have permission to edit client claims.');
  if (changes.some((x) => paymentFields.includes(x.field))) need(c, 'pay', 'You do not have permission to record payments.');
  checkApprovalChange(c, doc.approvalStatus, changed('approvalStatus')?.to);
  checkVersion(doc, __v);
  const wasStatus = doc.approvalStatus;
  const reapprove = reapprovalDue(c, doc, changes, 'eligibleAmount');
  const before = await eligibleNow([doc.trip, changed('trip')?.to]);
  applyChanges(doc, c, changes, LABELS);
  if (changed('approvalStatus')) stampApproval(doc, c, doc.approvalStatus, reason);
  if (reapprove) sendBack(c, doc);
  await settleClient(c, doc, changes, wasStatus);
  if (!changes.length) addLine(doc, c, 'Saved with no changes');
  await store(doc, 'That client claim number already exists. Save again.');
  await reopenTrips(c, before);
  await claimAlerts(c, doc, wasStatus, `Client claim for ${doc.client}`, doc.eligibleAmount, reason);
  res.json({ item: shape(doc) });
});

export const decideClientClaim = handle(async (req, res) => {
  const c = await areaContext(req.user, 'bills');
  need(c, 'approve', 'You do not have permission to approve or reject client claims.');
  const b = parse(decisionSchema, req.body);
  const doc = await findRecord(ClientClaim, req.params.id, 'Client claim');
  checkVersion(doc, b.__v);
  const was = doc.approvalStatus;
  if (!['Pending', 'In Review'].includes(was)) throw fail(409, `This client claim is already ${was.toLowerCase()}.`);
  const status = b.decision === 'approve' ? 'Approved' : 'Rejected';
  stampApproval(doc, c, status, b.reason);
  doc.approvalStatus = status;
  addLine(doc, c, b.reason ? `${status}: ${b.reason}` : status, { field: 'approvalStatus', oldValue: was, newValue: status });
  await store(doc);
  await claimAlerts(c, doc, was, `Client claim for ${doc.client}`, doc.eligibleAmount, b.reason);
  res.json({ item: shape(doc) });
});
