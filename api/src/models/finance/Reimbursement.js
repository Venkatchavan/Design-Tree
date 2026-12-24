import mongoose from 'mongoose';
import { APPROVAL_STATUSES, CLAIM_PAYMENTS, CLAIM_TYPES } from '../../utils/financeTeamRules.js';
import { common, day, options, text } from './PurchaseOrder.js';

const { ObjectId } = mongoose.Schema.Types;

const schema = new mongoose.Schema({
  number: { type: String, required: true, unique: true, trim: true },
  submittedOn: day(),
  trip: { type: ObjectId, ref: 'FinanceTrip', default: null },
  employee: { type: ObjectId, ref: 'Employee', default: null },
  employeeName: { type: String, required: true, trim: true },
  empId: text(),
  expenseType: { type: String, enum: CLAIM_TYPES, default: 'Other' },
  description: text(),
  amount: { type: Number, required: true, min: 0 },
  approvalStatus: { type: String, enum: APPROVAL_STATUSES, default: 'Pending' },
  approvedAmount: { type: Number, min: 0, default: null },
  paymentStatus: { type: String, enum: CLAIM_PAYMENTS, default: 'Pending' },
  payBy: day(),
  paidOn: day(),
  ...common(),
}, options);

export const Reimbursement = mongoose.models.Reimbursement ?? mongoose.model('Reimbursement', schema);
