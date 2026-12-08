# VPS Runtime, Provider Sharing, and Desktop Device Bridge Plan

Status: **Revised 2026-12-08 — self-hosted org first.** P0, P1.1, P2 and P3.1 foundations are implemented and deployed for testing. S1–S4 are implemented (VPS acceptance pending). Forward work is tracked as phases **S1–S4** below.

## Objective

Make Ngertiin easy to **self-host for an organization**: one operator deploys the control plane plus always-on VPS runtimes, invites members, and members immediately use Ngertiin from Web, Mobile, or Desktop without installing a runtime or managing AI provider logins.

1. **Always-on VPS execution:** Proactive work, Routine, Goals, and Bots run 24/7 on the org's VPS, independent of member laptops.
2. **Zero-install member onboarding:** An invited member signs in and can chat immediately.
3. **Clear provider ownership:** `ProviderConnection` access is separate from `Computer` access. Org API keys (via proxy) are the primary shared path; personal subscriptions run in each member's own sandbox; an org-shared subscription remains an explicit admin option.
4. **Optional personal computers:** Members may still connect their own Mac (Device Bridge or Full Local Runtime), privately, when the admin allows it.
5. **One codebase for self-hosted and SaaS:** Differences live in provisioning, onboarding, and policy — not in core agent/turn/provider logic.

---

## Decisions

### Locked (2026-12-07, revised 2026-12-08)

| Area | Decision |
| :--- | :--- |
| **Primary target (Q6, new)** | **Self-hosted org first** (adoption, community, feedback). SaaS stays in this repo and follows later. |
| **Instance mode (Q7, new)** | `NGERTIIN_INSTANCE_MODE=single_org \| multi_tenant` (default `multi_tenant` so existing deployments are unchanged). The mode only affects provisioning, onboarding, and policy. Core agent/turn/provider/grant logic must not branch on it. SaaS-only modules (billing, tenant quotas, abuse handling) activate only in `multi_tenant`. |
| **VPS runtime isolation (Q1)** | Unchanged: shared **Org VPS Runtime** for org workloads (never claimed as private multi-user isolation) + **per-user sandbox containers** for personal providers and private workspaces. |
| **Org provider priority (Q1 — revised, supersedes "Subscription-first")** | 1) **Org API key via Scoped LLM Credential Proxy** — primary shared path (clear billing, ToS-safe). 2) **Personal subscription in the member's own sandbox** — primary path for private coding (fits per-seat Business/Team plans). 3) **Org-shared subscription slot** — kept as an explicit admin option (e.g. an org-owned bot account), delivered after 1 and 2. |
| **Who pays for shared bots/tasks (Q8, new)** | **The provider bound to the bot pays**, never the person talking to it. Personal provider → its owner. Org provider → the org, with usage attributed per `(teamId, actorId, connectionId)` and enforced by connection limits. Never switch a bot's provider per speaker (breaks native session/memory and the no-silent-switch invariant). Existing behavior already resolves credentials from the bot's top-level selection (`apps/server/src/lib/agent/db/credential-source.ts`). |
| **Personal computers in `single_org` (Q9, new)** | Allowed by default; admin policy toggle *Allow members to connect personal computers*. Device Bridge stays strictly private to its owner. |
| **Desktop app role (Q2)** | Unchanged: thin client by default + optional Device Bridge + opt-in Full Local Runtime. No bundled MongoDB/Redis/RustFS. |
| **Provider storage (Q3)** | Unchanged: unified `ProviderConnection`; subscription credentials live in isolated slot homes (org slot or user sandbox volume); API keys stay encrypted in the control plane and reach runtimes only as short-lived per-run proxy tokens. |
| **Refactor scope (Q4)** | Unchanged (see Deferred). |
| **Offline local device (Q5)** | Unchanged: Routine/Goals default to VPS; explicitly targeted offline laptops fail fast with `runtime_offline`. |
| **UI copy (Q10, new)** | See *UI Copy Principles*. No explanatory banners/badges for secondary facts; use tooltips only when the fact matters. |

### Non-Negotiable Invariants

- **Single application lifecycle:** The control plane owns identity, admission, queue, persistence, events, scheduling, cancellation intent, and recovery. Harnesses own inner model/tool loops; adapters own protocol/process/capability/native-session binding.
- **Protocol alignment:** Codex/ChatGPT, Claude Code, OpenCode, and Pi use ACP. Muse Code keeps SDK/MSP in API-key billing mode.
- **Strict auth/billing separation:** Never silently switch subscription ↔ API key, Org ↔ Personal provider, or an offline Computer to another machine.
- **Server-validated authorization:** Recheck membership, provider grant, device grant, and capability flags on admission and before every tool/turn/routine dispatch.
- **Honest security boundaries:** The shared Org VPS Runtime never claims private multi-user isolation; private files and personal credentials require a per-user sandbox or the member's own computer.
- **Private Device Bridge:** Never shared with or invocable by other members.
- **Mode containment:** `NGERTIIN_INSTANCE_MODE` checks stay in provisioning/onboarding/policy code.
- **Scope boundary:** Conversation sharing, group chat (`channel`), and team-owned bots remain a separate plan.

