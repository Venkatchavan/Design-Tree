import mongoose from 'mongoose';
import { bimEscalationSchema, bimHistorySchema } from './BimAllocation.js';

// CONTRACT (BIM module, 15 Dec 2026; owned by the BIM TL stream, read/written by the BIM Engineer stream).
// A BimTask is one activity the BIM Team Lead gives to one engineer / modeller of a BimAllocation.
//  - Engineers only see tasks where assignee = their Employee id; only the TL creates / assigns / reassigns.
//  - Engineer writes: status (Not Started -> In Progress -> Submitted for Review, Resubmitted, On Hold),
//    updates[] (daily progress), submissions[] (model / IFC / drawings; version = 1,2,3...).
//  - TL writes: tlRemarks, priority, dueDate, review fields on a submission, Under Review / Revision Required /
//    Approved / Completed, Coordination Pending, reviewStage.
//  - Files are stored paths from utils/storage.js (fileRef subdocs); history[] is the append-only activity log.
//  - "Done" for follow-ups / performance = status Approved or Completed.
export const BIM_TASK_CATEGORIES = ['Modelling', 'Coordination', 'Deliverables'];
// The 9 engineer-visible statuses of the BIM Engineer document §5 plus TL-only Coordination Pending.
export const BIM_ENGINEER_STATUSES = [
  'Not Started', 'In Progress', 'Submitted for Review', 'Under Review', 'Revision Required',
  'Resubmitted', 'Approved', 'Completed', 'On Hold',
];
export const BIM_TASK_STATUSES = [...BIM_ENGINEER_STATUSES, 'Coordination Pending'];
export const BIM_DONE_STATUSES = ['Approved', 'Completed'];
export const BIM_REVIEW_STAGES = ['Team Lead', 'QA/QC', 'Peer Review', 'Final'];
export const BIM_SUBMISSION_STATUSES = ['Submitted for Review', 'Under Review', 'Revision Required', 'Resubmitted', 'Approved'];

export const bimFileRefSchema = new mongoose.Schema(
  {
    file: { type: String, trim: true, required: true }, // stored path (UPLOAD_DIR relative)
    name: { type: String, trim: true },
    size: { type: Number },
    mime: { type: String, trim: true },
    at: { type: Date, default: Date.now },
  },
  { _id: true },
);

// Daily progress update (BIM Engineer document §4).
const updateSchema = new mongoose.Schema(
  {
    date: { type: Date, required: true },
    activity: { type: String, trim: true, maxlength: 300 },
    element: { type: String, trim: true, maxlength: 200 },
    workCompleted: { type: String, trim: true, maxlength: 2000 },
    progressPct: { type: Number, min: 0, max: 100 },
    pendingWork: { type: String, trim: true, maxlength: 2000 },
    issuesFaced: { type: String, trim: true, maxlength: 2000 },
    supportRequired: { type: String, trim: true, maxlength: 2000 },
    expectedCompletion: { type: Date },
    screenshots: [bimFileRefSchema],
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    at: { type: Date, default: Date.now },
  },
  { _id: true },
);

const reviewCommentSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    decision: { type: String, trim: true }, // Under Review | Returned | Approved | Forwarded | Cleared | Comment
    text: { type: String, trim: true, maxlength: 2000 },
  },
  { _id: true },
);

// Model submission (BIM Engineer document §5). version counts submissions of the task (1, 2, 3...).
const submissionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    activity: { type: String, trim: true, maxlength: 300 },
    modelFile: bimFileRefSchema, // Revit / model file (up to 200 MB)
    ifcFile: bimFileRefSchema,
    supportingDrawings: [bimFileRefSchema],
    date: { type: Date, default: Date.now },
    remarks: { type: String, trim: true, maxlength: 2000 },
    status: { type: String, enum: BIM_SUBMISSION_STATUSES, default: 'Submitted for Review' },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    submittedByEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    // TL verification (BIM TL document §4).
    checks: {
      completeness: Boolean, accuracy: Boolean, standards: Boolean, alignment: Boolean, clashesResolved: Boolean,
    },
    reviewComments: [reviewCommentSchema],
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    forwardedTo: { type: String, enum: ['QA/QC', 'Peer Review'] },
    forwardedAt: { type: Date },
    // Set once the TL has been notified of this submission (alert sweep idempotency).
    notifiedAt: { type: Date },
  },
  { _id: true },
);

const dueRevisionSchema = new mongoose.Schema(
  {
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    reason: { type: String, trim: true, required: true, maxlength: 500 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const bimTaskSchema = new mongoose.Schema(
  {
    number: { type: String, trim: true, index: true },
    allocation: { type: mongoose.Schema.Types.ObjectId, ref: 'BimAllocation', required: true, index: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    category: { type: String, enum: BIM_TASK_CATEGORIES, required: true, index: true },
    activity: { type: String, trim: true, required: true, maxlength: 300 }, // e.g. Column and beam modelling
    element: { type: String, trim: true, maxlength: 200 }, // structural element
    description: { type: String, trim: true, maxlength: 4000 },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true }, // empty = Yet to be assigned
    assigneeName: { type: String, trim: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    assignedDate: { type: Date, default: Date.now },
    dueDate: { type: Date, index: true },
    origDue: { type: Date, immutable: true },
    dueRevisions: [dueRevisionSchema],
    priority: { type: String, enum: ['Low', 'Medium', 'High', 'Critical'], default: 'Medium' },
    status: { type: String, enum: BIM_TASK_STATUSES, default: 'Not Started', index: true },
    reviewStage: { type: String, enum: BIM_REVIEW_STAGES, default: 'Team Lead' },
    tlRemarks: { type: String, trim: true, maxlength: 2000 },
    attachments: [bimFileRefSchema], // reference drawings / TL instruction files
    progressPct: { type: Number, min: 0, max: 100, default: 0 }, // latest daily update (100 once done)
    updates: [updateSchema],
    submissions: [submissionSchema],
    revisions: { type: Number, default: 0 }, // times the TL returned a submission
    firstSubmittedAt: { type: Date },
    completedAt: { type: Date },
    // Latest Pending & Follow-ups entry (remarks, action taken); the full trail is in history[].
    followUp: { remarks: String, actionTaken: String, at: Date, byName: String },
    escalations: [bimEscalationSchema],
    history: [bimHistorySchema],
    // Alert sweep idempotency: the due date the notice was last sent for.
    dueSoonNotifiedFor: { type: Date, default: null },
    overdueNotifiedFor: { type: Date, default: null },
  },
  { timestamps: true },
);
bimTaskSchema.index({ assignee: 1, status: 1 });

export const BimTask = mongoose.models.BimTask ?? mongoose.model('BimTask', bimTaskSchema);
