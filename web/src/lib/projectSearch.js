// Client-side project search for dashboard project lists: matches name, code,
// job number, client, branch, stage and status (case-insensitive, all words).
const FIELDS = ['name', 'code', 'jobNumber', 'clientName', 'client', 'branch', 'currentStage', 'status', 'location'];

export function projectMatches(project, query) {
  const words = String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = FIELDS.map((key) => {
    const value = project?.[key];
    return typeof value === 'object' && value !== null ? value.label ?? '' : value ?? '';
  }).join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
}

// `pick` maps a row to its project when rows wrap one (e.g. { project }).
export function filterProjects(rows, query, pick = (row) => row) {
  if (!String(query ?? '').trim()) return rows ?? [];
  return (rows ?? []).filter((row) => projectMatches(pick(row), query));
}

// Mirrors the API's RUNNING_STATUSES: GFC-issued projects still count as active.
export const RUNNING_PROJECT_STATUSES = ['Active', 'GFC Issued'];
