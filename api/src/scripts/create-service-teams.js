// Create standing service teams from the branch team-list workbooks
// (one workbook per service, one sheet per reporting manager: EMP ID, Employee
// Name, Department, Designation, Report Manager).
//   node src/scripts/create-service-teams.js --dir <folder> [--branch DT-Karnataka] [--dry-run | --apply] [--out report.json]
// Dry run (default) writes nothing and prints the plan plus its leave-routing impact.
// Rules:
//   - one Team per sheet: lead = the sheet's report manager, members = the sheet's
//     people (minus the lead). Service comes from the workbook name;
//   - people are matched by EMP ID only; unknown or Exited people are left out and reported;
//   - a lead is matched by name to one active employee, preferring someone on the sheet;
//     an unmatched, ambiguous or Exited lead skips that sheet (reported);
//   - an existing standing team (same service + lead, no project) gets the sheet's
//     members; project allocation teams are never touched. Re-running is safe.
import * as XLSX from 'xlsx';
import mongoose from 'mongoose';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { config } from '../config/config.js';
import { connectDb } from '../config/db.js';
import { Employee } from '../models/Employee.js';
import { Team } from '../models/Team.js';
import { User } from '../models/User.js';
import { approverScope } from '../utils/approverScope.js';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const option = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
for (let i = 0; i < args.length; i += 1) {
  if (!['--dir', '--branch', '--out', '--apply', '--dry-run'].includes(args[i])) throw new Error(`Unknown argument ${args[i]}.`);
  if (['--dir', '--branch', '--out'].includes(args[i])) i += 1;
}
const apply = flag('--apply');
if (apply && flag('--dry-run')) throw new Error('Choose either --dry-run or --apply.');
if (!option('--dir')) throw new Error('Pass --dir <folder containing the team-list .xlsx files>.');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');
const branch = option('--branch') ?? 'DT-Karnataka';

