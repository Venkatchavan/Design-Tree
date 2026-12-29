import mongoose from 'mongoose';

// 29 Dec 2026: one entry for each Excel import of travel bookings (who, when, which file, which trips).
// It is only ever added to; no route edits or deletes it.
const lineSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'TravelBooking' },
    row: { type: Number },
    text: { type: String },
  },
  { _id: false },
);
const travelImportLogSchema = new mongoose.Schema({
  at: { type: Date, default: Date.now, index: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: { type: String, trim: true },
  fileName: { type: String, trim: true },
  count: { type: Number, default: 0 },
  lines: { type: [lineSchema], default: [] },
});

export const TravelImportLog =
  mongoose.models.TravelImportLog ??
  mongoose.model('TravelImportLog', travelImportLogSchema);
