import { isSuperRole } from '../config/roles.js';
import { expandServiceCodes } from '../config/services.js';
import { AreaConfig } from '../models/area/AreaConfig.js';
import { User } from '../models/User.js';
import { projectScopeIds } from './projectScope.js';
import { serviceLeads } from './serviceLeads.js';

// 22 Dec 2026: who sees the Project Area & SFT module (spec section 2) and what they may do.
// Every other login gets { allowed: false }: the menu is hidden and the API answers 403.
export const AREA_DESIGN_SERVICES = ['Structural', 'Electrical', 'Mechanical', 'Plumbing', 'Fire'];
export const AREA_SERVICES = [...AREA_DESIGN_SERVICES, 'QS', 'QA/QC'];
const VIEW_ONLY_ROLES = ['associate_director', 'technical_director'];
const DEPT = { STR: 'Structural', ELE: 'Electrical', HVAC: 'Mechanical', PHE: 'Plumbing', FIRE: 'Fire' };

const LABEL = { admin: 'Admin', lead: 'Leadership', ptl: 'PTL (TL)', qs: 'QS', qshead: 'QS Head', qaqc: 'QA/QC', qaqchead: 'QA/QC Specifications Head' };

// Pure part, so it can be unit-tested without Mongo.
export function areaRoleOf({ role, dept = null, leads = {} } = {}) {
  if (role === 'admin_billing') return 'admin';
  if (isSuperRole(role) || VIEW_ONLY_ROLES.includes(role)) return 'lead';
  if (role === 'qs_head' || leads.qsHead) return 'qshead';
  if (role === 'qaqc_head' || leads.qaqcLead) return 'qaqchead';
  if (role === 'qs' || (role !== 'superuser' && leads.qsMember)) return 'qs';
  if (role === 'qaqc') return 'qaqc';
  if (role === 'team_lead' && dept) return 'ptl';
  return null;
}

// → { allowed, role, label, name, employee, dept, services, approves, readOnly, projectIds }
// projectIds: null means every project.
export async function areaAccess(user) {
  const none = { allowed: false, role: null, services: [], approves: [], readOnly: true, projectIds: [] };
  if (!user?.id) return none;
  const [me, leads] = await Promise.all([
    User.findById(user.id).select('name employee').populate('employee', 'department designation branch').lean(),
    serviceLeads(user),
  ]);
  const dept = expandServiceCodes([me?.employee?.department]).map((c) => DEPT[c]).find(Boolean) ?? null;
  const role = areaRoleOf({ role: user.role, dept, leads });
  if (!role) return none;
  const services = ['admin', 'lead'].includes(role) ? AREA_SERVICES
    : role === 'ptl' ? [dept]
    : role.startsWith('qaqc') ? ['QA/QC'] : ['QS'];
  const approves = role === 'admin' ? AREA_SERVICES : role === 'qshead' ? ['QS'] : role === 'qaqchead' ? ['QA/QC'] : [];
  // 24 Dec 2026: most Team Leads have no project allotted yet, so a Team Lead may also open a
  // project of their own branch for area entry. Those projects join their list.
  const own = ['admin', 'lead', 'qshead', 'qaqchead'].includes(role) ? null : await projectScopeIds(user);
  const opened = role === 'ptl' && me?.employee?._id ? (await AreaConfig.find({ entryLeads: me.employee._id }).select('project').lean()).map((c) => String(c.project)) : [];
  return {
    branch: me?.employee?.branch ?? '',
    allowed: true, role, label: LABEL[role], name: me?.name ?? '', employee: me?.employee?._id ?? null,
    dept: role === 'ptl' ? dept : null, services, approves, readOnly: role === 'lead',
    // Admin, leadership and the two heads work across projects; the others only on their own.
    projectIds: own && [...new Set([...own, ...opened])],
  };
}
