// 30 Dec 2026 (client PDF p11): HR approval is removed from leave. New requests go to the Team Lead by themselves;
// this script moves the requests that are still waiting. One the Team Lead has already approved becomes Approved.
//   MONGO_URI=... node src/scripts/leave-team-lead-only.js [--apply]
// Dry run unless --apply; safe to run again.
import mongoose from 'mongoose';
import { connectDb } from '../config/db.js';
import { deriveFlowStatus } from '../config/approvalFlow.js';
import { leaveStagesFor } from '../controllers/leaveTravel.controller.js';
import '../models/Employee.js';
import { LeaveRequest } from '../models/LeaveRequest.js';

const [flag] = process.argv.slice(2);
if (process.argv.length > 3 || (flag && flag !== '--apply')) throw new Error('Usage: leave-team-lead-only.js [--apply]');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');
const apply = flag === '--apply';

try {
  await connectDb(process.env.MONGO_URI);
  let changed = 0;
  for (const doc of await LeaveRequest.find({ status: { $nin: ['Approved', 'Rejected'] } }).populate('employee', 'firstName lastName department')) {
    if (!doc.employee) continue;
    const before = [...doc.flowStages];
    const next = doc.stages?.tl?.status === 'Approved' ? ['tl'] : await leaveStagesFor(doc.employee);
    if (before.join() === next.join()) continue;
    const status = deriveFlowStatus(doc.stages, next);
    console.log(`${doc.employee.firstName} ${doc.employee.lastName ?? ''} (${doc.from?.toISOString().slice(0, 10)}): ${before.join(' > ')} [${doc.status}] -> ${next.join(' > ')} [${status}]`);
    changed += 1;
    if (apply) {
      doc.flowStages = next;
      await doc.save();
    }
  }
  console.log(apply ? `Changed ${changed}.` : `Dry run only: ${changed} would change. Add --apply to change them.`);
} finally { await mongoose.disconnect(); }
