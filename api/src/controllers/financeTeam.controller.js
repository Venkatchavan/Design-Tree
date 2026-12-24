// 24 Dec 2026: what both Finance team dashboards share: options, the Finance team log,
// Access & Permissions and protected documents.
import path from 'node:path';
import multer from 'multer';
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { TravelBooking } from '../models/TravelBooking.js';
import { User } from '../models/User.js';
import { ClientClaim } from '../models/finance/ClientClaim.js';
import { FinanceTeamConfig } from '../models/finance/FinanceTeamConfig.js';
import { FinanceTrip } from '../models/finance/FinanceTrip.js';
import { PurchaseOrder } from '../models/finance/PurchaseOrder.js';
import { Reimbursement } from '../models/finance/Reimbursement.js';
import {
  areaContext, clientOf, empName, escapeRegex, fail, findRecord, handle, id, limitsOf, need, parse, shape, today, userContext,
} from '../services/financeTeam.js';
import { getTeamConfig } from '../utils/financeAccess.js';
import {
  DEPARTMENTS, FILE_TYPES, MAX_FILE_BYTES, TRAVEL_MODES, billsView, istDay, plural, recordRef, withPoState,
} from '../utils/financeTeamRules.js';
import { documentStorage, removeFile, resolveFile } from '../utils/storage.js';
import { settingsSchema } from '../validation/financeTeam.schema.js';

const AREAS = ['po', 'bills'];
const AREA_NAME = { po: 'Purchase order member', bills: 'Bills member' };
const PERMISSIONS = { active: 'Dashboard access', edit: 'Create and edit', verify: 'Verify bills', pay: 'Record payments', download: 'Download and print', approve: 'Approve or reject' };
const LIMIT_NAMES = { poApprovalDays: 'PO approval limit', claimApprovalDays: 'Claim approval limit', billVerifyDays: 'Bill verification limit', paymentDays: 'Payment limit' };
const EXTERNAL = ['client', 'architect', 'superuser'];

async function memberDetails() {
  const config = await getTeamConfig();
  const users = await User.find({ _id: { $in: AREAS.map((a) => config[a].user).filter(Boolean) } }).select('name email isActive').lean();
  const byId = new Map(users.map((u) => [id(u), u]));
  return { config, userOf: (area) => byId.get(id(config[area].user)) ?? null };
}
const anyTeam = async (user) => {
  const c = await userContext(user);
  if (!c.access.team) throw fail(403, 'You do not have access to the Finance team dashboards.');
  return c;
};
const manager = async (user) => {
  const c = await anyTeam(user);
  if (!c.access.team.manage) throw fail(403, 'Only the Finance Head, Founding Director or Working Director can change members, permissions and limits.');
  return c;
};

export const meta = handle(async (req, res) => {
  const c = await anyTeam(req.user);
  const [{ config, userOf }, projects, employees, vendors, limits] = await Promise.all([
    memberDetails(),
    Project.find().select('name jobNumber clientName contacts').sort({ name: 1 }).lean(),
    Employee.find({ status: { $ne: 'Exited' } }).select('firstName middleName lastName empId department').sort({ firstName: 1 }).lean(),
    c.access.team.po ? PurchaseOrder.distinct('vendorName') : [],
    limitsOf(),
  ]);
  const member = (area) => ({ name: userOf(area)?.name ?? '', designation: config[area].designation ?? '', active: config[area].active });
  res.json({
    access: c.access.team, me: { _id: c.userId, name: c.name }, today: today(),
    config: { po: member('po'), bills: member('bills'), limits },
    projects: projects.map((p) => ({ _id: p._id, name: p.name, jobNumber: p.jobNumber ?? '', client: clientOf(p) })),
    employees: employees.map((e) => ({ _id: e._id, name: empName(e), empId: e.empId ?? '', department: e.department ?? '' })),
    vendors: vendors.sort((a, b) => a.localeCompare(b)),
    departments: DEPARTMENTS,
  });
});

