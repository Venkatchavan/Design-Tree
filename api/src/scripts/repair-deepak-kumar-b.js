// One-off data repair (10 Dec 2026 client note): Deepak Kumar B (ATD - HVAC,
// deepak@designtreeconsultants.com) sees no projects on My team although the
// SPOC allotted projects to him.
// Cause: two Employee records exist. His login points at the seeded placeholder
// EMP-0053, which owns nothing. The SPOC allotments, his Mechanical team and his
// nine reportees all point at the HR record DT-08-143, which has no login link,
// so the director scope resolves him to EMP-0053 and finds nothing.
// Fix: link the login to DT-08-143 and retire EMP-0053 (status Exited).
//   node src/scripts/repair-deepak-kumar-b.js [--dry-run | --apply]
// Dry run (default) writes nothing. Only this one login and these two employees are touched.
import mongoose from 'mongoose';
import { config } from '../config/config.js';
import { connectDb } from '../config/db.js';
import { Employee } from '../models/Employee.js';
import { User } from '../models/User.js';

const EMAIL = 'deepak@designtreeconsultants.com';
const KEEP = 'DT-08-143';
const RETIRE = 'EMP-0053';
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((a) => !['--apply', '--dry-run'].includes(a))) throw new Error('Use --dry-run (default) or --apply.');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');

try {
  await connectDb(config.mongoUri);
  const [user, keep, retire] = await Promise.all([
    User.findOne({ email: EMAIL }),
    Employee.findOne({ empId: KEEP }),
    Employee.findOne({ empId: RETIRE }),
  ]);
  if (!user || !keep) throw new Error(`Login ${EMAIL} or employee ${KEEP} is missing; nothing to repair.`);
  const other = await User.findOne({ employee: keep._id, _id: { $ne: user._id } });
  if (other) throw new Error(`${KEEP} is already linked to another login (${other.email}); resolve manually.`);
  const plan = [];
  if (String(user.employee) !== String(keep._id)) plan.push({ record: 'User', id: String(user._id), set: { employee: keep._id } });
  if (String(keep.user) !== String(user._id) || keep.leavingDate || keep.leavingReason) {
    plan.push({ record: 'Employee', empId: KEEP, set: { user: user._id, status: 'Active' }, unset: { leavingDate: 1, leavingReason: 1 } });
  }
  if (retire && (retire.status !== 'Exited' || retire.user)) {
    plan.push({ record: 'Employee', empId: RETIRE, set: { status: 'Exited', leavingReason: 'duplication', leavingDate: retire.leavingDate ?? new Date() }, unset: { user: 1 } });
  }
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', plan }, null, 2));
  if (apply) {
    for (const step of plan) {
      const update = { $set: step.set, ...(step.unset ? { $unset: step.unset } : {}) };
      if (step.record === 'User') await User.updateOne({ _id: step.id }, update);
      else await Employee.updateOne({ empId: step.empId }, update);
    }
    console.log(`Applied ${plan.length} change(s). Ask Deepak to sign out and sign in again.`);
  }
} finally { await mongoose.disconnect(); }
