import { isFoundingDirector } from '../config/leadership.js';
import { isSuperRole } from '../config/roles.js';
import { FinanceMasters } from '../models/finance/FinanceMasters.js';
import { FinanceTeamConfig } from '../models/finance/FinanceTeamConfig.js';
import { User } from '../models/User.js';

// 24 Dec 2026: per-login access to Purchase Order Management, Travel, Bills & Reimbursements and the
// Finance dashboard. The menus and every finance API read this one function.
// The two members named by the client; Access & Permissions can move the work to another login.
export const DEFAULT_MEMBER_EMAILS = { po: 'shantha@designtreeconsultants.com', bills: 'billspayable@designtreeconsultants.com' };
// `import` is for adding many records from an Excel file: the members with entry, the directors and the Finance Head.
const ALL = { edit: true, approve: true, pay: true, download: true, verify: true, import: true };
const id = (v) => String(v?._id ?? v ?? '');

export async function getTeamConfig() {
  const saved = await FinanceTeamConfig.findById('team').lean();
  const config = new FinanceTeamConfig(saved ?? {}).toObject();
  for (const area of ['po', 'bills']) {
    if (config[area].user) continue;
    config[area].user = (await User.findOne({ email: DEFAULT_MEMBER_EMAILS[area] }).select('_id').lean())?._id ?? null;
  }
  return config;
}

export async function financeAccess(user) {
  const none = { team: null, dash: null };
  if (!user?.id || ['client', 'architect', 'superuser'].includes(user.role)) return none;
  if (user.role === 'finance' || isSuperRole(user.role)) {
    // 29 Dec 2026: the Finance Head only approves, verifies, pays and downloads; entering or editing records
    // (and attaching documents) is for the members and the directors, but an Excel import is allowed. `manage` stays so Access & Permissions still works.
    // 30 Dec 2026 (client PDF p5): the four founding directors see everything under Finance as a log only.
    if (isFoundingDirector(user)) {
      const log = { edit: false, approve: false, pay: false, download: true, verify: false, import: false };
      return { team: { po: log, bills: { ...log }, manage: false, log: true }, dash: { level: 'management', department: null } };
    }
    const mine = user.role === 'finance' ? { ...ALL, edit: false } : ALL;
    return {
      team: { po: { ...mine }, bills: { ...mine }, manage: user.role !== 'executive_director', log: true },
      dash: { level: user.role === 'finance' ? 'admin' : 'management', department: null },
    };
  }
  const [config, masters] = await Promise.all([getTeamConfig(), FinanceMasters.findById('masters').select('roles').lean()]);
  const member = (area) => {
    const m = config[area];
    if (!m.active || id(m.user) !== String(user.id)) return null;
    return { edit: !!m.edit, approve: !!m.approve, pay: !!m.pay, download: !!m.download, verify: !!m.verify, import: !!m.edit };
  };
  const po = member('po');
  const bills = member('bills');
  const role = (masters?.roles ?? []).find((r) => id(r.user) === String(user.id));
  return {
    team: po || bills ? { po, bills, manage: false, log: false } : null,
    dash: role && (role.level !== 'dept' || role.department) ? { level: role.level, department: role.level === 'dept' ? role.department : null } : null,
  };
}
