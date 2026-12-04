import mongoose from 'mongoose';

// 04 Dec 2026: Structural AD / TD / ATD / PTL / TL / Sr. TL allocate a project
// to the QS Head (Sumathi). Without this allocation the QS department has no
// project to work on. The allocator picks the stage and writes the work brief
// (exactly what QS has to do); the QS Head accepts it, picks the QS team and
// marks it In Progress / Completed. Every step is kept in `log`.
export const QS_STAGES = ['Preliminary concept', 'Concept', 'Schematic', 'Design development', 'Tender', 'GFC'];
export const QS_ALLOCATION_STATUSES = ['Allocated', 'Accepted', 'In Progress', 'Completed', 'Cancelled'];

const logSchema = new mongoose.Schema(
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

const qsAllocationSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true, trim: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    stage: { type: String, enum: QS_STAGES, required: true },
    // Work brief: what exactly QS has to do.
    scope: { type: String, trim: true, required: true, maxlength: 4000 },
    requiredBy: { type: Date },
    allocatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    allocatedByEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    allocatedByName: { type: String, trim: true },
    allocatedByDesignation: { type: String, trim: true },
    qsHead: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    qsHeadName: { type: String, trim: true },
    qsTeam: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true }],
    status: { type: String, enum: QS_ALLOCATION_STATUSES, default: 'Allocated', index: true },
    completedAt: { type: Date },
    log: [logSchema],
  },
  { timestamps: true },
);

export const QsAllocation =
  mongoose.models.QsAllocation ?? mongoose.model('QsAllocation', qsAllocationSchema);
