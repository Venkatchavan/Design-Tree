// Links one employee to another's team view (Employee.teamViewOf), e.g. a SPOC who
// should also see the projects another SPOC is allotted. Same style as repair-shoeb.js.
//   MONGO_URI=... node src/scripts/link-spoc-team-view.js --employee <email> --sees <email> [--apply]
// Without --apply it only prints what would change. Both people are found by their
// employee email or login email; teamViewOf is saved as the other person's EMP ID.
import mongoose from 'mongoose';
import { config } from '../config/config.js';
import { connectDb } from '../config/db.js';
import { Employee } from '../models/Employee.js';
import { User } from '../models/User.js';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const valueOf = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const email = (value) => String(value ?? '').normalize('NFKC').trim().toLowerCase();
const employeeEmail = email(valueOf('--employee'));
const seesEmail = email(valueOf('--sees'));
if (!employeeEmail || !seesEmail || args.some((a) => a.startsWith('--') && !['--employee', '--sees', '--apply'].includes(a))) {
  throw new Error('Use --employee <email> --sees <email> [--apply].');
}
if (employeeEmail === seesEmail) throw new Error('--employee and --sees must be different people.');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');

async function findEmployee(address) {
  const byRecord = await Employee.find({ email: address });
  if (byRecord.length === 1) return byRecord[0];
  if (byRecord.length > 1) throw new Error(`${address} matches ${byRecord.length} employee records; resolve manually.`);
  const user = await User.findOne({ email: address }).select('employee');
  const linked = user?.employee ? await Employee.findById(user.employee) : null;
  if (!linked) throw new Error(`No employee found for ${address}.`);
  return linked;
}

try {
  await connectDb(config.mongoUri);
  const [person, head] = await Promise.all([findEmployee(employeeEmail), findEmployee(seesEmail)]);
  const label = (e) => `${[e.firstName, e.lastName].filter(Boolean).join(' ')} (${e.empId})`;
  const plan = { employee: label(person), sees: label(head), current: person.teamViewOf ?? null, next: head.empId, change: person.teamViewOf !== head.empId };
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', plan }, null, 2));
  if (apply && plan.change) {
    await Employee.updateOne({ _id: person._id }, { $set: { teamViewOf: head.empId } });
    console.log('Applied. Ask them to sign out and sign in again.');
  }
} finally { await mongoose.disconnect(); }
