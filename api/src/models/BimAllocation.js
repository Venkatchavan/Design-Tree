import mongoose from 'mongoose';

// CONTRACT (BIM module, 15 Dec 2026; owned by the BIM TL stream, read by the BIM Engineer stream).
// One BimAllocation = one project handed to the BIM team for one structural design stage.
// The BIM Team Lead creates / reassigns it; engineers and modellers only ever read the allocations
// they are named on (engineers[] / modellers[]). At most one ACTIVE allocation per project + stage
// (active = not cancelled and not Completed; kept in sync by the pre-save hook, so always use .save()
// when changing status / cancelled). Every change is appended to history[].
export const BIM_STAGES = ['CD', 'SD', 'DD', 'TD', 'GFC'];
export const BIM_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
// The 11 statuses of the BIM TL document §4.
export const BIM_ALLOCATION_STATUSES = [
  'Not Started', 'Yet to be Assigned', 'In Progress', 'Submitted for Review', 'Under Review',
  'Coordination Pending', 'Revision Required', 'Resubmitted', 'Approved', 'Completed', 'On Hold',
];

export const bimHistorySchema = new mongoose.Schema(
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

export const bimEscalationSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    toName: { type: String, trim: true },
    reason: { type: String, trim: true, required: true, maxlength: 2000 },
  },
  { _id: true },
);

const bimAllocationSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true, trim: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    branch: { type: String, trim: true, index: true },
    workOrderNo: { type: String, trim: true },
    stage: { type: String, enum: BIM_STAGES, required: true },
    scope: { type: String, trim: true, required: true, maxlength: 4000 },
    // BIM Team Lead who owns the allocation; engineers[] / modellers[] are Employee ids.
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true },
    leadName: { type: String, trim: true },
    engineers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true }],
    modellers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true }],
    priority: { type: String, enum: BIM_PRIORITIES, default: 'Medium' },
    targetDate: { type: Date, index: true },
    remarks: { type: String, trim: true, maxlength: 2000 },
    status: { type: String, enum: BIM_ALLOCATION_STATUSES, default: 'Not Started', index: true },
    cancelled: { type: Boolean, default: false },
    active: { type: Boolean, default: true, index: true },
    allocatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    allocatedByName: { type: String, trim: true },
    completedAt: { type: Date },
    escalations: [bimEscalationSchema],
    history: [bimHistorySchema],
  },
  { timestamps: true },
);

bimAllocationSchema.pre('validate', function setActive() {
  this.active = !this.cancelled && this.status !== 'Completed';
});
bimAllocationSchema.index({ project: 1, stage: 1 }, { unique: true, partialFilterExpression: { active: true } });

export const BimAllocation =
  mongoose.models.BimAllocation ?? mongoose.model('BimAllocation', bimAllocationSchema);
