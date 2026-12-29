// 29 Dec 2026: Excel import and export of travel bookings (Travel Booking page, Receptionist).
// Pure: no React, so the e2e tests can read it from node.
import { bookingStatus, day } from './travelBookingUtils.js';
import { hasKnownAmount, minor } from '../lib/travelBooking.js';

// The import fields. norm() in importRead.js drops case, spaces and symbols, so "Date of Journey" and
// "date_of_journey" are the same alias. The labels are the headings of the export, so an exported file
// can be imported again.
export const TRAVEL_FIELDS = [
  { key: 'empId', label: 'Employee ID', type: 'text', sample: 'DT-24-1001',
    aliases: ['emp id', 'empid', 'emp code', 'employee code', 'employee no', 'employee number', 'staff id', 'staff code'] },
  { key: 'employeeName', label: 'Employee name', type: 'text', sample: 'Asha Rao',
    aliases: ['name', 'employee', 'passenger name', 'passenger', 'traveller name', 'traveller', 'traveler name', 'traveler',
      'guest name', 'guest', 'staff name', 'pax name', 'pax', 'name of employee', 'name of passenger', 'name of traveller'] },
  { key: 'fromCity', label: 'From city', type: 'text', sample: 'Bengaluru',
    aliases: ['from', 'origin', 'origin city', 'source', 'sector from', 'boarding', 'boarding city', 'boarding point',
      'departure city', 'departure from', 'from station', 'from place'] },
  { key: 'toCity', label: 'To city', type: 'text', required: true, sample: 'Hyderabad',
    aliases: ['to', 'destination', 'destination city', 'arrival city', 'sector to', 'to station', 'to place', 'going to'] },
  { key: 'departureDate', label: 'Departure date', type: 'date', required: true, sample: '2027-01-12',
    aliases: ['departure', 'travel date', 'date of travel', 'journey date', 'date of journey', 'onward date', 'onward journey date',
      'doj', 'date of departure', 'depart date', 'outbound date', 'travel on', 'start date'] },
  { key: 'returnDate', label: 'Return date', type: 'date', sample: '2027-01-14',
    aliases: ['return', 'date of return', 'return journey date', 'inbound date', 'return on', 'end date', 'back date'] },
  { key: 'mode', label: 'Mode', type: 'text', sample: 'Flight',
    aliases: ['travel mode', 'mode of travel', 'mode of transport', 'transport', 'transport mode', 'travel by', 'type of travel', 'travel type'] },
  { key: 'preferredSeat', label: 'Preferred seat', type: 'text', sample: 'Window',
    aliases: ['seat', 'seat preference', 'seat type', 'berth', 'berth preference'] },
  { key: 'hotel', label: 'Hotel', type: 'text', sample: 'Taj',
    aliases: ['hotel name', 'accommodation', 'stay', 'hotel booked', 'property'] },
  { key: 'location', label: 'Hotel location', type: 'text', sample: 'Hyderabad',
    aliases: ['location', 'hotel city', 'hotel address', 'stay location', 'area'] },
  { key: 'checkIn', label: 'Check-in date', type: 'date', sample: '2027-01-12',
    aliases: ['check in', 'checkin', 'check in date', 'hotel check in', 'hotel check in date', 'stay from'] },
  { key: 'checkOut', label: 'Check-out date', type: 'date', sample: '2027-01-14',
    aliases: ['check out', 'checkout', 'check out date', 'hotel check out', 'hotel check out date', 'stay to'] },
  { key: 'project', label: 'Project', type: 'text', sample: '',
    aliases: ['project name', 'project code', 'job number', 'job no', 'job code', 'project job no', 'site'] },
  { key: 'reason', label: 'Purpose', type: 'text', sample: 'Site visit',
    aliases: ['purpose of travel', 'purpose of visit', 'purpose of trip', 'reason', 'reason for travel', 'remarks', 'remark', 'notes', 'comments'] },
  { key: 'transportFare', label: 'Transport fare', type: 'number', sample: 5400,
    aliases: ['fare', 'ticket fare', 'ticket amount', 'ticket cost', 'ticket price', 'ticket total', 'air fare', 'airfare', 'travel fare',
      'total fare', 'gross fare', 'basic tax total', 'basic fare tax total', 'transport amount', 'transport cost', 'amount'] },
  { key: 'hotelAmount', label: 'Hotel amount', type: 'number', sample: '',
    aliases: ['hotel cost', 'hotel charges', 'hotel tariff', 'hotel price', 'hotel total', 'hotel bill', 'room charges', 'stay amount', 'accommodation amount'] },
  { key: 'extraCharges', label: 'Extra charges', type: 'number', sample: '',
    aliases: ['extra', 'other charges', 'additional charges', 'convenience fee', 'service charges', 'misc charges'] },
];

// The one kind of file the import window reads.
export const TRAVEL_IMPORT_TYPES = [{ key: 'travel', label: 'Travel bookings', fields: TRAVEL_FIELDS }];

// The export columns: every import field, then what DT-MIS works out. Total, Nights, Status and Department
// are not import fields, so reading the file back ignores them.
export const TRAVEL_EXPORT_COLUMNS = [
  ...TRAVEL_FIELDS.map((f) => ({ key: f.key, label: f.label })),
  { key: 'department', label: 'Department' },
  { key: 'nights', label: 'Nights' },
  { key: 'total', label: 'Total' },
  { key: 'status', label: 'Status' },
];

// Saved rupee amount in paise, or null when it was not entered or is unreadable.
export function amountMinor(value) {
  if (!hasKnownAmount(value)) return null;
  try {
    return minor(value);
  } catch {
    return null;
  }
}
// Fare + hotel (only while a hotel is booked) + extra charges, in paise.
export function bookingTotalMinor(b) {
  return (
    (amountMinor(b.transportFare) ?? 0) +
    (b.hotel ? (amountMinor(b.hotelAmount) ?? 0) : 0) +
    (b.extraCharges > 0 ? Math.round(b.extraCharges * 100) : 0)
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// 'YYYY-MM-DD' (or a saved date) as 'dd MMM yyyy'; toDay() in importRead.js reads it back.
function dateText(value) {
  const d = day(value);
  return d ? `${d.slice(8)} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : '';
}
const rupees = (paise) => (paise == null ? '' : paise / 100);

// One row of the export for each booking, keyed like TRAVEL_EXPORT_COLUMNS.
export function bookingExportRows(items) {
  return items.map((b) => ({
    empId: b.employee?.empId ?? '',
    employeeName: [b.employee?.firstName, b.employee?.lastName].filter(Boolean).join(' '),
    fromCity: b.fromCity ?? '',
    toCity: b.toCity ?? '',
    departureDate: dateText(b.departureDate),
    returnDate: dateText(b.returnDate),
    mode: b.mode ?? '',
    preferredSeat: b.preferredSeat ?? '',
    hotel: b.hotel ?? '',
    location: b.hotel ? (b.location ?? '') : '',
    checkIn: b.hotel ? dateText(b.checkIn) : '',
    checkOut: b.hotel ? dateText(b.checkOut) : '',
    project: b.project?.name ?? '',
    reason: b.reason ?? '',
    transportFare: rupees(amountMinor(b.transportFare)),
    hotelAmount: b.hotel ? rupees(amountMinor(b.hotelAmount)) : '',
    extraCharges: b.extraCharges > 0 ? b.extraCharges : '',
    department: b.department || b.employee?.department || '',
    nights: b.hotel ? (b.nights ?? 0) : 0,
    total: bookingTotalMinor(b) / 100,
    status: bookingStatus(b),
  }));
}
