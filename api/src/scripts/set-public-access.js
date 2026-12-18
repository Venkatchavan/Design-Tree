// Grants or revokes User.publicAccess (sign-in through the public URL once RESTRICT_PUBLIC_ENTRY is on).
// Same style as link-spoc-team-view.js: explicit MONGO_URI, strict arguments, dry-run unless --apply.
//   MONGO_URI=... node src/scripts/set-public-access.js --file <json> [--apply] [--revoke-missing]
//   MONGO_URI=... node src/scripts/set-public-access.js --email <address> [--revoke] [--apply]
// --file reads an array of { empId, name, branch, department, designation, email } (see
// docs/imports/public-access-20261218.json). Each row is matched to a login by its email, by its
// employee ID (Employee -> login), or by the employee record's email; the logins found are granted.
// --revoke-missing also removes access from granted logins that are not in the file.
// Superuser / client / architect logins never need the flag. Safe to run again. A running api
// picks up the change within about 10 seconds.
import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';

const FLAGS = ['--file', '--email', '--apply', '--revoke', '--revoke-missing'];
const VALUE_FLAGS = ['--file', '--email'];
const USAGE = 'Use --file <json> [--apply] [--revoke-missing]  or  --email <address> [--revoke] [--apply].';
const args = process.argv.slice(2);
const seen = new Set();
const values = {};
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (!FLAGS.includes(a) || seen.has(a)) throw new Error(`${USAGE} Unexpected argument: ${a}`);
  seen.add(a);
  if (VALUE_FLAGS.includes(a)) {
    const v = args[i + 1];
    if (!v || v.startsWith('--')) throw new Error(`${a} needs a value. ${USAGE}`);
    values[a] = v;
    i += 1;
  }
}
const apply = seen.has('--apply');
const revoke = seen.has('--revoke');
const revokeMissing = seen.has('--revoke-missing');
if (seen.has('--file') === seen.has('--email')) throw new Error(`Give exactly one of --file or --email. ${USAGE}`);
if (seen.has('--file') && revoke) throw new Error(`--revoke goes with --email; use --revoke-missing with --file. ${USAGE}`);
if (seen.has('--email') && revokeMissing) throw new Error(`--revoke-missing goes with --file. ${USAGE}`);
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');

const norm = (value) => String(value ?? '').normalize('NFKC').trim().toLowerCase();
const CI = { locale: 'en', strength: 2 };

const { config } = await import('../config/config.js');
const { connectDb } = await import('../config/db.js');
const { Employee } = await import('../models/Employee.js');
const { User } = await import('../models/User.js');
const { PUBLIC_ENTRY_ROLES } = await import('../middlewares/entryAccess.js');

const who = (u) => ({ email: u.email, name: u.name, role: u.role });

async function loginOfEmployee(employee) {
  if (!employee) return null;
  if (employee.user) {
    const linked = await User.findById(employee.user).lean();
    if (linked) return linked;
  }
  return User.findOne({ employee: employee._id }).lean();
}

async function runEmail() {
  const address = norm(values['--email']);
  const user = await User.findOne({ email: address }).collation(CI).lean();
  if (!user) throw new Error(`No login found for ${address}.`);
  const next = !revoke;
  const change = (user.publicAccess === true) !== next;
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', login: who(user), publicAccess: { current: user.publicAccess === true, next }, change }, null, 2));
  if (apply && change) {
    await User.updateOne({ _id: user._id }, { $set: { publicAccess: next } });
    console.log('Applied. It takes effect within about 10 seconds; no sign-out is needed.');
  }
}

