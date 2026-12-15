import mongoose from 'mongoose';

// 15 Dec 2026 (QS Head dashboard): one record per BOQ version of a QS allocation.
// Engineer → QS Team Lead → QS Head → final approval. A returned version is
// closed (Returned by TL / Returned by Head) and the engineer resubmits as the
// next version, which starts from the previous element breakup. `history`
// is the approval audit trail (append-only). Structural BOQ only.
export const QS_BOQ_STATUSES = ['Draft', 'With QS Team Lead', 'With QS Head', 'Returned by TL', 'Returned by Head', 'Approved'];
export const QS_BOQ_ELEMENTS = [
  'Concrete', 'Reinforcement steel', 'Formwork', 'Footing and foundation', 'Column', 'Beam', 'Slab',
  'Shear wall', 'Staircase', 'Retaining wall', 'Other structural elements',
];
export const QS_BOQ_FILE_CATEGORIES = ['BOQ Excel files', 'Quantity calculation sheets', 'Structural drawings', 'Revision documents'];

const elementSchema = new mongoose.Schema(
  {
    element: { type: String, enum: QS_BOQ_ELEMENTS, required: true },
    item: { type: String, trim: true, required: true, maxlength: 200 },
    unit: { type: String, trim: true, maxlength: 20 },
    quantity: { type: Number, required: true, min: 0 },
    remarks: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false },
);

const fileSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true },
    file: { type: String, required: true },
    category: { type: String, trim: true },
    size: { type: Number },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    at: { type: Date, default: Date.now },
  },
  { _id: true },
);

const reviewSchema = new mongoose.Schema(
  {
    decision: { type: String, trim: true },
    remarks: { type: String, trim: true, maxlength: 2000 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    at: { type: Date },
  },
  { _id: false },
);

const historySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    action: { type: String, trim: true, required: true },
    fromStatus: { type: String, trim: true },
    toStatus: { type: String, trim: true },
    note: { type: String, trim: true, maxlength: 2000 },
  },
  { _id: true },
);

const qsBoqSchema = new mongoose.Schema(
  {
    allocation: { type: mongoose.Schema.Types.ObjectId, ref: 'QsAllocation', required: true, index: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    version: { type: Number, required: true, min: 1 },
    previous: { type: mongoose.Schema.Types.ObjectId, ref: 'QsBoq' },
    engineer: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true },
    engineerName: { type: String, trim: true },
    status: { type: String, enum: QS_BOQ_STATUSES, default: 'Draft', index: true },
    elements: [elementSchema],
    files: [fileSchema],
    // Drawing and BOQ cross-verification; quantity reconciliation.
    drawingVerified: { type: Boolean, default: false },
    reconciled: { type: Boolean, default: false },
    remarks: { type: String, trim: true, maxlength: 2000 },
    submittedAt: { type: Date },
    tlReview: { type: reviewSchema },
    headReview: { type: reviewSchema },
    approvedAt: { type: Date },
    history: [historySchema],
  },
  { timestamps: true },
);
qsBoqSchema.index({ allocation: 1, version: 1 }, { unique: true });

export const QsBoq = mongoose.models.QsBoq ?? mongoose.model('QsBoq', qsBoqSchema);
