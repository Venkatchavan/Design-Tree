// 29 Dec 2026: request bodies of the Green Building module. Strict: an unknown field is refused.
import { z } from 'zod';
import { isDay } from '../utils/gbsRules.js';

const OID = /^[0-9a-fA-F]{24}$/;
const oid = (what) => z.string({ message: `Pick the ${what} from the list.` }).regex(OID, `Pick the ${what} from the list.`).transform((v) => v.toLowerCase());
const day = (what) => z.string({ message: `Enter a valid ${what}.` }).refine(isDay, `Enter a valid ${what}.`);
const version = z.number({ message: 'Refresh the page and try again.' }).int().min(0);
const text = (what, max) => z.string({ message: `Enter ${what}.` }).trim().max(max, `Keep ${what} within ${max} characters.`);

export const allocationSchema = z.object({
  __v: version,
  stage: z.number({ message: 'Choose the stage to allocate.' }).int().min(1).optional(),
  leadRole: z.enum(['pm', 'sm'], { message: 'Choose whether the Project Manager or the Sr. Manager is the Project Lead.' }),
  pm: oid('Project Manager').nullable().optional(),
  sm: oid('Sr. Manager').nullable().optional(),
  tasks: z.array(z.object({
    key: z.string().trim().min(1, 'Name the task to allocate.').max(60),
    assignee: oid('employee').nullable().optional(),
    dueDate: day('due date').nullable().optional(),
    instructions: text('the instructions', 300).optional(),
  }).strict()).max(40).default([]),
}).strict();

export const targetSchema = z.object({ __v: version, targetDate: day('target date').nullable() }).strict();
export const detailsSchema = z.object({
  __v: version,
  ratingTarget: text('the rating target', 100).optional(),
  finalRating: text('the final rating', 100).optional(),
  notes: text('the notes', 2000).optional(),
  reportFrequency: z.enum(['monthly', 'quarterly'], { message: 'Choose monthly or quarterly reports.' }).optional(),
}).strict();
export const completeSchema = z.object({ __v: version, confirm: z.boolean().optional(), targetDate: day('target date').nullable().optional() }).strict();
export const backSchema = z.object({ __v: version, targetDate: day('target date').nullable().optional() }).strict();
export const holdSchema = z.object({ __v: version, onHold: z.boolean({ message: 'Say whether the project is put on hold or resumed.' }), reason: text('the reason', 300).optional() }).strict();
export const doneSchema = z.object({ done: z.boolean({ message: 'Say whether the task is done or reopened.' }), __v: version.optional() }).strict();
export const updateSchema = z.object({ text: text('the update', 1000).min(1, 'Enter the update.') }).strict();
export const reportSchema = z.object({ date: day('report date'), remarks: text('the remarks', 1000).optional() }).strict();

const hours = z.number({ message: 'Enter the hours as a number.' }).finite('Enter the hours as a number.');
export const workSchema = z.object({
  entries: z.array(z.object({
    project: oid('project'),
    service: z.string({ message: 'Choose the service.' }).trim().min(1, 'Choose the service.'),
    task: z.string().trim().min(1).max(60).nullable().optional(),
    progress: z.number({ message: 'Enter the task progress as a number from 0 to 100.' }).int('Enter the task progress as a whole number from 0 to 100.').min(0, 'Task progress cannot be below 0%.').max(100, 'Task progress cannot be above 100%.').nullable().optional(),
    activity: z.string({ message: 'Choose the activity.' }).trim().min(1, 'Choose the activity.'),
    hours,
    remarks: z.string({ message: 'Enter the daily update / remarks.' }).trim().min(1, 'Enter the daily update / remarks.').max(1000, 'Keep the daily update / remarks within 1,000 characters.'),
    revision: z.object({
      no: text('the revision number', 60).optional(),
      requestedBy: text('who requested the revision', 120).optional(),
      reason: text('the revision reason', 500).optional(),
    }).strict().nullable().optional(),
  }).strict(), { message: 'Add at least one activity.' }).min(1, 'Add at least one activity.').max(60, 'A day can hold at most 60 activities.'),
}).strict();
