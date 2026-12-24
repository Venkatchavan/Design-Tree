// 24 Dec 2026: Finance dashboard helpers: errors, access, audit and masters.
import { FinAudit } from '../models/finance/FinAudit.js';
import { FinanceMasters } from '../models/finance/FinanceMasters.js';
import { User } from '../models/User.js';
import { expandServices } from '../config/services.js';
import { financeAccess } from '../utils/financeAccess.js';
import { COLUMN_DEPARTMENT, DEFAULT_SPLIT, DEFAULT_SUPPORT, NOT_MAPPED, normName } from '../utils/financeCalc.js';

export const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export const id = (v) => String(v?._id ?? v ?? '');
export const isId = (v) => /^[0-9a-f]{24}$/i.test(String(v ?? ''));
export const needId = (v, what = 'record') => {
  if (!isId(v)) throw fail(`That ${what} was not found. Reload the page.`, 404);
  return String(v);
};

export const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ message: err.message });
    if (err.name === 'CastError') return res.status(400).json({ message: 'One of the ids is not valid. Reload the page.' });
    next(err);
  }
};

export function parse(schema, body) {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const path = issue.path.join('.');
  throw fail(issue.code === 'custom' || !path ? issue.message : `${path}: ${issue.message}`);
}

// Every finance-dash route: dashboard access only.
export const dashAccess = handle(async (req, res, next) => {
  const { dash } = await financeAccess(req.user);
  if (!dash) return res.status(403).json({ message: 'You do not have access to the Finance dashboard.' });
  req.dash = dash;
  next();
});
export const canWrite = (req, res, next) => (['admin', 'finance'].includes(req.dash.level)
  ? next()
  : res.status(403).json({ message: 'Your access is view only. Ask Finance to make this change.' }));
export const adminOnly = (req, res, next) => (req.dash.level === 'admin'
  ? next()
  : res.status(403).json({ message: 'Only the dashboard Admin can change this.' }));

export async function actor(req) {
  const user = await User.findById(req.user.id).select('name').lean();
  return { by: req.user.id, byName: user?.name ?? req.user.email };
}
export async function audit(req, action, fields = {}) {
  return FinAudit.create({ ...(await actor(req)), action, ...fields });
}

// ---- masters ---------------------------------------------------------------
const department = (key, service, type = 'Billable', aliases = []) => ({
  key, name: key, service, type, aliases,
  columns: Object.keys(COLUMN_DEPARTMENT).filter((c) => COLUMN_DEPARTMENT[c] === key),
});
const region = (key, office, branches, states) => ({ key, name: key, office, branches, states });

export const DEFAULT_MASTERS = {
  departments: [
    department('Structural', 'STR', 'Billable', ['Structure', 'STR']),
    department('Plumbing', 'PHE', 'Billable', ['PHE']),
    department('Fire', 'FIRE', 'Billable', ['F&LS', 'Fire & Life Safety']),
    department('Electrical', 'ELE', 'Billable', ['ELE']),
    department('Mechanical', 'HVAC', 'Billable', ['HVAC', 'MVAC']),
    department('GBS', 'IGBC', 'Billable', ['IGBC', 'Green Building']),
    department('BIM', 'BIM', 'Billable', ['Revit', 'BIM Modeller']),
    department('Admin', 'Admin', 'Supporting', ['Administration', 'HR', 'Human Resources', 'Finance', 'Accounts', 'IT']),
    department('QAQC', 'QAQC', 'Supporting', ['QA/QC']),
    department('Marketing', 'Marketing', 'Supporting'),
    department('Design Management', 'Design Management', 'Supporting', ['Design Coordination']),
    department('QS', 'QS', 'Supporting', ['QS/BOQ', 'Quantity Surveying']),
    department('Business Development', 'Business Development', 'Supporting'),
    department('Management', 'Management', 'Management', ['Director', 'Directors']),
  ],
  services: ['STR', 'PHE', 'FIRE', 'ELE', 'HVAC', 'IGBC', 'BIM', 'BIM STR', 'BIM MEP', 'Peer Review'],
  regions: [
    region('Karnataka (HQ)', 'Bengaluru HQ', ['DT-Karnataka', 'Bangalore', 'Bengaluru', 'HQ'], ['Karnataka', 'KA']),
    region('Telangana & AP', 'Hyderabad office', ['DT-Telangana', 'Hyderabad'], ['Telangana', 'Andhra Pradesh', 'TS', 'TG', 'AP']),
    region('Tamil Nadu & Kerala', 'Chennai office', ['DT-Tamil Nadu', 'Chennai'], ['Tamil Nadu', 'Kerala', 'TN', 'KL']),
    region('West (Maharashtra & Goa)', 'Pune office', ['DT-Maharashtra', 'Pune', 'Goa', 'Mumbai'], ['Maharashtra', 'Goa', 'MH', 'GA']),
  ],
  opexCategories: ['Office administration', 'Rent & maintenance', 'Electricity & utilities', 'Software & licences', 'IT infrastructure', 'Communication', 'Training', 'Other administrative'],
  overheadCategories: ['Insurance', 'Professional & legal fees', 'Marketing & business development', 'Recruitment', 'Bank & finance charges', 'Depreciation'],
};

export async function loadMasters() {
  const saved = await FinanceMasters.findById('masters').lean();
  const masters = {};
  for (const [key, value] of Object.entries(DEFAULT_MASTERS)) masters[key] = saved?.[key]?.length ? saved[key] : value;
  return {
    masters,
    params: { split: saved?.params?.split ?? DEFAULT_SPLIT, support: saved?.params?.support ?? DEFAULT_SUPPORT },
    roles: saved?.roles ?? [],
    syncedAt: saved?.syncedAt ?? null,
  };
}
export const saveMasters = (update) => FinanceMasters.updateOne({ _id: 'masters' }, update, { upsert: true, runValidators: true });

// "Structure", "F&LS", "structural " -> the master department key.
export function departmentKey(raw, departments) {
  const text = String(raw ?? '').trim();
  if (!text) return NOT_MAPPED;
  const match = (value) => departments.find((d) => [d.key, d.name, ...(d.aliases ?? [])].some((n) => normName(n) === normName(value)));
  const expanded = expandServices([text]);
  return (match(text) ?? (expanded.length === 1 ? match(expanded[0]) : null))?.key ?? text;
}

export function regionKey(regions, { state, branch, city }) {
  const by = (list, value) => value && regions.find((r) => (r[list] ?? []).some((v) => normName(v) === normName(value)));
  return (by('states', state) || by('branches', branch) || by('branches', city))?.key ?? NOT_MAPPED;
}
