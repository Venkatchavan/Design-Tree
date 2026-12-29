// 29 Dec 2026: Green Building projects whose name says IGBC, LEED, GRIHA or Green Building are given the GBS service,
// so they appear on the Green Building dashboards. Same style as set-finance-members.js: explicit MONGO_URI,
// dry run unless --apply, safe to run again. Not run by anyone yet.
//   MONGO_URI=... node src/scripts/add-gbs-service.js [--apply]
// A project is changed only while it lacks the GBS service; the service is added to its list, nothing else is touched.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { connectDb } from '../config/db.js';
import { expandServiceCodes } from '../config/services.js';
import { Project } from '../models/Project.js';

export const NAME_SAYS_GREEN = /\b(igbc|leed|griha)\b|green[\s-]*building/i;
export const hasGbs = (project) => expandServiceCodes(project.services ?? []).includes('GBS');

// Projects whose name says Green Building and that lack the GBS service.
export async function findCandidates() {
  const projects = await Project.find({ name: NAME_SAYS_GREEN }).select('name code services').sort({ name: 1 }).lean();
  return projects.filter((p) => !hasGbs(p));
}

// Returns { found, changed }. Without apply nothing is written.
export async function addGbsService({ apply = false, log = console.log } = {}) {
  const candidates = await findCandidates();
  let changed = 0;
  for (const p of candidates) {
    log(`${p.name} (${p.code}): services [${(p.services ?? []).join(', ')}] -> add GBS`);
    if (!apply) continue;
    // The service list is part of the filter, so a project changed meanwhile is not touched twice.
    const done = await Project.updateOne({ _id: p._id, services: { $not: { $elemMatch: { $regex: /^\s*gbs\s*$/i } } } }, { $addToSet: { services: 'GBS' } });
    changed += done.modifiedCount;
  }
  log(apply ? `Changed ${changed} of ${candidates.length}.` : `Dry run only: ${candidates.length} project(s) would change. Add --apply to change them.`);
  return { found: candidates.length, changed };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [flag] = process.argv.slice(2);
  if (process.argv.length > 3 || (flag && flag !== '--apply')) throw new Error('Usage: add-gbs-service.js [--apply]');
  if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');
  try {
    await connectDb(process.env.MONGO_URI);
    await addGbsService({ apply: flag === '--apply' });
  } finally { await mongoose.disconnect(); }
}
