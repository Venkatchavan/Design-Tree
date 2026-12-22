// 22 Dec 2026: correction / archive request on an approved record (spec section 7).
import mongoose from 'mongoose';

const areaRequestSchema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, unique: true },
    type: { type: String, enum: ['correction', 'archive'], required: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    service: { type: String, required: true },
    stage: { type: String, required: true },
    entryId: { type: String, required: true },
    reason: { type: String, required: true },
    remarks: { type: String, default: '' },
    proposed: { type: mongoose.Schema.Types.Mixed, default: null },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    byName: { type: String, default: '' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    at: { type: Date },
    decidedByName: { type: String, default: '' },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: '' },
  },
  { minimize: false },
);
// One pending request per entry, even when two arrive together.
areaRequestSchema.index({ entryId: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });

export const AreaRequest = mongoose.models.AreaRequest ?? mongoose.model('AreaRequest', areaRequestSchema);
