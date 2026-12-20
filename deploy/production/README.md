# Ngertiin Single-Host Production Profile

This directory defines the supported single-host Docker Compose production profile for Ngertiin (`P1.01`, `P1.04`, `P1.06`–`P1.08`). Keep `deploy/compose/` for local development only. The user-facing guide is `apps/docs/self-hosting/install.mdx`.

## Minimum host requirements

- Linux `x86_64` with Docker Engine 24+ and Docker Compose v2+
- Minimum 4 vCPU, 8 GiB RAM, 40 GiB SSD free space (about 10 members, the org runtime, cloud computers, and backups)
- Public DNS A records for two distinct hostnames (`NGERTIIN_APP_HOST` and `NGERTIIN_FILES_HOST`), DNS-only (no orange-cloud TLS proxy when using Caddy/Traefik ACME)
- Outbound HTTPS to Resend (`api.resend.com`), GHCR (`ghcr.io`), and optional Composio endpoints

## Guided installation

For a fresh standalone host, install Python 3.9+, curl, OpenSSL and Docker with Compose. Run as a Linux user who can access Docker. Point both DNS names at the host and free ports 80 and 443 first. Use the command in the selected GitHub release notes for a published bundle, or run this from the repository root or extracted bundle:

```bash
./deploy/production/ngertiin-server install --local
```

Add `--personal` on a fresh install to keep member computers available without starting the shared Pi service. The default includes both. This choice does not change who can join the workspace or grant access to any account. Updates and rollback preserve the installed profiles. For manual setup use `NGERTIIN_PERSONAL_ONLY=1 ./init-env.sh`.

The installer asks for both domains, certificate contact email, verified sender email (address only), and a hidden Resend API key. For automation, add `--settings /path/to/private-file`. Use a mode-600 file containing only `NGERTIIN_APP_HOST`, `NGERTIIN_FILES_HOST`, `ACME_EMAIL`, `NGERTIIN_EMAIL_FROM` and `RESEND_API_KEY` as unquoted `KEY=value` lines. The managed profile uses Caddy and `single_org`. On Dokploy with the existing dokploy-network and letsencrypt resolver, add `--traefik`. To keep old volumes separate after stopping an older deployment, choose a new project name with `--project ngertiin-demo`. Existing projects and custom runtimes use the manual flow below.

Keep using the same Linux account. Save `~/.local/share/ngertiin-server/current/.env` separately in an encrypted vault. Backups in `~/.local/share/ngertiin-server/backups` contain the application database and RustFS objects. They exclude credentials in the environment file and individual computers. Copy backups off the host.

```bash
server="$HOME/.local/share/ngertiin-server/ngertiin-server"
"$server" status
"$server" doctor
"$server" logs
"$server" backup
```

To update, set `VERSION` to a published tag with the Compose archive and checksum, then run `"$server" update --version "$VERSION"`. A downloaded release is checked against its SHA-256 checksum. The installer runs preflight, pulls images and takes a backup before switching. The current configuration and named volumes stay in use. A failed preflight, pull or backup leaves the selected version unchanged.

If startup fails after switching, inspect `"$server" logs`, fix the cause and run `"$server" start`. For a compatible data schema, `"$server" rollback` selects the previous application bundle after another backup. Rollback requires functioning data services and registry access. It does not undo database migrations or restore data. For an incompatible migration, follow the recovery procedure below.

## Environment ownership

