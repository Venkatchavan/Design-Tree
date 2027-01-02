// One-off data repair (2 Jan 2027 client note): projects Arunagiri allotted to the
// QA/QC team do not show for the team members.
// Cause: as with repair-deepak-kumar-b.js, these people have two Employee records.
// Their login points at a seeded placeholder (EMP-xxxx, no department), while the
// allotment uses the HR record, which has no login. The HR record carries the same
// company email as the login.
// Fix: move the placeholder's attendance days to the HR record, link the login to
// the HR record and retire the placeholder (status Exited).
//   node src/scripts/repair-qaqc-logins.js [--dry-run | --apply]
// Dry run (default) writes nothing. Only the three people below are touched.
import mongoose from 'mongoose';
import { config } from '../config/config.js';
import { connectDb } from '../config/db.js';

const PEOPLE = [
  { email: 'ankithkumardr@designtreeconsultants.com', keep: 'DT-23-1123', retire: 'EMP-0060' },
  { email: 'bhanu@designtreeconsultants.com', keep: 'DT-14-447', retire: 'EMP-0062' },
  { email: 'nikhilnaik@designtreeconsultants.com', keep: 'DT-26-1953', retire: 'EMP-0064' },
];
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((a) => !['--apply', '--dry-run'].includes(a))) throw new Error('Use --dry-run (default) or --apply.');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');

const refersTo = (v, id) => {
  if (v == null) return false;
  if (v instanceof mongoose.Types.ObjectId) return v.equals(id);
  if (Array.isArray(v)) return v.some((x) => refersTo(x, id));
  if (typeof v === 'object' && !(v instanceof Date)) return Object.values(v).some((x) => refersTo(x, id));
  return v === String(id);
};

try {
  await connectDb(config.mongoUri);
  const db = mongoose.connection.db;
  const col = (n) => db.collection(n);
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !['employees', 'users', 'attendancedays'].includes(n) && !/audit/i.test(n));
  const plan = [];
  // Check everyone first, so a surprise on one person writes nothing at all.
  for (const p of PEOPLE) {
    const [user, keep, retire] = await Promise.all([
      col('users').findOne({ email: p.email }), col('employees').findOne({ empId: p.keep }), col('employees').findOne({ empId: p.retire }),
    ]);
    if (!user || !keep || !retire) throw new Error(`${p.email}: login or employee record is missing.`);
    if (String(user.employee) === String(keep._id)) { console.log(`${p.email}: already linked to ${p.keep}.`); continue; }
    if (String(user.employee) !== String(retire._id)) throw new Error(`${p.email}: login is not on ${p.retire}.`);
    if (String(keep.email ?? '').toLowerCase() !== p.email) throw new Error(`${p.keep} does not carry the email ${p.email}.`);
    if (await col('users').findOne({ employee: keep._id })) throw new Error(`${p.keep} already has a login.`);
    for (const n of names) {
      for await (const doc of col(n).find()) if (refersTo(doc, retire._id)) throw new Error(`${p.retire} is used in ${n} (${doc._id}); resolve manually.`);
    }
    const days = await col('attendancedays').find({ employee: retire._id }).toArray();
    const clash = await col('attendancedays').countDocuments({ employee: keep._id, date: { $in: days.map((d) => d.date) } });
    if (clash) throw new Error(`${p.keep} already has attendance on ${clash} of the same days.`);
    plan.push({ ...p, user, keep, retire, days: days.length });
  }
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', plan: plan.map((x) => ({ login: x.email, from: x.retire.empId, to: `${x.keep.empId} ${x.keep.firstName}`, attendanceDays: x.days })) }, null, 2));
  if (apply) {
    for (const x of plan) {
      await col('attendancedays').updateMany({ employee: x.retire._id }, { $set: { employee: x.keep._id } });
      await col('users').updateOne({ _id: x.user._id }, { $set: { employee: x.keep._id } });
      await col('employees').updateOne({ _id: x.keep._id }, { $set: { user: x.user._id } });
      await col('employees').updateOne({ _id: x.retire._id }, { $set: { status: 'Exited', leavingReason: 'duplication', leavingDate: x.retire.leavingDate ?? new Date() }, $unset: { user: 1 } });
    }
    console.log(`Applied for ${plan.length} login(s).`);
  }
} finally { await mongoose.disconnect(); }
