# Environment reference — production `.env` (repo root)

Copy `.env.example` to `.env` and fill every `REPLACE_WITH_…` value.
`.env` is git-ignored and also mounted into the api container
(`env_file`), so it is the single source of truth for deploy secrets.

## Variables

| Name | Required | Default | Example | What breaks if wrong |
|---|---|---|---|---|
| `NODE_ENV` | yes | `development` | `production` | Enables production behaviour; cookie `Secure` is controlled separately by `COOKIE_SECURE` |
| `PORT` | no | `5000` | `5000` | Must match compose/gateway expectation (`api:5000`); change all three together or not at all |
| `VITE_API_URL` | no | `""` | *(empty)* | Keep empty: same-origin `/api`. Only set for split-domain hosting (not this deployment) |
| `CLIENT_ORIGIN` | yes | dev URL | `https://mis.designtreeconsultants.com:4443,https://103.169.236.122:4443,https://192.168.1.50,http://192.168.1.50` | Comma-separated allowlist for CORS + socket.io; each entry needs scheme + host (+ port when not 80/443) and must match the URL users type. Missing the `:4443` origin breaks sign-in from outside |
| `HTTP_PORT` / `HTTPS_PORT` | no | `80` / `443` | `80` / `443` | Host port bindings for LAN HTTP and LAN HTTPS (internal CA certificate). WAN 80/443 belong to the mail service and are not forwarded here |
| `HTTPS_PUBLIC_PORT` | no | `4433` | `4433` | Host port bound to the gateway's public HTTPS listener (4433). Reachable from outside only if the router forwards WAN:443 → it, which is not the case today |
| `HTTPS_ALT_PORT` | no | `4443` | `4443` | Second host port bound to the same public listener. **This is the live public entry**: router WAN:4443 → host 4443, URL `https://<PUBLIC_DOMAIN>:4443` |
| `PUBLIC_IP` | yes (TLS) | — | `103.169.236.122` | Certificate name when `PUBLIC_DOMAIN` is unset (IP certificate over HTTP-01, needs WAN:80). The gateway refuses to start without it either way |
| `PUBLIC_DOMAIN` | no (set on this site) | — | `mis.designtreeconsultants.com` | When set, certbot gets a Let's Encrypt certificate for this name through a DNS TXT record (DNS-01) and the gateway serves it on the public listener. Needs an A record → `PUBLIC_IP`. Changing it requests a new certificate |
| `DNS_WAIT_HOURS` | no | `72` | `72` | How long the DNS-01 hook waits for the TXT record to appear in public DNS before certbot gives up; it retries an hour later with a new value |
| `CERTBOT_EMAIL` | yes (TLS) | — | `admin@example.com` | ACME account contact; certbot refuses to register without it |
| `CERTBOT_STAGING` | no | `0` | `0` | `1` uses the Let's Encrypt staging CA (untrusted test certs) |
| `COOKIE_SECURE` | no | `false` | `false` | Normally leave `false`: cookies are marked Secure automatically on HTTPS and non-Secure on HTTP LAN. `true` forces Secure everywhere |
| `JWT_SECRET` | yes | — | 64-char hex | App refuses to boot without it; rotating logs everyone out (by design) |
| `JWT_EXPIRES_IN` | no | `1d` | `1d` | Session lifetime |
| `COOKIE_NAME` | no | `token` | `token` | Must match across deploys or all sessions invalidate |
| `RESTRICT_PUBLIC_ENTRY` | no | off | `true` | Only the exact value `true` turns it on. Then the public URL (gateway port 4433, i.e. `:4443`) accepts only superuser / client / architect logins and logins with `publicAccess`; every other login must use the office URL. Needs the rebuilt gateway (it sets `X-DT-Entry`); see DEPLOYMENT.md "Public URL access" |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | no | — | from `npx web-push generate-vapid-keys` | Enables Web Push (alerts when the app is closed) alongside the bell; off if either is unset. Generate once and keep stable — changing the pair drops every subscribed device. Needs HTTPS in browsers |
| `VAPID_SUBJECT` | no | `mailto:admin@designtree.local` | `mailto:it@yourfirm.com` | Contact URL (`mailto:` or `https:`) sent to the push services; set a real address in production |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | no | — / `587` / `false` | your mail server | Sends RFI responses and revision notifications by email; with `SMTP_HOST` unset mails are only logged as queued |
| `MONGO_ROOT_USER` / `MONGO_ROOT_PASSWORD` | yes | — | `dtadmin` / strong pw | Mongo + api + express all derive from these; password with `@ : / ? # [ ]` must be URL-encoded — safest is letters/digits/`_`-`-` |
| `HOST_MONGO_DIR` | no (unused) | — | *(unset)* | Legacy bind path; compose now uses the named volume `mongo-data` (live data is in `designtree_mongo-data`). Leave unset — setting it has no effect |
| `HOST_UPLOADS_DIR` | yes | — | `D:/designtree-uploads` | Uploads bind mount; forward slashes in compose; folder must exist and be Docker-shared |
| `HOST_BACKUPS_DIR` | yes | — | `E:/DesignTree/backup` | `mongodump` archives land here; scripts read it too |
| `SEED_NAME` / `SEED_EMAIL` / `SEED_PASSWORD` | one-shot | — | superuser details | `npm run seed` upserts the superuser login; rotate the password in-app right after |
| `SF_LOGIN_URL` | no | — | `https://acme.my.salesforce.com` | Salesforce import is disabled without it plus the key/secret. Must be the org's My Domain URL; `login.salesforce.com` fails client-credentials for Developer Edition |
| `SF_CLIENT_ID` / `SF_CLIENT_SECRET` | no | — | External Client App key/secret | Read-only Admin/Billing project import; keep server-side only and never expose to the browser |
| `SF_API_VERSION` | no | `68.0` | `68.0` | Must be supported by the org; too-old versions return `NOT_FOUND` for `Project__c` |
| `SF_PROJECT_OBJECT` | no | `Project__c` | `Project__c` | Salesforce object the connector reads; must be an API-name-safe identifier |
| `SF_PUSH_SECRET` | no | — | 64-char hex (32 random bytes) | HMAC-SHA256 secret for inbound `POST /api/integrations/salesforce/push`. Must be 32+ chars or the endpoint answers `503 NOT_CONFIGURED`. Same value goes in Salesforce and in the Postman `pushSecret` variable. Restart the api container after changing it |
| `ME_CONFIG_BASICAUTH_USERNAME` / `_PASSWORD` | yes | — | FD-only creds | mongo-express login screen; only reachable on host loopback via the `dbadmin` profile |

