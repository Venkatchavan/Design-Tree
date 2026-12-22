// 22 Dec 2026: constants, formatting and lookups shared by the Project Area & SFT screens.
import { counts, fmtPct, fmtSft, total } from '../../lib/areaRules.js';

export const BLANK_FILTERS = { project: 'All', service: 'All', stage: 'All' };
export const BLANK_REG = { status: 'All', flag: '', q: '', period: 'All', structure: 'All', level: 'All', archived: false };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

export function fdate(value) {
  if (!value) return '—';
  const dayOnly = String(value).length <= 10;
  const d = new Date(dayOnly ? `${value}T00:00:00` : value);
  if (Number.isNaN(+d)) return String(value);
  return `${pad(d.getDate())}-${MONTHS[d.getMonth()]}-${String(d.getFullYear()).slice(-2)}`;
}

export function fdt(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(+d)) return String(value);
  return `${fdate(value)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const signed = (n) => `${n > 0 ? '+' : ''}${fmtSft(n)}`;
export const changeText = (delta, percent) => (delta == null ? '—' : `${signed(delta)} SFT${percent == null ? '' : ` (${fmtPct(percent)})`}`);

export const builtUp = (entries) => entries.filter(counts).reduce((sum, e) => sum + total(e), 0);

// Records point at each other by entry number; the API accepts that or the database id.
export const findEntry = (entries, ref) => (ref ? entries.find((e) => e.entryId === ref || e._id === ref) ?? null : null);

// Whether a record with a service and stage passes the Service and Stage filters.
export const inFilters = (filters, x) => (filters.service === 'All' || x.service === filters.service)
  && (filters.stage === 'All' || x.stage === filters.stage);

export const isAwaiting = (status) => status === 'submitted' || status === 'resubmitted';
export const isNotSent = (status) => ['notstarted', 'draft', 'inprogress'].includes(status);

export const canSend = (rules, access, row) => rules.canCreate(access, row.project, row.service, row.stage)
  && ['draft', 'inprogress', 'returned'].includes(row.status) && row.entries.length > 0;

export const currentMonth = (today) => today.slice(0, 7);
export function previousMonth(today) {
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
}
