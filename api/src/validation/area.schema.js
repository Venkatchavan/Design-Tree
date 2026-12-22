// 22 Dec 2026: request bodies for /api/area (Project Area & SFT).
import { z } from 'zod';
import { ALL_SERVICES, CATEGORIES, CLASSES, MILESTONE, REASONS, STAGES } from '../utils/areaRules.js';

const OID = /^[0-9a-fA-F]{24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD = new RegExp(`^(${MILESTONE}|\\d{4}-(0[1-9]|1[0-2]))$`);
const realDay = (v) => DAY.test(v) && !Number.isNaN(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

// Lower-cased: ids are compared as strings against stored ones (locks, scope, duplicates).
const oid = (msg) => z.string({ message: msg }).regex(OID, msg).transform((s) => s.toLowerCase());
const day = z.string().refine(realDay, 'Enter a valid date.');
const dayOrEmpty = z.union([z.literal(''), day], { message: 'Enter a valid date.' });
const text = (max = 2000) => z.string().trim().max(max, `Keep the text under ${max} characters.`);
const optText = (max) => text(max).nullable().optional();
const required = (msg, max = 2000) => z.string({ message: msg }).trim().min(1, msg).max(max, `Keep the text under ${max} characters.`);
const sft = z.number({ message: 'The area must be a positive number in SFT.' })
  .positive('The area must be a positive number in SFT.').max(1e9, 'The area is too large.');
const optSft = z.union([sft, z.literal(''), z.null()], { message: 'The area must be a positive number in SFT.' }).optional();
const stage = z.enum(STAGES, { message: 'Select the stage.' });
const service = z.enum(ALL_SERVICES, { message: 'Select the service / department.' });
const period = z.string().regex(PERIOD, 'Select the reporting period.');

const entryFields = {
  project: oid('Select the project.'),
  stage,
  service,
  period: z.union([period, z.literal('')]).optional(),
  reportDate: dayOrEmpty.optional(),
  structure: optText(100),
  level: optText(60),
  levelTo: optText(30),
  category: z.union([z.enum(Object.keys(CATEGORIES)), z.literal('')], { message: 'Select the area category.' }).optional(),
  subcategory: optText(100),
  classification: z.enum(CLASSES, { message: 'Select the classification.' }).optional(),
  includeInTotal: z.boolean().optional(),
  drawingNo: optText(100),
  drawingRev: optText(40),
  area: optSft,
  qcArea: optSft,
  detail: optText(4000),
  measRef: optText(100),
  boqRef: optText(100),
  siteVisit: z.union([oid('Select the site visit.'), z.literal(''), z.null()]).optional(),
  variationReason: optText(2000),
  remarks: optText(4000),
  confirmDuplicate: z.boolean().optional(),
  discrepancy: z.object({
    issue: required('Describe the discrepancy before saving.'),
    severity: z.enum(['Low', 'Medium', 'High', 'Critical', 'Minor', 'Major'], { message: 'Select the severity.' }).optional(),
    raiseRfi: z.boolean().optional(),
  }).strict().nullable().optional(),
};
export const entrySchema = z.object(entryFields).strict();
export const entryUpdateSchema = z.object(entryFields).partial().strict();
export const exceptionSchema = z.object({ note: optText(2000) }).strict();

const key = { project: oid('Select the project.'), stage, service, period };
export const submitSchema = z.object({ ...key, confirmedDuplicates: z.boolean().optional() }).strict();
export const approveSchema = z.object(key).strict();
export const returnSchema = z.object({ ...key, comment: required('A comment is required.') }).strict();

export const requestSchema = z.object({
  entryId: required('Select the record.', 60),
  type: z.enum(['correction', 'archive'], { message: 'Select the request type.' }),
  reason: z.enum(REASONS, { message: 'Select the reason.' }),
  remarks: optText(2000),
  proposed: z.object({
    area: optSft,
    qcArea: optSft,
    drawingRev: optText(40),
    structure: optText(100),
    level: optText(60),
    category: z.union([z.enum(Object.keys(CATEGORIES)), z.literal('')], { message: 'Select the area category.' }).optional(),
    subcategory: optText(100),
  }).strict().nullable().optional(),
}).strict();
export const decideSchema = z.object({ approve: z.boolean({ message: 'Authorise or reject the request.' }), note: optText(2000) }).strict();

const variationFields = {
  project: oid('Select the project.'),
  stage,
  structure: required('Select the structure, floor and subcategory.', 100),
  level: required('Select the structure, floor and subcategory.', 60),
  category: z.enum(Object.keys(CATEGORIES), { message: 'Select the area category.' }),
  subcategory: required('Select the structure, floor and subcategory.', 100),
  previousArea: z.union([z.number().min(0, 'Enter the previous area in SFT.').max(1e9), z.null()], { message: 'Enter the previous area in SFT.' }).optional(),
  revisedArea: z.number({ message: 'Enter the revised area in SFT.' }).positive('Enter the revised area in SFT.').max(1e9, 'The area is too large.'),
  reference: optText(200),
  reason: required('Give the reason for variation.'),
  remarks: optText(2000),
  intimatedRole: z.enum(['Admin', 'PTL', 'QS', 'QA/QC'], { message: 'Select who intimated the variation.' }).optional(),
  intimatedBy: optText(200),
};
export const variationSchema = z.object(variationFields).strict();
export const variationUpdateSchema = z.object(variationFields).partial().strict();

export const previousAreaSchema = z.object({
  project: oid('Select the project.'),
  stage,
  structure: required('Select the structure.', 100),
  level: required('Select the floor / level.', 60),
  subcategory: required('Select the subcategory.', 100),
  skipId: text(60).optional(),
});

const count = (max) => z.number().int('Use whole numbers.').min(0, 'Numbers cannot be negative.').max(max, `The value cannot exceed ${max}.`);
const floorList = z.array(count(200)).max(200);
const deadlineSet = z.partialRecord(service, dayOrEmpty);
export const configSchema = z.object({
  towers: z.array(z.object({
    name: required('Each tower needs a name and at least one floor.', 60),
    floors: z.number({ message: 'Each tower needs a name and at least one floor.' }).int().min(1, 'Each tower needs a name and at least one floor.').max(200),
    refuge: floorList.optional(),
    service: floorList.optional(),
  }).strict()).max(60),
  basements: count(10),
  podiums: count(10),
  stilts: count(5),
  clubhouses: count(20),
  clubFloors: count(20),
  parkingLevels: count(30),
  units: count(100000),
  ancillary: z.array(required('Enter the ancillary structure name.', 100)).max(60),
  stageReached: stage,
  qaqcLead: z.union([oid('Select the QA/QC lead.'), z.literal(''), z.null()]),
  services: z.array(service).min(1, 'Select at least one service.').max(ALL_SERVICES.length),
  deadlines: z.object({ CD: deadlineSet.optional(), TD: deadlineSet.optional(), GFC: deadlineSet.optional() }).strict(),
  constructionDueDay: z.number({ message: 'The due day is between 1 and 28.' }).int().min(1, 'The due day is between 1 and 28.').max(28, 'The due day is between 1 and 28.'),
  mandatory: z.object({ drawingNo: z.boolean().optional(), drawingRev: z.boolean().optional(), measRef: z.boolean().optional() }).strict(),
}).partial().strict();
