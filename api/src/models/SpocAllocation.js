import { auditProjectSchema } from '../utils/projectAudit.js';
import mongoose from 'mongoose';

// SPOC ↔ project allocation (§5.1 step 17, §4.22 Project Directory).
const spocAllocationSchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    coordinator: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      required: true,
      index: true,
    },
    services: [{ type: String, trim: true }],
    // 02 Dec 2026: the SPOC adds services to an allocated project and revises a
    // service together with its date. `services` stays the list other modules
    // read; serviceDates holds each service's target date, serviceRevisions the log.
    serviceDates: [
      {
        service: { type: String, trim: true, required: true },
        date: { type: Date },
        _id: false,
      },
    ],
    serviceRevisions: [
      {
        action: { type: String, enum: ['Added', 'Revised'], required: true },
        fromService: { type: String, trim: true },
        toService: { type: String, trim: true },
        fromDate: { type: Date },
        toDate: { type: Date },
        reason: { type: String, trim: true },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        byName: { type: String, trim: true },
        at: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    active: { type: Boolean, default: true },
    status: {
      type: String,
      enum: ['Proposed', 'Approved'],
      default: 'Proposed',
    },
    // 29 Dec 2026: made by a single-service Team Lead assignment (utils/leadSpoc.js) and removed with it.
    fromTeamLead: { type: Boolean },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

spocAllocationSchema.index({ project: 1, coordinator: 1 }, { unique: true });

export const SpocAllocation =
  mongoose.models.SpocAllocation ??
  mongoose.model('SpocAllocation', auditProjectSchema(spocAllocationSchema));
