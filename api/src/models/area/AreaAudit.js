// 22 Dec 2026: append-only revision history of the area module (spec section 11).
import mongoose from 'mongoose';

const areaAuditSchema = new mongoose.Schema({
  at: { type: Date, default: Date.now, index: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: { type: String, default: '' },
  role: { type: String, default: '' },
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', index: true },
  service: { type: String, default: null },
  stage: { type: String, default: null },
  action: { type: String, required: true },
  ref: { type: String, default: '' },
  changes: [{ field: String, from: String, to: String, _id: false }],
  reason: { type: String, default: '' },
});

const appendOnly = () => { throw new Error('The area history cannot be changed.'); };
areaAuditSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'], appendOnly);
areaAuditSchema.pre('save', function () { if (!this.isNew) appendOnly(); });

export const AreaAudit = mongoose.models.AreaAudit ?? mongoose.model('AreaAudit', areaAuditSchema);
