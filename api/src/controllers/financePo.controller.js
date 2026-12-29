// 24 Dec 2026: Purchase Order Management (Purchase Order Dashboard Specification).
import { Employee } from '../models/Employee.js';
import { PurchaseOrder } from '../models/finance/PurchaseOrder.js';
import {
  addLine, applyChanges, areaContext, checkApprovalChange, checkVersion, createdLine, diff, empName, fail, findRecord, handle,
  need, parse, peekNumber, projectFields, refuseServerFields, saveNumbered, shape, stampApproval, store, tellHead, tellMember, today,
} from '../services/financeTeam.js';
import { importer } from '../services/financeImport.js';
import { fmtDate, money } from '../utils/financeTeamRules.js';
import { completeSchema, decisionSchema, poSchema, poUpdateSchema } from '../validation/financeTeam.schema.js';

const LABELS = {
  number: 'PO number', issueDate: 'Issue date', dueDate: 'Due date', project: null, projectName: 'Project', department: 'Department',
  vendorName: 'Vendor', vendorContact: 'Vendor contact', vendorPhone: 'Vendor phone', vendorEmail: 'Vendor email', gstin: 'GSTIN',
  amount: 'PO amount', requestedBy: null, requestedByName: 'Requested by', approvalStatus: 'Approval status',
  paymentStatus: 'Payment status', completedOn: 'Completed on', remarks: 'Remarks',
};
const LOCKED = ['Paid', 'Closed'];
const about = (po) => `${po.vendorName} · ${po.projectName} · ${money(po.amount)}`;
const notApproved = (what) => fail(409, `This purchase order is not approved yet, so it cannot be marked ${what}. Send it for approval first.`);

async function fields(body) {
  const { projectId, projectName, requestedById, requestedByName, reason, number, ...rest } = body;
  const out = { ...rest };
  if (out.gstin !== undefined) out.gstin = out.gstin.toUpperCase();
  const project = await projectFields(projectId, projectName);
  if (project) Object.assign(out, { project: project.project, projectName: project.projectName });
  if (requestedById) {
    const e = await Employee.findById(requestedById).select('firstName middleName lastName empId').lean();
    if (!e) throw fail(400, 'That employee is not in DT-MIS. Pick the requester from the list.');
    Object.assign(out, { requestedBy: e._id, requestedByName: empName(e) });
  } else if (requestedByName !== undefined) {
    Object.assign(out, { requestedBy: null, requestedByName });
  }
  return { out, reason, number };
}
function checkDates(po) {
  if (po.dueDate && po.issueDate && po.dueDate < po.issueDate) throw fail(400, 'The due date cannot be before the issue date.');
}

export const list = handle(async (req, res) => {
  await areaContext(req.user, 'po');
  const [rows, nextNumber] = await Promise.all([PurchaseOrder.find().sort({ issueDate: -1, number: -1 }).lean(), peekNumber(PurchaseOrder, 'PO')]);
  res.json({ items: rows.map(shape), nextNumber });
});

export const get = handle(async (req, res) => {
  await areaContext(req.user, 'po');
  res.json({ item: shape(await findRecord(PurchaseOrder, req.params.id, 'Purchase order')) });
});

// Saves one new purchase order. `options` is for an Excel import: dry (check only, save nothing), note (first history line),
// hold (no alert for this record) and before (called with the record just before it is numbered and saved).
async function makePo(c, input, options = {}) {
  const { out, reason, number } = await fields(parse(poSchema, input));
  const po = new PurchaseOrder({ ...out, issueDate: out.issueDate || today(), createdBy: c.userId, createdByName: c.name });
  checkDates(po);
  checkApprovalChange(c, 'Pending', po.approvalStatus);
  if (po.paymentStatus !== 'Pending') need(c, 'pay', 'You do not have permission to record vendor payments.');
  if (po.approvalStatus !== 'Approved') {
    if (LOCKED.includes(po.paymentStatus)) throw notApproved(po.paymentStatus);
    if (po.completedOn) throw notApproved('Completed');
  }
  stampApproval(po, c, po.approvalStatus, reason);
  addLine(po, c, createdLine(options, `${money(po.amount)}, ${po.approvalStatus}`));
  await options.before?.(po);
  await saveNumbered(PurchaseOrder, po, 'PO', po.issueDate, number, 'PO number', options.dry);
  if (po.approvalStatus === 'In Review' && !options.dry && !options.hold) await tellHead(c, po, `PO ${po.number} is waiting for your approval`, about(po));
  return po;
}

export const create = handle(async (req, res) => {
  const c = await areaContext(req.user, 'po');
  need(c, 'edit', 'You do not have permission to create purchase orders.');
  refuseServerFields(c, req.body);
  res.status(201).json({ item: shape(await makePo(c, req.body)) });
});
export const importPos = importer('po', makePo);

