// 24 Dec 2026: Finance dashboard data, sync, snapshots, audit trail, masters, parameters and roles.
import { istDayKey } from '../config/attendance.js';
import { FinAdjustment } from '../models/finance/FinAdjustment.js';
import { FinAudit } from '../models/finance/FinAudit.js';
import { FinSnapshot } from '../models/finance/FinSnapshot.js';
import { User } from '../models/User.js';
import { DEFAULT_SPLIT, DEFAULT_SUPPORT, FEE_KEYS, applyFilters, buildLines, consolidated, fyOf, normName } from '../utils/financeCalc.js';
import { actor, audit, fail, handle, id, loadMasters, parse, saveMasters } from '../services/financeDash.js';
import { loadData, scopeToDepartment } from '../services/financeDashData.js';
import { mastersSchema, paramsSchema, resetSchema, rolesSchema, snapshotSchema, syncSchema, FY } from '../validation/financeDash.schema.js';

const currentFy = () => fyOf(istDayKey().slice(0, 7));
const fyParam = (value) => {
  const fy = String(value || currentFy());
  if (!FY.test(fy) || fy !== fyOf(`${fy.slice(0, 4)}-04`)) throw fail('Choose a financial year like 2026-27.');
  return fy;
};
const NOT_ROLE_HOLDERS = ['client', 'architect', 'superuser'];

async function roleList(roles) {
  const users = await User.find({ _id: { $in: roles.map((r) => r.user) } }).select('name email').lean();
  const byId = new Map(users.map((u) => [id(u), u]));
  return roles.map((r) => ({
    user: id(r.user), name: byId.get(id(r.user))?.name ?? '', email: byId.get(id(r.user))?.email ?? '',
    level: r.level, department: r.department || null,
  }));
}

export const data = handle(async (req, res) => {
  const loaded = await loadData(fyParam(req.query.fy));
  const { level, department } = req.dash;
  const out = level === 'dept' ? scopeToDepartment(loaded, department) : loaded;
  out.masters.roles = level === 'dept' ? [] : await roleList(out.masters.roles);
  if (level === 'admin') {
    const users = await User.find({ isActive: { $ne: false }, role: { $nin: NOT_ROLE_HOLDERS } }).select('name email role').sort({ name: 1 }).lean();
    out.masters.users = users.map((u) => ({ user: id(u), name: u.name, email: u.email, role: u.role }));
  }
  res.json({ ...out, access: { level, department } });
});

export const sync = handle(async (req, res) => {
  const { fy } = parse(syncSchema, req.body);
  const now = new Date();
  const loaded = await loadData(fy ? fyParam(fy) : currentFy());
  await saveMasters({ $set: { syncedAt: now } });
  const counts = {
    projects: loaded.projects.length - 1, employees: loaded.employees.length,
    allocations: loaded.allocations.length, travel: loaded.travel.length,
  };
  await audit(req, 'Sync now', { after: counts });
  res.json({
    ok: true,
    syncedAt: { salesforce: null, dtmis: now.toISOString() },
    counts,
    message: 'DT-MIS data is up to date. Salesforce billing is waiting for the invoice and order object names; until then add invoices with the Sales Distribution upload or a manual line.',
  });
});

const figuresOf = (row) => Object.fromEntries(['A', 'direct', 'B', 'E', 'F', 'C', 'G', 'T', 'O', 'H'].map((k) => [k, Math.round(row[k] * 100) / 100]));

export const createSnapshot = handle(async (req, res) => {
  const { month } = parse(snapshotSchema, req.body);
  if (month > istDayKey().slice(0, 7)) throw fail('A month that has not started cannot be frozen.');
  const loaded = await loadData(fyOf(month));
  const report = consolidated(applyFilters(buildLines(loaded), { month }), loaded.params);
  const figures = { company: figuresOf(report.total), departments: report.departments.map((d) => ({ name: d.name, ...figuresOf(d.total) })) };
  const saved = await FinSnapshot.create({ month, figures, ...(await actor(req)) });
  await audit(req, 'Monthly snapshot', { recordType: 'snapshot', recordId: id(saved), record: month, after: figures.company });
  res.status(201).json({ ok: true, item: { id: id(saved), month, at: saved.at, by: saved.byName, figures } });
});

