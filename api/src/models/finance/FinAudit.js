import mongoose from 'mongoose';

// 24 Dec 2026: finance audit trail. Entries are only ever added.
const schema = new mongoose.Schema({
  at: { type: Date, default: Date.now, index: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String,
  action: { type: String, required: true },
  recordType: String,
  recordId: String,
  record: String,
  // Set only for records that belong to one department; a department login sees just those.
  department: String,
  before: mongoose.Schema.Types.Mixed,
  after: mongoose.Schema.Types.Mixed,
  reason: String,
}, { minimize: false });

const refuse = () => { throw new Error('The finance audit trail cannot be changed.'); };
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'], refuse);
schema.pre('save', function appendOnly() { if (!this.isNew) refuse(); });
schema.pre('deleteOne', { document: true, query: false }, refuse);

export const FinAudit = mongoose.models.FinAudit ?? mongoose.model('FinAudit', schema);
