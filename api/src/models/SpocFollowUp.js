import mongoose from 'mongoose';

// 04 Dec 2026 (DT-MIS Due Date Tracking, SPOC Dashboard → Pending & Follow-ups).
// One record per commitment a SPOC makes. Upcoming / Due Today / Overdue are
// derived from the due date; only Open and Completed are stored. origDue is set
// once at creation and never changed. Every change is written to the separate,
// append-only FollowUpActivity table.
export const FOLLOW_UP_TYPES = ['Meeting', 'Drawing Revision', 'Submission', 'Other'];
export const FOLLOW_UP_STATUSES = ['Open', 'Completed'];
export const FOLLOW_UP_RESPONSES = ['Acknowledged', 'In Progress', 'Done', 'Need More Info'];

// Records saved before 04 Dec used these values; migrateLegacyFollowUps maps them.
export const LEGACY_KINDS = { 'Meeting commitment': 'Meeting', 'Revision follow-up': 'Drawing Revision', 'Submission follow-up': 'Submission' };

const revisionSchema = new mongoose.Schema(
  {
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    reason: { type: String, trim: true, required: true, maxlength: 500 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const spocFollowUpSchema = new mongoose.Schema(
  {
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    kind: { type: String, enum: [...FOLLOW_UP_TYPES, ...Object.keys(LEGACY_KINDS)], required: true },
    // Description / action required.
    item: { type: String, trim: true, required: true, maxlength: 1000 },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
    assigneeName: { type: String, trim: true, maxlength: 120 },
    // 09 Dec 2026: service the follow-up belongs to (Structural, Mechanical, ...; optional).
    service: { type: String, trim: true, maxlength: 40 },
    // The assignee's latest answer (Acknowledged / In Progress / Done / Need More Info).
    lastResponse: {
      status: { type: String, enum: FOLLOW_UP_RESPONSES },
      note: { type: String, trim: true, maxlength: 1000 },
      at: Date,
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      byName: { type: String, trim: true },
    },
    dueDate: { type: Date, required: true, index: true },
    origDue: { type: Date, immutable: true },
    remarks: { type: String, trim: true, maxlength: 1000 },
    status: { type: String, enum: [...FOLLOW_UP_STATUSES, 'Done'], default: 'Open', index: true },
    completedOn: Date,
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    spoc: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Due date the overdue notice was last sent for (one notice per due date).
    overdueNotifiedFor: { type: Date, default: null },
    revisions: [revisionSchema],
  },
  { timestamps: true },
);

export const SpocFollowUp =
  mongoose.models.SpocFollowUp ?? mongoose.model('SpocFollowUp', spocFollowUpSchema);
