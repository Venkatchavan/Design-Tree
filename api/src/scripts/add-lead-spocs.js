// 29 Dec 2026 (client PDF p6): single-service MEPF projects already opened for a TD / ATD / TL also show on that
// person's SPOC dashboard. New assignments do this by themselves; this script covers the earlier ones.
//   MONGO_URI=... node src/scripts/add-lead-spocs.js [--apply]
// Dry run unless --apply; safe to run again.
import mongoose from 'mongoose';
import { connectDb } from '../config/db.js';
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { SpocAllocation } from '../models/SpocAllocation.js';
import { leadSpocIds, syncLeadSpocs } from '../utils/leadSpoc.js';

const [flag] = process.argv.slice(2);
if (process.argv.length > 3 || (flag && flag !== '--apply')) throw new Error('Usage: add-lead-spocs.js [--apply]');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');
const apply = flag === '--apply';

try {
  await connectDb(process.env.MONGO_URI);
  let pending = 0;
  let added = 0;
  const projects = await Project.find({ 'activation.status': 'Activated', 'activation.service': { $exists: true, $ne: null } }).select('name code activation').lean();
  for (const p of projects) {
    for (const lead of await leadSpocIds(p)) {
      if (await SpocAllocation.exists({ project: p._id, coordinator: lead })) continue;
      const e = await Employee.findById(lead).select('firstName lastName').lean();
      console.log(`${p.code} ${p.name} (${p.activation.service}) -> ${[e?.firstName, e?.lastName].filter(Boolean).join(' ')}`);
      pending += 1;
    }
    if (apply) added += (await syncLeadSpocs(p, p.activation.activatedBy)).added;
  }
  console.log(apply ? `Added ${added} of ${pending}.` : `Dry run only: ${pending} would be added. Add --apply to add them.`);
} finally { await mongoose.disconnect(); }
