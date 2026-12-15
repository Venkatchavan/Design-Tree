import { BimAllocation } from '../models/BimAllocation.js';
import { BimIssue } from '../models/BimIssue.js';
import { BimTask } from '../models/BimTask.js';
import { ServiceHandover } from '../models/ServiceHandover.js';

// Project ids the BIM login may read: projects the employee leads / is allocated on (BimAllocation),
// has a task on, raised / was given a coordination issue on, or that were handed over to the BIM service
// with this employee as recipient. BIM Teams are already covered by projectScopeIds itself.
// Contract: async function (user, empId) -> string[] of project ids.
export async function bimScopeIds(_user, empId) {
  if (!empId) return [];
  const [allocations, tasks, issues, handovers] = await Promise.all([
    BimAllocation.find({ $or: [{ lead: empId }, { engineers: empId }, { modellers: empId }] }).select('project').lean(),
    BimTask.find({ assignee: empId }).select('project').lean(),
    BimIssue.find({ $or: [{ raisedByEmployee: empId }, { assignee: empId }] }).select('project').lean(),
    ServiceHandover.find({ recipients: empId, toServices: /^\s*BIM\s*$/i }).select('project').lean(),
  ]);
  return [...new Set([...allocations, ...tasks, ...issues, ...handovers].map((r) => String(r.project)))];
}
