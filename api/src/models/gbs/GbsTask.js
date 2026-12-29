import mongoose from 'mongoose';

// 29 Dec 2026: allocation and completion of one master task of one project. Rows exist only when needed;
// the read model merges the master tasks with them.
const schema = new mongoose.Schema({
  gbsProject: { type: mongoose.Schema.Types.ObjectId, ref: 'GbsProject', required: true },
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  stage: { type: Number, required: true },
  key: { type: String, required: true, trim: true },
  assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
  dueDate: { type: String, default: null },
  instructions: { type: String, trim: true, maxlength: 300, default: '' },
  allocatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  allocatedOn: { type: Date },
  done: { type: Boolean, default: false },
  doneBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  doneOn: { type: Date },
}, { timestamps: true });

schema.index({ gbsProject: 1, stage: 1, key: 1 }, { unique: true });

export const GbsTask = mongoose.models.GbsTask ?? mongoose.model('GbsTask', schema);
