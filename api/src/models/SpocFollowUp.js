import mongoose from 'mongoose';

// 03 Dec 2026: SPOC due dates under Pending & follow-up. The SPOC records the
// commitments made in meetings and the revision / submission follow-ups with a
// due date; every change, and the due-date reminders the hourly sweep raises
// (due tomorrow / today / overdue), is appended to the item's log.
export const FOLLOW_UP_KINDS = ['Meeting commitment', 'Revision follow-up', 'Submission follow-up'];
export const FOLLOW_UP_STATUSES = ['Open', 'Done'];

const logSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    text: { type: String, trim: true, required: true },
    auto: { type: Boolean, default: false },
  },
  { _id: false },
);

const spocFollowUpSchema = new mongoose.Schema(
  {
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    kind: { type: String, enum: FOLLOW_UP_KINDS, required: true },
    item: { type: String, trim: true, required: true, maxlength: 1000 },
    // Who owes it: Client, Architect, PMC, an internal team, …
    party: { type: String, trim: true, maxlength: 120 },
    service: { type: String, trim: true, maxlength: 60 },
    meetingDate: Date,
    dueDate: { type: Date, required: true, index: true },
    status: { type: String, enum: FOLLOW_UP_STATUSES, default: 'Open', index: true },
    doneAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Reminder claims, reset when the due date moves.
    dueSoonLoggedAt: { type: Date, default: null },
    overdueLoggedAt: { type: Date, default: null },
    log: [logSchema],
  },
  { timestamps: true },
);

export const SpocFollowUp =
  mongoose.models.SpocFollowUp ?? mongoose.model('SpocFollowUp', spocFollowUpSchema);
