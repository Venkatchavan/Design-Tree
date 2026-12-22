// 22 Dec 2026: QS works request bodies (QS Head Dashboard v1.0 and My QS Works).
import { z } from 'zod';
import { QS_STAGES } from '../models/QsAllocation.js';
import { DELAY_REASONS, DOC_TYPES, PRIORITIES, QS_WORKS, QUERY_TYPES } from '../utils/qsWorkRules.js';

const OID = /^[0-9a-fA-F]{24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v) => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00.000Z`)) && new Date(`${v}T00:00:00.000Z`).toISOString().startsWith(v);
// http(s) links and \\server\share paths only, so a stored link can never run script.
export const isSafeLink = (v) => /^https?:\/\/\S+$/i.test(v) || /^\\\\[^\\/]+\\.+$/.test(v);
const LINK_MESSAGE = 'Enter a web link (https://…) or a network path (\\\\server\\folder\\file).';

const oid = (msg = 'Invalid id.') => z.string({ message: msg }).regex(OID, msg);
const day = (msg) => z.string({ message: msg }).refine(isDay, msg);
const optional = (max) => z.string().trim().max(max, `Keep it within ${max} characters.`).optional();
const required = (max, msg) => z.string({ message: msg }).trim().min(1, msg).max(max, `Keep it within ${max} characters.`);
const oneOf = (values, msg) => z.enum(values, { message: msg });
const dayOrBlank = (msg) => z.union([z.literal(''), day(msg)], { message: msg }).optional();
const link = () => z.string().trim().max(2000).refine((v) => v === '' || isSafeLink(v), LINK_MESSAGE).optional();

export const createRequestSchema = z.object({
  project: oid('Select the project.'),
  stage: oneOf(QS_STAGES, 'Select the design stage.'),
  requiredBy: day('Enter the BOQ required-by date.'),
  priority: oneOf(PRIORITIES, 'Select the priority.'),
  scope: optional(4000),
}).strict();

export const settingsSchema = z.object({
  requiredBy: day('Enter a valid required-by date.').optional(),
  priority: oneOf(PRIORITIES, 'Select the priority.').optional(),
  awaitingInput: optional(200),
}).strict();

export const emptySchema = z.object({}).strict();
export const reasonSchema = z.object({ reason: required(1000, 'Enter the reason.') }).strict();
export const returnSchema = z.object({ note: optional(2000) }).strict();
export const escalateSchema = z.object({ to: oid('Select who to escalate to.'), reason: required(2000, 'Enter the reason.') }).strict();

export const allotSchema = z.object({
  request: oid('Select the request.'),
  workNos: z.array(oneOf(QS_WORKS.map((w) => w.no), 'Unknown work.')).min(1, 'Select at least one work.').max(QS_WORKS.length),
  engineer: z.union([z.literal(''), z.null(), oid('Select the engineer.')], { message: 'Select the engineer.' }).optional(),
  startDate: dayOrBlank('Enter a valid start date.'),
  targetDate: dayOrBlank('Enter a valid target date.'),
  instructions: optional(1000),
  required: z.boolean().optional(),
}).strict();

export const remarksSchema = z.object({ remarks: required(1000, 'Enter the remarks.') }).strict();
export const textSchema = z.object({ text: required(2000, 'Write the message.') }).strict();

export const followUpCreateSchema = z.object({
  subject: required(300, 'Enter the subject.'),
  remarks: optional(1000),
  due: day('Enter the due date.'),
  workNo: oneOf(QS_WORKS.map((w) => w.no), 'Unknown work.').optional(),
}).strict();

export const followUpUpdateSchema = z.object({
  actionTaken: optional(1000),
  revisedDue: day('Enter a valid revised deadline.').optional(),
  close: z.boolean().optional(),
}).strict();

export const querySchema = z.object({
  type: oneOf(QUERY_TYPES, 'Select the query type.'),
  text: required(2000, 'Write the query.'),
  dueDate: dayOrBlank('Enter a valid due date.'),
}).strict();
export const respondSchema = z.object({ response: required(2000, 'Write the response.') }).strict();

export const documentSchema = z.object({
  type: oneOf(DOC_TYPES, 'Select the document type.'),
  title: required(300, 'Enter the title.'),
  link: required(2000, 'Enter the link.').refine(isSafeLink, LINK_MESSAGE),
}).strict();

const hours = z.number({ message: 'Enter the hours spent.' }).min(0.25, 'Hours must be between 0.25 and 16.').max(16, 'Hours must be between 0.25 and 16.');
const progress = z.number({ message: 'Enter the progress.' }).int('Progress is a whole number from 0 to 100.').min(0, 'Progress is 0 to 100.').max(100, 'Progress is 0 to 100.');

export const logWorkSchema = z.object({
  date: day('Enter the date.'),
  hours,
  progress,
  remark: required(2000, 'Write what was done.'),
}).strict();

export const timesheetUpdateSchema = z.object({
  date: day('Enter a valid date.').optional(),
  hours: hours.optional(),
  progress: progress.optional(),
  remark: required(2000, 'Write what was done.').optional(),
}).strict();

const selfChecked = z.literal(true, { message: 'Tick the self-check confirmation.' });

export const submitSchema = z.object({
  note: optional(2000),
  outputLink: link(),
  lateReason: optional(2000),
  selfChecked,
}).strict();

export const resubmitSchema = z.object({
  corrected: required(2000, 'Write what you corrected.'),
  outputLink: link(),
  lateReason: optional(2000),
  selfChecked,
}).strict();

export const delaySchema = z.object({
  reason: oneOf(DELAY_REASONS, 'Select the reason for the delay.'),
  expected: day('Enter the expected completion date.'),
  details: required(2000, 'Write what is holding it up.'),
}).strict();