- **Generated once by `./init-env.sh` (keep stable, back up in an encrypted operator vault):**
  - `MONGO_PASSWORD`, `REDIS_PASSWORD`, `S3_SECRET_KEY`
  - `NGERTIIN_JWT_SECRET` (signs run/MCP tokens & OTP hashes)
  - `NGERTIIN_ORG_RUNTIME_AUTH_KEY` (ACP transport key of `org-runtime`)
  - `NGERTIIN_INSTANCE_MODE` and, for `single_org`, `COMPOSE_PROFILES=org-runtime,cloud-computers` plus the org runtime and Docker proxy URLs
  - `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY` (32-byte key sealing runtime credentials at rest; required in `NODE_ENV=production`)
  - `DATABASE_CREDENTIAL_ENCRYPTION_KEY` (32-byte key sealing stored database credentials)
  - `NGERTIIN_INTERNAL_TOKEN_PRIVATE_KEY_BASE64` (PKCS#8 EC P-256 private key for ES256 conversation tokens)
  - `JOURNAL_HMAC_KEY` (HMAC fingerprint key for audit journal redaction)
- **Operator-supplied:**
  - `NGERTIIN_APP_HOST`, `NGERTIIN_FILES_HOST`, `ACME_EMAIL`
  - `RESEND_API_KEY`, `NGERTIIN_EMAIL_FROM` (both required for Email OTP sign-in)
  - `NGERTIIN_COMPOSIO_API_KEY` (optional; enables Composio app connectors)
  - `ATLAS_ADMIN_TEAM_ID` (optional; printed by `ngertiin-admin bootstrap`)
- **Release defaults** (keep all four digests together)
  - `NGERTIIN_CLOUD_COMPUTER_IMAGE`, `NGERTIIN_BACKEND_IMAGE`, `NGERTIIN_WEB_IMAGE`, `NGERTIIN_RUNTIME_IMAGE` (pinned `@sha256:` release digests)
- **Existing installations**
  - `NGERTIIN_PRIMARY_TEAM_ID` (only when switching a database with several orgs to `single_org`)

## Bootstrap and deploy

### Standalone host (Caddy owns ports 80/443)

```bash
cd deploy/production
./init-env.sh
# Edit .env with hostnames, ACME_EMAIL, RESEND_API_KEY, NGERTIIN_EMAIL_FROM, and optional keys.
./preflight.sh
docker compose pull
docker compose up -d --wait --wait-timeout 300
./healthcheck.sh
```

### Host with existing Traefik reverse proxy (ports 80/443 owned by Traefik)

```bash
cd deploy/production
./init-env.sh
# Edit .env (set TRAEFIK_DOCKER_NETWORK and TRAEFIK_CERT_RESOLVER if different).
USE_TRAEFIK_OVERLAY=1 ./preflight.sh
docker compose -f docker-compose.yml -f docker-compose.traefik.yml up -d
```

### Runtimes

`init-env.sh` in `single_org` writes `COMPOSE_PROFILES=org-runtime,cloud-computers`, so a plain `docker compose up -d` starts the shared Org VPS Runtime and the Docker socket proxy for cloud computers. The backend binds `org-runtime` to the org on start. In `multi_tenant`, leave `COMPOSE_PROFILES` empty and let each user connect their own Computer. The `cloud-computers` profile was called `user-sandboxes` before; both names select it, so an existing `.env` keeps working until you rename it.

`org-runtime` is shared execution for the org, never private multi-user isolation; a member's own sign-ins and private files live on their own computer (a Mac or a cloud computer). Per-user sandboxes from earlier releases are removed on backend start; their volumes follow after `NGERTIIN_USER_SANDBOX_OFFBOARD_RETENTION_DAYS`. The former `single-owner-runtime` profile is retired: on an existing host, drop `--profile single-owner-runtime`, enable `org-runtime`, then remove the stale container with `docker compose up -d --remove-orphans` (its `runtime-home` / `runtime-workspace` volumes stay until you delete them).

### Split topology (org runtime on its own host)

`docker-compose.runtime-host.yml` + `Caddyfile.runtime-host` run `org-runtime` behind TLS on a second host (`RUNTIME_HOST_ONLY=1 ./preflight.sh`, then `docker compose -f docker-compose.runtime-host.yml up -d`). On the control-plane host, drop `org-runtime` from `COMPOSE_PROFILES`, set `NGERTIIN_ORG_RUNTIME_ENABLED=0` and `NGERTIIN_ORG_RUNTIME_URL=https://$NGERTIIN_RUNTIME_HOST`. Per-user sandboxes stay with the backend. Steps: `apps/docs/self-hosting/topologies.mdx`.

## Operations

- **Health check (`P1.08`):** `./healthcheck.sh` (add `--require-backup` once backup cron is enabled; set `ALERT_WEBHOOK_URL` for alerts).
- **Backup (`P1.06`):** `./backup.sh` (writes MongoDB application database archive + RustFS data snapshot + SHA-256 checksums to `BACKUP_DIR`; store `.env` separately in an encrypted operator vault).
- **Isolated restore drill (`P1.06`):** `./restore-verify.sh` (restores into a separate Compose project `ngertiin-restore-*` on loopback without touching live data).
- **Upgrade (`P1.07`):** take a fresh `./backup.sh`, update the pinned `@sha256:` digests, `NGERTIIN_IMAGE_VERSION` and `NGERTIIN_IMAGE_REVISION` together from the new bundle in `.env`, run `./preflight.sh`, then `docker compose pull && docker compose up -d`. Confirm `/health/ready` and `/health/redis` return `ok`.
- **Rollback (`P1.07`):** if no irreversible schema/data migration ran, restore the previous image digests, version and revision in `.env` and run `docker compose up -d`. If data changed incompatibly, prefer forward-recovery or restore from the pre-upgrade backup snapshot.

## Minimal Incident Runbook (`P1.08`)

All diagnostics below inspect service health and structured event metadata only — never inspect private conversation content.

1. **Triage:** run `USE_TRAEFIK_OVERLAY=1 ./healthcheck.sh --require-backup` and `docker compose ps`.
2. **Backend not ready (`/health/ready` 503):** check MongoDB primary status (`docker compose logs --tail=50 mongo`) and backend startup errors (`docker compose logs --tail=80 backend`). Restart only after MongoDB reports `healthy`.
3. **Redis degraded (`/health/redis` 503):** check `docker compose logs --tail=50 redis` and disk space (`df -h /`). Restart with `docker compose restart redis`; wait for `healthy`.
4. **File transfer failures (`https://$NGERTIIN_FILES_HOST/health`):** check `docker compose logs --tail=50 rustfs`, confirm bucket readiness (`/tmp/buckets-ready`), and verify proxy `passHostHeader` / `Host` forwarding.
5. **Stuck runs / unhandled rejections:** check event counts in structured backend logs (`agent.stuck_turn.detected`, `backend.unhandled_rejection`); verify user Computers are online rather than restarting MongoDB blindly.
6. **Stale backup alert:** check `BACKUP_DIR/cron.log`, disk capacity, and run `./backup.sh` manually followed by `./restore-verify.sh`.

- **Feedback / support channel:** https://github.com/manikandareas/ngerti.in/issues (best-effort limited beta; dedicated incident owner explicitly omitted for solo-operated beta).
