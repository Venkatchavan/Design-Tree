// 24 Dec 2026: Finance dashboard request bodies.
import { z } from 'zod';
import { FEE_KEYS } from '../utils/financeCalc.js';

const OID = /^[0-9a-fA-F]{24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v) => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00.000Z`)) && new Date(`${v}T00:00:00.000Z`).toISOString().startsWith(v);

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const FY = /^\d{4}-\d{2}$/;

const oid = (msg) => z.string({ message: msg }).regex(OID, msg);
const month = (msg = 'Choose the month.') => z.string({ message: msg }).regex(MONTH, msg);
const day = (msg) => z.string({ message: msg }).refine(isDay, msg);
const text = (max) => z.string().trim().max(max, `Keep it within ${max} characters.`);
const required = (max, msg) => z.string({ message: msg }).trim().min(1, msg).max(max, `Keep it within ${max} characters.`);
const amount = (msg = 'Enter the amount as a number.') => z.number({ message: msg }).finite(msg).min(-1e12, msg).max(1e12, msg);
const positive = (msg = 'Enter an amount of zero or more.') => amount(msg).min(0, msg);
const reason = required(1000, 'Enter the reason for this change.');
const blankable = (schema) => z.union([schema, z.literal(''), z.null()]).optional();
const keyed = (value) => z.object(Object.fromEntries(FEE_KEYS.map((k) => [k, value]))).strict();

const changes = {
  invoice: z.object({
    date: day('Enter a valid invoice date.'), stage: text(60), projectType: text(60), service: text(60), salesAmount: amount(),
    teams: keyed(z.union([text(120), z.number(), z.null()]).optional()),
    feeOverride: keyed(z.union([amount('Enter the fee as a number.'), z.literal(''), z.null()]).optional()),
    excluded: z.boolean(),
  }).partial().strict(),
  order: z.object({
    woValue: positive(), fee: positive(),
    stages: z.array(z.object({ stage: text(60), pct: z.number().min(0).max(100), dueMonth: z.union([month(), z.literal('')]) }).strict()).max(20),
    excluded: z.boolean(),
  }).partial().strict(),
  employee: z.object({ monthly: positive('Enter the monthly cost as a number.'), from: month('Choose the month the cost is effective from.'), region: required(80, 'Select the region.') }).partial().strict(),
  allocation: z.object({
    hours: z.number({ message: 'Enter the hours.' }).min(0, 'Hours cannot be negative.').max(744, 'A month has at most 744 hours.'),
    project: z.union([oid('Select the project.'), z.literal('DT-INT')]), stage: text(60),
  }).partial().strict(),
  travel: z.object({ actual: positive('Enter the actual expense as a number.').nullable(), project: z.union([oid('Select the project.'), z.literal(''), z.null()]).transform((v) => v || null), purpose: text(500), excluded: z.boolean() }).partial().strict(),
  expense: z.object({
    amount: amount(), category: required(80, 'Select the category.'), month: month(), allocation: z.enum(['common', 'department', 'project'], { message: 'Choose how to allocate it.' }),
    department: blankable(text(80)), project: blankable(oid('Select the project.')), region: blankable(text(80)), excluded: z.boolean(),
  }).partial().strict(),
};
export const CHANGE_SCHEMAS = changes;

export const adjustSchema = z.object({
  recordType: z.enum(Object.keys(changes), { message: 'This record type cannot be adjusted.' }),
  id: required(200, 'Choose the record.'),
  changes: z.record(z.string(), z.unknown(), { message: 'Nothing to change.' }),
  reason,
}).strict();
export const revertSchema = z.object({ reason, recordType: z.enum(Object.keys(changes)).optional() }).strict();

const expenseFields = {
  category: required(80, 'Select the category.'), description: text(200).optional(), amount: amount(),
  allocation: z.enum(['common', 'department', 'project'], { message: 'Choose how to allocate it.' }).optional(),
  department: blankable(text(80)), project: blankable(oid('Select the project.')), region: blankable(text(80)),
};
export const expenseCreateSchema = z.object({
  kind: z.enum(['opex', 'overhead'], { message: 'Choose operating expense or overhead.' }),
  month: month(), toMonth: month('Choose the last month.').optional(), ...expenseFields,
}).strict();
export const expenseUpdateSchema = z.object({ month: month(), ...expenseFields, reason: text(1000) }).partial().strict();
export const expenseDeleteSchema = z.object({ reason: text(1000).optional() }).strict();
export const gridSchema = z.object({
  fy: z.string().regex(FY, 'Choose the financial year.'),
  kind: z.enum(['opex', 'overhead']),
  cells: z.array(z.object({ category: required(80, 'Select the category.'), line: text(200), month: month(), amount: amount().nullable() }).strict())
    .min(1, 'Nothing to save.').max(2000, 'Save fewer boxes at a time.'),
  reason: text(1000).optional(),
}).strict();

const names = z.array(required(80, 'A name is empty.')).min(1, 'Keep at least one entry.').max(200);
export const mastersSchema = z.object({
  departments: z.array(z.object({
    key: required(80, 'Each department needs a key.'), name: required(80, 'Each department needs a name.'), service: text(40).optional(),
    type: z.enum(['Billable', 'Supporting', 'Management']), aliases: z.array(text(80)).max(30).optional(), columns: z.array(z.enum(FEE_KEYS)).optional(),
  }).strict()).min(1).max(60),
  services: names,
  regions: z.array(z.object({
    key: required(80, 'Each region needs a key.'), name: required(80, 'Each region needs a name.'), office: text(80).optional(),
    branches: z.array(text(80)).max(50).optional(), states: z.array(text(80)).max(50).optional(),
  }).strict()).min(1).max(40),
  opexCategories: names,
  overheadCategories: names,
}).partial().strict();

const percent = z.number({ message: 'Enter each split % as a number.' }).min(0, 'A split % cannot be negative.').max(100, 'A split % cannot be more than 100.');
const splitRow = z.object(Object.fromEntries([...FEE_KEYS, 'MEP'].map((k) => [k, percent]))).partial().strict();
export const paramsSchema = z.object({
  split: z.object({ res: splitRow, resSmep: splitRow, com: splitRow, comSmep: splitRow }).partial().strict(),
  support: z.object({
    totalEmployeeCost: z.number({ message: 'Enter the total employee cost.' }).positive('The total employee cost must be more than zero.'),
    rows: z.array(z.object({
      key: z.string(), name: text(80).optional(), annual: positive().optional(),
      fixedPct: percent.nullable().optional(), use: z.enum(['annual', 'fixed']).optional(),
    }).strict()).max(20),
  }).partial().strict(),
  reason: text(1000),
}).partial().strict();
export const resetSchema = z.object({ reason: text(1000).optional() }).strict();

export const rolesSchema = z.object({
  roles: z.array(z.object({
    user: oid('Select the person.'), level: z.enum(['finance', 'management', 'dept'], { message: 'Select the access level.' }),
    department: z.string().trim().max(80).nullable().optional(),
    name: z.string().optional(), email: z.string().optional(),
  }).strict()).max(200),
}).strict();

export const snapshotSchema = z.object({ month: month() }).strict();
export const syncSchema = z.object({ fy: z.string().regex(FY).optional() }).strict();

export const importSchema = z.object({
  type: z.enum(['sales', 'teamcost', 'opex', 'overheads', 'employeecost', 'travel'], { message: 'Choose what you are uploading.' }),
  rows: z.array(z.record(z.string(), z.unknown()), { message: 'The file has no rows.' }).min(1, 'The file has no rows.').max(5000, 'Upload at most 5000 rows at a time.'),
  fileName: text(200).optional(),
  source: z.enum(['upload', 'manual', 'ledger']).optional(),
  split: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  support: z.object({ totalEmployeeCost: z.number().optional(), rows: z.array(z.record(z.string(), z.unknown())).optional() }).optional(),
}).strict();
