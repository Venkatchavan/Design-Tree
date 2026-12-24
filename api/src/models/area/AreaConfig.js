// 22 Dec 2026: Project Area & SFT settings of one project (spec section 10).
import mongoose from 'mongoose';

const towerSchema = new mongoose.Schema(
  { name: { type: String, required: true, trim: true }, floors: { type: Number, required: true }, refuge: [Number], service: [Number] },
  { _id: false },
);

const areaConfigSchema = new mongoose.Schema(
  {
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, unique: true },
    towers: [towerSchema],
    basements: { type: Number, default: 0 },
    podiums: { type: Number, default: 0 },
    stilts: { type: Number, default: 0 },
    clubhouses: { type: Number, default: 0 },
    clubFloors: { type: Number, default: 1 },
    parkingLevels: { type: Number, default: 0 },
    units: { type: Number, default: 0 },
    ancillary: [{ type: String, trim: true }],
    stageReached: { type: String, default: 'CD' },
    qaqcLead: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
    services: [{ type: String }],
    deadlines: { type: mongoose.Schema.Types.Mixed, default: () => ({ CD: {}, TD: {}, GFC: {} }) },
    // 24 Dec 2026: Team Leads who opened this project for area entry themselves, and who set it up.
    entryLeads: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Employee' }],
    setupBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
    constructionDueDay: { type: Number, default: 7, min: 1, max: 28 },
    mandatory: {
      drawingNo: { type: Boolean, default: true },
      drawingRev: { type: Boolean, default: true },
      measRef: { type: Boolean, default: true },
    },
  },
  { timestamps: true, minimize: false },
);

export const AreaConfig = mongoose.models.AreaConfig ?? mongoose.model('AreaConfig', areaConfigSchema);