// Workbook name -> Team.service (same labels as the existing teams; see config/services.js aliases).
const SERVICES = [
  [/qa\s*\/?\s*qc/i, 'QA/QC'],
  [/^qs\b/i, 'QS'],
  [/^str|struct/i, 'Structural'],
  [/^ele|electric/i, 'Electrical'],
  [/^phe|plumb/i, 'Plumbing'],
  [/^hvac|mechanical/i, 'Mechanical'],
  [/^fire|f&ls/i, 'Fire'],
  [/^bim|revit/i, 'BIM'],
];
const tidy = (v) => String(v ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
const tokens = (v) => tidy(v).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
const fullName = (e) => tidy([e.firstName, e.middleName, e.lastName].filter(Boolean).join(' '));
const id = (v) => String(v?._id ?? v ?? '');
// Same person when every token on one side is a prefix of a distinct token on the
// other ("Prakash H N" = "H N Prakash", "Viswanageswar K" = "Viswanageswara K").
function sameName(a, b) {
  const [x, y] = [tokens(a), tokens(b)].sort((p, q) => p.length - q.length);
  if (!x.length) return false;
  const pool = [...y];
  for (const t of x) {
    const i = pool.findIndex((u) => u === t || (t.length > 1 && u.length > 1 && (u.startsWith(t) || t.startsWith(u))));
    if (i < 0) return false;
    pool.splice(i, 1);
  }
  return x.filter((t) => t.length > 1).length > 0;
}

async function readTeamWorkbooks(dir) {
  const files = (await readdir(resolve(dir))).filter((n) => /\.xlsx$/i.test(n) && !n.startsWith('~')).sort();
  const sheets = [];
  for (const file of files) {
    let layout = null;
    const service = SERVICES.find(([re]) => re.test(basename(file)))?.[1];
    if (!service) throw new Error(`${file}: cannot tell the service from the file name.`);
    const book = XLSX.read(await readFile(resolve(dir, file)), { type: 'buffer', sheetRows: 5000 });
    for (const sheetName of book.SheetNames) {
      const grid = XLSX.utils.sheet_to_json(book.Sheets[sheetName], { header: 1, defval: null });
      const headerAt = grid.findIndex((r) => (r ?? []).some((c) => /^emp\s*id/i.test(tidy(c))));
      if (headerAt >= 0) {
        const header = grid[headerAt].map((h) => tidy(h).toLowerCase());
        const col = (re) => header.findIndex((h) => re.test(h));
        layout = { empId: col(/^emp\s*id/), name: col(/^employee name/), designation: col(/^designation/), manager: col(/^report/) };
        if (Object.values(layout).some((i) => i < 0)) throw new Error(`${file} / ${sheetName}: expected EMP ID, Employee Name, Designation, Report Manager.`);
      }
      // A sheet with no header row (Sandeep N, Karthik AS, ...) uses the workbook's
      // last header layout; headerAt = -1 then reads every row.
      const idx = layout;
      if (!idx) {
        if (grid.some((r) => (r ?? []).some((c) => /^DT-/i.test(tidy(c))))) throw new Error(`${file} / ${sheetName}: people listed before any header row.`);
        continue;
      }
      const people = grid.slice(headerAt + 1)
        .map((r) => ({ empId: tidy(r?.[idx.empId]).toUpperCase(), name: tidy(r?.[idx.name]), designation: tidy(r?.[idx.designation]), manager: tidy(r?.[idx.manager]) }))
        .filter((r) => /^DT-/.test(r.empId));
      if (!people.length) continue;
      const counts = people.reduce((m, r) => m.set(r.manager, (m.get(r.manager) ?? 0) + 1), new Map());
      const manager = [...counts].sort((a, b) => b[1] - a[1])[0][0] || tidy(sheetName);
      sheets.push({ file: basename(file), sheet: tidy(sheetName), service, manager, people });
    }
  }
  return sheets;
}

const exactName = (a, b) => tokens(a).sort().join(' ') === tokens(b).sort().join(' ');

// The lead is found by the name as the spreadsheets spell it, then by that row's
// EMP ID (database names can differ: DT-CON-28 is still stored as "Arunkumar
// Sekar"). Order: the sheet itself, then every workbook row (exact, then prefixes
// such as "Viswanageswar K" ~ "Viswanageswara K"), then an exact database name.
// Anything else is reported, never guessed.
function resolveLead(sheet, rows, employees, byEmpId) {
  const names = [...new Set([sheet.manager, ...sheet.manager.split('/'), sheet.sheet].map(tidy).filter(Boolean))];
  const pick = (empIds, n) => {
    const ids = [...new Set(empIds)];
    if (ids.length !== 1) return null;
    const e = byEmpId.get(ids[0]);
    if (!e) return { problem: `"${n}" (${ids[0]}) is not in the database` };
    return e.status === 'Exited' ? { problem: `"${n}" is ${fullName(e)} (${e.empId}), who has Exited` } : { lead: e, spelled: n };
  };
  for (const pool of [sheet.people, rows]) {
    for (const rule of [exactName, sameName]) for (const n of names) {
      const got = pick(pool.filter((r) => rule(r.name, n)).map((r) => r.empId), n);
      if (got) return got;
    }
  }
  for (const n of names) {
    const hits = employees.filter((e) => exactName(fullName(e), n));
    const live = hits.filter((e) => e.status !== 'Exited');
    if (live.length === 1) return { lead: live[0], spelled: n };
    if (live.length > 1) return { problem: `"${n}" matches ${live.length} employees: ${live.map((e) => `${fullName(e)} ${e.empId ?? ''}`).join(', ')}` };
    if (hits.length) return { problem: `"${n}" is ${hits.map((e) => `${fullName(e)} (${e.empId})`).join(', ')}, who has Exited` };
  }
  return { problem: `no employee matches "${sheet.manager}" (checked the workbooks and exact database names)` };
}

const DIRECTIVE = ['founding_director', 'working_director', 'admin_billing', 'hr', 'executive_director', 'associate_director', 'technical_director', 'assoc_technical_director'];

try {
  const sheets = await readTeamWorkbooks(option('--dir'));
  await connectDb(config.mongoUri);
  const [employees, users, teams] = await Promise.all([
    Employee.find({}).select('_id empId firstName middleName lastName branch status designation').lean(),
    User.find({ isActive: { $ne: false } }).select('_id name role employee').lean(),
    Team.find({}).lean(),
  ]);
  const byEmpId = new Map(employees.filter((e) => e.empId).map((e) => [String(e.empId).toUpperCase(), e]));
  const label = (e) => `${fullName(e)} (${e.empId ?? id(e)})`;

  const rows = sheets.flatMap((s) => s.people);
  const plan = [], skippedSheets = [], leftOut = [];
  for (const s of sheets) {
    const { lead, spelled, problem } = resolveLead(s, rows, employees, byEmpId);
    if (!lead) { skippedSheets.push({ file: s.file, sheet: s.sheet, people: s.people.length, reason: `Lead: ${problem}` }); continue; }
    const members = [];
    for (const p of s.people) {
      const e = byEmpId.get(p.empId);
      if (!e) { leftOut.push({ sheet: `${s.service} / ${s.sheet}`, empId: p.empId, name: p.name, reason: 'EMP ID not in the database' }); continue; }
      if (e.status === 'Exited') { leftOut.push({ sheet: `${s.service} / ${s.sheet}`, empId: p.empId, name: p.name, reason: 'Exited' }); continue; }
      if (id(e) === id(lead) || members.some((m) => id(m) === id(e))) continue;
      members.push(e);
    }
    const existing = teams.find((t) => !t.allocationProject && t.service === s.service && id(t.lead) === id(lead));
    // Named with the spreadsheet spelling of the lead (database names can be stale).
    const shown = rows.find((r) => r.empId === lead.empId)?.name ?? spelled ?? fullName(lead);
    plan.push({ ...s, lead, members, existing, name: `${s.service} – ${shown}` });
  }

  // Leave / travel impact: a member of a team led by someone else gets a Team Lead
  // step (unless every login of theirs is a directive role). Only a team_lead login
  // whose scope (their teams' people + approverScope) includes them can clear it.
  const standing = [...teams.filter((t) => t.active !== false && !plan.some((p) => p.existing && id(p.existing) === id(t))),
    ...plan.map((p) => ({ lead: p.lead._id, members: p.members.map((m) => ({ employee: m._id })) }))];
  const rolesOf = new Map();
  for (const u of users) if (u.employee) rolesOf.set(id(u.employee), [...(rolesOf.get(id(u.employee)) ?? []), u.role]);
  const tlScope = new Map();
  for (const u of users.filter((x) => x.role === 'team_lead' && x.employee)) {
    const ids = new Set();
    for (const t of standing) {
      const mine = id(t.lead) === id(u.employee) || (t.members ?? []).some((m) => id(m.employee) === id(u.employee));
      if (!mine) continue;
      if (t.lead) ids.add(id(t.lead));
      for (const m of t.members ?? []) ids.add(id(m.employee));
    }
    for (const x of (await approverScope({ id: String(u._id), role: 'team_lead' })).ids ?? []) ids.add(String(x));
    ids.delete(id(u.employee));
    tlScope.set(id(u.employee), { user: u, ids });
  }
  const gainTlStep = [], stuck = [];
  const seen = new Set();
  for (const p of plan) for (const m of p.members) {
    if (seen.has(id(m))) continue;
    seen.add(id(m));
    const roles = rolesOf.get(id(m)) ?? [];
    if (roles.length && roles.every((r) => DIRECTIVE.includes(r))) continue;
    const before = teams.some((t) => t.lead && id(t.lead) !== id(m) && (t.members ?? []).some((x) => id(x.employee) === id(m)));
    if (!before) gainTlStep.push(m);
    const approvers = [...tlScope.values()].filter((s) => s.ids.has(id(m))).map((s) => s.user.name);
    if (!approvers.length) stuck.push({ person: label(m), team: p.name });
  }

  const summary = {
    mode: apply ? 'apply' : 'dry-run',
    database: `${mongoose.connection.host}/${mongoose.connection.name}`,
    branch,
    sheetsRead: sheets.length,
    teamsToCreate: plan.filter((p) => !p.existing).length,
    teamsToUpdate: plan.filter((p) => p.existing).length,
    sheetsSkipped: skippedSheets,
    peopleLeftOut: leftOut,
    // With leaveTravel's teamLeadCanApprove, people with no team-lead login able to
    // approve keep going straight to HR; only the rest gain a Team Lead step.
    leaveImpact: {
      peopleGainingTeamLeadStep: gainTlStep.filter((m) => !stuck.some((s) => s.person === label(m))).length,
      stayStraightToHr: stuck.length,
      straightToHr: stuck,
    },
    teams: plan.map((p) => ({ action: p.existing ? 'update' : 'create', name: p.name, service: p.service, lead: label(p.lead), sheetManager: p.manager, leadRoles: rolesOf.get(id(p.lead)) ?? [], members: p.members.length, sheet: `${p.file} / ${p.sheet}` })),
  };

  if (apply) {
    // Created ids are reported so the run can be undone (Team.deleteMany({ _id: { $in: created } })).
    summary.created = [];
    summary.updated = [];
    for (const p of plan) {
      const doc = { name: p.name, service: p.service, branch, lead: p.lead._id, members: p.members.map((m) => ({ employee: m._id })), active: true };
      if (p.existing) {
        await Team.updateOne({ _id: p.existing._id }, { $set: doc }, { runValidators: true });
        summary.updated.push({ id: id(p.existing), name: p.name, previousMembers: (p.existing.members ?? []).map((m) => id(m.employee)) });
      } else {
        summary.created.push(id(await Team.create(doc)));
      }
    }
  }
  const out = option('--out');
  if (out) await writeFile(out, JSON.stringify({ ...summary, teams: plan.map((p) => ({ ...summary.teams.find((t) => t.name === p.name), people: p.members.map(label) })) }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await mongoose.disconnect();
}
