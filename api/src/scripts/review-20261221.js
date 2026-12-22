// 21 Dec 2026 review, one-time data steps:
//  - S11: salary slip notices already sent to Admin are shown to HR only.
//  - S10: saved project team names start with the job number instead of the PRJ code.
//   node src/scripts/review-20261221.js [--dry-run | --apply]
import mongoose from 'mongoose';
import { config } from '../config/config.js';
import { connectDb } from '../config/db.js';
import { Notification } from '../models/Notification.js';
import { Project } from '../models/Project.js';
import { Team } from '../models/Team.js';

const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((a) => !['--apply', '--dry-run'].includes(a))) throw new Error('Use --dry-run (default) or --apply.');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');

try {
  await connectDb(config.mongoUri);
  const slips = { title: 'Support ticket: salary-slip', roles: 'admin_billing' };
  const projects = new Map((await Project.find({ jobNumber: { $nin: [null, ''] } }).select('code jobNumber').lean()).map((p) => [String(p._id), p]));
  const renames = (await Team.find({ allocationProject: { $ne: null } }).select('name allocationProject').lean()).flatMap((t) => {
    const p = projects.get(String(t.allocationProject));
    return p?.code && t.name?.startsWith(`${p.code} - `) ? [{ id: t._id, from: t.name, name: p.jobNumber + t.name.slice(p.code.length) }] : [];
  });
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', salarySlipNotices: await Notification.countDocuments(slips), teamNames: renames.length, sample: renames.slice(0, 3) }, null, 2));
  if (apply) {
    const n = await Notification.updateMany(slips, { $pull: { roles: 'admin_billing' } });
    for (const r of renames) await Team.updateOne({ _id: r.id, name: r.from }, { $set: { name: r.name } });
    console.log(`Applied. notices: ${n.modifiedCount}, team names: ${renames.length}.`);
  } else {
    console.log('Dry-run only — nothing written. Re-run with --apply.');
  }
} finally { await mongoose.disconnect(); }
