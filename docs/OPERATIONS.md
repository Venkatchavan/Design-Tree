# Operations manual — day-to-day running (production server)

All commands run in PowerShell from the repo root (`C:\DesignTree`).

## Routine commands

| Task | Command |
|---|---|
| Start / stop | `docker compose up -d` / `docker compose down` (keeps all data) |
| Status | `docker compose ps` (want: `mongo` + `api` healthy, `gateway` + `certbot` running; `dbadmin` disabled unless the profile is active) |
| Logs | `docker compose logs -f api`, `docker compose logs --tail=100 gateway`, `docker compose logs -f certbot` |
| Update to a new build | backup first → `git pull` → `docker compose up -d --build` → smoke-test |
| Re-seed superuser login | `docker compose run --rm api npm run seed` (upsert — safe to re-run) |
| Rotate app secret | set new `JWT_SECRET` in `.env` → `up -d` (logs everyone out, by design) |
| Change dbadmin password | set new `ME_CONFIG_BASICAUTH_PASSWORD` in `.env` → `docker compose --profile dbadmin up -d --no-deps mongo-express` (only dbadmin restarts, no app downtime) |

## Access map

- App, outside the office: `https://mis.designtreeconsultants.com:4443`
  (Let's Encrypt domain certificate via DNS-01; router WAN:4443 → host 4443
  → gateway 4433). The public IP's ports 80/443 belong to the mail service.
- App, office LAN: `http://192.168.1.50` / `https://192.168.1.50` (internal
  bootstrap cert; use HTTP on LAN or run `rollout\install-designtree-ca.bat`
  once per PC). Office PCs should not use the public URL unless the router
  supports NAT loopback.
  All roles, normal sign-in; nav is per-role from
  `GET /api/meta/bootstrap` — `superuser` sees HR only, `client`/`architect`
  see the project portal only.
- Topbar project search appears for roles with dashboard access (≥2 chars,
  top 8 hits).
- Health: `<scheme>://<server>/api/health` → `{"ok":true}` (first check when
  anything looks wrong).
- DB admin: disabled by default. For temporary access, start it explicitly with
  `docker compose --profile dbadmin up -d mongo-express`, then open
  `http://127.0.0.1:18081/dbadmin/` on the server itself (express login
  with `ME_CONFIG_BASICAUTH_*` from root `.env`). Loopback-bound only — LAN/WAN
  cannot reach it. FD remote: `ssh -N -L 18081:127.0.0.1:18081 <user>@192.168.1.50`
  then open the same URL locally. `<scheme>://<server>/dbadmin` via gateway stays
  `403` (explicit policy for every client). Stop it after use with
  `docker compose stop mongo-express`.
- MongoDB port is **not published** — there is no direct DB access from the LAN.
- Client IPs: Docker Desktop's NAT makes every visitor reach the gateway as
  the Docker gateway address (`172.18.0.1`), so nginx and the api cannot see
  real client IPs. IP-based rules (nginx `allow`/`deny`, the per-IP login rate
  limit) therefore act on all users together. Tell LAN and public traffic
  apart by the host port they arrive on, not by IP.

## Troubleshooting

| Symptom | Likely cause → fix |
|---|---|
| Signed in, then immediately logged out / API 401 | `COOKIE_SECURE=true` while browsing over HTTP → set `COOKIE_SECURE=false` in `.env` and `docker compose up -d --no-deps api` |
| Public URL unreachable, LAN works | Router forward WAN:4443 → `192.168.1.50:4443` missing, perimeter firewall policy missing, or Windows Firewall lacks TCP 4443. Test from a phone on mobile data, not office Wi-Fi |
| Public URL times out from inside the office only | Router has no NAT loopback (hairpin) → office PCs use `http(s)://192.168.1.50` |
| `https://103.169.236.122` (no port) shows the mail webmail | Expected: WAN 80/443 belong to the mail service. DesignTree is on `:4443` |
| HTTPS warning on the public URL | Domain certificate not issued yet → `docker compose logs certbot`; if it shows `ACTION NEEDED: add DNS TXT record`, send `certs\letsencrypt\dns-challenge\PENDING.txt` to the DNS owner. Also check `PUBLIC_DOMAIN` and that users open the domain, not the bare IP (the certificate names the domain) |
| Certbot logs `TXT record ... did not appear in time` | The DNS record was not added within `DNS_WAIT_HOURS` (72 h). Certbot retries hourly with a **new** value, so use the latest `PENDING.txt` |
| HTTPS warning on LAN (`192.168.1.50`) | Expected: public CAs cannot certify private IPs → use `http://192.168.1.50`, or run `rollout\install-designtree-ca.bat` as admin and restart the browser |
| API calls fail / CORS errors | `CLIENT_ORIGIN` allowlist doesn't include the URL in the address bar (each entry needs scheme+host, plus `:4443` for the public URL; comma-separated) |
| File upload fails | `client_max_body_size` (nginx, 20m) or API 10 MB cap; check `docker compose logs api` |
| Bell badge doesn't update live | Socket push down — check `wss`/`/socket.io/` reaches api (nginx `Upgrade` headers; ad-blockers/VPNs sometimes block WS). Bell still refreshes every 60s via REST fallback, so nothing is lost |
| Late sign-in modal (`You signed in after 9:45`) | Working-day login after 09:45 IST requires a late reason (`PATCH /api/attendance/reason`); Sundays/holidays exempt — fill the reason and continue |
| Sign-out blocked (man-hour / attendance reason) | Engineer/Drafter + Coordinator need today's hours (`My work` / `My coordination`); late (>09:45) or short (<8h) days need a reason on the sign-out modal — not an error |
| Uploaded file 404 after redeploy | Uploads bind broken (`HOST_UPLOADS_DIR` wrong / `D:\` unshared) — files went to the container layer; fix mount, restore from backup |
| `mongo` unhealthy | Wrong `MONGO_ROOT_*` (special chars must be URL-encoded); check `docker compose logs mongo` |
| `/dbadmin` 403 via gateway | Expected: gateway explicitly blocks DB admin for every client → use the temporary profile and loopback `http://127.0.0.1:18081/dbadmin/` on the server or SSH tunnel |
| `/dbadmin` on gateway | Always blocked; temporary maintenance uses loopback and mongo-express basic authentication |
| `down -v` was run | Database volume DELETED (named volume, not a bind) — restore from the newest backup pair per `BACKUP_RESTORE.md`. Uploads (host bind) survive; the DB does not. Never run `down -v` / `volume prune` again without a verified backup |
| Backup/restore aborts on `CLIENT_ORIGIN` | Root `.env` holds development (`localhost`) values — likely copied from `api/.env`; refill it from `.env.example` with production values |

## What NOT to do

- Never commit `.env` or certificate material.
- Do not edit `certs/letsencrypt/` by hand — the `certbot` container owns it.
  Keep `certs/server.crt` + `server.key` as the bootstrap pair.
- Never store files in `api/uploads/` on the server — that path is the dev
  default; production writes to the mounted `/data/uploads` (host `D:\`).
