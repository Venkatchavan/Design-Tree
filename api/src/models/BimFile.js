import mongoose from 'mongoose';

// CONTRACT (BIM module, 15 Dec 2026; owned by the BIM TL stream, read by the BIM Engineer stream).
// Project-wise document / model store with version control. A "document" is project + category + name;
// each upload is a new BimFile with version = previous + 1, supersedes = the previous latest, and the
// previous row gets isLatest=false, supersededBy=<new id>. Exactly one row per document has isLatest=true.
// `approved` marks the revision the team must model from (latest approved drawing); the TL sets it.
// Files are stored paths from utils/storage.js (model files up to 200 MB).
export const BIM_FILE_CATEGORIES = [
  'Structural Drawing', 'Revised Structural Drawing', 'Architectural Drawing', 'MEP Drawing',
  'Revit Model', 'IFC Model', 'Linked Model', 'Reference Model', 'Revised Model',
  'Clash Detection Report', 'Model Review Report', 'Coordination Comment',
  'Final BIM Deliverable', 'BIM Standard', 'TL Instruction', 'Other',
];

const bimFileSchema = new mongoose.Schema(
  {
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    allocation: { type: mongoose.Schema.Types.ObjectId, ref: 'BimAllocation', index: true },
    task: { type: mongoose.Schema.Types.ObjectId, ref: 'BimTask' },
    category: { type: String, enum: BIM_FILE_CATEGORIES, required: true, index: true },
    name: { type: String, trim: true, required: true, maxlength: 200 }, // document title
    version: { type: Number, default: 1 },
    revision: { type: String, trim: true, maxlength: 20 }, // drawing revision label, e.g. R2
    file: { type: String, trim: true, required: true }, // stored path
    originalName: { type: String, trim: true },
    size: { type: Number },
    mime: { type: String, trim: true },
    remarks: { type: String, trim: true, maxlength: 2000 },
    supersedes: { type: mongoose.Schema.Types.ObjectId, ref: 'BimFile' },
    supersededBy: { type: mongoose.Schema.Types.ObjectId, ref: 'BimFile' },
    isLatest: { type: Boolean, default: true, index: true },
    approved: { type: Boolean, default: false },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: { type: Date },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    uploadedByName: { type: String, trim: true },
  },
  { timestamps: true },
);
bimFileSchema.index({ project: 1, category: 1, name: 1, version: -1 });

export const BimFile = mongoose.models.BimFile ?? mongoose.model('BimFile', bimFileSchema);
