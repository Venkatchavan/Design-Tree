import { z } from 'zod';
import { QS_ACTIVITY_STATUSES, QS_COORDINATION_KINDS, QS_DOC_CATEGORIES, QS_PRIORITIES, QS_STAGES } from '../models/QsAllocation.js';
import { QS_BOQ_ELEMENTS } from '../models/QsBoq.js';

// 15 Dec 2026: QS Head dashboard request bodies (structural quantity surveying / BOQ only).
const OID = /^[0-9a-fA-F]{24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const oid = (msg = 'Invalid id.') => z.string().regex(OID, msg);
const text = (max = 2000) => z.string().trim().max(max);

export const assignSchema = z.object({
  qsTeamLead: oid('Select the QS Team Lead.'),
  engineers: z.array(oid()).min(1, 'Assign at least one QS Engineer.').max(50),
  workOrderNo: text(80).optional(),
  priority: z.enum(QS_PRIORITIES, { message: 'Select the priority.' }),
  targetSubmissionDate: z.string().regex(DAY, 'Set the target submission date.'),
  remarks: text().optional(),
}).strict();

export const reasonSchema = z.object({ reason: text(1000).min(1, 'Enter the reason.') }).strict();

export const activitySchema = z.object({
  status: z.enum(QS_ACTIVITY_STATUSES),
  quantity: z.number().min(0).max(1e12).nullable().optional(),
  unit: text(20).optional(),
  remarks: text(1000).optional(),
}).strict();

export const elementSchema = z.object({
  element: z.enum(QS_BOQ_ELEMENTS, { message: 'Pick the structural element.' }),
  item: text(200).min(1, 'Describe each BOQ item.'),
  unit: text(20).optional(),
  quantity: z.number({ message: 'Enter the quantity for every item.' }).min(0, 'Quantity cannot be negative.').max(1e12),
  remarks: text(500).optional(),
}).strict();

export const boqUpdateSchema = z.object({
  elements: z.array(elementSchema).max(1000).optional(),
  remarks: text().optional(),
  drawingVerified: z.boolean().optional(),
  reconciled: z.boolean().optional(),
}).strict();

export const submitSchema = z.object({ remarks: text().optional() }).strict();

export const tlReviewSchema = z.object({
  decision: z.enum(['forward', 'return'], { message: 'Choose forward or return.' }),
  remarks: text().optional(),
}).strict().superRefine((v, ctx) => {
  if (v.decision === 'return' && !v.remarks) ctx.addIssue({ code: 'custom', path: ['remarks'], message: 'Remarks are mandatory when returning a BOQ for revision.' });
});

export const headReviewSchema = z.object({
  decision: z.enum(['approve', 'return'], { message: 'Choose approve or return.' }),
  remarks: text().optional(),
}).strict().superRefine((v, ctx) => {
  if (v.decision === 'return' && !v.remarks) ctx.addIssue({ code: 'custom', path: ['remarks'], message: 'Remarks are mandatory when returning a BOQ for revision.' });
});

export const followUpCreateSchema = z.object({
  due: z.string().regex(DAY, 'Enter the due date.'),
  remarks: text(1000).min(1, 'Enter the remarks.'),
  owner: oid().optional(),
}).strict();

export const followUpUpdateSchema = z.object({
  actionTaken: text(1000).optional(),
  revisedDue: z.string().regex(DAY, 'Enter the revised deadline.').optional(),
  remarks: text(1000).optional(),
  done: z.boolean().optional(),
}).strict();

export const coordinationCreateSchema = z.object({
  kind: z.enum(QS_COORDINATION_KINDS, { message: 'Pick what the coordination is about.' }),
  subject: text(300).min(1, 'Enter the subject.'),
  details: text().optional(),
}).strict();

export const coordinationUpdateSchema = z.object({
  status: z.enum(['Open', 'Resolved']),
  response: text().optional(),
}).strict();

export const documentFieldsSchema = z.object({
  category: z.enum(QS_DOC_CATEGORIES, { message: 'Pick the document category.' }),
  note: text(1000).optional(),
}).strict();

export const escalateSchema = z.object({
  to: oid('Select who to escalate to.'),
  reason: text().min(1, 'Enter the reason for escalating.'),
}).strict();

export const resolveEscalationSchema = z.object({ resolution: text().optional() }).strict();

export const filterSchema = z.object({
  branch: z.string().trim().max(80).optional(),
  project: oid().optional(),
  tl: oid().optional(),
  engineer: oid().optional(),
  stage: z.enum(QS_STAGES).optional(),
  status: z.string().trim().max(40).optional(),
  from: z.string().regex(DAY).optional(),
  to: z.string().regex(DAY).optional(),
  card: z.string().trim().max(40).optional(),
}).strict();
