// 29 Dec 2026: shared rules for the Green Building module (TD and PM / Sr. Manager dashboards).
// Kept byte-identical in api/src/utils and web/src/lib. No imports. Calendar days are 'YYYY-MM-DD' strings in IST.
export const SOON_DAYS = 14;
export const MAX_DAY_HOURS = 24;
export const LEAD_ROLES = { pm: 'Project Manager', sm: 'Sr. Manager - Technical' };
export const USUAL_ROLE_NAMES = { admin: 'Admin', td: 'Technical Director', lead: 'Project Lead', pm: 'Project Manager', sm: 'Sr. Manager - Technical' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---- days -----------------------------------------------------------------------
export const istDay = (at = new Date()) => new Date(new Date(at).getTime() + 19800000).toISOString().slice(0, 10);
export function isDay(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
export const daysBetween = (from, to) => (from && to ? Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) : 0);
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// Month arithmetic clamps to the end of the shorter month: 31 Jan + 1 month = 28 Feb (29 in a leap year).
export function addMonths(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  const index = m - 1 + n;
  const year = y + Math.floor(index / 12);
  const month = ((index % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
export const fmtDay = (day) => (day ? `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}` : '');
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const daysLeft = (day, today) => (day ? daysBetween(today, day) : null);
export const daysInStage = (stageStart, today, endDay) => (stageStart ? Math.max(0, daysBetween(stageStart, endDay || today)) : 0);

// ---- status (rule 1) ----------------------------------------------------------------
// A plain date against today: none | overdue | soon (0 to 14 days) | ontrack.
export function dateStatus(day, today) {
  const left = daysLeft(day, today);
  if (left === null) return 'none';
  if (left < 0) return 'overdue';
  return left <= SOON_DAYS ? 'soon' : 'ontrack';
}
// p: { completedAt, onHold, targetDate } -> completed | hold | none | overdue | soon | ontrack
export function projectStatus(p, today) {
  if (p?.completedAt) return 'completed';
  if (p?.onHold) return 'hold';
  return dateStatus(p?.targetDate, today);
}
export function statusText(status, left) {
  if (status === 'completed') return 'Completed';
  if (status === 'hold') return 'On hold';
  if (status === 'none' || left === null || left === undefined) return 'No target date';
  if (left < 0) return `${plural(-left, 'day')} overdue`;
  return left === 0 ? 'Due today' : `Due in ${plural(left, 'day')}`;
}
export const daysText = (p, today) => statusText(projectStatus(p, today), daysLeft(p?.targetDate, today));
// The board colours: green, amber, red and grey (no date, on hold).
export const STATUS_TONES = { ontrack: 'green', soon: 'amber', overdue: 'red', none: 'grey', hold: 'grey', completed: 'green' };
export const statusTone = (status) => STATUS_TONES[status] ?? 'grey';

// ---- people and tasks -----------------------------------------------------------------
// The Project Lead is the Project Manager or the Sr. Manager, as the TD chose.
export const leadOf = (project) => (project?.leadRole === 'pm' ? project.pm : project?.leadRole === 'sm' ? project.sm : null) || null;
// The employee the system suggests for a task from its usual role. The TD can choose anyone.
export function suggestedAssignee(task, project) {
  switch (task?.usualRole) {
    case 'lead': return leadOf(project);
    case 'pm': return project?.pm || null;
    case 'sm': return project?.sm || null;
    case 'td': return project?.tdEmployee || null;
    default: return null;
  }
}
// Tasks of the current stage: ready for the TD to complete the stage when every one is done.
export const isReadyToComplete = ({ tasks = [], onHold = false, completedAt = null } = {}) => !completedAt && !onHold && tasks.length > 0 && tasks.every((t) => t.done);
// Stage 9 reads CLOSEOUT PENDING until the project is closed, then COMPLETED.
export function systemStatus(project, stages) {
  if (project?.completedAt) return 'COMPLETED';
  if (project?.stage === stages.length) return 'CLOSEOUT PENDING';
  return stages[(project?.stage ?? 1) - 1]?.systemStatus ?? '';
}
// Rule 6: the percentage in the latest daily entry for the task, by work date, then by time saved.
// entries: [{ date: 'YYYY-MM-DD', savedAt, progress }]
export function taskProgress(entries = []) {
  let best = null;
  for (const e of entries) {
    if (e.progress === null || e.progress === undefined) continue;
    const at = new Date(e.savedAt ?? 0).getTime();
    if (!best || e.date > best.date || (e.date === best.date && at >= best.at)) best = { date: e.date, at, progress: e.progress };
  }
  return best ? best.progress : null;
}
// Rule 9: the next due date is one month after the report, or three months after it if reports are quarterly.
export const nextReportDue = (date, frequency) => addMonths(date, frequency === 'quarterly' ? 3 : 1);

// ---- the TD lists ------------------------------------------------------------------------
// Needs attention: overdue, due within 14 days, or ready for the TD to complete the stage.
export const needsAttention = (p) => !p.completedAt && !p.onHold && (['overdue', 'soon'].includes(p.status) || !!p.readyToComplete);
// The most urgent first: fewest days left (overdue first), no date last, then name.
export const byUrgency = (a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || String(a.name).localeCompare(String(b.name));

// ---- CSV: every project, with its stage, system status, team, task counts and dates ----------
export const CSV_COLUMNS = [
  ['Project', (p) => p.name], ['Job number', (p) => p.jobNumber], ['Client', (p) => p.client], ['Location', (p) => p.location],
  ['Rating target', (p) => p.ratingTarget], ['Final rating', (p) => p.finalRating],
  ['Stage', (p) => `${p.stage}. ${p.stageName}`], ['System status', (p) => p.systemStatus],
  ['Project Lead', (p) => p.leadName], ['Project Manager', (p) => p.pmName], ['Sr. Manager', (p) => p.smName],
  ['Tasks done', (p) => p.tasksDone], ['Tasks in stage', (p) => p.tasksTotal], ['Open tasks', (p) => p.openTasks],
  ['Stage start', (p) => p.stageStart], ['Days in stage', (p) => p.daysInStage], ['Target date', (p) => p.targetDate],
  ['Status', (p) => statusText(p.status, p.daysLeft)], ['On hold', (p) => (p.onHold ? 'Yes' : 'No')], ['Completed on', (p) => p.completedAt],
];
const csvCell = (v) => {
  const text = String(v ?? '');
  // A cell that starts like a formula is read by Excel as one; the leading apostrophe keeps it text.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const projectsCsv = (rows) => [CSV_COLUMNS.map(([h]) => h), ...rows.map((p) => CSV_COLUMNS.map(([, f]) => f(p)))].map((r) => r.map(csvCell).join(',')).join('\r\n');
