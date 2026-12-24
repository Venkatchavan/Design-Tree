import mongoose from 'mongoose';

// 24 Dec 2026: travel rows uploaded into the Finance dashboard. DT-MIS bookings are read live and
// never copied; changes to either kind are FinAdjustment records.
const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project' },
  service: { type: String, trim: true },
  date: { type: String, required: true, index: true },
  from: { type: String, trim: true },
  to: { type: String, trim: true },
  purpose: { type: String, trim: true },
  mode: { type: String, trim: true },
  booking: { type: Number, default: 0 },
  actual: { type: Number },
  batch: { type: String, trim: true },
  fileName: { type: String, trim: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

export const FinTravelEdit = mongoose.models.FinTravelEdit ?? mongoose.model('FinTravelEdit', schema);
