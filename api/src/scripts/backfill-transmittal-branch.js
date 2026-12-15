// Backfill (15 Dec 2026) for the Drawing List report: every Transmittal Log row
// needs the branch of the TL who logged it. Rows logged before that field
// existed get it from the creator's Employee branch, else the project's
// branch. Rows that still cannot be placed are listed so they can be fixed by
// hand (they show up as warnings above the report).
//   node src/scripts/backfill-transmittal-branch.js [--dry-run | --apply]
import mongoose from 'mongoose';
import { config } from '../config/config.js';
import { connectDb } from '../config/db.js';
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { TransmittalRecord } from '../models/TransmittalRecord.js';
import { User } from '../models/User.js';

const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((a) => !['--apply', '--dry-run'].includes(a))) throw new Error('Use --dry-run (default) or --apply.');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');

try {
  await connectDb(config.mongoUri);
  const missing = { $or: [{ branch: { $exists: false } }, { branch: null }, { branch: '' }] };
  const rows = await TransmittalRecord.find(missing).select('_id trNo projectName project createdBy date').lean();
  const userIds = [...new Set(rows.map((r) => String(r.createdBy ?? '')).filter(Boolean))];
  const projectIds = [...new Set(rows.map((r) => String(r.project ?? '')).filter(Boolean))];
  const users = await User.find({ _id: { $in: userIds } }).select('employee').lean();
  const employees = await Employee.find({ _id: { $in: users.map((u) => u.employee).filter(Boolean) } }).select('branch').lean();
  const projects = await Project.find({ _id: { $in: projectIds } }).select('branch').lean();
  const employeeBranch = new Map(employees.map((e) => [String(e._id), String(e.branch ?? '').trim()]));
  const userBranch = new Map(users.map((u) => [String(u._id), employeeBranch.get(String(u.employee)) ?? '']));
  const projectBranch = new Map(projects.map((p) => [String(p._id), String(p.branch ?? '').trim()]));

  const fills = new Map(); // branch -> [row ids]
  const unfilled = [];
  const source = { employee: 0, project: 0 };
  for (const r of rows) {
    const fromEmployee = userBranch.get(String(r.createdBy)) ?? '';
    const branch = fromEmployee || projectBranch.get(String(r.project)) || '';
    if (!branch) {
      unfilled.push({ id: String(r._id), trNo: r.trNo ?? '', project: r.projectName ?? '', date: r.date ? new Date(r.date).toISOString().slice(0, 10) : '' });
      continue;
    }
    source[fromEmployee ? 'employee' : 'project'] += 1;
    if (!fills.has(branch)) fills.set(branch, []);
    fills.get(branch).push(r._id);
  }
  const plan = {
    rowsWithoutBranch: rows.length,
    willFill: [...fills.values()].reduce((n, ids) => n + ids.length, 0),
    byBranch: Object.fromEntries([...fills].map(([b, ids]) => [b, ids.length])),
    source,
    unfilled,
  };
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', plan }, null, 2));
  if (apply) {
    for (const [branch, ids] of fills) await TransmittalRecord.updateMany({ _id: { $in: ids } }, { $set: { branch } });
    console.log(`Applied. ${plan.willFill} rows updated, ${unfilled.length} still need a branch.`);
  }
} finally { await mongoose.disconnect(); }
