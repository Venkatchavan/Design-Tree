// 22 Dec 2026: one QS work (QS_WORKS) on a QS works request.
import mongoose from 'mongoose';
import { DELAY_REASONS, ITEM_STATUSES } from '../utils/qsWorkRules.js';

const { ObjectId } = mongoose.Schema.Types;

const qsWorkItemSchema = new mongoose.Schema(
  {
    request: { type: ObjectId, ref: 'QsAllocation', required: true, index: true },
    project: { type: ObjectId, ref: 'Project', required: true },
    workNo: { type: String, required: true },
    stageNo: { type: Number, required: true },
    stage: { type: String, required: true },
    name: { type: String, required: true },
    status: { type: String, enum: ITEM_STATUSES, default: 'Not started' },
    engineer: { type: ObjectId, ref: 'Employee', default: null, index: true },
    engineerName: { type: String, default: '' },
    startDate: { type: Date, default: null },
    targetDate: { type: Date, default: null },
    instructions: { type: String, trim: true, maxlength: 1000, default: '' },
    revisionNo: { type: Number, default: 0 },
    startedAt: Date,
    submittedAt: Date,
    firstSubmittedAt: Date,
    approvedAt: Date,
    engineerNote: { type: String, trim: true, maxlength: 2000 },
    outputLink: { type: String, trim: true, maxlength: 2000 },
    selfCheckedAt: Date,
    lateReason: { type: String, trim: true, maxlength: 2000 },
    headRemark: { type: String, trim: true, maxlength: 1000 },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    // Sum of its timesheet rows.
    hours: { type: Number, default: 0 },
    delayReason: { type: String, enum: DELAY_REASONS },
    delayExpected: Date,
    delayDetails: { type: String, trim: true, maxlength: 2000 },
    delayReportedAt: Date,
    delayCount: { type: Number, default: 0 },
    // Alert idempotency: the target date each reminder was last sent for.
    targetNotifiedFor: { type: Date, default: null },
    overdueNotifiedFor: { type: Date, default: null },
  },
  { timestamps: true },
);

qsWorkItemSchema.index({ request: 1, workNo: 1 }, { unique: true });
qsWorkItemSchema.index({ status: 1, targetDate: 1 });

export const QsWorkItem = mongoose.models.QsWorkItem ?? mongoose.model('QsWorkItem', qsWorkItemSchema);