// Trips already entered in DT-MIS Travel Booking that have not been copied into a trip yet.
export const travelBookings = handle(async (req, res) => {
  await areaContext(req.user, 'bills');
  const used = await FinanceTrip.distinct('travelBooking', { travelBooking: { $ne: null } });
  const rows = await TravelBooking.find({ _id: { $nin: used }, status: { $nin: ['Cancelled', 'Rejected'] } })
    .populate('employee', 'firstName middleName lastName empId department')
    .populate('project', 'name clientName contacts')
    .sort({ departureDate: -1 }).limit(200).lean();
  const day = (d) => (d ? istDay(d) : '');
  const amount = (v) => Math.max(0, Number(String(v ?? '').replace(/,/g, '')) || 0);
  res.json({
    items: rows.filter((b) => b.employee).map((b) => ({
      _id: b._id, employeeId: b.employee._id, employeeName: empName(b.employee), empId: b.employee.empId ?? '',
      department: b.department || b.employee.department || '', projectId: b.project?._id ?? '', projectName: b.project?.name ?? '',
      client: clientOf(b.project), location: b.toCity || b.location || '', purpose: b.reason ?? '',
      travelFrom: day(b.departureDate), travelTo: day(b.returnDate),
      mode: TRAVEL_MODES.find((m) => m.toLowerCase() === String(b.mode ?? '').toLowerCase()) ?? (b.mode ? 'Other' : ''),
      hotel: b.hotel ?? '', tickets: amount(b.transportFare), hotelAmount: amount(b.hotelAmount),
    })),
  });
});

// ---- Finance team log ------------------------------------------------------------
const line = (kind, r, extra) => {
  const last = r.history?.at(-1);
  return {
    id: r._id, kind, updatedAt: r.updatedAt, project: r.projectName, late: '', ...extra,
    latest: { action: last?.action ?? '', byName: last?.byName ?? '', at: last?.at ?? r.updatedAt },
  };
};
const PO_TONE = { 'Pending approval': 'amber', Open: 'blueprint', Completed: 'forest', Rejected: 'rust' };
async function poLog(limits) {
  const rows = withPoState(await PurchaseOrder.find().lean(), today(), limits);
  return rows.map((p) => line('po', p, {
    reference: p.number, party: p.vendorName, amount: p.amount, status: p.s.status, tone: PO_TONE[p.s.status], pendingApproval: p.s.pending,
    late: p.s.overdue ? `${plural(p.s.daysOverdue, 'day')} overdue` : p.s.waitingLong ? `Approval waiting ${plural(p.s.waitDays, 'day')}` : '',
  }));
}
const lateText = (v) => (v.daysOverdue ? `Payment ${plural(v.daysOverdue, 'day')} overdue` : v.waitingLong ? `Waiting ${plural(v.waitDays, 'day')}` : '');
function tripStatus({ v, status }) {
  if (v.billsPending) return ['To be verified', 'amber'];
  if (status === 'Verified') return ['Pending approval', 'amber'];
  if (v.toPay) return ['To be paid', 'amber'];
  if (['Approved', 'Paid'].includes(status)) return [status, 'forest'];
  return [v.state, status === 'Closed' ? 'neutral' : 'amber'];
}
function claimStatus({ v, approvalStatus }) {
  if (v.pendingApproval) return ['Pending approval', 'amber'];
  if (approvalStatus === 'Rejected') return ['Rejected', 'rust'];
  return v.paid ? ['Paid', 'forest'] : ['To be paid', 'amber'];
}
function clientStatus({ approvalStatus, status }) {
  if (approvalStatus === 'In Review') return ['Pending approval', 'amber'];
  if (approvalStatus === 'Rejected') return ['Rejected', 'rust'];
  return { Pending: ['To be raised', 'amber'], Raised: ['Raised', 'blueprint'], Closed: ['Closed', 'neutral'] }[status];
}
async function billsLog(limits) {
  const [trips, claims, clientClaims] = await Promise.all([FinanceTrip.find().lean(), Reimbursement.find().lean(), ClientClaim.find().lean()]);
  const view = billsView({ trips, claims, clientClaims }, today(), limits);
  const row = (kind, r, party, amount, [status, tone], pendingApproval) => line(kind, r, {
    reference: recordRef(kind, r), party, amount, status, tone, pendingApproval,
    late: lateText(r.v), billsToVerify: !!r.v.billsPending,
  });
  return [
    ...view.trips.map((t) => row('trip', t, t.employeeName, t.v.total, tripStatus(t), t.v.pendingApproval)),
    ...view.claims.map((c) => row('claim', c, c.employeeName, c.amount, claimStatus(c), c.v.pendingApproval)),
    ...view.clientClaims.map((c) => row('client', c, c.client, c.eligibleAmount, clientStatus(c), c.v.pendingApproval)),
  ];
}
export const log = handle(async (req, res) => {
  const c = await userContext(req.user);
  if (!c.access.team?.log) throw fail(403, 'The Finance team log is for the Finance Head and directors.');
  const tab = req.query.tab === 'bills' ? 'bills' : 'po';
  const [items, { config, userOf }] = await Promise.all([limitsOf().then(tab === 'po' ? poLog : billsLog), memberDetails()]);
  items.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  res.json({ items, member: { name: userOf(tab)?.name ?? '', designation: config[tab].designation ?? '' } });
});

