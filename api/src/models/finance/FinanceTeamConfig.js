import mongoose from 'mongoose';

// 24 Dec 2026: who runs Purchase Order Management and Travel, Bills & Reimbursements,
// what each member may do, and the late limits. One document.
const memberSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  designation: { type: String, trim: true },
  active: { type: Boolean, default: true },
  edit: { type: Boolean, default: true },
  verify: { type: Boolean, default: true },
  pay: { type: Boolean, default: true },
  download: { type: Boolean, default: true },
  // Off by default so that the person entering a record does not approve it.
  approve: { type: Boolean, default: false },
}, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: String, default: 'team' },
  po: { type: memberSchema, default: () => ({}) },
  bills: { type: memberSchema, default: () => ({}) },
  limits: {
    poApprovalDays: { type: Number, min: 1, default: 3 },
    claimApprovalDays: { type: Number, min: 1, default: 3 },
    billVerifyDays: { type: Number, min: 1, default: 5 },
    paymentDays: { type: Number, min: 1, default: 7 },
  },
  history: [{ at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, action: String, _id: false }],
}, { timestamps: true });

export const FinanceTeamConfig = mongoose.models.FinanceTeamConfig ?? mongoose.model('FinanceTeamConfig', schema);
