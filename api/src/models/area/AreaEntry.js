// 22 Dec 2026: one area record. A correction adds a new revision; nothing is erased.
import mongoose from 'mongoose';

const ref = (name) => ({ type: mongoose.Schema.Types.ObjectId, ref: name, default: null });
const text = { type: String, trim: true, default: '' };

const areaEntrySchema = new mongoose.Schema(
  {
    entryId: { type: String, required: true, unique: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    stage: { type: String, required: true },
    service: { type: String, required: true },
    period: { type: String, required: true },
    reportDate: { type: String, default: '' },
    structure: text,
    level: text,
    levels: [{ type: String }],
    floors: { type: Number, default: 1 },
    category: text,
    subcategory: text,
    classification: { type: String, default: 'Built-up' },
    includeInTotal: { type: Boolean, default: true },
    drawingNo: text,
    drawingRev: text,
    area: { type: Number, default: null },
    qcArea: { type: Number, default: null },
    detail: text,
    measRef: text,
    boqRef: text,
    siteVisit: ref('SiteVisit'),
    siteVisitNo: text,
    discrepancy: ref('Discrepancy'),
    discrepancyNo: text,
    rfi: ref('Rfi'),
    rfiNo: text,
    variationReason: text,
    exception: { type: mongoose.Schema.Types.Mixed, default: null },
    remarks: text,
    status: { type: String, enum: ['draft', 'submitted', 'resubmitted', 'approved', 'returned'], default: 'draft' },
    enteredBy: ref('User'),
    enteredByName: text,
    enteredAt: { type: Date },
    modifiedByName: text,
    modifiedAt: { type: Date },
    submittedAt: { type: Date, default: null },
    approvedAt: { type: Date, default: null },
    rev: { type: Number, default: 0 },
    prevEntryId: { type: String, default: null },
    supersededBy: { type: String, default: null },
    superseded: { type: Boolean, default: false },
    archived: { type: Boolean, default: false },
    archive: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { minimize: false },
);
areaEntrySchema.index({ project: 1, stage: 1, service: 1, period: 1 });

export const AreaEntry = mongoose.models.AreaEntry ?? mongoose.model('AreaEntry', areaEntrySchema);