async function runFile() {
  const rows = JSON.parse(readFileSync(values['--file'], 'utf8'));
  if (!Array.isArray(rows) || !rows.length) throw new Error('--file must hold a non-empty JSON array of rows.');
  const grant = new Map(); // login id -> login
  const unmatched = [];
  const conflict = [];
  const emailMismatch = [];
  const byEmailKey = new Map(); // sheet email -> [{ empId, name, logins }]
  let matchedRows = 0;

  for (const [index, row] of rows.entries()) {
    const email = norm(row?.email);
    const empId = String(row?.empId ?? '').normalize('NFKC').trim().toUpperCase();
    if (!email && !empId) throw new Error(`Row ${index + 1} has neither email nor empId.`);
    const ref = { row: index + 1, empId, name: row.name ?? '', email };

    const byEmail = email ? await User.findOne({ email }).collation(CI).lean() : null;
    let employee = empId ? await Employee.findOne({ empId }).lean() : null;
    if (!employee && email) employee = await Employee.findOne({ email }).collation(CI).lean();
    const byEmp = await loginOfEmployee(employee);

    if (byEmail && byEmp && String(byEmail._id) !== String(byEmp._id)) {
      conflict.push({ ...ref, emailLogin: byEmail.email, employeeLogin: byEmp.email });
    }
    if (byEmp && email && norm(byEmp.email) !== email) {
      emailMismatch.push({ ...ref, loginEmail: byEmp.email });
    }
    const logins = [byEmail, byEmp].filter(Boolean);
    if (!logins.length) {
      unmatched.push({ ...ref, reason: employee ? 'employee has no login' : 'no login or employee found' });
    } else {
      matchedRows += 1;
      for (const u of logins) grant.set(String(u._id), u);
    }
    if (email) {
      const list = byEmailKey.get(email) ?? [];
      list.push({ ...ref, logins: [...new Set(logins.map((u) => u.email))] });
      byEmailKey.set(email, list);
    }
  }

  const sharedEmail = [...byEmailKey.entries()]
    .filter(([, list]) => list.length > 1 && list.some((r) => r.logins.length))
    .map(([email, list]) => ({ email, rows: list.map(({ row, empId, name, logins }) => ({ row, empId, name, logins })) }));

  const grantUsers = [...grant.values()];
  const toGrant = grantUsers.filter((u) => u.publicAccess !== true);
  const alreadyGranted = grantUsers.filter((u) => u.publicAccess === true);
  const inactive = grantUsers.filter((u) => u.isActive === false);
  const grantObjectIds = grantUsers.map((u) => u._id);
  const missing = await User.find({ publicAccess: true, _id: { $nin: grantObjectIds } }).lean();
  const grantedNotInSheet = missing.map(who);
  const missingIds = missing.map((u) => u._id);

  // Active logins that stay office-only once this run is applied (exempt roles never need the flag).
  const stillOffice = await User.aggregate([
    { $match: { isActive: { $ne: false }, role: { $nin: [...PUBLIC_ENTRY_ROLES] } } },
    { $match: { _id: { $nin: grantObjectIds } } },
    ...(revokeMissing ? [] : [{ $match: { publicAccess: { $ne: true } } }]),
    { $group: { _id: '$role', count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ]);

  const report = {
    mode: apply ? 'apply' : 'dry-run',
    revokeMissing,
    source: values['--file'],
    counts: {
      rows: rows.length,
      matchedRows,
      unmatchedRows: unmatched.length,
      logins: grantUsers.length,
      toGrant: toGrant.length,
      alreadyGranted: alreadyGranted.length,
      inactiveLogins: inactive.length,
      grantedNotInSheet: grantedNotInSheet.length,
    },
    sharedEmail,
    conflict,
    emailMismatch,
    unmatched,
    inactiveLogins: inactive.map(who),
    grantedNotInSheet,
    officeOnlyActiveByRole: Object.fromEntries(stillOffice.map((r) => [r._id, r.count])),
  };
  console.log(JSON.stringify(report, null, 2));

  if (apply) {
    const granted = await User.updateMany({ _id: { $in: grantObjectIds }, publicAccess: { $ne: true } }, { $set: { publicAccess: true } });
    let revoked = { modifiedCount: 0 };
    if (revokeMissing && missingIds.length) {
      revoked = await User.updateMany({ _id: { $in: missingIds } }, { $set: { publicAccess: false } });
    }
    console.log(JSON.stringify({ granted: granted.modifiedCount, revoked: revoked.modifiedCount }));
    console.log('Applied. It takes effect within about 10 seconds; no sign-out is needed.');
  }
}

try {
  await connectDb(config.mongoUri);
  if (seen.has('--email')) await runEmail();
  else await runFile();
} finally { await mongoose.disconnect(); }