---

## Target Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients (no runtime required)"]
    Web["Web / Mobile"]
    Desktop["Desktop App (thin client)"]
  end

  subgraph Personal["Optional, private to the member"]
    DevBridge["Device Bridge<br/>cua · browser · files"]
    FullLocal["Full Local Runtime"]
  end

  subgraph VPS["Self-hosted stack (single_org)"]
    CP["Control Plane<br/>Auth · Grants · Schedules · LLM Proxy"]
    OrgRT["Org VPS Runtime (shared)<br/>auto-bound to the org"]
    UserRT["Per-user sandbox<br/>personal subscription + private workspace"]
  end

  Web --> CP
  Desktop --> CP
  Desktop -.->|opt-in| DevBridge
  Desktop -.->|opt-in| FullLocal
  DevBridge -->|reverse tunnel| CP
  FullLocal -->|reverse tunnel| CP
  CP -->|turn + connectionId + per-run proxy token| OrgRT
  CP -->|turn + connectionId| UserRT
  OrgRT -.->|local_cua / local_browser| CP
```

---

## Implementation Status (audited 2026-12-08)

Legend: `[x]` done and wired · `[~]` building blocks exist, not wired end-to-end · `[ ]` not started.

### P0 — Foundation
- [x] Opaque IDs + structured references; backward-compatible `local_*` resolver (`apps/server/src/lib/agent/devices/local-runtime/address.ts`).
- [x] `agent_provider_connections` collection (`connectionId`, `teamId`, `ownerId`, `scope`, `provider`, `billingMode`, `backing`, `status`, `access`, `limits`, `encryptedSecret`, `slotRef`) and `requireProviderAccess(actorId, teamId, connectionId, 'use' | 'manage')`.
- [x] Provider CRUD, access, login, and audit routes (`apps/server/src/routes/agent/routes-providers.ts`), reachable from the web app through the `/_workspace` allowlist (`apps/server/src/routes/workspace-client.ts`).
- [x] Unified **Computers** and **AI Providers** settings; context-aware Task composer.

### P1 — Org VPS Runtime
- [x] P1.1 `org-runtime` compose profile (non-root, `cap_drop: ALL`, `edge` network only, resource limits, provider/workspace volumes) + preflight/healthcheck/`/health/ready`.
- [~] P1.2 Subscription slots: `provider-slot.mjs` maps `NGERTIIN_PROVIDER_CONNECTION_ID` to a slot home and the login relay exists, **but** the backend never sends a `connectionId` to the runtime, and the login relay only works once a runtime is registered to the team.
- [~] P1.3 LLM proxy endpoint and per-run token minting exist (`/internal/llm-proxy`, `llm-proxy-token.ts`), **but** no turn mints a token or routes through the proxy.
- [~] P1.4 Routine/Goal defaults and onboarding skip exist in UI/storage, **but** depend on P1.2/P1.3 dispatch.
- Root gap closed in S1/S2: S1 binds `org-runtime` to the org; S2 runs `prepareProviderTurnDispatch` on every turn (see S2).

### P2 — Desktop thin client & Device Bridge
- [x] `client_only` / `device_bridge` / `full_local_runtime` modes, CLI conflict handling, capability-scoped tunnel, owner-only bridge, per-app approval, HUD, ⌘⇧. panic stop.
- Manual verification pending: macOS permissions, physical panic hotkey, cross-member denial.

### P3 — Per-user sandboxes & personal providers
- [x] P3.1 Sandbox orchestrator via scoped Docker socket proxy (`sandbox-control` network only), per-`(teamId, userId)` container + volume, idle pause / wake.
- [~] P3.2 Personal provider backings and offboarding exist, **but** turns do not yet route a personal connection to its owner's sandbox (same root gap as P1).

### Deployment verification log (manik, demo.ngerti.in)
Fixed during deployment testing: runtime image missing `provider-slot.mjs`; `terminal` streams reaching legacy exec-only clients (capability regression); `docker-socket-proxy` crash-looping under `read_only`; `/health/ready` exceeding the 5 s healthcheck when an optional probe hung; providers/sandbox routes missing from the `/_workspace` allowlist (404).

---

## Forward Plan

### S1 — `single_org` instance mode (install-to-chat experience)
Goal: empty VPS → `./init-env.sh && docker compose up -d` → first admin creates the org → invites members → members chat, with no manual API calls.

- [x] Config: `NGERTIIN_INSTANCE_MODE` (default `multi_tenant`); `init-env.sh` asks for the mode and writes `single_org` for self-hosting; preflight validates it.
- [x] First-run setup: when no org exists, the first verified user becomes owner and names the org; setup then locks.
- [x] Sign-up policy in `single_org`: invitation or allowed email domain only (reuse `allowed-email-domains`); hide the "create workspace" step so members never create stray orgs.
- [x] Auto-bind runtimes: on backend start, register `org-runtime` as the org's team runtime through the existing `registerExternalRuntime` path (backend receives `NGERTIIN_ORG_RUNTIME_AUTH_KEY`); per-user sandboxes enabled by default.
- [x] Admin policy: *Allow members to connect personal computers* (default on) in Settings → Computers.
- [x] Migration for existing multi-org deployments switching to `single_org`: `NGERTIIN_PRIMARY_TEAM_ID` selects the org that receives auto-bound runtimes; other orgs remain readable.

Implemented 2026-12-08 (`apps/server/src/lib/instance/`); end-to-end acceptance on a clean VPS still pending.

**Acceptance:** a clean VPS reaches "member B chats from Web" within 10 minutes without API calls; an uninvited sign-up is refused.

### S2 — Provider dispatch wiring (Org API key + Personal subscription)
Goal: grants, revocation, limits, and isolation apply to every turn.

- [x] **Verify first (2026-12-08):** no process-per-slot service needed. The connection rides each ACP session's `_meta` env: the Claude SDK spawns Claude Code per session with that env, and `acp-shim` restarts its adapter when the session home changes. Exception: OpenAB spawns `codex-acp` once per runtime, so per-session meta only reaches Codex shells, not Codex's own auth.
- [x] `prepareProviderTurnDispatch` runs on admission for chat, queued sends, Task (inherits its Bot's binding through `boundProviderConnectionId`), Routine and Bot turns; each turn rechecks; revoked access fails with `provider_access_revoked`. An explicit pick in chat now persists on the conversation.
- [x] `connectionId` is carried per ACP session; mid-turn credential renewal keeps the provider env.
- [x] API-key connections: proxy URL + per-run token mapped to `ANTHROPIC_BASE_URL`/`ANTHROPIC_AUTH_TOKEN` for Claude Code. The proxy refuses a token once its run releases the turn lease (`proxy_token_run_ended`). Other agents with an API-key connection fail at admission with `provider_harness_unsupported` (never at the agent's login). Codex/OpenCode/Pi proxy support is a follow-up (Codex needs a per-session model-provider config).
- [x] Personal subscription: login and turns target the owner's sandbox (`ensureUserSandboxRunning`, `userSandboxRuntimeId`).
- [x] Chat composer has an AI provider picker (only connections the member may use and the selected agent can run); the pick binds the conversation. A personal subscription routes a new chat to its owner's sandbox. Routine picker unchanged.
- [x] UI Copy Principles applied: Routine laptop label + tooltip; shared-subscription caveat moved to the share control's tooltip; billed-to tooltip on the provider label.
- [x] Shell credential exposure, decided 2026-12-08: no in-container UID split (the runtime runs as uid 1000 with `cap_drop: ALL` + `no-new-privileges`, and Claude's Read/Edit tools run in-process). Raw API keys never reach a runtime; `runtime-guard.sh` unsets proxy/Anthropic variables in agent shells; a proxy token is only usable while its run holds the lease. Accepted residual risk on the shared Org VPS Runtime: a concurrent turn's shell may read another live turn's proxy token through `/proc` (same invariant: the shared runtime never claims private multi-user isolation). Personal subscriptions are isolated by their per-user sandbox. Claude Code's bubblewrap sandbox was not enabled: it needs `enableWeakerNestedSandbox` in Docker (container `/proc` stays visible) and its network policy would restrict agents.

Implemented 2026-12-08. Local dev check (Mac, Tauri + Full Local Runtime): composer picker, Local Mac Only personal subscription, provider settings tooltips. Native run against the proxy (needs an Anthropic API key) and the VPS acceptance pass still pending.

**Acceptance:** the original P1 and P3 acceptance criteria pass for the API-key and personal-subscription paths (share with B only → C denied; revoke B → B's next turn and Routine fail explicitly; no credential visible from an agent shell; personal quota exhaustion never falls back to an org provider).

### S3 — Org-shared subscription slots
- [x] **One container per org subscription slot**, reusing the P3 sandbox orchestrator under the key `slot-<connectionId>` (runtime id `sandbox_<teamId>_slot-<connectionId>_<provider>`). Dispatch refuses any other target with `provider_slot_isolation_required`, including the shared `org-runtime`. Any member granted the connection may use its container; a member granted a slot can still read that slot's login (inherent to sharing an account; stated in the share tooltip).
- [x] Reuse S2 dispatch: chat, queued sends and Routine/Bot turns route an org subscription to its container. Sign-in relay targets the same container; because the container holds one connection, turns omit `NGERTIIN_PROVIDER_CONNECTION_ID` and use the container's own credential home, where sign-in writes. Revoking the connection removes the container; its volume follows the sandbox retention policy.
- [x] Per-slot concurrency guard, `rate_limited` with `resetsAt`, no fallback (S2 `acquireProviderSlotTurn`).
- [x] Shared-subscription caveat (shared rate limits, readable sign-in, provider ToS) shown as a tooltip on the share control.

Implemented 2026-12-08; VPS acceptance pending.

**Acceptance:** two org subscription connections (different accounts) run concurrently without reading each other's credentials.

### S4 — Consolidation & operator docs (former P4)
- [x] In `single_org`, `org-runtime` and `user-sandboxes` start by default (`init-env.sh` writes `COMPOSE_PROFILES`; preflight warns when an enabled runtime is missing from it). `single-owner-runtime` retired: `org-runtime` covers it (auto-bound in `single_org`, admin-registered otherwise).
- [x] Split topology: `docker-compose.runtime-host.yml` + `Caddyfile.runtime-host` run `org-runtime` behind TLS on a second host (`RUNTIME_HOST_ONLY=1 ./preflight.sh`). The control-plane host needs no overlay: drop `org-runtime` from `COMPOSE_PROFILES`, set `NGERTIIN_ORG_RUNTIME_ENABLED=0` and point `NGERTIIN_ORG_RUNTIME_URL` at `https://`. Per-user sandboxes stay with the backend (no Docker API between hosts). API-key turns hand a remote runtime the public LLM proxy URL, as MCP/skills already did.
- [x] One-page self-hosting guide (`apps/docs/self-hosting/deployment.mdx`) plus updated `deploy/production/README.md`. `./healthcheck.sh` also checks `/health/ready` reports `userSandbox` ready.

