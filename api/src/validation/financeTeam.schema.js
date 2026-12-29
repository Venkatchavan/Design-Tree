// 24 Dec 2026: request bodies for Purchase Order Management and Travel, Bills & Reimbursements.
import { z } from 'zod';
import {
  APPROVAL_STATUSES, CLAIM_PAYMENTS, CLAIM_TYPES, CLIENT_STATUSES, DEPARTMENTS, EXPENSE_TYPES, HOSPITALITY, PO_PAYMENTS,
  TRAVEL_MODES, TRIP_STATUSES,
} from '../utils/financeTeamRules.js';

const OID = /^[0-9a-fA-F]{24}$/;
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

const day = (label) => z.string().refine((v) => v === '' || isDay(v), `Enter a valid ${label}.`).optional();
const text = (label, max = 200) => z.string().trim().max(max, `Keep ${label} within ${max} characters.`).optional();
const required = (msg, max = 200) => z.string({ message: msg }).trim().min(1, msg).max(max, `Keep it within ${max} characters.`);
const amount = (label) => z.number({ message: `Enter the ${label} as a number.` }).finite().min(0, `The ${label} cannot be negative.`).max(1e10, `The ${label} is too large.`);
const positive = (label) => amount(label).refine((n) => n > 0, `The ${label} must be more than zero.`);
const ref = () => z.union([z.literal(''), z.null(), z.string().regex(OID, 'Pick the value from the list.')]).optional();
const oneOf = (values, msg) => z.enum(values, { message: msg }).optional();
const blankOr = (values, msg) => z.enum(['', ...values], { message: msg }).optional();
const flag = () => z.boolean().optional();
const version = z.number({ message: 'Reload the record and try again.' }).int().min(0);
const forUpdate = (schema) => schema.partial().extend({ __v: version }).strict();

export const poSchema = z.object({
  number: text('the PO number', 60),
  issueDate: day('issue date'),
  dueDate: day('due date'),
  projectId: ref(),
  projectName: required('Enter the project.'),
  department: blankOr(DEPARTMENTS, 'Select the department from the list.'),
  vendorName: required('Enter the vendor name.'),
  vendorContact: text('the vendor contact'),
  vendorPhone: text('the phone number', 40),
  vendorEmail: text('the email address'),
  gstin: text('the GSTIN', 20),
  amount: positive('PO amount'),
  requestedById: ref(),
  requestedByName: text('the requester name'),
  approvalStatus: oneOf(APPROVAL_STATUSES, 'Select the approval status.'),
  paymentStatus: oneOf(PO_PAYMENTS, 'Select the payment status.'),
  completedOn: day('completion date'),
  remarks: text('the remarks', 4000),
  reason: text('the reason', 1000),
}).strict();
export const poUpdateSchema = forUpdate(poSchema);

const expenses = z.object(Object.fromEntries(EXPENSE_TYPES.map(([k, label]) => [k, amount(`${label.toLowerCase()} amount`).optional()]))).strict();
export const tripSchema = z.object({
  employeeId: z.string({ message: 'Select the employee.' }).regex(OID, 'Select the employee.'),
  projectId: ref(),
  projectName: text('the project name'),
  client: text('the client name'),
  department: blankOr(DEPARTMENTS, 'Select the department from the list.'),
  location: text('the location'),
  purpose: text('the travel purpose', 1000),
  travelFrom: day('travel from date'),
  travelTo: day('travel to date'),
  mode: blankOr(TRAVEL_MODES, 'Select the travel mode.'),
  bookingRef: text('the booking reference'),
  hotel: text('the hotel'),
  advance: amount('advance amount').optional(),
  advanceDate: day('advance date'),
  expenses: expenses.optional(),
  billsSubmitted: flag(),
  hardcopyReceived: flag(),
  billsReceivedOn: day('bills received date'),
  status: oneOf(TRIP_STATUSES, 'Select the settlement status.'),
  remarks: text('the remarks', 4000),
  travelBookingId: ref(),
}).strict();
export const tripUpdateSchema = tripSchema.omit({ travelBookingId: true }).partial().extend({ __v: version }).strict();

