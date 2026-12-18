import jwt from 'jsonwebtoken';
import { config } from '../config/config.js';
import { User } from '../models/User.js';
import { OFFICE_ONLY, entryAllowed } from './entryAccess.js';

// 07 Dec 2026: a session is checked against the login it belongs to on every
// request, not trusted from the token alone. Before this, the role inside the
// token was used for 24 h, so a browser still holding an older session kept
// opening the old dashboard after the login's role changed (an Engineer whose
// earlier session was signed as a Team Lead showed the TL dashboard on shared
// PCs). Now the current role comes from the database, deactivated logins are
// signed out, and sessions issued before `sessionsValidAfter` (set when an
// admin signs a login out everywhere) are rejected.
const CACHE_MS = 10_000;
const cache = new Map();

async function loadSessionUser(id) {
  const hit = cache.get(id);
  if (hit && hit.at > Date.now() - CACHE_MS) return hit.user;
  const user = await User.findById(id).select('email role isActive sessionsValidAfter publicAccess').lean();
  cache.set(id, { at: Date.now(), user });
  if (cache.size > 5000) cache.delete(cache.keys().next().value);
  return user;
}

// Drop the cached copy after a role / status / session change so it applies at once.
export function forgetSessionUser(id) {
  cache.delete(String(id));
}

// Resolve a verified token payload to the signed-in user, or null when the
// session is no longer valid.
export async function sessionUserFromPayload(payload) {
  if (!payload?.sub) return null;
  const user = await loadSessionUser(String(payload.sub));
  if (!user || user.isActive === false) return null;
  const validAfter = user.sessionsValidAfter ? new Date(user.sessionsValidAfter).getTime() : 0;
  if (validAfter && (payload.iat ?? 0) * 1000 < validAfter) return null;
  return { id: String(user._id), email: user.email, role: user.role, publicAccess: user.publicAccess === true };
}

export async function requireAuth(req, res, next) {
  const token = req.cookies?.[config.cookieName];
  if (!token) {
    return res.status(401).json({ message: 'Not authenticated.' });
  }
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    return res.status(401).json({ message: 'Not authenticated.' });
  }
  try {
    const user = await sessionUserFromPayload(payload);
    if (!user) return res.status(401).json({ message: 'Not authenticated.' });
    if (!entryAllowed(req.headers, user)) return res.status(403).json(OFFICE_ONLY);
    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}
