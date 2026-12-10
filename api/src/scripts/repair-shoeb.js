// One-off data repair (10 Dec 2026), same pattern as repair-deepak-kumar-b.js:
// Shoeb (TD - Electrical, shoeb@designtreeconsultants.com) has two Employee records.
// His login points at the seeded placeholder EMP-0052, which the SPOC used for four
// Electrical allotments (team member + project principal team lead). His HR record
// DT-10-224 "Shoeb Zaki" holds his email and his ten reportees but has no login, so
// My team showed only the placeholder's projects and none of his reportees' work.
// Fix: move the placeholder's team memberships / leads and project PTL entries to
// DT-10-224, link the login to DT-10-224 and retire EMP-0052 (status Exited).
// Project audit history is left as recorded.
//   node src/scripts/repair-shoeb.js [--dry-run | --apply]
import mongoose from 'mongoose';
import { config } from '../config/config.js';
import { connectDb } from '../config/db.js';
import { Employee } from '../models/Employee.js';
import { User } from '../models/User.js';

const EMAIL = 'shoeb@designtreeconsultants.com';
const KEEP = 'DT-10-224';
const RETIRE = 'EMP-0052';
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((a) => !['--apply', '--dry-run'].includes(a))) throw new Error('Use --dry-run (default) or --apply.');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');

try {
  await connectDb(config.mongoUri);
  const db = mongoose.connection.db;
  const [user, keep, retire] = await Promise.all([
    User.findOne({ email: EMAIL }),
    Employee.findOne({ empId: KEEP }),
    Employee.findOne({ empId: RETIRE }),
  ]);
  if (!user || !keep) throw new Error(`Login ${EMAIL} or employee ${KEEP} is missing; nothing to repair.`);
  const other = await User.findOne({ employee: keep._id, _id: { $ne: user._id } });
  if (other) throw new Error(`${KEEP} is already linked to another login (${other.email}); resolve manually.`);
  const from = retire?._id;
  const to = keep._id;
  const teams = from ? await db.collection('teams').find({ $or: [{ lead: from }, { 'members.employee': from }] }).toArray() : [];
  const projects = from ? await db.collection('projects').find({ 'principalTeamLeads.employee': from }).project({ code: 1 }).toArray() : [];
  const plan = {
    user: String(user.employee) !== String(to),
    keep: String(keep.user) !== String(user._id) || Boolean(keep.leavingDate || keep.leavingReason),
    retire: Boolean(retire && (retire.status !== 'Exited' || retire.user)),
    teams: teams.map((t) => `${t.name}`),
    projectPtl: projects.map((p) => p.code),
  };
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', plan }, null, 2));
  if (apply) {
    for (const t of teams) {
      if (String(t.lead) === String(from)) await db.collection('teams').updateOne({ _id: t._id }, { $set: { lead: to } });
      const hasKeep = (t.members ?? []).some((m) => String(m.employee) === String(to));
      if (hasKeep) await db.collection('teams').updateOne({ _id: t._id }, { $pull: { members: { employee: from } } });
      else await db.collection('teams').updateOne({ _id: t._id }, { $set: { 'members.$[m].employee': to } }, { arrayFilters: [{ 'm.employee': from }] });
    }
    if (from) await db.collection('projects').updateMany({ 'principalTeamLeads.employee': from }, { $set: { 'principalTeamLeads.$[p].employee': to } }, { arrayFilters: [{ 'p.employee': from }] });
    if (plan.user) await User.updateOne({ _id: user._id }, { $set: { employee: to } });
    if (plan.keep) await Employee.updateOne({ _id: to }, { $set: { user: user._id, status: 'Active' }, $unset: { leavingDate: 1, leavingReason: 1 } });
    if (plan.retire) await Employee.updateOne({ _id: from }, { $set: { status: 'Exited', leavingReason: 'duplication', leavingDate: retire.leavingDate ?? new Date() }, $unset: { user: 1 } });
    console.log('Applied. Ask Shoeb to sign out and sign in again.');
  }
} finally { await mongoose.disconnect(); }
