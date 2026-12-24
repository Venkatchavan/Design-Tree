import mongoose from 'mongoose';

// 24 Dec 2026: a change to a source value, stored beside it (spec section 8). Active adjustments
// are applied in order when the data is read; Revert switches them off.
const schema = new mongoose.Schema({
  recordType: { type: String, enum: ['invoice', 'order', 'employee', 'allocation', 'travel', 'expense'], required: true },
  // Mongo id of the record; for allocations "employee|project|stage|YYYY-MM".
  recordId: { type: String, required: true },
  changes: { type: mongoose.Schema.Types.Mixed, required: true },
  before: { type: mongoose.Schema.Types.Mixed },
  reason: { type: String, required: true, trim: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String,
  at: { type: Date, default: Date.now },
  reverted: { at: Date, byName: String, reason: String },
  active: { type: Boolean, default: true },
}, { minimize: false });
schema.index({ recordType: 1, recordId: 1, active: 1 });

export const FinAdjustment = mongoose.models.FinAdjustment ?? mongoose.model('FinAdjustment', schema);
