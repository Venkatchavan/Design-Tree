import { auditProjectSchema } from '../utils/projectAudit.js';
import mongoose from 'mongoose';

export const TASK_STATUSES = [
  'Open',
  'In Progress',
  'Submitted',
  'Approved',
  'Needs Attention',
];
export const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
// Reasons offered when the person who assigned a task corrects it.
export const TASK_EDIT_REASONS = [
  'Selecting the wrong Engineer/Drafter or team member with a similar name',
  'Assigning work to the wrong project',
  'Selecting the wrong project stage (CD, SD, DD, TD, GFC)',
  'Entering incorrect task details or scope of work',
  'Assigning work to an employee who is already overloaded or unavailable',
];

const taskSchema = new mongoose.Schema(
  {
    members: [
      { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    ],
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    stage: { type: String, trim: true },
    deliverable: { type: String, trim: true },
    dueDate: { type: Date },
    // 06 Nov 2026: each extension of the due date, with the reason, so the task
    // is extended instead of being entered again.
    dueDateHistory: [{
      _id: false,
      from: Date,
      to: Date,
      reason: { type: String, trim: true, maxlength: 1000 },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      at: Date,
      // 08 Dec 2026: 'extend' = Extend due date; 'edit' = due date changed through Edit task.
      source: { type: String, enum: ['extend', 'edit'] },
    }],
    // Corrections to the assigned fields, each with the reason chosen.
    editHistory: [{
      _id: false,
      changes: [{
        _id: false,
        field: String,
        from: mongoose.Schema.Types.Mixed,
        to: mongoose.Schema.Types.Mixed,
      }],
      reason: { type: String, enum: TASK_EDIT_REASONS },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      at: Date,
    }],
    priority: { type: String, enum: TASK_PRIORITIES, default: 'Medium' },
    notes: { type: String, trim: true },
    status: { type: String, enum: TASK_STATUSES, default: 'Open', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Set once the due-soon / overdue bell alerts went out, so each fires once.
    dueSoonNotifiedAt: { type: Date },
    overdueNotifiedAt: { type: Date },
  },
  { timestamps: true },
);

export const Task =
  mongoose.models.Task ?? mongoose.model('Task', auditProjectSchema(taskSchema));
