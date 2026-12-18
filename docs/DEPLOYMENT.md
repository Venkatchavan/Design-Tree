# Deployment run sheet — in-house Windows server via UltraViewer

Target: single Windows 10/11 host, Docker Desktop. No Cloudflare tunnel.

- Public IP: `103.169.236.122`
- Public domain: `mis.designtreeconsultants.com` (DNS A record → public IP)
- LAN IP: `192.168.1.50`

## Entry points

The public IP's WAN ports **80 and 443 belong to the mail service**, so
DesignTree is published on **WAN 4443** with a domain certificate.

| Host port | Gateway listener | Certificate | Used by |
|---|---|---|---|
| `80` | 80 (HTTP) | — | LAN `http://192.168.1.50` |
| `443` | 443 | internal DesignTree CA (SANs: LAN IP + public IP) | LAN `https://192.168.1.50` |
| `4443` (`HTTPS_ALT_PORT`) | 4433 | Let's Encrypt for `PUBLIC_DOMAIN` (DNS-01) | public `https://mis.designtreeconsultants.com:4443` |
| `4433` (`HTTPS_PUBLIC_PORT`) | 4433 | same as above | only if a router forward WAN:443 → 4433 is ever added (not today) |

The `certbot` sidecar requests the domain certificate with a **DNS TXT
record** (DNS-01), so it needs neither port 80 nor 443. The gateway starts
4433 on the bootstrap certificate and swaps to Let's Encrypt automatically
once it is issued.

> **Fallback (no domain):** with `PUBLIC_DOMAIN` unset, certbot instead asks
> for a short-lived certificate for the public IP over HTTP-01. That needs
> WAN:80 → host 80 and WAN:443 → host 4433, which the mail service holds, so
> it is not usable on this site.

> `docs/WAN_ACCESS_PORT_8443_IT_GUIDE.md` (5 Nov) proposed TCP 8443. It was
> superseded by 4443 + domain (13 and 24 Nov); keep it for history only.

Read `ENVIRONMENT.md` first; every `EDIT-ME` below is marked in its file.

## Phase 0 — network prerequisites (critical)

| What | Value | Owner |
|---|---|---|
| DNS A record | `mis.designtreeconsultants.com` → `103.169.236.122` | client IT / DNS provider |
| Router forward | WAN TCP **4443** → `192.168.1.50:4443` | client IT |
| Perimeter firewall | allow WAN → `192.168.1.50` TCP 4443 | client IT |
| DNS TXT record (on each issue/renewal) | `_acme-challenge.mis.designtreeconsultants.com` | client IT / DNS provider, value from certbot (Phase 3) |

Do **not** forward 80/443 to this server; they stay with the mail service.
Office PCs keep using the LAN address. If someone inside the office opens the
public URL, the router needs NAT loopback (hairpin), otherwise it times out.

- [ ] Admin Windows account + password at hand (installs, firewall, reboot).
- [ ] Repo checked out on the server (e.g. `C:\DesignTree`), on the agreed
      release branch with a clean working tree.
- [ ] Confirm the public IP (`103.169.236.122`) has not changed and the A
      record still points at it.

## Phase 1 — host prep (admin, pre-reboot)

1. Install **Docker Desktop** (WSL2 backend), enable virtualization if prompted.
2. Docker Settings → Resources → File sharing: add `E:\` (uploads + backups
   bind in the current `.env`).
3. Windows Firewall: allow inbound TCP **80** and **443** (LAN) and **4443**
   (public). Add **4433** only if a WAN:443 → 4433 forward is ever created.
4. Create host folders: `E:\DesignTree\uploads`, `E:\DesignTree\backups`.
   (The database lives in the Docker named volume `designtree_mongo-data`,
   not a host folder — no folder needed for it.)
5. Copy `.env.example` → `.env`, fill every `REPLACE_WITH_…` value. Set:
   - `CLIENT_ORIGIN=https://mis.designtreeconsultants.com:4443,https://103.169.236.122:4443,https://192.168.1.50,http://192.168.1.50`
     (every URL users type, with its port)
   - `PUBLIC_IP=103.169.236.122`
   - `PUBLIC_DOMAIN=mis.designtreeconsultants.com`
   - `CERTBOT_EMAIL=<admin email>`
   - `HTTP_PORT=80`, `HTTPS_PORT=443`, `HTTPS_PUBLIC_PORT=4433`,
     `HTTPS_ALT_PORT=4443` (default), `COOKIE_SECURE=false`
6. Make sure these host folders exist (certbot writes into them):
   `certs/letsencrypt`, `certs/acme-webroot`.
7. Database admin is disabled by default. No gateway password file is required.
   Temporary loopback-only access uses the explicit `dbadmin` profile; see
   `CONTAINER_SECURITY_UPDATE.md` before enabling the legacy image.
8. Remove any old Cloudflare tunnel container/service — not used.

## Phase 2 — reboot and reconnect

Docker/WSL2 setup forces a reboot, which drops the UltraViewer session.
Reboot, then reconnect with a fresh UltraViewer session (keep ID/password handy).

