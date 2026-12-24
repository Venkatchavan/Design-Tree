import mongoose from 'mongoose';

// 24 Dec 2026: monthly cost of an employee, in force from a month.
const schema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  from: { type: String, required: true },
  monthly: { type: Number, required: true, min: 0 },
  source: { type: String, default: 'upload' },
  batch: { type: String, trim: true },
  fileName: { type: String, trim: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
schema.index({ employee: 1, from: 1 }, { unique: true });

export const FinEmployeeCost = mongoose.models.FinEmployeeCost ?? mongoose.model('FinEmployeeCost', schema);
