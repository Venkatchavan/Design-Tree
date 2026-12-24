import mongoose from 'mongoose';

// 24 Dec 2026: billing lines of the Finance dashboard as they were received. Never overwritten:
// changes are FinAdjustment records laid over them.
const schema = new mongoose.Schema({
  source: { type: String, enum: ['upload', 'manual', 'salesforce'], default: 'upload' },
  sourceId: { type: String, trim: true },
  kind: { type: String, enum: ['invoice', 'credit', 'debit'], default: 'invoice' },
  invoiceNo: { type: String, required: true, trim: true },
  date: { type: String, required: true, index: true },
  voucherType: { type: String, trim: true },
  jobNo: { type: String, trim: true },
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project' },
  projectName: { type: String, trim: true },
  client: { type: String, trim: true },
  projectType: { type: String, trim: true },
  service: { type: String, trim: true, default: '' },
  invoiceAmount: { type: Number, default: 0 },
  salesAmount: { type: Number, required: true },
  stage: { type: String, trim: true },
  teams: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  feeOverride: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  excluded: { type: Boolean, default: false },
  refInvoice: { type: String, trim: true },
  reason: { type: String, trim: true },
  batch: { type: String, trim: true },
  fileName: { type: String, trim: true },
  // Invoice No + Service + kind: one line each.
  dedupKey: { type: String, required: true, unique: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true, minimize: false });

export const FinInvoiceLine = mongoose.models.FinInvoiceLine ?? mongoose.model('FinInvoiceLine', schema);
