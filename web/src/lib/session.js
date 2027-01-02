import { logoutApi } from './api.js';
import { disconnectSocket } from './realtime.js';
import { forgetPushOnLogout } from './push.js';
import { ACTING_SPOC } from './actAs.js';

export const PENDING_LOGOUT_KEY = 'datum-pending-logout';
export const SUPER_ROLES = ['founding_director', 'working_director', 'executive_director'];

// Directive roles (founding director → assoc technical director): no own
// man-hour entry required, sign out directly, view-only for others' hours.
export const DIRECTIVE_ROLES = [
  'founding_director',
  'working_director',
  'admin_billing',
  'hr',
  'executive_director',
  'associate_director',
  'technical_director',
  'assoc_technical_director',
];

export function isDirectiveRole(role) {
  return DIRECTIVE_ROLES.includes(role);
}

// Roles exempt from the man-hour sign-out gate (§2.6): directive roles +
// externals (no own entry) + superuser (provisioning-only, HR view).
export function isManHourExemptRole(role) {
  return (
    isDirectiveRole(role) ||
    role === 'superuser' ||
    role === 'receptionist' ||
    role === 'finance_member' ||
    role === 'client' ||
    role === 'architect'
  );
}

// Same exempt set covers the attendance reason gates (late sign-in after
// 9:45 IST, early sign-out before 8 hours, extra-hours logging).
export const ATTENDANCE_EXEMPT_ROLES = [
  ...DIRECTIVE_ROLES,
  'superuser',
  'receptionist',
  'finance_member',
  'client',
  'architect',
];

export function isAttendanceExemptRole(role) {
  return ATTENDANCE_EXEMPT_ROLES.includes(role);
}

// Set when sign-out is deferred until today's man-hours are recorded (§2.6).
export function setPendingLogout() {
  try {
    localStorage.setItem(PENDING_LOGOUT_KEY, '1');
  } catch {
    /* storage unavailable */
  }
}

export function isPendingLogout() {
  try {
    return localStorage.getItem(PENDING_LOGOUT_KEY) === '1';
  } catch {
    return false;
  }
}

export function takePendingLogout() {
  const was = isPendingLogout();
  try {
    localStorage.removeItem(PENDING_LOGOUT_KEY);
  } catch {
    /* storage unavailable */
  }
  return was;
}

export function entryPathForRole(role) {
  if (role === 'engineer_drafter') return '/my-work';
  if (role === 'coordinator') return '/my-coordination';
  if (role === 'superuser') return '/hr';
  // 2 Jan 2027: QA/QC has no Update Work Progress; its hours are in Work tracking.
  if (role === 'qaqc') return '/work-tracking';
  return '/work/update';
}

export async function performLogout(queryClient, body) {
  try {
    await logoutApi(body);
  } catch (e) {
    // Reason-gated sign-out (late login / early logout) surfaces here so
    // callers can prompt for a reason instead of dropping the session.
    return { ok: false, error: e };
  }
  disconnectSocket();
  // Don't keep alerting this device for the user who just signed out.
  void forgetPushOnLogout();
  queryClient.setQueryData(['me'], null);
  resetUserCache(queryClient);
  // 29 Dec 2026: the SPOC view lives under /spoc; signing out there lands on the normal sign-in page.
  if (ACTING_SPOC) window.location.assign('/');
  return { ok: true };
}

// 07 Dec 2026: drop everything cached for the previous login (teams, projects,
// dashboards…) so the next person signing in on the same browser never sees it.
// ['me'] is kept so the sign-in gate stays mounted; it is refetched right after.
export function resetUserCache(queryClient) {
  queryClient.cancelQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
}
