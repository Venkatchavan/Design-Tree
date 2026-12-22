// 22 Dec 2026: stage-wise variation record (spec section 5). Does not change area entries.
import mongoose from 'mongoose';

const areaVariationSchema = new mongoose.Schema({
  variationId: { type: String, required: true, unique: true },
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  stage: { type: String, required: true },
  intimatedRole: { type: String, enum: ['Admin', 'PTL', 'QS', 'QA/QC'], required: true },
  intimatedBy: { type: String, default: '' },
  department: { type: String, default: null },
  structure: { type: String, required: true },
  level: { type: String, required: true },
  category: { type: String, default: '' },
  subcategory: { type: String, required: true },
  previousArea: { type: Number, required: true },
  revisedArea: { type: Number, required: true },
  reference: { type: String, default: '' },
  reason: { type: String, required: true },
  remarks: { type: String, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdByName: { type: String, default: '' },
  createdAt: { type: Date },
  updatedAt: { type: Date },
  updatedByName: { type: String, default: '' },
  history: [{ at: Date, byName: String, role: String, action: String, changes: [{ field: String, from: String, to: String, _id: false }], _id: false }],
});

export const AreaVariation = mongoose.models.AreaVariation ?? mongoose.model('AreaVariation', areaVariationSchema);
