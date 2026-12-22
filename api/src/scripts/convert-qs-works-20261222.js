// 22 Dec 2026, one-time data step: open QS allocations of the old flow become QS works requests.
// Allocations that already have BOQ versions stay in the old flow and are listed.
//   node src/scripts/convert-qs-works-20261222.js [--dry-run | --apply]
import mongoose from 'mongoose';
import { config } from '../config/config.js';
import { connectDb } from '../config/db.js';
import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { QsAllocation } from '../models/QsAllocation.js';
import { QsBoq } from '../models/QsBoq.js';
import { QsWorkItem } from '../models/QsWorkItem.js';
import { QS_WORKS } from '../utils/qsWorkRules.js';

const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((a) => !['--apply', '--dry-run'].includes(a))) throw new Error('Use --dry-run (default) or --apply.');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');

const NEW = 'New – awaiting allotment';
const nameOf = (e) => [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ').trim() || e.empId;

try {
  await connectDb(config.mongoUri);
  const open = await QsAllocation.find({ flow: { $ne: 'works' }, status: { $nin: ['Completed', 'Cancelled'] } }).sort({ createdAt: -1 }).lean();
  const withBoq = new Set((await QsBoq.distinct('allocation', { allocation: { $in: open.map((a) => a._id) } })).map(String));
  const taken = new Set((await QsAllocation.distinct('project', { flow: 'works', status: { $nin: ['Completed', 'Cancelled'] } })).map(String));
  const projects = new Map((await Project.find({ _id: { $in: open.map((a) => a.project) } }).select('name code jobNumber').lean()).map((p) => [String(p._id), p]));
  const people = new Map((await Employee.find({ _id: { $in: open.flatMap((a) => a.qsTeam ?? []) } }).select('firstName middleName lastName empId').lean()).map((e) => [String(e._id), nameOf(e)]));

  const convert = [];
  const skipped = [];
  for (const a of open) {
    const project = String(a.project);
    const row = { number: a.number, project: projects.get(project)?.name ?? project, status: a.status };
    if (withBoq.has(String(a._id))) skipped.push({ ...row, why: 'has BOQ versions' });
    // Newest first, so a second open one on the same project is the older one.
    else if (taken.has(project)) skipped.push({ ...row, why: 'project already has an open works request' });
    else {
      taken.add(project);
      convert.push({ a, row });
    }
  }
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', convert: convert.map((c) => c.row), skipped }, null, 2));

  if (apply) {
    await Promise.all([QsAllocation.init(), QsWorkItem.init()]);
    for (const { a } of convert) {
      // Items first: a run that stops half way leaves the allocation in the old flow and can be repeated.
      await QsWorkItem.bulkWrite(QS_WORKS.map((w) => ({
        updateOne: {
          filter: { request: a._id, workNo: w.no },
          update: { $setOnInsert: { project: a.project, stageNo: w.stageNo, stage: w.stage, name: w.name } },
          upsert: true,
        },
      })));
      const held = a.status === 'On Hold';
      const status = held ? 'On Hold' : NEW;
      const team = (a.qsTeam ?? []).map((e) => people.get(String(e)) ?? String(e));
      const followUps = (a.followUps ?? []).map((f) => (f.auto && f.status === 'Open'
        ? { ...f, status: 'Done', doneAt: new Date(), actionTaken: f.actionTaken || 'Converted to QS works' } : f));
      await QsAllocation.updateOne({ _id: a._id, flow: { $ne: 'works' }, status: a.status }, {
        $set: {
          flow: 'works', openWorksProject: a.project, status, followUps, qsTeam: [], awaitingInput: '',
          requiredBy: a.requiredBy ?? a.targetSubmissionDate, priority: a.priority === 'Critical' ? 'High' : a.priority ?? 'Medium',
          ...(held ? { workStatusBeforeHold: NEW } : {}),
        },
        $push: {
          log: {
            byName: 'System', action: 'Converted to QS works', fromStatus: a.status, toStatus: status,
            note: `QS team before conversion: ${team.join(', ') || 'none'}`,
          },
        },
      });
    }
    console.log(`Applied. converted: ${convert.length}, skipped: ${skipped.length}.`);
  } else {
    console.log('Dry-run only — nothing written. Re-run with --apply.');
  }
} finally { await mongoose.disconnect(); }
