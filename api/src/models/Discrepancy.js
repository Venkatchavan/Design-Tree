import { auditProjectSchema } from '../utils/projectAudit.js';
import mongoose from 'mongoose';

// 15 Dec 2026: a Discrepancy also carries a QA/QC quality observation / NCR. The
// first three statuses are the original ones; the next four are the QA/QC flow.
export const DISCREPANCY_STATUSES = ['Open', 'In Progress', 'Closed', 'Under Review', 'Action Assigned', 'Rectification in Progress', 'Awaiting Re-inspection'];
// 19 Dec 2026: discrepancy category for photos (deck slide 15).
export const DISCREPANCY_CATEGORIES = ['Drawing', 'Site execution', 'Material', 'Safety', 'Other'];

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

const discrepancySchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    // Human-readable sequence (DA-2026-01…) assigned on create via Counter.
    discId: { type: String, trim: true, uppercase: true, index: true },
    // Construction vs Drawing discrepancy tracking.
    kind: {
      type: String,
      enum: ['Construction', 'Drawing'],
      default: 'Construction',
    },
    // 19 Dec 2026: category for discrepancy photos (deck slide 15).
    category: {
      type: String,
      enum: ['Drawing', 'Site execution', 'Material', 'Safety', 'Other'],
    },
    discipline: { type: String, trim: true },
    // Other discipline the coordination item is raised with.
    withDiscipline: { type: String, trim: true },
    severity: { type: String, trim: true },
    issue: { type: String, required: true, trim: true },
    raised: { type: Date, default: Date.now },
    due: { type: Date },
    status: {
      type: String,
      enum: DISCREPANCY_STATUSES,
      default: 'Open',
      index: true,
    },
    // Set when raised automatically from a site visit that found a drawing issue.
    siteVisit: { type: mongoose.Schema.Types.ObjectId, ref: 'SiteVisit', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // QA/QC observation / NCR fields (all optional).
    qaqc: { type: Boolean, default: false, index: true },
    isNcr: { type: Boolean, default: false },
    ncrApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    ncrApprovedAt: { type: Date },
    raisedByEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true },
    assigneeTeam: { type: String, trim: true },
    correctiveAction: { type: String, trim: true, maxlength: 4000 },
    targetDate: { type: Date, index: true },
    reinspectionDate: { type: Date },
    closedAt: { type: Date },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    evidence: [{
      name: { type: String, trim: true },
      file: { type: String, trim: true },
      note: { type: String, trim: true },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      at: { type: Date, default: Date.now },
      _id: false,
    }],
    history: [historySchema],
    // Alert claims: the date each reminder was already sent for.
    soonNotifiedFor: { type: Date },
    overdueNotifiedFor: { type: Date },
    reinspectionNotifiedFor: { type: Date },
  },
  { timestamps: true },
);

export const Discrepancy =
  mongoose.models.Discrepancy ??
  mongoose.model('Discrepancy', auditProjectSchema(discrepancySchema));
