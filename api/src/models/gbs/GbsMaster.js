import mongoose from 'mongoose';
import { GBS_ACTIVITIES, GBS_SERVICES, GBS_STAGES } from '../../config/gbsDefaults.js';

// 29 Dec 2026: Green Building master lists. One document; seeded from config/gbsDefaults.js on the first read.
const taskSchema = new mongoose.Schema({
  key: { type: String, required: true, trim: true },
  title: { type: String, required: true, trim: true },
  usualRole: { type: String, enum: ['admin', 'td', 'lead', 'pm', 'sm'], required: true },
  kind: { type: String, enum: ['normal', 'milestone', 'auto'], default: 'normal' },
  auto: { type: String, trim: true },
}, { _id: false });

const stageSchema = new mongoose.Schema({
  no: { type: Number, required: true },
  name: { type: String, required: true, trim: true },
  systemStatus: { type: String, required: true, trim: true },
  reports: { type: Boolean, default: false },
  tasks: [taskSchema],
}, { _id: false });

const schema = new mongoose.Schema({
  _id: { type: String, default: 'gbs' },
  stages: [stageSchema],
  services: [{ type: String, trim: true }],
  activities: [{ type: String, trim: true }],
}, { timestamps: true });

export const GbsMaster = mongoose.models.GbsMaster ?? mongoose.model('GbsMaster', schema);
export const masterDefaults = () => ({ _id: 'gbs', stages: GBS_STAGES, services: GBS_SERVICES, activities: GBS_ACTIVITIES });