export const update = handle(async (req, res) => {
  const c = await areaContext(req.user, 'po');
  refuseServerFields(c, req.body);
  const { __v, ...body } = parse(poUpdateSchema, req.body);
  const po = await findRecord(PurchaseOrder, req.params.id, 'Purchase order');
  const { out, reason, number } = await fields(body);
  if (number && number.toUpperCase() !== po.number) out.number = number.toUpperCase();
  const changes = diff(po, out);
  const changed = (field) => changes.find((x) => x.field === field);
  if (changes.some((x) => x.field !== 'paymentStatus')) need(c, 'edit', 'You do not have permission to edit purchase orders.');
  if (changed('paymentStatus')) need(c, 'pay', 'You do not have permission to record vendor payments.');
  checkApprovalChange(c, po.approvalStatus, changed('approvalStatus')?.to);
  checkVersion(po, __v);

  const wasStatus = po.approvalStatus;
  const reapprove = !c.perms.approve && wasStatus === 'Approved' && (changed('amount') || changed('vendorName'));
  if (reapprove && LOCKED.includes(po.paymentStatus)) {
    throw fail(409, `This purchase order is already ${po.paymentStatus.toLowerCase()}, so its amount and vendor cannot be changed. Ask the Finance Head.`);
  }
  if (out.number && await PurchaseOrder.exists({ number: out.number, _id: { $ne: po._id } })) throw fail(409, `PO number ${out.number} already exists. Use another number.`);
  applyChanges(po, c, changes, LABELS);
  checkDates(po);
  if (changed('approvalStatus')) stampApproval(po, c, po.approvalStatus, reason);
  if (reapprove) {
    po.approvalStatus = 'In Review';
    po.approval = null;
    addLine(po, c, 'Sent back for approval because the amount or vendor changed', { field: 'approvalStatus', oldValue: 'Approved', newValue: 'In Review' });
  }
  if (po.approvalStatus !== 'Approved') {
    const payment = changed('paymentStatus')?.to;
    if (LOCKED.includes(payment)) throw notApproved(payment);
    if (changed('completedOn') && po.completedOn) throw notApproved('Completed');
    // Withdrawing an approval cannot leave a paid order behind.
    if (changed('approvalStatus') && wasStatus === 'Approved' && LOCKED.includes(po.paymentStatus)) {
      throw fail(409, `This purchase order is already ${po.paymentStatus.toLowerCase()}, so its approval cannot be withdrawn.`);
    }
  }
  if (!changes.length) addLine(po, c, 'Saved with no changes');
  await store(po, `PO number ${po.number} already exists. Use another number.`);

  if (po.approvalStatus === 'In Review' && wasStatus !== 'In Review') await tellHead(c, po, `PO ${po.number} is waiting for your approval`, about(po));
  if (po.approvalStatus !== wasStatus && ['Approved', 'Rejected'].includes(po.approvalStatus)) {
    await tellMember(c, po, `PO ${po.number} ${po.approvalStatus.toLowerCase()}`, [about(po), reason].filter(Boolean).join(' · '));
  }
  res.json({ item: shape(po) });
});

export const decide = handle(async (req, res) => {
  const c = await areaContext(req.user, 'po');
  need(c, 'approve', 'You do not have permission to approve or reject purchase orders.');
  const b = parse(decisionSchema, req.body);
  const po = await findRecord(PurchaseOrder, req.params.id, 'Purchase order');
  checkVersion(po, b.__v);
  if (!['Pending', 'In Review'].includes(po.approvalStatus)) throw fail(409, `This purchase order is already ${po.approvalStatus.toLowerCase()}.`);
  const status = b.decision === 'approve' ? 'Approved' : 'Rejected';
  const from = po.approvalStatus;
  stampApproval(po, c, status, b.reason);
  po.approvalStatus = status;
  addLine(po, c, b.reason ? `${status}: ${b.reason}` : status, { field: 'approvalStatus', oldValue: from, newValue: status });
  await store(po);
  await tellMember(c, po, `PO ${po.number} ${status.toLowerCase()}`, [about(po), b.reason].filter(Boolean).join(' · '));
  res.json({ item: shape(po) });
});

export const complete = handle(async (req, res) => {
  const c = await areaContext(req.user, 'po');
  need(c, 'edit', 'You do not have permission to mark work completed.');
  const { __v } = parse(completeSchema, req.body);
  const po = await findRecord(PurchaseOrder, req.params.id, 'Purchase order');
  checkVersion(po, __v);
  if (po.approvalStatus !== 'Approved') throw notApproved('Completed');
  if (po.completedOn) throw fail(409, `This purchase order was already marked completed on ${fmtDate(po.completedOn)}.`);
  po.completedOn = today();
  addLine(po, c, 'Marked completed', { field: 'completedOn', oldValue: '', newValue: fmtDate(po.completedOn) });
  await store(po);
  res.json({ item: shape(po) });
});
