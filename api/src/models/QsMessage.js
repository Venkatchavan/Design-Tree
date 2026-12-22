// 22 Dec 2026: messages on a QS work between the engineer and the QS Head.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const qsMessageSchema = new mongoose.Schema({
  item: { type: ObjectId, ref: 'QsWorkItem', required: true, index: true },
  request: { type: ObjectId, ref: 'QsAllocation', required: true, index: true },
  from: { type: ObjectId, ref: 'User', required: true },
  fromName: { type: String, trim: true },
  to: { type: String, enum: ['head', 'engineer'], required: true },
  text: { type: String, trim: true, required: true, maxlength: 2000 },
  at: { type: Date, default: Date.now },
});

export const QsMessage = mongoose.models.QsMessage ?? mongoose.model('QsMessage', qsMessageSchema);
