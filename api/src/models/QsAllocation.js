import mongoose from 'mongoose';

// 04 Dec 2026: Structural AD / TD / ATD / PTL / TL / Sr. TL allocate a project
// to the QS Head (Sumathi). Without this allocation the QS department has no
// project to work on. The allocator picks the stage and writes the work brief
// (exactly what QS has to do); the QS Head accepts it, picks the QS team and
// marks it In Progress / Completed. Every step is kept in `log`.
export const QS_STAGES = ['Preliminary concept', 'Concept', 'Schematic', 'Design development', 'Tender', 'GFC'];
// 15 Dec 2026 (QS Head dashboard): the BOQ workflow adds Not Started, Submitted for
// Review, Under Review, Revision Required, Resubmitted, Approved and On Hold.
// "Allocated" is what the dashboard shows as "Yet to be assigned".
export const QS_ALLOCATION_STATUSES = [
  'Allocated', 'Accepted', 'Not Started', 'In Progress', 'Submitted for Review', 'Under Review',
  'Revision Required', 'Resubmitted', 'Approved', 'On Hold', 'Completed', 'Cancelled',
  // 22 Dec 2026: the other statuses of a QS works request (flow 'works').
  'New – awaiting allotment', 'All Works Approved', 'Returned to Structural Design',
];
export const QS_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
export const QS_ACTIVITY_STATUSES = ['Not Started', 'In Progress', 'Completed', 'Not Applicable'];
export const QS_COORDINATION_KINDS = ['Missing drawings', 'Design clarifications', 'Revised drawings', 'Quantity discrepancies', 'Project scope changes'];
// Coordination kinds that leave the project waiting on the Structural design team.
export const QS_AWAITING_KINDS = ['Missing drawings', 'Design clarifications', 'Revised drawings'];
export const QS_DOC_CATEGORIES = ['Structural drawings', 'BOQ Excel files', 'Quantity calculation sheets', 'Revision documents', 'Review comments', 'Approved final BOQ'];
export const QS_ESCALATION_ROLES = ['design_mgmt_head', 'technical_director', 'assoc_technical_director', 'associate_director', 'founding_director', 'working_director', 'executive_director'];

const logSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    action: { type: String, trim: true, required: true },
    fromStatus: { type: String, trim: true },
    toStatus: { type: String, trim: true },
    note: { type: String, trim: true, maxlength: 2000 },
    workNo: { type: String, trim: true },
  },
  { _id: true },
);

const fileSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true },
    // 22 Dec 2026: QS works documents are links, not uploads.
    file: { type: String, required() { return !this.link; } },
    link: { type: String, trim: true, maxlength: 2000 },
    category: { type: String, trim: true },
    note: { type: String, trim: true, maxlength: 1000 },
    size: { type: Number },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    at: { type: Date, default: Date.now },
  },
  { _id: true },
);

// Quantity-surveying checklist per allocation (structural quantity estimation +
// BOQ preparation and verification). Keys come from the template in qsHead.controller.js.
const activitySchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    group: { type: String, trim: true },
    label: { type: String, trim: true },
    status: { type: String, enum: QS_ACTIVITY_STATUSES, default: 'Not Started' },
    quantity: { type: Number },
    unit: { type: String, trim: true, maxlength: 20 },
    remarks: { type: String, trim: true, maxlength: 1000 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedByName: { type: String, trim: true },
    updatedAt: { type: Date },
  },
  { _id: false },
);

