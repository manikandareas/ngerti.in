# Service and Data Responsibilities (`P1.09`)

This document describes where data is stored in the Ngertiin single-host production deployment (`deploy/production/`) and how users and operators disconnect, revoke, or remove their data.

## Where data is stored

| Data category | Storage location | Protected by | User/operator control |
| --- | --- | --- | --- |
| Accounts, teams, invitations, memberships | Control-plane MongoDB (`ngertiin` database) | Authenticated replica set on internal-only Docker network (`data`) | Account deletion request (`POST /auth/account-deletion`), team member removal (`DELETE /teams/:teamId/members/:memberId`) |
| Sign-in sessions | Control-plane MongoDB (`user_sessions`) + HttpOnly cookie / client keychain | Revocable session tokens (`nus_...`) | Sign out current device (`DELETE /auth/sessions/current`), sign out other devices (`DELETE /auth/sessions`) |
| Conversation history, Goals, Routine, triggers | Control-plane MongoDB (`agent_conversations`, `agent_messages`, `agent_workspace_goals`, `agent_triggers`) | Team & owner scope checks on every request | Archive/delete conversations, stop/delete routines & triggers |
| Stored runtime & connector credentials | Control-plane MongoDB (`claude_code_runtimes`, `database_connections`, connector stores) | AES-256-GCM at rest (`OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY`, `DATABASE_CREDENTIAL_ENCRYPTION_KEY`) | Remove runtime/connector binding immediately revokes access |
| File transfers & attachments | Control-plane RustFS S3 (`ngertiin-file-transfers`, 24h TTL) | Short-lived SigV4 presigned URLs (15m) over HTTPS (`NGERTIIN_FILES_HOST`) | Automatic expiry + object deletion; never exposed without team/scope check |
| Audit journal & skill overlays | Control-plane RustFS (`ngertiin-journal`, `ngertiin-skills`) + MongoDB | HMAC redaction fingerprints (`JOURNAL_HMAC_KEY`), internal S3 network | Operator retention (`JOURNAL_RETENTION_DAYS`, default 400 days) |
| User Computer files, local repos, provider auth (Codex/Claude/etc.) | User-owned Mac (local filesystem & OS keychain/CLI login) | Local macOS user account & OS permissions; never centrally backed up | User stops/uninstalls Ngertiin or removes Computer (`DELETE /agent/devices/:deviceId`); revoking provider sign-in stays local |
| Operational container logs | Host Docker `json-file` logs (bounded 20 MiB × 5 per container) | Server-side secret redaction (`observability-sanitize.ts`); no OTP codes or private chat bodies logged | Operator log rotation; inspected for health/errors only |
| Opt-in health telemetry | Disabled by default (`NGERTIIN_TELEMETRY_URL` / `NGERTIIN_TELEMETRY_KEY` unset) | Sends nothing unless explicitly configured by the operator | Unset or revoke key to disable immediately |

## Backup, retention, and recovery boundaries

- **Included in scheduled daily backups (`03:00 UTC` via `./backup.sh`, 14-day retention):** MongoDB `ngertiin` application database archive (excluding `admin.system.users` hashes) and RustFS `/data` buckets with SHA-256 checksums.
- **Stored separately by the operator:** `.env` cryptographic keys (`NGERTIIN_JWT_SECRET`, `OPENAB_RUNTIME_TOKEN_ENCRYPTION_KEY`, `DATABASE_CREDENTIAL_ENCRYPTION_KEY`, `NGERTIIN_INTERNAL_TOKEN_PRIVATE_KEY_BASE64`, `JOURNAL_HMAC_KEY`, datastore passwords). Without these keys, encrypted credentials cannot be decrypted after restore.
- **Not backed up centrally:** Files, Git repositories, worktrees, and local AI provider credentials residing on user-owned Mac Computers.
- **Off-host replication & archive encryption:** Optional operator configuration (`BACKUP_PASSPHRASE_FILE` and off-host sync target) recommended before expanding beyond limited beta.

## Service scope, limitations, and support

- **Beta scope:** Limited invited beta (5–10 users), single-server control plane without HA SLA. Dedicated incident owner is omitted for this solo-operated limited beta.
- **Execution domains:** A member's own sign-ins and private workspaces live on their own computer: a Mac or a cloud computer, one container per member (separate execution domains). The shared `org-runtime` serves org workloads and never claims private multi-user isolation.
- **Desktop distribution:** macOS desktop artifacts are developer previews (not Apple Developer ID signed or notarized).
- **Support & feedback channel:** https://github.com/manikandareas/ngerti.in/issues (do not include tokens, `.env`, or private conversation content in issue reports).
- **Legal/policy boundary:** Formal external privacy/terms legal review and self-service bulk data export remain separate pre-public-launch (`P4`) commitments.
