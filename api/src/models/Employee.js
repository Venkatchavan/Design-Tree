import mongoose from 'mongoose';
import { Counter } from './Counter.js';

export const EMPLOYEE_STATUSES = ['Active', 'On Leave', 'Exited'];

const employeeSchema = new mongoose.Schema(
  {
    empId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    salutation: { type: String, trim: true },
    firstName: { type: String, required: true, trim: true },
    middleName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    shortName: { type: String, trim: true },
    fatherName: { type: String, trim: true },
    motherName: { type: String, trim: true },
    dob: { type: Date },
    sex: { type: String, trim: true },
    maritalStatus: { type: String, trim: true },
    spouseName: { type: String, trim: true },
    designation: { type: String, trim: true, index: true },
    qualification: { type: String, trim: true },
    department: { type: String, trim: true, index: true },
    reportingManager: { type: String, trim: true },
    branch: { type: String, trim: true, index: true },
    division: { type: String, trim: true },
    salaryStructure: { type: String, trim: true },
    bank: {
      account: { type: String, trim: true },
      name: { type: String, trim: true },
      ifsc: { type: String, trim: true, uppercase: true },
    },
    address: {
      line1: { type: String, trim: true },
      line2: { type: String, trim: true },
      city: { type: String, trim: true },
      state: { type: String, trim: true },
      zip: { type: String, trim: true },
    },
    email: { type: String, trim: true, lowercase: true, index: true },
    stdCode: { type: String, trim: true },
    phone: { type: String, trim: true },
    mobile: { type: String, trim: true },
    dateOfJoining: { type: Date },
    salaryFrom: { type: Date },
    leavingDate: { type: Date },
    leavingReason: { type: String, trim: true },
    esi: {
      applicable: { type: Boolean, default: false },
      number: { type: String, trim: true },
      dispensary: { type: String, trim: true },
    },
    pf: {
      applicable: { type: Boolean, default: false },
      number: { type: String, trim: true },
      fileNumber: { type: String, trim: true },
      uan: { type: String, trim: true },
      restrictPF: { type: Boolean, default: false },
      zeroPension: { type: Boolean, default: false },
    },
    zeroPT: { type: Boolean, default: false },
    pan: { type: String, trim: true, uppercase: true },
    wardCircle: { type: String, trim: true },
    director: { type: String, trim: true },
    aadhar: { type: String, trim: true },
    remarks: { type: String, trim: true },
    rejoinee: { type: Boolean, default: false },
    previousEmpId: { type: String, trim: true },
    experience: { type: String, trim: true },
    status: { type: String, enum: EMPLOYEE_STATUSES, default: 'Active' },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// Auto ids read DT-<YY>-<number>. YY is the joining year (else this year), both in
// Asia/Kolkata. The running number is shared by all years and is taken from the
// highest existing DT-YY-n id, so a new id never collides with an older one.
const DT_EMP_ID = /^DT-\d{2}-(\d+)$/;
const EMP_ID_COUNTER = 'employee-id';

const kolkataYear = (date) =>
  Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(date));

async function nextRunningNumber(Model) {
  const existing = await Model.find({ empId: DT_EMP_ID }).select('empId').lean();
  const highest = existing.reduce((max, row) => Math.max(max, Number(row.empId.match(DT_EMP_ID)[1])), 0);
  // Raise the shared counter to the highest existing number, then take the next one
  // atomically. Parallel saves each get their own number and never hit E11000.
  await Counter.updateOne({ name: EMP_ID_COUNTER }, { $max: { seq: highest } }, { upsert: true });
  const counter = await Counter.findOneAndUpdate(
    { name: EMP_ID_COUNTER },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  return counter.seq;
}

employeeSchema.pre('validate', async function autoEmpId() {
  if (!this.empId) {
    const yy = kolkataYear(this.dateOfJoining ?? new Date()) % 100;
    const number = await nextRunningNumber(this.constructor);
    this.empId = `DT-${String(yy).padStart(2, '0')}-${String(number).padStart(4, '0')}`;
  } else {
    this.empId = this.empId.toUpperCase();
  }
});

employeeSchema.add({
  // Team visibility from the client's reporting workbooks. teamViewOf names
  // (empId, email or name) a head whose whole reporting team this employee
  // also sees; headOfDepartments grants a whole-department My Team view.
  teamViewOf: { type: String, trim: true },
  headOfDepartments: { type: [String], default: undefined },
  hourlyRate: { type: Number, min: 0, default: 0 },
  documents: [
    {
      name: { type: String, trim: true },
      file: { type: String, trim: true },
      at: { type: Date, default: Date.now },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      _id: false,
    },
  ],
});

export const Employee =
  mongoose.models.Employee ?? mongoose.model('Employee', employeeSchema);
