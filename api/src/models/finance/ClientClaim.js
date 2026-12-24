import mongoose from 'mongoose';
import { APPROVAL_STATUSES, CLAIM_PAYMENTS, CLIENT_STATUSES, HOSPITALITY } from '../../utils/financeTeamRules.js';
import { common, day, money, options, text } from './PurchaseOrder.js';

const { ObjectId } = mongoose.Schema.Types;

const schema = new mongoose.Schema({
  // DT/RC/... given when the claim is raised.
  number: { type: String, trim: true },
  raisedOn: day(),
  trip: { type: ObjectId, ref: 'FinanceTrip', default: null },
  employee: { type: ObjectId, ref: 'Employee', default: null },
  employeeName: { type: String, required: true, trim: true },
  empId: text(),
  client: { type: String, required: true, trim: true },
  travelFrom: day(),
  travelTo: day(),
  hospitality: { type: String, enum: ['Yes', 'No'], default: 'No' },
  items: [{ type: String, enum: Object.keys(HOSPITALITY) }],
  eligibleAmount: money(),
  status: { type: String, enum: CLIENT_STATUSES, default: 'Pending' },
  approvalStatus: { type: String, enum: APPROVAL_STATUSES, default: 'Pending' },
  paymentStatus: { type: String, enum: CLAIM_PAYMENTS, default: 'Pending' },
  paidOn: day(),
  ...common(),
}, options);
schema.index({ number: 1 }, { unique: true, partialFilterExpression: { number: { $type: 'string' } } });

export const ClientClaim = mongoose.models.ClientClaim ?? mongoose.model('ClientClaim', schema);