Implemented 2026-12-08; clean-VPS and two-host acceptance pending.

**Acceptance:** `./init-env.sh && ./preflight.sh && docker compose up -d` (no `--profile`) yields a healthy control plane + runtimes with zero providers until an admin adds one; `./healthcheck.sh` and `/health/ready` cover all of them.

### Later — SaaS (`multi_tenant`)
Keep BYO computers as the default; managed per-user sandboxes become a paid add-on with tenant quotas and abuse handling. No shared runtime across orgs.

---

## UI Copy Principles

- Show only what the user needs to act. Secondary facts (who is billed, shared rate limits, ToS responsibility, why a laptop is a poor Routine target) go in a **tooltip** on the relevant control, and only when the fact matters.
- No standalone banners, notices, or extra badges for billing ownership. The existing provider label (`Org` / `Personal`) carries a tooltip such as *"Usage is billed to the org"* / *"Usage is billed to <owner>"*.
- No extra confirmation step for sharing a bot that uses a personal provider: the owner is the one sharing, so the share control's tooltip states who is billed.
- Routine targeting a laptop: a short label plus tooltip (*"May be offline when the laptop sleeps"*) instead of an inline paragraph.
- Errors stay explicit and actionable (`provider_access_revoked`, `runtime_offline`, quota/rate-limit with reset time); they are not demoted to tooltips.
- Avoid internal terms (`box`, `slot`, `runtime instance`, `host`, `backing`) in primary copy.

---

## Deferred / Separate Tracks

1. Conversation sharing, group chat (`channel`), and team-owned bots (including `owner_removed` bus factor).
2. Typed host RPC for project workspaces (replace POSIX `sh -c`; Windows support).
3. Tunnel data-plane upgrade (Redis Streams or direct routing with backpressure).
4. Legacy Electron removal after Tauri/Device Bridge parity.
5. SaaS-only modules (billing for managed sandboxes, tenant quotas, abuse handling).
6. Stronger credential isolation: exec broker / tool-execution UID split, or control-plane-held subscription OAuth behind the proxy (ToS review required).
7. Proxy turn leases in Redis before running several backend replicas (they are per process today). Also: a backend restart drops leases, so an API-key turn still running on a runtime fails its next proxy call with `proxy_token_run_ended`; check whether reattach after restart re-acquires the lease.

## Delivery Order

1. **S1** `single_org` instance mode.
2. **S2** dispatch wiring for Org API key + Personal subscription (starts with the ACP per-session credential verification).
3. **S3** org-shared subscription slots.
4. **S4** consolidation and operator docs.
5. **Later** SaaS `multi_tenant` add-ons.