// ---- Access & Permissions ---------------------------------------------------------
async function settingsBody() {
  const { config, userOf } = await memberDetails();
  const member = (area) => {
    const u = userOf(area);
    const m = config[area];
    return {
      userId: u?._id ?? null, name: u?.name ?? '', email: u?.email ?? '', loginActive: u ? u.isActive !== false : false,
      designation: m.designation ?? '', ...Object.fromEntries(Object.keys(PERMISSIONS).map((k) => [k, !!m[k]])),
    };
  };
  return { po: member('po'), bills: member('bills'), limits: await limitsOf(), history: [...(config.history ?? [])].reverse().slice(0, 50) };
}
export const getSettings = handle(async (req, res) => {
  await manager(req.user);
  res.json(await settingsBody());
});
export const searchLogins = handle(async (req, res) => {
  await manager(req.user);
  const q = String(req.query.q ?? '').trim();
  if (q.length < 3) throw fail(400, 'Type at least 3 letters of the email address.');
  const users = await User.find({ email: new RegExp(escapeRegex(q), 'i'), role: { $nin: EXTERNAL }, isActive: { $ne: false } })
    .select('name email').sort({ email: 1 }).limit(10).lean();
  res.json({ items: users.map((u) => ({ _id: u._id, name: u.name, email: u.email })) });
});

export const saveSettings = handle(async (req, res) => {
  const c = await manager(req.user);
  const b = parse(settingsSchema, req.body);
  const { config, userOf } = await memberDetails();
  const doc = (await FinanceTeamConfig.findById('team')) ?? new FinanceTeamConfig({});
  const actions = [];
  for (const area of AREAS) {
    const patch = b[area] ?? {};
    const who = AREA_NAME[area];
    doc.set(`${area}.user`, config[area].user);
    if (patch.userId && patch.userId !== id(config[area].user)) {
      const user = await User.findOne({ _id: patch.userId, role: { $nin: EXTERNAL }, isActive: { $ne: false } }).select('name email').lean();
      if (!user) throw fail(400, 'That login cannot be used. HR or Admin must create the DT-MIS login first.');
      doc.set(`${area}.user`, user._id);
      const before = userOf(area);
      actions.push(`${who} changed from ${before ? `${before.name} (${before.email})` : 'nobody'} to ${user.name} (${user.email})`);
    }
    if (patch.designation !== undefined && patch.designation !== (config[area].designation ?? '')) {
      doc.set(`${area}.designation`, patch.designation);
      actions.push(`${who} designation changed from "${config[area].designation ?? ''}" to "${patch.designation}"`);
    }
    for (const [key, label] of Object.entries(PERMISSIONS)) {
      if (patch[key] === undefined || patch[key] === !!config[area][key]) continue;
      doc.set(`${area}.${key}`, patch[key]);
      actions.push(`${who}: ${label} turned ${patch[key] ? 'on' : 'off'}`);
    }
  }
  for (const [key, value] of Object.entries(b.limits ?? {})) {
    const before = config.limits?.[key];
    if (value === undefined || value === before) continue;
    doc.set(`limits.${key}`, value);
    actions.push(`${LIMIT_NAMES[key]} changed from ${before} to ${plural(value, 'day')}`);
  }
  for (const action of actions) doc.history.push({ at: new Date(), by: c.userId, byName: c.name, action });
  await doc.save();
  res.json(await settingsBody());
});

