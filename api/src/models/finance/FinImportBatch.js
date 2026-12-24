import mongoose from 'mongoose';

// 24 Dec 2026: one row per confirmed upload.
const schema = new mongoose.Schema({
  _id: { type: String },
  type: { type: String, required: true },
  fileName: { type: String, trim: true },
  at: { type: Date, default: Date.now },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String,
  rows: Number,
  added: Number,
  duplicates: Number,
  errorCount: Number,
});

export const FinImportBatch = mongoose.models.FinImportBatch ?? mongoose.model('FinImportBatch', schema);
