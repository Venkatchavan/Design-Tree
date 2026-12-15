import { z } from 'zod';
import { BIM_PRIORITIES, BIM_STAGES } from '../models/BimAllocation.js';
import { BIM_FILE_CATEGORIES } from '../models/BimFile.js';
import { BIM_ISSUE_STATUSES, BIM_ISSUE_TYPES } from '../models/BimIssue.js';
import { BIM_TASK_CATEGORIES, BIM_TASK_STATUSES } from '../models/BimTask.js';

const OID = /^[0-9a-fA-F]{24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const oid = (msg) => z.string().regex(OID, msg);
const day = (msg) => z.string().regex(DAY, msg);
const text = (max = 2000) => z.string().trim().max(max);
const required = (msg, max = 2000) => z.string().trim().min(1, msg).max(max);
const team = z.array(oid('Invalid employee.')).max(60);

export const allocateSchema = z.object({
  project: oid('Select the project.'),
  stage: z.enum(BIM_STAGES, { message: 'Select the structural design stage.' }),
  scope: required('Write the scope of BIM work.', 4000),
  workOrderNo: text(60).optional(),
  engineers: team.default([]),
  modellers: team.default([]),
  priority: z.enum(BIM_PRIORITIES).default('Medium'),
  targetDate: day('Enter the target completion date.').optional().or(z.literal('')),
  remarks: text().optional(),
}).strict();

export const allocationUpdateSchema = z.object({
  scope: required('Write the scope of BIM work.', 4000).optional(),
  engineers: team.optional(),
  modellers: team.optional(),
  priority: z.enum(BIM_PRIORITIES).optional(),
  targetDate: day('Enter the target completion date.').optional().or(z.literal('')),
  remarks: text().optional(),
  note: text().optional(),
}).strict();

export const allocationStatusSchema = z.object({
  status: z.enum(['On Hold', 'Completed', 'Not Started'], { message: 'Choose On Hold, Completed or Resume.' }),
  note: text().optional(),
}).strict();

export const cancelSchema = z.object({ note: required('Give the reason for cancelling.') }).strict();

export const taskCreateSchema = z.object({
  allocation: oid('Select the project allocation.'),
  category: z.enum(BIM_TASK_CATEGORIES, { message: 'Select the activity type.' }),
  activity: required('Select or write the activity.', 300),
  element: text(200).optional(),
  description: text(4000).optional(),
  assignee: oid('Select the team member.').optional().or(z.literal('')),
  dueDate: day('Enter the due date.').optional().or(z.literal('')),
  priority: z.enum(BIM_PRIORITIES).default('Medium'),
  tlRemarks: text().optional(),
}).strict();

export const taskUpdateSchema = z.object({
  activity: required('Select or write the activity.', 300).optional(),
  element: text(200).optional(),
  description: text(4000).optional(),
  priority: z.enum(BIM_PRIORITIES).optional(),
  dueDate: day('Enter the due date.').optional(),
  reason: text(500).optional(),
  tlRemarks: text().optional(),
}).strict();

export const taskReassignSchema = z.object({
  assignee: oid('Select the team member.'),
  note: text().optional(),
}).strict();

export const taskStatusSchema = z.object({
  status: z.enum(BIM_TASK_STATUSES, { message: 'Select the status.' }),
  note: text().optional(),
}).strict();

export const followUpSchema = z.object({
  remarks: text().optional(),
  actionTaken: text().optional(),
  revisedDue: day('Enter the revised due date.').optional().or(z.literal('')),
}).strict();

const checks = z.object({
  completeness: z.boolean().optional(), accuracy: z.boolean().optional(), standards: z.boolean().optional(),
  alignment: z.boolean().optional(), clashesResolved: z.boolean().optional(),
}).strict();

export const approveSchema = z.object({
  note: text().optional(),
  checks: checks.optional(),
  forwardTo: z.enum(['QA/QC', 'Peer Review']).optional().or(z.literal('')),
}).strict();

export const returnSchema = z.object({
  remarks: required('Remarks are mandatory when a model is returned for correction.'),
  checks: checks.optional(),
}).strict();

export const forwardSchema = z.object({
  to: z.enum(['QA/QC', 'Peer Review'], { message: 'Choose QA/QC or Peer Review.' }),
  note: text().optional(),
}).strict();

export const stageResultSchema = z.object({
  result: z.enum(['cleared', 'returned']),
  note: text().optional(),
}).strict();

export const noteSchema = z.object({ note: required('Enter a note.') }).strict();
export const optionalNoteSchema = z.object({ note: text().optional() }).strict();

export const issueCreateSchema = z.object({
  project: oid('Select the project.'),
  allocation: oid('Invalid allocation.').optional().or(z.literal('')),
  task: oid('Invalid task.').optional().or(z.literal('')),
  type: z.enum(BIM_ISSUE_TYPES, { message: 'Select the type.' }),
  title: text(200).optional(),
  element: text(200).optional(),
  discipline: text(60).optional(),
  description: required('Describe the issue.', 4000),
  priority: z.enum(BIM_PRIORITIES).default('Medium'),
  assignee: oid('Select the person responsible.').optional().or(z.literal('')),
  team: text(120).optional(),
  dueDate: day('Enter the due date.').optional().or(z.literal('')),
}).strict();

export const issueAssignSchema = z.object({
  assignee: oid('Select the person responsible.').optional().or(z.literal('')),
  team: text(120).optional(),
  dueDate: day('Enter the due date.').optional().or(z.literal('')),
  note: text().optional(),
}).strict();

export const issueStatusSchema = z.object({
  status: z.enum(BIM_ISSUE_STATUSES, { message: 'Select the status.' }),
  note: text().optional(),
}).strict();

export const fileUploadSchema = z.object({
  project: oid('Select the project.'),
  category: z.enum(BIM_FILE_CATEGORIES, { message: 'Select the document type.' }),
  name: required('Enter the document name.', 200),
  revision: text(20).optional(),
  remarks: text().optional(),
  allocation: oid('Invalid allocation.').optional().or(z.literal('')),
}).strict();

export const escalateSchema = z.object({
  kind: z.enum(['task', 'issue', 'allocation']),
  id: oid('Select the item to escalate.'),
  to: oid('Select the Technical Director / Design Management Head.'),
  reason: required('Give the reason for the escalation.'),
}).strict();
