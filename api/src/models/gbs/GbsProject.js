import mongoose from 'mongoose';

// 29 Dec 2026: the Green Building record of a DT-MIS project (name, client and location are read live from Project).
// Dates are 'YYYY-MM-DD' strings (IST). Every write sends __v: optimisticConcurrency raises it on each save.
const historySchema = new mongoose.Schema({
  stage: { type: Number, required: true },
  start: { type: String },
  completed: { type: String },
  completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  completedByName: { type: String, trim: true },
}, { _id: false });

const schema = new mongoose.Schema({
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, unique: true },
  ratingTarget: { type: String, trim: true, maxlength: 100, default: '' },
  finalRating: { type: String, trim: true, maxlength: 100, default: '' },
  stage: { type: Number, min: 1, default: 1 },
  stageStart: { type: String, default: null },
  targetDate: { type: String, default: null },
  // Which of the two named people is the Project Lead.
  leadRole: { type: String, enum: ['pm', 'sm', null], default: null },
  pm: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
  sm: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
  // The Technical Director who completed the final certification stage (owner of the closure tasks).
  td: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  onHold: { type: Boolean, default: false },
  completedAt: { type: String, default: null },
  reportFrequency: { type: String, enum: ['monthly', 'quarterly'], default: 'monthly' },
  notes: { type: String, trim: true, maxlength: 2000, default: '' },
  stageHistory: [historySchema],
  // Set by every write; a project that lost the GBS service stays hidden only while this is empty.
  lastActionAt: { type: Date, default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true, optimisticConcurrency: true });

export const GbsProject = mongoose.models.GbsProject ?? mongoose.model('GbsProject', schema);
