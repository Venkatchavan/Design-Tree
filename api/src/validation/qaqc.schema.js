import { z } from 'zod';
import { QAQC_ACTIVITY_TYPES, QAQC_INSPECTION_CATEGORIES, QAQC_INSPECTION_STATUSES } from '../models/SiteVisit.js';
import { QAQC_ALLOCATION_STATUSES } from '../models/QaqcAllocation.js';

// 15 Dec 2026: request bodies for /api/qaqc.
const OID = /^[0-9a-fA-F]{24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const oid = (msg = 'Invalid id.') => z.string().regex(OID, msg);
const day = (msg) => z.string().regex(DAY, msg);
const text = (max = 4000) => z.string().trim().max(max);

export const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];
export const DISCREPANCY_CATEGORIES = ['Drawing', 'Site execution', 'Material', 'Safety', 'Other'];

// Log work (slide 6). Everything but the project, activity and date is optional so
// a draft can be saved early; submission checks the report content separately.
export const visitSchema = z.object({
  project: oid('Select the project.'),
  activityType: z.enum(QAQC_ACTIVITY_TYPES, { message: 'Select the activity type.' }),
  date: day('Enter the visit date.'),
  siteArea: text(300).optional(),
  inspectionCategory: z.enum(QAQC_INSPECTION_CATEGORIES).optional(),
  hoursSpent: z.number().min(0, 'Hours cannot be negative.').max(24, 'Hours cannot exceed 24.').optional(),
  inspectionStatus: z.enum(QAQC_INSPECTION_STATUSES).optional(),
  observations: text().optional(),
  correctiveActions: text().optional(),
  nextFollowUpDate: day('Enter the follow-up date.').optional().or(z.literal('')),
  additionalVisit: z.boolean().optional(),
  discrepancyFound: z.boolean().optional(),
  sharedWith: z.array(oid()).max(20).optional(),
  // 19 Dec 2026: nested discrepancy object (deck slides 14, 15).
  discrepancy: z.object({
    category: z.enum(DISCREPANCY_CATEGORIES),
    discipline: text(100).optional(),
    severity: z.enum(SEVERITIES).optional(),
    raised: day().optional(),
    due: day().optional(),
    issue: text(4000),
  }).strict().optional(),
  // Raise the findings as a quality observation (or NCR) when the visit is saved.
  raiseObservation: z.object({ isNcr: z.boolean().optional(), severity: z.enum(SEVERITIES).optional(), discipline: text(100).optional() }).strict().optional(),
}).strict();
export const visitUpdateSchema = visitSchema.partial().strict();

export const followUpUpdateSchema = z.object({
  done: z.boolean().optional(),
  nextFollowUpDate: day('Enter the follow-up date.').optional().or(z.literal('')),
}).strict();

export const reviewSchema = z.object({
  action: z.enum(['approve', 'return', 'request-info', 'forward']),
  remarks: text(2000).optional(),
}).strict();
export const headReviewSchema = z.object({
  action: z.enum(['approve', 'return']),
  remarks: text(2000).optional(),
}).strict();

export const allocationSchema = z.object({
  project: oid('Select the project.'),
  engineers: z.array(z.object({ employee: oid('Select the engineer.'), responsibilities: text(2000).optional() }).strict()).min(1, 'Select at least one QA/QC engineer.').max(20),
  location: text(300).optional(),
  client: text(200).optional(),
  branch: text(100).optional(),
  allocationDate: day('Enter the allocation date.').optional().or(z.literal('')),
  targetInspectionDate: day('Enter the target inspection date.').optional().or(z.literal('')),
  remarks: text(2000).optional(),
}).strict();
export const allocationUpdateSchema = z.object({
  engineers: z.array(z.object({ employee: oid('Select the engineer.'), responsibilities: text(2000).optional() }).strict()).min(1, 'Select at least one QA/QC engineer.').max(20).optional(),
  location: text(300).optional(),
  client: text(200).optional(),
  targetInspectionDate: day('Enter the target inspection date.').optional().or(z.literal('')),
  status: z.enum(QAQC_ALLOCATION_STATUSES).optional(),
  note: text(2000).optional(),
}).strict();

export const observationSchema = z.object({
  visit: oid('Select the site visit.'),
  issue: z.string().trim().min(1, 'Describe the observation.').max(4000),
  severity: z.enum(SEVERITIES).optional(),
  discipline: text(100).optional(),
  isNcr: z.boolean().optional(),
  targetDate: day('Enter the target date.').optional().or(z.literal('')),
}).strict();

export const observationActionSchema = z.object({
  action: z.enum(['review', 'approve-ncr', 'assign', 'reinspect', 'close', 'return']),
  remarks: text(2000).optional(),
  assignee: oid('Select the responsible person.').optional(),
  assigneeTeam: text(200).optional(),
  correctiveAction: text().optional(),
  targetDate: day('Enter the target rectification date.').optional(),
  reinspectionDate: day('Enter the re-inspection date.').optional(),
}).strict();

export const progressSchema = z.object({
  status: z.enum(['Rectification in Progress', 'Awaiting Re-inspection']),
  note: text(2000).optional(),
}).strict();
