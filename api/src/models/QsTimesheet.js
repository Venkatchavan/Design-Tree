// 22 Dec 2026: hours and progress a QS engineer logged on a work.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const qsTimesheetSchema = new mongoose.Schema(
  {
    item: { type: ObjectId, ref: 'QsWorkItem', required: true, index: true },
    request: { type: ObjectId, ref: 'QsAllocation', required: true, index: true },
    project: { type: ObjectId, ref: 'Project', required: true },
    employee: { type: ObjectId, ref: 'Employee', required: true },
    date: { type: Date, required: true },
    hours: { type: Number, required: true, min: 0.25, max: 16 },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    remark: { type: String, trim: true, required: true, maxlength: 2000 },
  },
  { timestamps: true },
);

qsTimesheetSchema.index({ employee: 1, date: -1 });

export const QsTimesheet = mongoose.models.QsTimesheet ?? mongoose.model('QsTimesheet', qsTimesheetSchema);
