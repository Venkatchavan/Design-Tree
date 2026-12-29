import { DIRECTOR_ROLES } from '../config/roles.js';
import { Employee } from '../models/Employee.js';
import { Team } from '../models/Team.js';
import { User } from '../models/User.js';
import { employeeOwnership } from './directorTeams.js';
import { expandServiceCodes } from '../config/services.js';

const LEAD_ROLES = ['team_lead', 'assoc_technical_director'];
const LEAD_DESIGNATION = /\bteam\s*lead\b|^\s*lead\s*-|\bassociate\s+technical\s+director\b/i;
// 28 Dec 2026: the Technical Director of a design service other than Structure also leads projects
// (client PDF p5), so they are offered as a Team lead as well as a Director. The service comes from the
// saved department, or from the designation ("Technical Director - Electrical") when that is blank.
const TD_LEAD_SERVICES = ['HVAC', 'ELE', 'PHE', 'FIRE', 'GBS'];
const TD_DESIGNATION = /\b(?:associate\s+)?technical\s+director\b/i;
const leadsOtherService = (e) => {
  const discipline = String(e.designation ?? '').split(/\s+-\s+/).slice(1).join(' - ');
  return expandServiceCodes([String(e.department ?? '').trim() || discipline]).some((code) => TD_LEAD_SERVICES.includes(code));
};
const id = (value) => String(value?._id ?? value ?? '');
const FIELDS = ['_id', 'firstName', 'middleName', 'lastName', 'empId', 'designation', 'experience', 'department', 'branch', 'status'];
const publicEmployee = (e, role) => ({ ...Object.fromEntries(FIELDS.filter((k) => e[k] !== undefined).map((k) => [k, e[k]])), ...(role ? { role } : {}) });

// Team allocation pickers: directors come from login roles; team leads from
// TL/ATD logins or saved lead designations, and each TL carries the saved reporting team
// they lead or were granted, plus the members of their standing service teams
// (Team docs with no allocationProject), so the SPOC can allocate the whole team at once.
export async function allocationOptions() {
  const [employees, users, standingTeams] = await Promise.all([
    Employee.find({ status: { $ne: 'Exited' } })
      .select('firstName middleName lastName empId email designation experience department branch status director reportingManager teamViewOf headOfDepartments')
      .sort({ firstName: 1, _id: 1 }).lean(),
    User.find({ employee: { $ne: null }, isActive: { $ne: false } }).select('name email employee role').lean(),
    // 03 Dec 2026: branches outside BLR have no saved reporting managers, so a TL's
    // team there exists only as a standing service team (Chennai: Magesh K showed 1 person).
    Team.find({ active: { $ne: false }, allocationProject: null, lead: { $ne: null } }).select('lead members.employee').lean(),
  ]);
  const active = new Map(employees.map((e) => [id(e), e]));
  const roleOf = new Map(users.filter((u) => active.has(id(u.employee))).map((u) => [id(u.employee), u.role]));
  const directors = employees.filter((e) => DIRECTOR_ROLES.includes(roleOf.get(id(e))));
  // 03 Nov 2026: ATDs and saved TL / Sr TL / Principal TL designations lead
  // teams too, even when their login is another role or not created yet.
  const leadIds = new Set([
    ...users.filter((u) => LEAD_ROLES.includes(u.role) && active.has(id(u.employee))).map((u) => id(u.employee)),
    ...employees.filter((e) => !DIRECTOR_ROLES.includes(roleOf.get(id(e))) && LEAD_DESIGNATION.test(e.designation ?? '')).map((e) => id(e)),
  ]);
  // Technical Directors of the other services: team lead as well as director (their ATDs are listed above already).
  const tdLeadIds = new Set(employees
    .filter((e) => !leadIds.has(id(e)) && (roleOf.get(id(e)) === 'technical_director'
      || (!DIRECTOR_ROLES.includes(roleOf.get(id(e))) && TD_DESIGNATION.test(e.designation ?? ''))) && leadsOtherService(e))
    .map((e) => id(e)));
  for (const tdId of tdLeadIds) leadIds.add(tdId);
  const standingOf = new Map();
  for (const t of standingTeams) {
    const lead = id(t.lead);
    if (!active.has(lead)) continue;
    if (!standingOf.has(lead)) standingOf.set(lead, new Set());
    for (const m of t.members ?? []) if (active.has(id(m.employee))) standingOf.get(lead).add(id(m.employee));
  }
  for (const lead of standingOf.keys()) if (!DIRECTOR_ROLES.includes(roleOf.get(lead))) leadIds.add(lead);
  const loginOf = new Map(users.filter((u) => active.has(id(u.employee))).map((u) => [id(u.employee), u]));
  const ownershipUsers = [...users, ...[...leadIds].filter((e) => !loginOf.has(e)).map((e) => ({ _id: `employee:${e}`, employee: e }))];
  const teamLeads = [...leadIds].map((leadId) => {
    const { own, reporting, resolve } = employeeOwnership({ id: loginOf.get(leadId)?._id ?? `employee:${leadId}` }, employees, ownershipUsers);
    // A director's saved reporting team is their whole directorate, so a Technical Director listed as a
    // lead brings only themselves and the standing teams they lead.
    const team = [own, ...[...(tdLeadIds.has(leadId) ? [] : reporting), ...(standingOf.get(own) ?? [])].filter((member) => member !== own)].filter((member) => active.has(member));
    // Nearest director up the saved reporting chain (TL -> TD/ATD/AD ...).
    let director = null;
    const seen = new Set([own]);
    for (let next = resolve(active.get(own)?.reportingManager); next && !seen.has(next); next = resolve(active.get(next)?.reportingManager)) {
      seen.add(next);
      if (DIRECTOR_ROLES.includes(roleOf.get(next))) { director = active.get(next); break; }
    }
    return { ...publicEmployee(active.get(own), roleOf.get(own) ?? 'team_lead'), team: [...new Set(team)], ...(director ? { director: publicEmployee(director, roleOf.get(id(director))) } : {}) };
  }).sort((a, b) => `${a.firstName ?? ''} ${a.lastName ?? ''}`.localeCompare(`${b.firstName ?? ''} ${b.lastName ?? ''}`));
  return {
    directors: directors.map((e) => publicEmployee(e, roleOf.get(id(e)))),
    teamLeads,
    employees: employees.map((e) => publicEmployee(e, roleOf.get(id(e)))),
  };
}
