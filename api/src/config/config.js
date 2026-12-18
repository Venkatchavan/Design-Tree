import dotenv from 'dotenv';

dotenv.config();

function required(name, value) {
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

const rawOrigins = (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export const config = {
  port: Number(process.env.PORT ?? 5000),
  mongoUri:
    process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017/designtree',
  jwtSecret: process.env.JWT_SECRET ?? '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '1d',
  cookieName: process.env.COOKIE_NAME ?? 'token',
  // Force Secure cookies regardless of scheme. Normally left false: the
  // API marks cookies Secure automatically when the request arrives over
  // HTTPS (see auth.controller.js), and non-Secure for plain-HTTP LAN use.
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  nodeEnv: process.env.NODE_ENV ?? 'development',
  clientOrigin: rawOrigins[0] ?? 'http://localhost:5173',
  // Dual-origin: comma-separated CLIENT_ORIGIN allowlist so the LAN IP and
  // the public IP can serve the same gateway in parallel. Each browser
  // session is still same-origin (SPA + /api share one host), so the
  // host-only Lax cookie needs no change — only CORS/socket need the list.
  clientOrigins: rawOrigins.length ? rawOrigins : ['http://localhost:5173'],
  // Web Push (VAPID). Push is optional: with either key missing the feature
  // stays off and the in-app bell keeps working untouched. Generate a pair
  // once with `npx web-push generate-vapid-keys` and keep it stable —
  // changing it invalidates every stored browser subscription.
  vapidPublicKey: (process.env.VAPID_PUBLIC_KEY ?? '').trim(),
  vapidPrivateKey: (process.env.VAPID_PRIVATE_KEY ?? '').trim(),
  // Contact the push services can reach: a mailto: or https: URL.
  vapidSubject: (process.env.VAPID_SUBJECT ?? '').trim() || 'mailto:admin@designtree.local',
  // Outgoing email (optional): RFI responses and revision notifications.
  // With SMTP_HOST unset, mails are only logged as queued.
  smtpHost: (process.env.SMTP_HOST ?? '').trim(),
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: (process.env.SMTP_USER ?? '').trim(),
  smtpPass: process.env.SMTP_PASS ?? '',
  mailFrom: (process.env.MAIL_FROM ?? '').trim(),
  // 18 Dec 2026: when true, only superuser / client / architect logins and logins
  // with User.publicAccess may use the public URL; everyone else is office-only.
  restrictPublicEntry: process.env.RESTRICT_PUBLIC_ENTRY === 'true',
  seedName: process.env.SEED_NAME ?? '',
  seedEmail: (process.env.SEED_EMAIL ?? '').toLowerCase().trim(),
  seedPassword: process.env.SEED_PASSWORD ?? '',
};

export function requireJwtSecret() {
  return required('JWT_SECRET', config.jwtSecret);
}

export function isAllowedOrigin(origin) {
  // No Origin header (curl, health checks, same-origin navigations):
  // not a CORS request, always pass through.
  if (!origin) return true;
  return config.clientOrigins.includes(origin);
}
