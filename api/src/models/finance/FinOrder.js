import mongoose from 'mongoose';

// 24 Dec 2026: Salesforce work order items with their stage billing schedule. Filled once the
// Salesforce order object is configured; until then the list is empty.
const schema = new mongoose.Schema({
  source: { type: String, default: 'salesforce' },
  sourceId: { type: String, trim: true },
  jobNo: { type: String, trim: true },
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project' },
  workOrderNo: { type: String, trim: true },
  orderNo: { type: String, trim: true },
  woValue: { type: Number, default: 0 },
  service: { type: String, trim: true },
  fee: { type: Number, default: 0 },
  stages: [{ stage: String, pct: Number, dueMonth: String, _id: false }],
  excluded: { type: Boolean, default: false },
}, { timestamps: true });

export const FinOrder = mongoose.models.FinOrder ?? mongoose.model('FinOrder', schema);
