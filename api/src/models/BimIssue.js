import mongoose from 'mongoose';
import { bimEscalationSchema, bimHistorySchema } from './BimAllocation.js';
import { bimFileRefSchema } from './BimTask.js';

// CONTRACT (BIM module, 15 Dec 2026; owned by the BIM TL stream, read/written by the BIM Engineer stream).
// A BimIssue is a clash / coordination issue / query to the structural design team / request for a drawing,
// raised by the BIM Team Lead or an engineer. Engineers see issues they raised or are assigned to, and may
// raise new ones (status Open / Reported), add comments and screenshots, and move status forward
// (Under Coordination ... Resolved); the TL assigns resolution responsibility and closes.
// "Unresolved" = status not Resolved / Closed. history[] is the project-wise communication history.
export const BIM_ISSUE_TYPES = ['Clash', 'Coordination', 'Query', 'Drawing request'];
export const BIM_ISSUE_STATUSES = [
  'Open', 'Reported', 'Under Coordination', 'Awaiting Clarification', 'Resolution in Progress', 'Resolved', 'Closed',
];
export const BIM_ISSUE_DONE = ['Resolved', 'Closed'];
export const BIM_DISCIPLINES = ['Structural', 'Architectural', 'MEP', 'Electrical', 'Plumbing', 'HVAC', 'Fire', 'Other'];

const commentSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    text: { type: String, trim: true, maxlength: 2000 },
    files: [bimFileRefSchema],
  },
  { _id: true },
);

const bimIssueSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true, trim: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    allocation: { type: mongoose.Schema.Types.ObjectId, ref: 'BimAllocation', index: true },
    task: { type: mongoose.Schema.Types.ObjectId, ref: 'BimTask' },
    type: { type: String, enum: BIM_ISSUE_TYPES, default: 'Clash', index: true },
    title: { type: String, trim: true, maxlength: 200 },
    element: { type: String, trim: true, maxlength: 200 }, // affected structural element
    discipline: { type: String, trim: true, maxlength: 60 }, // BIM_DISCIPLINES suggested; free text allowed
    description: { type: String, trim: true, required: true, maxlength: 4000 },
    screenshots: [bimFileRefSchema], // clash screenshots
    correctedScreenshots: [bimFileRefSchema], // corrected-model screenshots
    status: { type: String, enum: BIM_ISSUE_STATUSES, default: 'Open', index: true },
    priority: { type: String, enum: ['Low', 'Medium', 'High', 'Critical'], default: 'Medium' },
    raisedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    raisedByEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true },
    raisedByName: { type: String, trim: true },
    // Who must resolve it (clash resolution responsibility) and the concerned team, e.g. "Structural Design Team".
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true },
    assigneeName: { type: String, trim: true },
    team: { type: String, trim: true, maxlength: 120 },
    dueDate: { type: Date },
    resolvedAt: { type: Date },
    closedAt: { type: Date },
    comments: [commentSchema],
    escalations: [bimEscalationSchema],
    history: [bimHistorySchema],
    // Alert sweep idempotency.
    raisedNotifiedAt: { type: Date },
    overdueNotifiedFor: { type: Date, default: null },
  },
  { timestamps: true },
);

export const BimIssue = mongoose.models.BimIssue ?? mongoose.model('BimIssue', bimIssueSchema);
