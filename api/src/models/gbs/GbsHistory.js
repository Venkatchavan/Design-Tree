import mongoose from 'mongoose';

// 29 Dec 2026: project history of the Green Building module (rule 11): who did what, and when.
const schema = new mongoose.Schema({
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  at: { type: Date, default: Date.now },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: { type: String, trim: true },
  action: { type: String, required: true, trim: true, maxlength: 1500 },
}, { versionKey: false });

export const GbsHistory = mongoose.models.GbsHistory ?? mongoose.model('GbsHistory', schema);
