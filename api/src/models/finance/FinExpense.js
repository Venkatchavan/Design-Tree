import mongoose from 'mongoose';

// 24 Dec 2026: operating expenses (C) and other overheads (O).
const schema = new mongoose.Schema({
  kind: { type: String, enum: ['opex', 'overhead'], required: true },
  month: { type: String, required: true, index: true },
  category: { type: String, required: true, trim: true },
  description: { type: String, trim: true, default: '' },
  amount: { type: Number, required: true },
  allocation: { type: String, enum: ['common', 'department', 'project'], default: 'common' },
  department: { type: String, trim: true },
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project' },
  region: { type: String, trim: true },
  // manual entries are edited and deleted; upload / ledger amounts are only adjusted or excluded.
  source: { type: String, enum: ['manual', 'upload', 'ledger'], default: 'manual' },
  batch: { type: String, trim: true },
  fileName: { type: String, trim: true },
  excluded: { type: Boolean, default: false },
  files: [{ name: String, file: String, size: Number, at: { type: Date, default: Date.now }, byName: String }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

export const FinExpense = mongoose.models.FinExpense ?? mongoose.model('FinExpense', schema);