## Notes

- `MONGO_URI` is **not** set in `.env` — compose assembles it from
  `MONGO_ROOT_*` (`...?authSource=admin`), so credentials exist in one place.
- `UPLOAD_DIR=/data/uploads` is fixed in `api/Dockerfile` (container path);
  the host side is `HOST_UPLOADS_DIR`. Do not set `UPLOAD_DIR` in `.env`.
- Generate secrets with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
- Public certificate: with `PUBLIC_DOMAIN` set (this site), Let's Encrypt
  issues for the domain via DNS-01. Certbot prints the TXT record to add and
  writes it to `certs/letsencrypt/dns-challenge/PENDING.txt`, on first issue
  and on every renewal (about every 60 days). Without `PUBLIC_DOMAIN` it falls
  back to a short-lived public-IP certificate over HTTP-01 on WAN:80.
- Public HTTPS arrives on host `HTTPS_ALT_PORT` (4443) via the router's
  WAN:4443 forward. Host 4433 and 4443 reach the same gateway listener.
- Let's Encrypt cannot issue certificates for private IPs. LAN
  `https://192.168.1.50` is served on host 443 by the internal bootstrap
  certificate; run `rollout\install-designtree-ca.bat` on each LAN PC to
  trust it (or use `http://192.168.1.50`).
- The old `HTTPS_PUBLIC_PORT_2` variable is unused. Remove it from `.env`
  if present. `HTTPS_PUBLIC_PORT` is used and defaults to `4433`.
- Local development keeps using `api/.env` (localhost Mongo, dev origin) —
  the root `.env` is production-only and must never be copied back into `api/`.
- E2E uses `e2e/.env` (`E2E_BASE_URL` / `E2E_API_URL` / `E2E_MONGO_URI` /
  `E2E_SU_EMAIL` / `E2E_SU_PASSWORD` = api `SEED_PASSWORD` /
  `E2E_TEST_PASSWORD`) against an isolated `designtree-e2e` DB — see
  `e2e/README.md`. Never point it at production.
- Upload caps: API enforces 10 MB per file (`api/src/utils/storage.js`);
  nginx allows 20 MB (`client_max_body_size` in `gateway/nginx.conf`).
  Raise both together or uploads fail at whichever is smaller.