// The browser builds the reports; this is asked first so a withdrawn permission applies at once.
export const downloadCheck = handle(async (req, res) => {
  const c = await areaContext(req.user, req.query.area === 'bills' ? 'bills' : 'po');
  need(c, 'download', 'You do not have permission to download or print reports.');
  res.json({ ok: true });
});

// ---- documents ---------------------------------------------------------------------
const KINDS = {
  po: { Model: PurchaseOrder, area: 'po', what: 'Purchase order' },
  trips: { Model: FinanceTrip, area: 'bills', what: 'Trip' },
  claims: { Model: Reimbursement, area: 'bills', what: 'Claim' },
  'client-claims': { Model: ClientClaim, area: 'bills', what: 'Client claim' },
};
export const FILE_KINDS = Object.keys(KINDS);
const BAD_TYPE = 'Only PDF or image files (PDF, PNG, JPG, GIF, WEBP) can be attached.';
const receive = multer({
  storage: documentStorage('finance-team'),
  limits: { fileSize: MAX_FILE_BYTES, files: 10 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).slice(1).toLowerCase();
    if (FILE_TYPES[ext] && file.mimetype === FILE_TYPES[ext]) return cb(null, true);
    return cb(fail(400, BAD_TYPE));
  },
}).array('files', 10);
const utf8Name = (name) => {
  if (/[^\x00-\xff]/.test(name)) return name; // eslint-disable-line no-control-regex
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('�') ? name : decoded;
};

async function target(req, kind, permission, message) {
  const { Model, area, what } = KINDS[kind];
  const c = await areaContext(req.user, area);
  if (permission) need(c, permission, message);
  return { c, Model, doc: await findRecord(Model, req.params.id, what) };
}
const historyLine = (c, action) => ({ at: new Date(), by: c.userId, byName: c.name, action });
const refreshed = async (Model, recordId) => ({ item: shape(await Model.findById(recordId)) });

// Access is checked before anything is written to disk.
export const uploadFiles = (kind) => [
  handle(async (req, res) => {
    req.target = await target(req, kind, 'edit', 'You do not have permission to attach documents.');
    await new Promise((resolve, reject) => {
      receive(req, res, (err) => {
        if (!err) return resolve();
        if (err.expected) return reject(err);
        if (err.code === 'LIMIT_FILE_SIZE') return reject(fail(400, 'Each file must be 20 MB or smaller.'));
        return reject(fail(400, 'The files could not be read. Attach up to 10 PDF or image files at a time.'));
      });
    });
    if (!req.files?.length) throw fail(400, 'Choose a file to attach.');
    const { c, Model, doc } = req.target;
    const files = req.files.map((f) => ({ name: utf8Name(f.originalname).slice(0, 200), stored: `finance-team/${f.filename}`, size: f.size, type: f.mimetype, at: new Date(), byName: c.name }));
    await Model.updateOne({ _id: doc._id }, { $push: { files: { $each: files }, history: { $each: files.map((f) => historyLine(c, `Document attached: ${f.name}`)) } } });
    res.status(201).json(await refreshed(Model, doc._id));
  }),
];
export const downloadFile = (kind) => handle(async (req, res) => {
  const { doc } = await target(req, kind);
  const file = doc.files.id(req.params.fileId);
  if (!file) throw fail(404, 'Document not found.');
  res.download(resolveFile(file.stored), file.name, (err) => {
    if (err && !res.headersSent) res.status(404).json({ message: 'The document is missing from the server. Attach it again.' });
  });
});
export const removeDocument = (kind) => handle(async (req, res) => {
  const { c, Model, doc } = await target(req, kind, 'edit', 'You do not have permission to remove documents.');
  const file = doc.files.id(req.params.fileId);
  if (!file) throw fail(404, 'Document not found.');
  await Model.updateOne({ _id: doc._id }, { $pull: { files: { _id: file._id } }, $push: { history: historyLine(c, `Document removed: ${file.name}`) } });
  removeFile(file.stored);
  res.json(await refreshed(Model, doc._id));
});
