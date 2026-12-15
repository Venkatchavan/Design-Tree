import { auditProjectSchema } from '../utils/projectAudit.js';
import mongoose from 'mongoose';

// 15 Dec 2026: the QA/QC Team Lead allocates a project to one or more QA/QC
// engineers (QA/QC TL dashboard, section 2). One live allocation per project;
// reassignments and status changes are kept in `history`.
export const QAQC_ALLOCATION_STATUSES = ['Allocated', 'Under Inspection', 'On Hold', 'Completed', 'Cancelled'];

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

const qaqcAllocationSchema = new mongoose.Schema(
  {
    number: { type: String, trim: true, unique: true, sparse: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    // Set while the allocation is not cancelled; the partial unique index below keeps
    // one live allocation per project (no duplicate project entries).
    activeProject: { type: mongoose.Schema.Types.ObjectId },
    branch: { type: String, trim: true, index: true },
    location: { type: String, trim: true },
    client: { type: String, trim: true },
    engineers: [
      {
        employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
        responsibilities: { type: String, trim: true, maxlength: 2000 },
        _id: false,
      },
    ],
    allocationDate: { type: Date, default: Date.now },
    targetInspectionDate: { type: Date, index: true },
    status: { type: String, enum: QAQC_ALLOCATION_STATUSES, default: 'Allocated', index: true },
    remarks: { type: String, trim: true, maxlength: 2000 },
    allocatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    history: [historySchema],
    // Alert claims: the target date each reminder was already sent for.
    soonNotifiedFor: { type: Date },
    overdueNotifiedFor: { type: Date },
  },
  { timestamps: true },
);

qaqcAllocationSchema.index({ 'engineers.employee': 1, status: 1 });
qaqcAllocationSchema.index({ activeProject: 1 }, { unique: true, partialFilterExpression: { activeProject: { $type: 'objectId' } } });

export const QaqcAllocation =
  mongoose.models.QaqcAllocation ?? mongoose.model('QaqcAllocation', auditProjectSchema(qaqcAllocationSchema));
