import { isSuperRole } from '../config/roles.js';
import { expandServiceCodes } from '../config/services.js';
import { User } from '../models/User.js';
import { GbsProject } from '../models/gbs/GbsProject.js';
import { GbsTask } from '../models/gbs/GbsTask.js';

// 29 Dec 2026: who may use the Green Building module. The menus and every /api/gbs route read this one function.
//  td     the GBS Head login, or a Technical Director whose employee is in the GBS department
//  member any other internal login whose employee is in the GBS department, or is Project Manager / Sr. Manager
//         of a Green Building project, or has a Green Building task allocated (PM, Sr. Manager, site coordinators)
//  lead   Project Lead of a project that is not completed (a lead is always a member)
// Admin, the directors and everybody else have no access, as in the spec's table.
const NO_ACCESS = ['client', 'architect', 'superuser', 'admin_billing'];
export const inGbsDepartment = (employee) => expandServiceCodes([employee?.department]).includes('GBS');

// The same answer with what the screens and APIs also need: the person's own employee record.
export async function gbsContext(user) {
  const none = { td: false, member: false, lead: false };
  const ctx = { access: none, dept: false, userId: String(user?.id ?? ''), name: '', employeeId: null, employee: null };
  if (!user?.id || user.actingSpoc || NO_ACCESS.includes(user.role) || isSuperRole(user.role)) return ctx;
  const login = await User.findById(user.id).select('name email isActive employee')
    .populate('employee', 'firstName middleName lastName empId department status').lean();
  if (!login || login.isActive === false) return ctx;
  const employee = login.employee && login.employee.status !== 'Exited' ? login.employee : null;
  const dept = !!employee && inGbsDepartment(employee);
  const td = user.role === 'gbs_head' || (user.role === 'technical_director' && dept);
  const named = employee ? [employee.firstName, employee.middleName, employee.lastName].filter(Boolean).join(' ') : '';
  Object.assign(ctx, { dept, name: named || login.name || login.email || '', employeeId: employee ? String(employee._id) : null, employee });
  if (td) return Object.assign(ctx, { access: { td: true, member: false, lead: false } });
  if (!employee) return ctx;
  const mine = { $or: [{ pm: employee._id }, { sm: employee._id }] };
  const lead = !!(await GbsProject.exists({ completedAt: null, $or: [{ leadRole: 'pm', pm: employee._id }, { leadRole: 'sm', sm: employee._id }] }));
  const member = dept || lead || !!(await GbsProject.exists(mine)) || !!(await GbsTask.exists({ assignee: employee._id }));
  return Object.assign(ctx, { access: { td: false, member, lead } });
}

export async function gbsAccess(user) {
  return (await gbsContext(user)).access;
}