## Phase 3 — deploy

```powershell
cd C:\DesignTree
docker compose up -d --build --remove-orphans
docker compose ps                       # mongo + api: healthy; gateway/certbot: running; dbadmin disabled
docker compose run --rm api npm run seed  # one-shot superuser login (upsert, safe to re-run)
docker compose logs -f certbot          # watch the domain certificate request
```

**DNS TXT step.** On the first request (and on each renewal, about 30 days
before expiry) certbot prints `==== ACTION NEEDED: add DNS TXT record ====`
with the name and value, and writes the same text to
`certs\letsencrypt\dns-challenge\PENDING.txt`. Send it to whoever manages the
DNS. The hook checks public DNS every minute for up to 72 hours
(`DNS_WAIT_HOURS`); once the record is visible the certificate is issued and
the gateway reloads nginx within 60 seconds. If the wait runs out, certbot
retries hourly with a **new** value.

Until then, public `4443` serves the bootstrap certificate (browser warning).
LAN `443` always uses the internal bootstrap certificate.

## Phase 4 — verification checklist (do not skip)

- [ ] LAN HTTP: `http://192.168.1.50/api/health` → `{"ok":true}`.
- [ ] LAN HTTPS: `https://192.168.1.50/api/health` → `{"ok":true}` with the
      internal CA certificate. On each LAN PC, run
      `rollout\install-designtree-ca.bat` once (UAC prompt), then restart the
      browser. Private IPs cannot get public certificates; this CA is for
      LAN PCs only.
- [ ] Public HTTPS, tested from **outside** the office (phone on mobile data):
      `https://mis.designtreeconsultants.com:4443/api/health` → `{"ok":true}`
      with a valid padlock. `docker compose logs certbot` shows
      "Successfully received certificate".
- [ ] Sign in from outside → no CORS error (`CLIENT_ORIGIN` has the `:4443`
      origin).
- [ ] Sign in as superuser → change the seed password immediately.
- [ ] Bell pushes live (socket.io via `/socket.io/`); if blocked by VPN/ad-blocker
      the bell still refreshes every 60 s via REST — no data loss.
- [ ] Upload a file (e.g. meeting reference doc), then
      `docker compose down` → `docker compose up -d` → file still downloadable
      (proves the HDD bind mount works).
- [ ] `https://<server>/dbadmin` and `/dbadmin/` return 403 for every client.
      The optional admin profile is off after the maintenance session.
- [ ] `.\scripts\backup.ps1` runs clean; both artifacts listed with sizes.
- [ ] `docker compose logs --tail=50 api gateway certbot` shows no errors.

## Public URL access

With `RESTRICT_PUBLIC_ENTRY=true`, the public URL (`https://mis.designtreeconsultants.com:4443`,
gateway port 4433) is limited to:

- superuser, client and architect logins (always allowed);
- logins flagged `publicAccess` (the 152 people in `docs/imports/public-access-20261218.json`).

Everyone else gets "office network only" and must use the LAN URL (host ports 80 / 443).
The gateway tells the api which door a request used (`X-DT-Entry`); any port other
than 80 / 443 counts as public. Without the rebuilt gateway (no header) every request counts
as public, so never turn the flag on before the gateway image is rebuilt.

1. Build the new images first (the script ships in the api image; the nginx config is baked
   into the gateway image): `docker compose build api gateway`.
2. Grant access. Dry-run first, read the report (shared emails, unmatched rows, conflicts), then add `--apply`:
   `docker compose cp docs/imports/public-access-20261218.json api:/tmp/pa.json`, then
   `docker compose exec -T api node src/scripts/set-public-access.js --file /tmp/pa.json`
   (the compose `MONGO_URI` is used; `/data` is already the uploads mount, so don't mount the file there). `--revoke-missing` also removes access from logins not in the file.
   One person: `--email <address> [--revoke] [--apply]`.
3. Set `RESTRICT_PUBLIC_ENTRY=true` in `.env`, then `docker compose up -d api gateway`.
4. Check from outside the office: an allowed login signs in; a non-allowed one is refused with the office-network message.

Never forward WAN to host 80 / 443: those are the private door, and the api would treat
that traffic as office traffic.

Rollback: set `RESTRICT_PUBLIC_ENTRY=false` and `docker compose up -d api`.

## Phase 5 — handover

- Record (outside the repo): FD app password, dbadmin passwords,
  `JWT_SECRET` custodian, backup location + cadence owner, and who adds the
  DNS TXT record at renewal time.
- State the runbook rule to the operator: uploads live on host binds
  (survive everything), but the database is a Docker NAMED VOLUME
  (`designtree_mongo-data`) — `down -v` / `volume prune` would delete it,
  so backups first before upgrades, always.
- Certificates: the domain certificate lasts 90 days. The `certbot` container
  checks every 6 hours and renews ~30 days before expiry; each renewal needs a
  new DNS TXT value (Phase 3), so watch `PENDING.txt`. Do not stop the
  container. The LAN CA certificate on 443 is valid until January 2029.
- Leave this repo on the release branch, working tree clean.
