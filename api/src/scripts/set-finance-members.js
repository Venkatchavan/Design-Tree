// 29 Dec 2026 (client deck p8, p10): the logins of Sachin (Travel, Bills & Reimbursements) and Shantha
// (Purchase Order Management) move from Admin / Billing to the Finance Team role, so they no longer open the
// Admin menu or the Admin APIs. Only the role changes; the finance permissions follow the login (Access &
// Permissions / utils/financeAccess.js), not the role. Same style as add-certificate-templates.js: explicit
// MONGO_URI, dry run unless --apply, safe to run again.
//   MONGO_URI=... node src/scripts/set-finance-members.js [--apply]
// A login is changed only while its role is admin_billing; one already on finance_member is left alone, and
// any other role is reported and not touched. The running api reads the role from the database, so the
// change applies within about 10 seconds and no sign-out is needed.
import mongoose from 'mongoose';
import { connectDb } from '../config/db.js';
import { User } from '../models/User.js';

const EMAILS = ['billspayable@designtreeconsultants.com', 'shantha@designtreeconsultants.com'];
const FROM = 'admin_billing';
const TO = 'finance_member';

const [flag] = process.argv.slice(2);
if (process.argv.length > 3 || (flag && flag !== '--apply')) throw new Error('Usage: set-finance-members.js [--apply]');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');
const apply = flag === '--apply';

try {
  await connectDb(process.env.MONGO_URI);
  let changed = 0;
  let pending = 0;
  for (const email of EMAILS) {
    const user = await User.findOne({ email }).collation({ locale: 'en', strength: 2 }).select('name email role').lean();
    if (!user) { console.log(`not found: ${email}`); continue; }
    if (user.role === TO) { console.log(`already ${TO}: ${user.name} (${user.email})`); continue; }
    if (user.role !== FROM) { console.log(`skipped, role is ${user.role} (not ${FROM}): ${user.name} (${user.email})`); continue; }
    console.log(`${user.name} (${user.email}): ${user.role} -> ${TO}`);
    pending += 1;
    if (!apply) continue;
    // The role is part of the filter, so a login changed meanwhile is not overwritten.
    const done = await User.updateOne({ _id: user._id, role: FROM }, { $set: { role: TO } });
    changed += done.modifiedCount;
  }
  console.log(apply ? `Changed ${changed} of ${pending}.` : `Dry run only: ${pending} login(s) would change. Add --apply to change them.`);
} finally { await mongoose.disconnect(); }