export const verifySchema = z.object({
  ...Object.fromEntries(EXPENSE_TYPES.map(([k]) => [k, flag()])),
  hardcopyReceived: flag(),
  originalReceived: flag(),
  amountMatches: flag(),
  verifiedBy: text('the verifier name'),
  verifiedOn: day('verification date'),
  remarks: text('the remarks', 2000),
  __v: version,
}).strict();

export const claimSchema = z.object({
  number: text('the claim number', 60),
  submittedOn: day('submission date'),
  tripId: ref(),
  employeeId: ref(),
  employeeName: text('the employee name'),
  empId: text('the employee ID', 40),
  projectId: ref(),
  projectName: text('the project name'),
  department: blankOr(DEPARTMENTS, 'Select the department from the list.'),
  expenseType: oneOf(CLAIM_TYPES, 'Select the expense type.'),
  description: text('the description', 2000),
  amount: positive('submitted amount'),
  approvalStatus: oneOf(APPROVAL_STATUSES, 'Select the approval status.'),
  approvedAmount: positive('approved amount').nullable().optional(),
  paymentStatus: oneOf(CLAIM_PAYMENTS, 'Select the payment status.'),
  payBy: day('pay-by date'),
  paidOn: day('paid date'),
  remarks: text('the remarks', 4000),
  reason: text('the reason', 1000),
}).strict();
export const claimUpdateSchema = forUpdate(claimSchema);

export const clientSchema = z.object({
  tripId: ref(),
  employeeId: ref(),
  employeeName: text('the employee name'),
  empId: text('the employee ID', 40),
  client: text('the client name'),
  projectId: ref(),
  projectName: text('the project name'),
  department: blankOr(DEPARTMENTS, 'Select the department from the list.'),
  travelFrom: day('travel from date'),
  travelTo: day('travel to date'),
  hospitality: oneOf(['Yes', 'No'], 'Say whether the client provided hospitality.'),
  items: z.array(z.enum(Object.keys(HOSPITALITY), { message: 'Unknown hospitality item.' })).max(4).optional(),
  eligibleAmount: amount('eligible amount').optional(),
  status: oneOf(CLIENT_STATUSES, 'Select the status.'),
  approvalStatus: oneOf(APPROVAL_STATUSES, 'Select the approval status.'),
  paymentStatus: oneOf(CLAIM_PAYMENTS, 'Select the payment status.'),
  paidOn: day('paid date'),
  remarks: text('the remarks', 4000),
  reason: text('the reason', 1000),
}).strict();
export const clientUpdateSchema = forUpdate(clientSchema);

export const decisionSchema = z.object({
  decision: z.enum(['approve', 'reject'], { message: 'Choose Approve or Reject.' }),
  reason: text('the reason', 1000),
  approvedAmount: positive('approved amount').optional(),
  __v: version,
}).strict();

export const completeSchema = z.object({ __v: version.optional() }).strict();

const member = z.object({
  userId: z.string().regex(OID, 'Pick the member from the search results.').optional(),
  designation: text('the designation', 100),
  active: flag(), edit: flag(), verify: flag(), pay: flag(), download: flag(), approve: flag(),
}).strict();
const days = z.number({ message: 'Enter the limit as a number of days.' }).int('Enter whole days.').min(1, 'A limit must be at least 1 day.').max(365, 'A limit cannot be over 365 days.').optional();
export const settingsSchema = z.object({
  po: member.optional(),
  bills: member.optional(),
  limits: z.object({ poApprovalDays: days, claimApprovalDays: days, billVerifyDays: days, paymentDays: days }).strict().optional(),
}).strict();

// 29 Dec 2026: rows read from an Excel file. `values` carry the human text; services/financeImport.js turns them into the bodies above.
export const importSchema = z.object({
  fileName: z.string({ message: 'The file name is missing.' }).trim().min(1, 'The file name is missing.').max(200, 'The file name is too long.'),
  dryRun: z.boolean({ message: 'Say whether this is a check only.' }),
  rows: z.array(z.object({
    row: z.number({ message: 'A row number is missing.' }).int().positive('A row number is missing.'),
    values: z.record(z.string(), z.unknown(), { message: 'A row has no values.' }),
  }).strict(), { message: 'There are no rows to import.' }).min(1, 'There are no rows to import.').max(500, 'Import at most 500 rows at a time.'),
}).strict();
