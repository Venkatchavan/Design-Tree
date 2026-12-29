// 24 Dec 2026: shared server pieces for Purchase Order Management and Travel, Bills & Reimbursements:
// access, errors, history lines, numbering, DT-MIS references, approval rules and alerts.
import { Counter } from '../models/Counter.js';
import { Employee } from '../models/Employee.js';
import { notify } from '../models/Notification.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { ClientClaim } from '../models/finance/ClientClaim.js';
import { FinanceTrip } from '../models/finance/FinanceTrip.js';
import { Reimbursement } from '../models/finance/Reimbursement.js';
import { financeAccess, getTeamConfig } from '../utils/financeAccess.js';
import { DEFAULT_LIMITS, addDays, fmtDate, istDay, money, refPrefix, tripAmounts, tripRef, tripView } from '../utils/financeTeamRules.js';

export const fail = (status, message) => Object.assign(new Error(message), { status, expected: true });
export const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err?.expected) return res.status(err.status).json({ message: err.message });
    if (err?.name === 'VersionError') return res.status(409).json({ message: STALE });
    return next(err);
  }
  return undefined;
};
export const DONE = ['Verified', 'Approved', 'Paid', 'Closed'];
export const SETTLED = ['Paid', 'Closed'];
export const STALE = 'This record was changed by someone else. Reload and try again.';
const OID = /^[0-9a-fA-F]{24}$/;
export const id = (v) => String(v?._id ?? v ?? '');
export const today = () => istDay();
export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const empName = (e) => [e?.firstName, e?.middleName, e?.lastName].filter(Boolean).join(' ').trim() || e?.empId || '';
const NO_ACCESS = { po: 'You do not have access to purchase orders.', bills: 'You do not have access to travel, bills and claims.' };

export function parse(schema, body) {
  const r = schema.safeParse(body ?? {});
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  if (issue.code === 'unrecognized_keys') throw fail(400, `These fields cannot be set: ${issue.keys.join(', ')}.`);
  throw fail(400, issue.message);
}

// ---- access ------------------------------------------------------------------
export async function userContext(user) {
  const [access, me] = await Promise.all([financeAccess(user), User.findById(user.id).select('name').lean()]);
  return { access, userId: id(user.id), name: me?.name || user.email };
}
export async function areaContext(user, area) {
  const c = await userContext(user);
  const perms = c.access.team?.[area];
  if (!perms) throw fail(403, NO_ACCESS[area]);
  return { ...c, perms, area };
}
export function need(c, permission, message) {
  if (!c.perms[permission]) throw fail(403, message);
}
export const limitsOf = async () => ({ ...DEFAULT_LIMITS, ...(await getTeamConfig()).limits });

// Approval details are only ever written by the server.
const SERVER_FIELDS = ['approval', 'approvedBy', 'approvedByName', 'approvedAt', 'approvedOn', 'decision', 'history'];
export function refuseServerFields(c, body) {
  const sent = SERVER_FIELDS.filter((k) => body && k in body);
  if (sent.length && !c.perms.approve) throw fail(403, `You cannot set ${sent.join(', ')}. Approvals are recorded by the Finance Head through Review.`);
}

// ---- records -----------------------------------------------------------------
export async function findRecord(Model, recordId, what) {
  const doc = OID.test(String(recordId)) ? await Model.findById(recordId) : null;
  if (!doc) throw fail(404, `${what} not found.`);
  return doc;
}
export function checkVersion(doc, version) {
  if (version !== undefined && doc.__v !== version) throw fail(409, STALE);
}
export async function store(doc, duplicate) {
  try {
    await doc.save();
  } catch (err) {
    if (err?.code === 11000 && duplicate) throw fail(409, duplicate);
    throw err;
  }
}
// A dry run checks the record the way a save would and saves nothing.
export const keep = (doc, options, duplicate) => (options.dry ? doc.validate() : store(doc, duplicate));
export function shape(doc) {
  const o = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  o.files = (o.files ?? []).map((f) => ({ _id: f._id, name: f.name, size: f.size, type: f.type, at: f.at, byName: f.byName }));
  return o;
}

// ---- history (append only) ----------------------------------------------------
const MONEY_FIELDS = /amount|advance|^expenses\./i;
const show = (field, v) => {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'number' && MONEY_FIELDS.test(field)) return money(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return fmtDate(String(v));
  return String(v).slice(0, 500);
};
export const addLine = (doc, c, action, extra = {}) => doc.history.push({ at: new Date(), by: c.userId, byName: c.name, action, ...extra });
// The first history line. An import writes "Imported from <file> (...)" where a normal save writes "Created (...)".
export const createdLine = (options, detail) => `${options.note ?? 'Created'}${detail ? ` (${detail})` : ''}`;

