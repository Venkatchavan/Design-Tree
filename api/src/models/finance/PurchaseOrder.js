import mongoose from 'mongoose';
import { APPROVAL_STATUSES, PO_PAYMENTS } from '../../utils/financeTeamRules.js';

const { ObjectId } = mongoose.Schema.Types;

// Pieces shared by the four Finance team records. History is append-only and written by the server.
export const day = () => ({ type: String, default: '', match: /^(\d{4}-\d{2}-\d{2})?$/ });
export const text = () => ({ type: String, trim: true, default: '' });
export const money = () => ({ type: Number, min: 0, default: 0 });
export const historySchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  by: { type: ObjectId, ref: 'User' },
  byName: String,
  action: String,
  field: String,
  oldValue: String,
  newValue: String,
}, { _id: false });
export const fileSchema = new mongoose.Schema({
  name: String,
  stored: String,
  size: Number,
  type: String,
  at: { type: Date, default: Date.now },
  byName: String,
});
export const approvalSchema = new mongoose.Schema({
  by: { type: ObjectId, ref: 'User' },
  byName: String,
  at: Date,
  reason: String,
}, { _id: false });
export const common = () => ({
  project: { type: ObjectId, ref: 'Project', default: null },
  projectName: text(),
  department: text(),
  remarks: text(),
  approval: { type: approvalSchema, default: null },
  files: [fileSchema],
  history: [historySchema],
  createdBy: { type: ObjectId, ref: 'User' },
  createdByName: text(),
});
export const options = { timestamps: true, optimisticConcurrency: true, minimize: false };

const schema = new mongoose.Schema({
  number: { type: String, required: true, unique: true, trim: true },
  issueDate: day(),
  dueDate: day(),
  vendorName: { type: String, required: true, trim: true },
  vendorContact: text(),
  vendorPhone: text(),
  vendorEmail: text(),
  gstin: { type: String, trim: true, uppercase: true, default: '' },
  amount: { type: Number, required: true, min: 0 },
  requestedBy: { type: ObjectId, ref: 'Employee', default: null },
  requestedByName: text(),
  approvalStatus: { type: String, enum: APPROVAL_STATUSES, default: 'Pending' },
  paymentStatus: { type: String, enum: PO_PAYMENTS, default: 'Pending' },
  completedOn: day(),
  ...common(),
}, options);

export const PurchaseOrder = mongoose.models.PurchaseOrder ?? mongoose.model('PurchaseOrder', schema);