export const auditTrail = handle(async (req, res) => {
  const { level, department } = req.dash;
  const filter = level === 'dept' ? { department } : {};
  for (const key of ['recordType', 'recordId']) if (req.query[key]) filter[key] = String(req.query[key]);
  const limit = Math.min(Math.max(Number(req.query.limit) || 500, 1), 5000);
  const [items, adjustments] = await Promise.all([
    FinAudit.find(filter).sort({ at: -1, _id: -1 }).limit(limit).lean(),
    level === 'dept' ? [] : FinAdjustment.find({ active: true }).sort({ at: -1 }).limit(limit).lean(),
  ]);
  res.json({
    items: items.map((a) => ({
      id: id(a), at: a.at, by: a.byName ?? '', action: a.action, recordType: a.recordType ?? '', recordId: a.recordId ?? '',
      record: a.record ?? '', before: a.before ?? null, after: a.after ?? null, reason: a.reason ?? '',
    })),
    adjustments: adjustments.map((a) => ({
      id: id(a), recordType: a.recordType, recordId: a.recordId, changes: a.changes, before: a.before ?? null,
      reason: a.reason, by: a.byName ?? '', at: a.at,
    })),
  });
});

const unique = (values, what) => {
  const seen = new Set();
  for (const v of values) {
    if (seen.has(normName(v))) throw fail(`${what} "${v}" is listed twice.`);
    seen.add(normName(v));
  }
};

export const putMasters = handle(async (req, res) => {
  const body = parse(mastersSchema, req.body);
  if (!Object.keys(body).length) throw fail('Nothing to save.');
  for (const key of ['services', 'opexCategories', 'overheadCategories']) if (body[key]) unique(body[key], 'The entry');
  if (body.departments) unique(body.departments.map((d) => d.key), 'The department');
  if (body.regions) unique(body.regions.map((r) => r.key), 'The region');
  const { masters } = await loadMasters();
  await saveMasters({ $set: body });
  await audit(req, 'Masters changed', {
    recordType: 'masters', record: Object.keys(body).join(', '),
    before: Object.fromEntries(Object.keys(body).map((k) => [k, masters[k]])), after: body,
  });
  res.json({ ok: true, masters: (await loadMasters()).masters });
});

export const putParams = handle(async (req, res) => {
  const body = parse(paramsSchema, req.body);
  if (!body.split && !body.support) throw fail('Nothing to save.');
  const { params } = await loadMasters();
  const next = structuredClone({ split: params.split, support: params.support });
  for (const [row, values] of Object.entries(body.split ?? {})) {
    const merged = { ...next.split[row], ...values };
    // MEP (column P) is the sum of PHE to HVAC, as in the master.
    merged.MEP = Math.round(FEE_KEYS.slice(1, 5).reduce((s, k) => s + Number(merged[k] || 0), 0) * 1e6) / 1e6;
    next.split[row] = merged;
  }
  if (body.support) {
    if (body.support.totalEmployeeCost) next.support.totalEmployeeCost = body.support.totalEmployeeCost;
    for (const change of body.support.rows ?? []) {
      const row = next.support.rows.find((r) => r.key === change.key);
      if (!row) throw fail(`"${change.key}" is not a supporting cost column.`);
      Object.assign(row, change);
      if (row.use === 'fixed' && row.fixedPct == null) throw fail(`Enter the fixed % for ${row.name}.`);
      if (row.use === 'annual' && row.annual == null) throw fail(`Enter the annual cost for ${row.name}.`);
    }
  }
  await saveMasters({ $set: { params: next } });
  await audit(req, 'Calculation parameters changed', { recordType: 'params', before: params, after: next, reason: body.reason });
  res.json({ ok: true, params: next });
});

export const resetParams = handle(async (req, res) => {
  const { reason } = parse(resetSchema, req.body);
  const { params } = await loadMasters();
  await saveMasters({ $unset: { params: 1 } });
  const next = { split: DEFAULT_SPLIT, support: DEFAULT_SUPPORT };
  await audit(req, 'Calculation parameters reset to the master values', { recordType: 'params', before: params, after: next, reason });
  res.json({ ok: true, params: next });
});

export const putRoles = handle(async (req, res) => {
  const body = parse(rolesSchema, req.body);
  unique(body.roles.map((r) => r.user), 'The person');
  const { masters, roles: before } = await loadMasters();
  const users = await User.find({ _id: { $in: body.roles.map((r) => r.user) }, role: { $nin: NOT_ROLE_HOLDERS } }).select('_id').lean();
  if (users.length !== body.roles.length) throw fail('One of the people cannot be given dashboard access. Reload and select again.');
  const next = body.roles.map((r) => {
    if (r.level !== 'dept') return { user: r.user, level: r.level };
    const department = masters.departments.find((d) => d.key === r.department)?.key;
    if (!department) throw fail('Select the department for every department login.');
    return { user: r.user, level: r.level, department };
  });
  await saveMasters({ $set: { roles: next } });
  const [was, now] = await Promise.all([roleList(before), roleList(next)]);
  await audit(req, 'Dashboard access changed', { recordType: 'roles', before: was, after: now });
  res.json({ ok: true, roles: now });
});