const plain = (v) => (v && typeof v.toObject === 'function' ? v.toObject() : v);
const equal = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
// The fields in `input` that differ from the record, as [{ field, from, to }].
export function diff(doc, input) {
  return Object.entries(input)
    .map(([field, to]) => ({ field, to, from: plain(doc.get(field)) }))
    .filter((c) => !equal(Array.isArray(c.from) ? [...c.from] : c.from && typeof c.from === 'object' ? String(c.from) : c.from, c.to));
}
export function applyChanges(doc, c, changes, labels) {
  for (const { field, from, to } of changes) {
    doc.set(field, to);
    // Ids are not worth reading in the log; the name beside them is.
    if (labels[field] === null) continue;
    addLine(doc, c, `${labels[field] ?? field} changed`, { field, oldValue: show(field, from), newValue: show(field, to) });
  }
}

// ---- reference numbers ----------------------------------------------------------
async function highest(Model, prefix) {
  const rows = await Model.find({ number: new RegExp(`^${escapeRegex(prefix)}\\d+$`) }).select('number').lean();
  return rows.reduce((max, r) => Math.max(max, Number(r.number.slice(prefix.length)) || 0), 0);
}
const counterName = (prefix) => `finance-${prefix}`;
const numberOf = (prefix, seq) => `${prefix}${String(seq).padStart(4, '0')}`;
export async function peekNumber(Model, code, day = today()) {
  const prefix = refPrefix(code, day);
  const [counter, max] = await Promise.all([Counter.findOne({ name: counterName(prefix) }).lean(), highest(Model, prefix)]);
  return numberOf(prefix, Math.max(counter?.seq ?? 0, max) + 1);
}
// Issued through the Counter, so two saves at the same moment never get the same number.
export async function issueNumber(Model, code, day) {
  const prefix = refPrefix(code, day);
  await Counter.updateOne({ name: counterName(prefix) }, { $max: { seq: await highest(Model, prefix) } }, { upsert: true });
  const counter = await Counter.findOneAndUpdate({ name: counterName(prefix) }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return numberOf(prefix, counter.seq);
}
export async function saveNumbered(Model, doc, code, day, typed, label, dry = false) {
  if (typed) {
    doc.number = typed.toUpperCase();
    if (await Model.exists({ number: doc.number, _id: { $ne: doc._id } })) throw fail(409, `${label} ${doc.number} already exists. Use another number, or leave it blank to get the next one.`);
  } else {
    // A dry run does not use up a number.
    doc.number = dry ? 'DRY-RUN' : await issueNumber(Model, code, day);
  }
  await keep(doc, { dry }, `${label} ${doc.number} already exists. Use another number, or leave it blank to get the next one.`);
}

// ---- DT-MIS projects and employees -------------------------------------------------
const PROJECT_FIELDS = 'name jobNumber clientName contacts';
export const clientOf = (p) => p?.clientName || p?.contacts?.client?.company || p?.contacts?.client?.name || '';
// Keeps both the DT-MIS reference and the name shown. Returns null when neither was sent.
export async function projectFields(projectId, name) {
  if (projectId) {
    const p = await Project.findById(projectId).select(PROJECT_FIELDS).lean();
    if (!p) throw fail(400, 'That project is no longer in DT-MIS. Pick it again.');
    return { project: p._id, projectName: p.name, client: clientOf(p) };
  }
  if (name === undefined) return null;
  const p = name ? await Project.findOne({ name: new RegExp(`^${escapeRegex(name)}$`, 'i') }).select(PROJECT_FIELDS).lean() : null;
  return { project: p?._id ?? null, projectName: p?.name ?? name, client: clientOf(p) };
}
export async function employeeFields(employeeId) {
  const e = await Employee.findById(employeeId).select('firstName middleName lastName empId department').lean();
  if (!e) throw fail(400, 'That employee is not in DT-MIS. Pick the employee from the list.');
  return { employee: e._id, employeeName: empName(e), empId: e.empId ?? '' };
}

// ---- approval ----------------------------------------------------------------------
// Only an approver sets Approved / Rejected, or changes a status that is already Approved.
export function checkApprovalChange(c, from, to) {
  if (to === undefined || to === from || c.perms.approve) return;
  if (['Approved', 'Rejected'].includes(to)) throw fail(403, `Only the Finance Head can mark this ${to}. Set it to In Review to send it for approval.`);
  if (from === 'Approved') throw fail(403, 'This is already approved. Only the Finance Head can change the approval status.');
}
export function stampApproval(doc, c, status, reason) {
  if (status === 'Rejected' && !reason) throw fail(400, 'Give the reason for rejecting.');
  doc.approval = ['Approved', 'Rejected'].includes(status) ? { by: c.userId, byName: c.name, at: new Date(), reason: reason ?? '' } : null;
}

// ---- alerts --------------------------------------------------------------------------
const VIEW = { po: 'finance-po', bills: 'finance-bills' };
async function send(users, c, record, title, detail) {
  const to = users.map(id).filter((u) => u && u !== c.userId);
  if (to.length) await notify({ users: to, link: { view: VIEW[c.area], id: record._id }, type: VIEW[c.area], title, detail });
}
export async function tellHead(c, record, title, detail) {
  const heads = await User.find({ role: 'finance', isActive: { $ne: false } }).select('_id').lean();
  await send(heads.map((u) => u._id), c, record, title, detail);
}
export async function tellMember(c, record, title, detail) {
  const member = (await getTeamConfig())[c.area];
  if (member.active) await send([member.user], c, record, title, detail);
}

// ---- trips, claims and client claims: rules shared by their endpoints ------------
export const setStatus = (doc, c, to, action) => {
  if (doc.status === to) return;
  addLine(doc, c, action, { field: 'status', oldValue: doc.status, newValue: to });
  doc.status = to;
};
export const clearApproval = (trip) => {
  trip.approval = null;
  trip.payBy = '';
};
export async function linkedTo(tripId) {
  const [claims, clientClaims] = await Promise.all([Reimbursement.find({ trip: tripId }).lean(), ClientClaim.find({ trip: tripId }).lean()]);
  return { claims, clientClaims };
}
export const viewOf = (trip, linked) => tripView(trip.toObject(), linked, today());
export const tripAbout = (t) => `${t.employeeName} · ${tripRef(t)} · ${money(viewOf(t, {}).total)}`;
export const headOfVerified = (c, t) => tellHead(c, t, `Travel settlement verified: ${t.employeeName}`, tripAbout(t));
export const incomplete = (check, status) => fail(409, `Complete the bill checklist before marking this settlement ${status}. Still to do: ${check.left.join(', ')}.`);
export async function approveTrip(trip, c, reason) {
  stampApproval(trip, c, 'Approved', reason);
  trip.payBy = addDays(today(), (await limitsOf()).paymentDays);
}

// Employee, project and linked trip, shared by reimbursements and client claims.
export async function partyFields(body, current, extra) {
  const { tripId, employeeId, employeeName, projectId, projectName, ...out } = body;
  if (tripId !== undefined) {
    const trip = tripId ? await FinanceTrip.findById(tripId).lean() : null;
    if (tripId && !trip) throw fail(404, 'That trip was not found.');
    out.trip = trip?._id ?? null;
    if (trip && String(trip._id) !== String(current?.trip ?? '')) {
      for (const k of ['employee', 'employeeName', 'empId', 'project', 'projectName', 'department', ...extra]) if (!out[k]) out[k] = trip[k];
    }
  }
  if (employeeId) Object.assign(out, await employeeFields(employeeId));
  else if (employeeName !== undefined && employeeName !== (out.employeeName ?? current?.employeeName) && (employeeName || !out.employeeName)) {
    Object.assign(out, { employee: null, employeeName });
  }
  const project = await projectFields(projectId, projectName === '' && out.projectName ? undefined : projectName);
  if (project) Object.assign(out, { project: project.project, projectName: project.projectName });
  return { out, project };
}
function checkPaid(c, doc, changes, wasStatus) {
  const changed = (f) => changes.some((x) => x.field === f);
  if (doc.approvalStatus !== 'Approved') {
    if (changed('paymentStatus') && doc.paymentStatus === 'Paid') throw fail(409, 'This claim is not approved yet, so it cannot be marked Paid. Send it for approval first.');
    if (changed('approvalStatus') && wasStatus === 'Approved' && doc.paymentStatus === 'Paid') throw fail(409, 'This claim is already paid, so its approval cannot be withdrawn.');
  }
  if (doc.paymentStatus !== 'Paid') doc.paidOn = '';
  else if (!doc.paidOn) doc.paidOn = today();
}
// A change of amount by someone who cannot approve sends an approved claim round again.
export function reapprovalDue(c, doc, changes, field) {
  if (c.perms.approve || doc.approvalStatus !== 'Approved' || !changes.some((x) => x.field === field)) return false;
  if (doc.paymentStatus === 'Paid') throw fail(409, 'This claim is already paid, so its amount cannot be changed. Ask the Finance Head.');
  return true;
}
export function sendBack(c, doc) {
  addLine(doc, c, 'Sent back for approval because the amount changed', { field: 'approvalStatus', oldValue: 'Approved', newValue: 'In Review' });
  doc.approvalStatus = 'In Review';
  doc.approval = null;
}
export async function claimAlerts(c, doc, wasStatus, what, amount, reason) {
  const now = doc.approvalStatus;
  if (now === wasStatus) return;
  const detail = [`${doc.employeeName} · ${doc.projectName} · ${money(amount)}`, reason].filter(Boolean).join(' · ');
  if (now === 'In Review') await tellHead(c, doc, `${what} is waiting for your approval`, detail);
  if (['Approved', 'Rejected'].includes(now)) await tellMember(c, doc, `${what} ${now.toLowerCase()}`, detail);
}

// Checks and fills that depend on the approval state of a reimbursement.
export async function settleClaim(c, doc, changes, wasStatus) {
  if (!doc.employeeName) throw fail(400, 'Enter the employee name.');
  if (!doc.projectName) throw fail(400, 'Enter the project.');
  if (doc.approvalStatus === 'Approved') {
    if (!(doc.approvedAmount > 0)) throw fail(400, 'Enter the approved amount.');
    if (doc.approvedAmount > doc.amount) throw fail(400, `The approved amount cannot be more than the submitted amount of ${money(doc.amount)}.`);
    if (!doc.payBy && wasStatus !== 'Approved') doc.payBy = addDays(today(), (await limitsOf()).paymentDays);
  } else {
    if (changes.some((x) => x.field === 'approvedAmount' && x.to) && wasStatus !== 'Approved') throw fail(400, 'An approved amount is entered only when the claim is Approved.');
    doc.approvedAmount = null;
    doc.payBy = '';
  }
  checkPaid(c, doc, changes, wasStatus);
}
// A travel balance claim against a trip that has already paid the employee would pay it twice.
export async function checkDoublePay(doc) {
  if (!doc.trip || doc.expenseType !== 'Travel balance') return;
  const trip = await FinanceTrip.findById(doc.trip);
  if (!trip || !SETTLED.includes(trip.status) || viewOf(trip, await linkedTo(trip._id)).payable <= 0) return;
  if (await Reimbursement.exists({ trip: trip._id, _id: { $ne: doc._id }, approvalStatus: { $ne: 'Rejected' } })) return;
  throw fail(409, 'The balance of that trip has already been paid. A travel balance claim would pay it twice.');
}

export async function settleClient(c, doc, changes, wasStatus, dry = false) {
  if (!doc.employeeName) throw fail(400, 'Enter the employee name.');
  if (!doc.client) throw fail(400, 'Enter the client name.');
  if (doc.hospitality !== 'Yes') doc.items = [];
  else if (!doc.items.length) throw fail(400, 'Choose at least one kind of hospitality the client provided.');
  checkPaid(c, doc, changes, wasStatus);
  if (doc.status === 'Closed' && doc.paymentStatus !== 'Paid') throw fail(409, 'A client claim can be closed only after its payment is marked Paid.');
  if (doc.status !== 'Pending' && !doc.number && !dry) {
    doc.number = await issueNumber(ClientClaim, 'RC', today());
    doc.raisedOn = today();
    addLine(doc, c, `Raised as ${doc.number}`);
  }
}
// What the client covers changes the trip's balance, so an approved trip needs approval again.
export async function eligibleNow(tripIds) {
  const trips = await FinanceTrip.find({ _id: { $in: tripIds.filter(Boolean) }, status: 'Approved' });
  return Promise.all(trips.map(async (trip) => ({ trip, eligible: tripAmounts(trip.toObject(), await ClientClaim.find({ trip: trip._id }).lean()).eligible })));
}
export async function reopenTrips(c, before) {
  if (c.perms.approve) return;
  const after = await eligibleNow(before.map((x) => x.trip._id));
  for (const { trip, eligible } of after) {
    if (before.find((x) => String(x.trip._id) === String(trip._id)).eligible === eligible) continue;
    clearApproval(trip);
    setStatus(trip, c, 'Verified', 'Sent back for approval because the client-covered amount changed');
    await store(trip);
    await headOfVerified(c, trip);
  }
}
