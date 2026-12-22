// 22 Dec 2026: one department's submission for a project, stage and period.
import mongoose from 'mongoose';

const areaSubmissionSchema = new mongoose.Schema({
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
  stage: { type: String, required: true },
  service: { type: String, required: true },
  period: { type: String, required: true },
  status: { type: String, enum: ['submitted', 'resubmitted', 'approved', 'returned'], required: true },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  submittedByName: { type: String, default: '' },
  submittedAt: { type: Date },
  approvedByName: { type: String, default: '' },
  approvedAt: { type: Date, default: null },
  comment: { type: String, default: '' },
  // Set while the checklist runs, so nothing can be approved half way.
  checking: { type: Boolean },
  history: [{ at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, action: String, comment: String, _id: false }],
});
areaSubmissionSchema.index({ project: 1, stage: 1, service: 1, period: 1 }, { unique: true });

export const AreaSubmission = mongoose.models.AreaSubmission ?? mongoose.model('AreaSubmission', areaSubmissionSchema);
