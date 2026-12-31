import { Employee } from '../models/Employee.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { employeeOwnership } from './directorTeams.js';

// 30 Dec 2026 (client PDF p15): the projects nominated under a director, i.e. an approved row of the project's
// team allocation that names them as "Nominated by" or as the person, or a single-service allotment to them.
// Names that match nobody, or more than one person, count for nobody.
export async function nominatedProjectIds(user) {
  const [employees, users, projects] = await Promise.all([
    Employee.find({ status: { $ne: 'Exited' } }).select('firstName middleName lastName empId email director reportingManager teamViewOf headOfDepartments department status').lean(),
    User.find({}).select('name email employee').lean(),
    Project.find({ $or: [{ 'principalTeamLeads.0': { $exists: true } }, { 'activation.teamLead': { $ne: null } }, { 'activation.teamLeads.0': { $exists: true } }] })
      .select('principalTeamLeads.employee principalTeamLeads.nominatedBy principalTeamLeads.approvalStatus activation.teamLead activation.teamLeads').lean(),
  ]);
  const { own, active, resolve } = employeeOwnership(user, employees, users);
  if (!active.has(own)) return [];
  const isMe = (v) => !!v && String(v._id ?? v) === own;
  return projects.filter((p) => [p.activation?.teamLead, ...(p.activation?.teamLeads ?? [])].some(isMe)
    || (p.principalTeamLeads ?? []).some((r) => r.approvalStatus !== 'Proposed' && (isMe(r.employee) || (r.nominatedBy && resolve(r.nominatedBy) === own))))
    .map((p) => String(p._id));
}
