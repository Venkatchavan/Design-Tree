import mongoose from 'mongoose';

// 24 Dec 2026: Finance dashboard masters, calculation parameters and access roles. One document;
// empty lists and parameters mean "use the defaults of the client's master sheets".
const schema = new mongoose.Schema({
  _id: { type: String, default: 'masters' },
  departments: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  services: { type: [String], default: undefined },
  regions: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  opexCategories: { type: [String], default: undefined },
  overheadCategories: { type: [String], default: undefined },
  params: { type: mongoose.Schema.Types.Mixed },
  roles: [{
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    level: { type: String, enum: ['finance', 'management', 'dept'], required: true },
    department: { type: String, trim: true },
    _id: false,
  }],
  // Last "Sync now".
  syncedAt: Date,
}, { timestamps: true, minimize: false });

export const FinanceMasters = mongoose.models.FinanceMasters ?? mongoose.model('FinanceMasters', schema);
