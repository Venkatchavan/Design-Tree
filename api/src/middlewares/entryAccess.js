import { config } from '../config/config.js';

// 18 Dec 2026: which door a request came through. The gateway sets X-DT-Entry from the
// port it was received on (private = the office LAN listeners, public = everything else).
// With RESTRICT_PUBLIC_ENTRY on, only superuser / client / architect logins and logins
// flagged User.publicAccess may use the public URL. A missing or unrecognised header
// counts as public, so the check fails closed.
export const PUBLIC_ENTRY_ROLES = new Set(['superuser', 'client', 'architect']);

export const OFFICE_ONLY = {
  code: 'OFFICE_NETWORK_ONLY',
  message: 'This account can only sign in from the office network (private IP URL). Contact your administrator if you need outside access.',
};

export function requestEntry(headers) {
  return String(headers?.['x-dt-entry'] ?? '').trim().toLowerCase() === 'private' ? 'private' : 'public';
}

export function entryAllowed(headers, user) {
  if (!config.restrictPublicEntry) return true;
  if (requestEntry(headers) === 'private') return true;
  if (PUBLIC_ENTRY_ROLES.has(user?.role)) return true;
  return user?.publicAccess === true;
}
