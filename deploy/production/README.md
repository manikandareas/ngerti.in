# Ngertiin Single-Host Production Profile

This directory defines the supported single-host Docker Compose production profile for Ngertiin limited beta (`P1.01`, `P1.04`, `P1.06`–`P1.08`). Keep `deploy/compose/` for local development only.

## Minimum host requirements

- Linux `x86_64` with Docker Engine 24+ and Docker Compose v2+
- Minimum 4 vCPU, 8 GiB RAM, 40 GiB SSD free space (for 5–10 invited beta users, MongoDB replica set, Redis, RustFS object storage, and backups)
- Public DNS A records for two distinct hostnames (`NGERTIIN_APP_HOST` and `NGERTIIN_FILES_HOST`), DNS-only (no orange-cloud TLS proxy when using Caddy/Traefik ACME)
- Outbound HTTPS to Resend (`api.resend.com`), GHCR (`ghcr.io`), and optional Composio endpoints

## Environment ownership

- **Generated once by `./init-env.sh` (keep stable, back up in an encrypted operator vault):**
  - `MONGO_PASSWORD`, `REDIS_PASSWORD`, `S3_SECRET_KEY`
  - `NGERTIIN_JWT_SECRET` (signs run/MCP tokens & OTP hashes)
  - `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY` (32-byte key sealing runtime credentials at rest; required in `NODE_ENV=production`)
  - `DATABASE_CREDENTIAL_ENCRYPTION_KEY` (32-byte key sealing stored database credentials)
  - `NGERTIIN_INTERNAL_TOKEN_PRIVATE_KEY_BASE64` (PKCS#8 EC P-256 private key for ES256 conversation tokens)
  - `JOURNAL_HMAC_KEY` (HMAC fingerprint key for audit journal redaction)
- **Operator-supplied:**
  - `NGERTIIN_APP_HOST`, `NGERTIIN_FILES_HOST`, `ACME_EMAIL`
  - `RESEND_API_KEY`, `NGERTIIN_EMAIL_FROM` (both required for Email OTP sign-in)
  - `NGERTIIN_COMPOSIO_API_KEY` (optional; enables Composio app connectors)
  - `ATLAS_ADMIN_TEAM_ID` (optional; printed by `ngertiin-admin bootstrap`)
  - `NGERTIIN_BACKEND_IMAGE`, `NGERTIIN_WEB_IMAGE` (pinned `@sha256:` release digests)

## Bootstrap and deploy

### Standalone host (Caddy owns ports 80/443)

```bash
cd deploy/production
./init-env.sh
# Edit .env with hostnames, ACME_EMAIL, RESEND_API_KEY, NGERTIIN_EMAIL_FROM, and optional keys.
./preflight.sh
docker compose up -d
```

### Host with existing Traefik reverse proxy (ports 80/443 owned by Traefik)

```bash
cd deploy/production
./init-env.sh
# Edit .env (set TRAEFIK_DOCKER_NETWORK and TRAEFIK_CERT_RESOLVER if different).
USE_TRAEFIK_OVERLAY=1 ./preflight.sh
docker compose -f docker-compose.yml -f docker-compose.traefik.yml up -d
```

### Optional single-owner remote runtime

Multi-user beta accounts must connect their own authorized Computers (for example, user-owned Macs). Do not enable the remote `runtime` container as a shared execution environment across unrelated users or organizations. For explicit single-owner testing only:

```bash
docker compose --profile single-owner-runtime up -d
```

## Operations

- **Health check (`P1.08`):** `./healthcheck.sh` (add `--require-backup` once backup cron is enabled; set `ALERT_WEBHOOK_URL` for alerts).
- **Backup (`P1.06`):** `./backup.sh` (writes MongoDB application database archive + RustFS data snapshot + SHA-256 checksums to `BACKUP_DIR`; store `.env` separately in an encrypted operator vault).
- **Isolated restore drill (`P1.06`):** `./restore-verify.sh` (restores into a separate Compose project `ngertiin-restore-verify` on loopback without touching live data).
- **Upgrade (`P1.07`):** take a fresh `./backup.sh`, update the pinned `@sha256:` digests in `.env`, run `./preflight.sh`, then `docker compose pull && docker compose up -d`. Confirm `/health/ready` and `/health/redis` return `ok`.
- **Rollback (`P1.07`):** if no irreversible schema/data migration ran, restore the previous `@sha256:` digests in `.env` and run `docker compose up -d`. If data changed incompatibly, prefer forward-recovery or restore from the pre-upgrade backup snapshot.

## Minimal Incident Runbook (`P1.08`)

All diagnostics below inspect service health and structured event metadata only — never inspect private conversation content.

1. **Triage:** run `USE_TRAEFIK_OVERLAY=1 ./healthcheck.sh --require-backup` and `docker compose ps`.
2. **Backend not ready (`/health/ready` 503):** check MongoDB primary status (`docker compose logs --tail=50 mongo`) and backend startup errors (`docker compose logs --tail=80 backend`). Restart only after MongoDB reports `healthy`.
3. **Redis degraded (`/health/redis` 503):** check `docker compose logs --tail=50 redis` and disk space (`df -h /`). Restart with `docker compose restart redis`; wait for `healthy`.
4. **File transfer failures (`https://$NGERTIIN_FILES_HOST/health`):** check `docker compose logs --tail=50 rustfs`, confirm bucket readiness (`/tmp/buckets-ready`), and verify proxy `passHostHeader` / `Host` forwarding.
5. **Stuck runs / unhandled rejections:** check event counts in structured backend logs (`agent.stuck_turn.detected`, `backend.unhandled_rejection`); verify user Computers are online rather than restarting MongoDB blindly.
6. **Stale backup alert:** check `BACKUP_DIR/cron.log`, disk capacity, and run `./backup.sh` manually followed by `./restore-verify.sh`.

- **Feedback / support channel:** https://github.com/manikandareas/ngerti.in/issues (best-effort limited beta; dedicated incident owner explicitly omitted for solo-operated beta).
