import { User } from '../models/User.js';
import { Employee } from '../models/Employee.js';
import { expandServices } from '../config/services.js';

// 29 Dec 2026 (client PDF p6): TD / ATD / PTL / Sr. TL / TL of the services other than
// Structure also act as SPOC for some projects. They keep their own role and login; the
// "SPOC" menu item opens the same app in the SPOC view (X-Act-As: spoc, see middlewares/auth.js).
// PTL and Sr. TL are team_lead logins.
export const SPOC_ACTING_ROLES = ['team_lead', 'technical_director', 'assoc_technical_director'];

const normal = (value) => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
// Structure, Structural, Structures, STR (and bundles that contain Structural).
const isStructure = (text) => normal(text) === 'structures' || expandServices([text]).includes('Structural');
// The QS department has its own client-approved menu (My QS Works first, no Dashboard / Projects), so a QS login
// is not offered the SPOC item. (Smallest safe variation; the QS TL menu test of the 22 Dec deck guards it.)
const isQs = (text) => /^\s*(qs|quantity survey(ing|or)?s?)\s*$/i.test(String(text ?? ''));
const isDesignManagement = (text) => /design\s*(management|mgmt|coordination)/i.test(String(text ?? ''));
// "Principal Team Lead - HVAC" -> "HVAC".
const disciplineOfDesignation = (designation) => {
  const text = String(designation ?? '').replace(/[–—]/g, '-');
  const cut = text.indexOf('-');
  return cut < 0 ? '' : text.slice(cut + 1).trim();
};

// Pure check on a login document (lean, `employee` populated with department, designation, status, user).
export function canActAsSpocLogin(login) {
  if (!login || login.isActive === false || !SPOC_ACTING_ROLES.includes(login.role)) return false;
  const employee = login.employee;
  if (!employee?._id || employee.status === 'Exited') return false;
  if (employee.user && String(employee.user) !== String(login._id)) return false;
  const department = String(employee.department ?? '').trim() || disciplineOfDesignation(employee.designation);
  if (!department) return false;
  return !isStructure(department) && !isDesignManagement(department) && !isQs(department);
}

// May this signed-in user work in the SPOC view? `user` is req.user or a login document.
export async function canActAsSpoc(user) {
  const id = user?.id ?? user?._id;
  if (!id || (user.role && !SPOC_ACTING_ROLES.includes(user.role))) return false;
  const login = await User.findById(id).select('role isActive employee').populate('employee', 'department designation status user').lean();
  return canActAsSpocLogin(login);
}

// SPOC is the coordinator login role, plus (29 Dec 2026) the TD / ATD / TL / PTL / Sr. TL logins
// of the other services. Only coordinator logins can be "unavailable": the others are simply
// left out until they qualify.
export async function eligibleSpocs() {
  const users = await User.find({ role: 'coordinator' }).select('_id name isActive employee').lean();
  const others = await User.find({ role: { $in: SPOC_ACTING_ROLES }, isActive: { $ne: false }, employee: { $ne: null } }).select('_id name role isActive employee').lean();
  const employees = await Employee.find({ _id: { $in: [...users, ...others].map(u => u.employee).filter(Boolean) } })
    .select('_id firstName middleName lastName empId status user branch department designation').lean();
  const byId = new Map(employees.map(e => [String(e._id), e]));
  const links = new Map();
  for (const user of users) if (user.isActive && user.employee) {
    const key = String(user.employee); links.set(key, (links.get(key) ?? 0) + 1);
  }
  const items = [], unavailable = [];
  const nameOf = (employee, user) => [employee.firstName, employee.middleName, employee.lastName].filter(Boolean).join(' ') || user.name;
  for (const user of users) {
    const employee = byId.get(String(user.employee ?? ''));
    let reason = '';
    if (!user.isActive) reason = 'SPOC login is inactive.';
    else if (!employee) reason = 'SPOC login is missing a valid employee link.';
    else if (employee.status === 'Exited') reason = 'Linked employee has exited.';
    else if (links.get(String(employee._id)) > 1) reason = 'Employee has multiple active SPOC logins; HR review is required.';
    else if (employee.user && String(employee.user) !== String(user._id)) reason = 'Employee and login links conflict; HR review is required.';
    if (reason) { unavailable.push({ name: user.name, reason }); continue; }
    items.push({ _id: String(employee._id), name: nameOf(employee, user), empId: employee.empId, branch: employee.branch, department: employee.department, designation: employee.designation });
  }
  const seen = new Set(items.map(item => item._id));
  for (const user of others) {
    const employee = byId.get(String(user.employee));
    if (!employee || seen.has(String(employee._id)) || !canActAsSpocLogin({ ...user, employee })) continue;
    seen.add(String(employee._id));
    items.push({ _id: String(employee._id), name: nameOf(employee, user), empId: employee.empId, branch: employee.branch, department: employee.department, designation: employee.designation, actingRole: user.role });
  }
  items.sort((a, b) => a.name.localeCompare(b.name) || String(a.empId).localeCompare(String(b.empId)));
  unavailable.sort((a, b) => a.name.localeCompare(b.name));
  return { items, total: items.length, unavailable };
}

// The original coordinator logins only (Design Management's own team): the callers that
// must not see the TD / TL logins above.
export async function coordinatorSpocs() {
  const options = await eligibleSpocs();
  return { ...options, items: options.items.filter(item => !item.actingRole), total: options.items.filter(item => !item.actingRole).length };
}
