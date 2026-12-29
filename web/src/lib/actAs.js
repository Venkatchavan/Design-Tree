// 29 Dec 2026 (client PDF p6): TD / ATD / TL / PTL / Sr. TL of the services other than Structure
// also act as SPOC. "Acting as SPOC" is the same app under the URL prefix /spoc. Entering and
// leaving is a full page load, so the cache, sockets and state of the two views never mix.
//
// In that view every API request carries `X-Act-As: spoc` and the server answers as the SPOC
// role (api/src/middlewares/auth.js). Requests are added in ONE place, installActAs() below,
// which wraps window.fetch once at start-up (only in the SPOC view, only for this app's /api/):
//  - fetch: all of them (lib/api.js request(), the upload helpers, downloads)
//  - direct links and images (<a href>, <img src>) cannot carry headers: they go through actUrl(),
//    which adds `?as=spoc` (the server accepts it on GET only)
//  - the live socket is authenticated by the cookie at the handshake and joins the rooms of the
//    login's real role, so the bell keeps showing the person's own alerts; no XHR, EventSource or
//    window.open is used anywhere in the app.
export const SPOC_PREFIX = '/spoc';
export const ACT_AS_HEADER = 'X-Act-As';
export const ACT_AS_VALUE = 'spoc';

export const ACTING_SPOC = typeof window !== 'undefined'
  && (window.location.pathname === SPOC_PREFIX || window.location.pathname.startsWith(`${SPOC_PREFIX}/`));

const API_BASE = import.meta.env.VITE_API_URL ?? '';

// Is this URL an /api/ request of this app (same origin, or the configured API origin)?
function isAppApiUrl(raw) {
  try {
    const url = new URL(typeof raw === 'string' || raw instanceof URL ? String(raw) : raw.url, window.location.href);
    if (!url.pathname.startsWith('/api/')) return false;
    if (url.origin === window.location.origin) return true;
    return !!API_BASE && url.origin === new URL(API_BASE, window.location.href).origin;
  } catch {
    return false;
  }
}

// Wrap window.fetch once, in the SPOC view only.
export function installActAs() {
  if (!ACTING_SPOC || typeof window === 'undefined' || window.fetch.__actAs) return;
  const nativeFetch = window.fetch.bind(window);
  const wrapped = (input, init) => {
    if (!isAppApiUrl(input)) return nativeFetch(input, init);
    const headers = new Headers(init?.headers ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined));
    headers.set(ACT_AS_HEADER, ACT_AS_VALUE);
    return nativeFetch(input, { ...init, headers });
  };
  wrapped.__actAs = true;
  window.fetch = wrapped;
}

// A direct link (download, image) to this app's /api/: add ?as=spoc in the SPOC view; unchanged otherwise.
export function actUrl(href) {
  if (!ACTING_SPOC || typeof href !== 'string' || !isAppApiUrl(href)) return href;
  const hash = href.indexOf('#');
  const base = hash < 0 ? href : href.slice(0, hash);
  return `${base}${base.includes('?') ? '&' : '?'}as=${ACT_AS_VALUE}${hash < 0 ? '' : href.slice(hash)}`;
}