// Follow-up log: due date, remarks, action taken and revised deadline. `auto`
// entries are written by the workflow and closed when the workflow moves on.
const followUpSchema = new mongoose.Schema(
  {
    due: { type: Date, required: true },
    origDue: { type: Date },
    remarks: { type: String, trim: true, maxlength: 1000 },
    actionTaken: { type: String, trim: true, maxlength: 1000 },
    revisedDue: { type: Date },
    auto: { type: Boolean, default: false },
    stage: { type: String, trim: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    ownerName: { type: String, trim: true },
    status: { type: String, enum: ['Open', 'Done'], default: 'Open' },
    doneAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdByName: { type: String, trim: true },
    createdAt: { type: Date, default: Date.now },
    overdueNotifiedFor: { type: Date, default: null },
    subject: { type: String, trim: true, maxlength: 300 },
    workNo: { type: String, trim: true },
  },
  { _id: true },
);

const escalationSchema = new mongoose.Schema(
  {
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    toName: { type: String, trim: true },
    toRole: { type: String, trim: true },
    reason: { type: String, trim: true, required: true, maxlength: 2000 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    at: { type: Date, default: Date.now },
    status: { type: String, enum: ['Open', 'Resolved'], default: 'Open' },
    resolvedAt: { type: Date },
    resolution: { type: String, trim: true, maxlength: 2000 },
    mail: { type: String, trim: true },
  },
  { _id: true },
);

// Coordination with the Structural design team (missing drawings, clarifications, ...).
const coordinationSchema = new mongoose.Schema(
  {
    // 22 Dec 2026: QS works design queries use type / text instead of kind / subject.
    kind: { type: String, enum: QS_COORDINATION_KINDS, required() { return this.ownerDocument?.()?.flow !== 'works'; } },
    subject: { type: String, trim: true, required() { return this.ownerDocument?.()?.flow !== 'works'; }, maxlength: 300 },
    type: { type: String, trim: true, maxlength: 100 },
    text: { type: String, trim: true, maxlength: 2000 },
    dueDate: { type: Date },
    respondedByName: { type: String, trim: true },
    respondedAt: { type: Date },
    details: { type: String, trim: true, maxlength: 2000 },
    status: { type: String, enum: ['Open', 'Resolved'], default: 'Open' },
    response: { type: String, trim: true, maxlength: 2000 },
    raisedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    raisedByName: { type: String, trim: true },
    raisedAt: { type: Date, default: Date.now },
    resolvedAt: { type: Date },
    resolvedByName: { type: String, trim: true },
    files: [fileSchema],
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
    // 15 Dec 2026: QS Head dashboard. The Head allocates the project to a QS Team
    // Lead and the engineers (qsTeam above), with priority and target date.
    workOrderNo: { type: String, trim: true, maxlength: 80 },
    qsTeamLead: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true },
    priority: { type: String, enum: QS_PRIORITIES, default: 'Medium' },
    targetSubmissionDate: { type: Date },
    remarks: { type: String, trim: true, maxlength: 2000 },
    assignedAt: { type: Date },
    statusBeforeHold: { type: String, trim: true },
    holdReason: { type: String, trim: true, maxlength: 1000 },
    activities: [activitySchema],
    followUps: [followUpSchema],
    escalations: [escalationSchema],
    coordination: [coordinationSchema],
    documents: [fileSchema],
    // Alert idempotency: the target date each reminder was last sent for.
    upcomingNotifiedFor: { type: Date, default: null },
    overdueNotifiedFor: { type: Date, default: null },
    status: { type: String, enum: QS_ALLOCATION_STATUSES, default: 'Allocated', index: true },
    completedAt: { type: Date },
    log: [logSchema],
    // 22 Dec 2026: QS works (QS Head Dashboard v1.0).
    flow: { type: String, enum: ['works'] },
    // The project id while the works request is open: one open request per project.
    openWorksProject: { type: mongoose.Schema.Types.ObjectId },
    approvedOn: { type: Date },
    returnedOn: { type: Date },
    returnNote: { type: String, trim: true, maxlength: 2000 },
    returnedByName: { type: String, trim: true },
    acknowledgedOn: { type: Date },
    awaitingInput: { type: String, trim: true, maxlength: 200, default: '' },
    workStatusBeforeHold: { type: String, trim: true },
  },
  { timestamps: true },
);

qsAllocationSchema.index({ openWorksProject: 1 }, { unique: true, sparse: true });

export const QsAllocation =
  mongoose.models.QsAllocation ?? mongoose.model('QsAllocation', qsAllocationSchema);
