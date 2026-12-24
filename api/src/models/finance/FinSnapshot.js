import mongoose from 'mongoose';

// 24 Dec 2026: frozen company and department figures of a month. All history is kept.
const schema = new mongoose.Schema({
  month: { type: String, required: true, index: true },
  at: { type: Date, default: Date.now },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String,
  figures: { type: mongoose.Schema.Types.Mixed, required: true },
}, { minimize: false });

export const FinSnapshot = mongoose.models.FinSnapshot ?? mongoose.model('FinSnapshot', schema);
