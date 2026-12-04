import mongoose from 'mongoose';

// 04 Dec 2026 (Due Date Tracking §10.2): the follow-up Activity Log. Append-only:
// the application can insert entries but never update or delete them. The
// Project Activity Log reads it by project.
const schema = new mongoose.Schema(
  {
    followUp: { type: mongoose.Schema.Types.ObjectId, ref: 'SpocFollowUp', required: true, index: true, immutable: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true, immutable: true },
    at: { type: Date, default: Date.now, required: true, immutable: true },
    // null = System (automatic entries).
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', immutable: true },
    byName: { type: String, trim: true, required: true, immutable: true },
    action: { type: String, trim: true, required: true, immutable: true },
    detail: { type: String, trim: true, immutable: true },
  },
  { versionKey: false },
);
schema.index({ project: 1, at: -1, _id: -1 });

function readOnly() {
  throw Object.assign(new Error('The follow-up Activity Log is append-only.'), { status: 403 });
}
schema.pre('save', function () {
  if (!this.isNew) readOnly();
});
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'])
  schema.pre(op, readOnly);
schema.pre('deleteOne', { document: true, query: false }, readOnly);
schema.pre('bulkWrite', readOnly);

export const FollowUpActivity =
  mongoose.models.FollowUpActivity ?? mongoose.model('FollowUpActivity', schema);
