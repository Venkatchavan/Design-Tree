import { auditProjectSchema } from '../utils/projectAudit.js';
import mongoose from 'mongoose';
import { Counter } from './Counter.js';
import { Discrepancy } from './Discrepancy.js';

// 15 Dec 2026: QA/QC Log work (deck slide 6) and QA/QC TL review. Every new field
// is optional so visits logged through the earlier form keep working unchanged.
export const QAQC_ACTIVITY_TYPES = ['Site Visit', 'Quality Inspection', 'Drawing Verification', 'Quality Audit', 'Re-inspection', 'NCR', 'Site Coordination', 'Report Preparation', 'Follow-up Visit'];
export const QAQC_INSPECTION_CATEGORIES = ['Structural', 'Architectural', 'Civil', 'MEPF', 'Other'];
export const QAQC_INSPECTION_STATUSES = ['Completed', 'In Progress', 'Pending', 'Re-inspection Required'];
export const QAQC_APPROVAL_STATUSES = ['Draft', 'Submitted', 'Returned', 'Info Requested', 'Forwarded', 'Approved'];

const historySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: { type: String, trim: true },
    action: { type: String, trim: true, required: true },
    fromStatus: { type: String, trim: true },
    toStatus: { type: String, trim: true },
    revision: { type: Number },
    note: { type: String, trim: true, maxlength: 2000 },
  },
  { _id: true },
);

const siteVisitSchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    // Human-readable sequence (SV-2026-001…) assigned on create via Counter.
    visitId: { type: String, trim: true, uppercase: true, index: true },
    // Construction phase context (e.g. Construction, Initial).
    phase: { type: String, trim: true },
    visitType: { type: String, required: true, trim: true },
    date: { type: Date, default: Date.now },
    photos: [{ type: String, trim: true }],
    remarksClient: { type: String, trim: true },
    remarksDesigner: { type: String, trim: true },
    additionalVisit: { type: Boolean, default: false },
    discrepancyFound: { type: Boolean, default: false },
    severity: { type: String, trim: true },
    status: {
      type: String,
      enum: ['Logged', 'Reported', 'Approved'],
      default: 'Logged',
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // QA/QC Log work fields (slide 6).
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', index: true },
    activityType: { type: String, enum: QAQC_ACTIVITY_TYPES, trim: true },
    siteArea: { type: String, trim: true },
    inspectionCategory: { type: String, enum: QAQC_INSPECTION_CATEGORIES, trim: true },
    hoursSpent: { type: Number, min: 0, max: 24 },
    inspectionStatus: { type: String, enum: QAQC_INSPECTION_STATUSES, trim: true },
    observations: { type: String, trim: true, maxlength: 4000 },
    correctiveActions: { type: String, trim: true, maxlength: 4000 },
    nextFollowUpDate: { type: Date, index: true },
    followUpDone: { type: Boolean, default: false },
    followUpDoneAt: { type: Date },
    reports: [{ name: { type: String, trim: true }, file: { type: String, trim: true }, uploadedAt: { type: Date, default: Date.now }, _id: false }],
    // 19 Dec 2026: Share with STR team leads when a discrepancy is found (deck slide 14).
    sharedWith: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }],
    // Review and approval (QA/QC TL doc section 4).
    approvalStatus: { type: String, enum: QAQC_APPROVAL_STATUSES, index: true },
    submittedAt: { type: Date },
    reviewedAt: { type: Date },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: { type: Date },
    reviewRemarks: { type: String, trim: true, maxlength: 2000 },
    revision: { type: Number, default: 0 },
    forwardedTo: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    forwardedAt: { type: Date },
    history: [historySchema],
    // Alert claims (idempotent sweeps in services/qaqcAlerts.js): the follow-up date,
    // and the submission, each reminder was already sent for.
    soonNotifiedFor: { type: Date },
    overdueNotifiedFor: { type: Date },
    approvalNotifiedFor: { type: Number },
  },
  { timestamps: true },
);

// The earlier form only sends a visit type; the new form sends an activity type.
siteVisitSchema.pre('validate', function () {
  if (!this.visitType && this.activityType) this.visitType = this.activityType;
});

// A visit that finds a drawing discrepancy raises a designer alert: a
// Drawing discrepancy linked to the visit, created once.
async function raiseDrawingAlert(visit) {
  if (!visit?.discrepancyFound) return;
  if (await Discrepancy.exists({ siteVisit: visit._id })) return;
  const year = new Date().getFullYear();
  const counter = await Counter.findOneAndUpdate(
    { name: `discrepancy-${year}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  await Discrepancy.create({
    project: visit.project,
    discId: `DA-${year}-${String(counter.seq).padStart(2, '0')}`,
    kind: 'Drawing',
    severity: visit.severity || undefined,
    issue: visit.remarksDesigner || visit.remarksClient || `Drawing discrepancy found on site visit ${visit.visitId ?? ''}`.trim(),
    raised: visit.date,
    status: 'Open',
    siteVisit: visit._id,
  });
}

siteVisitSchema.post('save', raiseDrawingAlert);
siteVisitSchema.post('findOneAndUpdate', raiseDrawingAlert);

export const SiteVisit =
  mongoose.models.SiteVisit ?? mongoose.model('SiteVisit', auditProjectSchema(siteVisitSchema));
