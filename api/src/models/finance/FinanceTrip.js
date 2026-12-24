import mongoose from 'mongoose';
import { EXPENSE_TYPES, TRIP_STATUSES } from '../../utils/financeTeamRules.js';
import { common, day, money, options, text } from './PurchaseOrder.js';

const { ObjectId } = mongoose.Schema.Types;
const perType = (field) => Object.fromEntries(EXPENSE_TYPES.map(([key]) => [key, field()]));

const schema = new mongoose.Schema({
  employee: { type: ObjectId, ref: 'Employee', required: true },
  employeeName: { type: String, required: true, trim: true },
  empId: text(),
  client: text(),
  location: text(),
  purpose: text(),
  travelFrom: day(),
  travelTo: day(),
  mode: text(),
  bookingRef: text(),
  hotel: text(),
  advance: money(),
  advanceDate: day(),
  expenses: perType(money),
  billsSubmitted: { type: Boolean, default: false },
  hardcopyReceived: { type: Boolean, default: false },
  billsReceivedOn: day(),
  checks: {
    ...perType(() => ({ type: Boolean, default: false })),
    originalReceived: { type: Boolean, default: false },
    amountMatches: { type: Boolean, default: false },
    verifiedBy: text(),
    verifiedOn: day(),
    remarks: text(),
  },
  status: { type: String, enum: TRIP_STATUSES, default: 'Pending' },
  payBy: day(),
  paidOn: day(),
  // The DT-MIS Travel Booking this trip was copied from; one trip per booking.
  travelBooking: { type: ObjectId, ref: 'TravelBooking' },
  ...common(),
}, options);
schema.index({ travelBooking: 1 }, { unique: true, partialFilterExpression: { travelBooking: { $type: 'objectId' } } });

export const FinanceTrip = mongoose.models.FinanceTrip ?? mongoose.model('FinanceTrip', schema);
