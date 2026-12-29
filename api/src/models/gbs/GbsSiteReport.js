import mongoose from 'mongoose';

// 29 Dec 2026: stage 7 site reports. Logging one sets the next due date (the stage target date).
const schema = new mongoose.Schema({
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  date: { type: String, required: true },
  remarks: { type: String, trim: true, maxlength: 1000, default: '' },
  loggedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  loggedByName: { type: String, trim: true },
}, { timestamps: true });

export const GbsSiteReport = mongoose.models.GbsSiteReport ?? mongoose.model('GbsSiteReport', schema);
