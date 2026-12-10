# VPS Runtime, Provider Sharing, and Desktop Device Bridge Plan

Status: **Closed 2026-12-10.** S1, S4 and C1–C4 are implemented and passed the VPS acceptance pass on demo.ngerti.in (see *VPS acceptance (2026-12-10)*); the items that pass did not cover moved to *Deferred / Separate Tracks* (8–11).

History: **Revised 2026-12-09 — everything is a Computer.** S1 and S4 stand. The VPS acceptance pass on 2026-12-09 showed that the S2/S3 subscription path (`ProviderConnection` → per-user sandbox / org slot → per-connection credential home) cannot work as built (see *VPS acceptance audit*). A spike the same day ran the unchanged Ngertiin agent host (the one a Mac and a Box run) in a container on the VPS: it joined as the member's computer, detected all agents, signed Claude Code in through the normal computer sign-in, ran a turn, and kept the sign-in across a container restart. Forward work is now **C1–C4**, which replace S2/S3's subscription routing with a **cloud computer per member**.

## Objective

Make Ngertiin easy to **self-host for an organization**: one operator deploys the control plane plus always-on VPS runtimes, invites members, and members immediately use Ngertiin from Web, Mobile, or Desktop without installing a runtime or managing AI provider logins.

1. **Always-on VPS execution:** Proactive work, Routine, Goals, and Bots run 24/7 on the org's VPS, independent of member laptops.
2. **Zero-install member onboarding:** An invited member signs in and can chat immediately.
3. **Provider sign-ins live on a computer:** a member signs an agent in on their own computer — a Mac, or a **cloud computer** the org's VPS runs for them — exactly as on a Mac today. The org's shared runtime carries the org's own sign-ins. Org API keys through the proxy remain an optional path, not the primary one.
4. **Personal computers, local or cloud:** Members may connect their own Mac (Device Bridge or Full Local Runtime) and/or get a cloud computer on the org's VPS that keeps Routine, Bots and Goals running while the Mac sleeps.
5. **One codebase for self-hosted and SaaS:** Differences live in provisioning, onboarding, and policy — not in core agent/turn/provider logic.

---

## Decisions

### Locked (2026-12-07, revised 2026-12-08 and 2026-12-09)

| Area | Decision |
| :--- | :--- |
| **Primary target (Q6, new)** | **Self-hosted org first** (adoption, community, feedback). SaaS stays in this repo and follows later. |
| **Instance mode (Q7, new)** | `NGERTIIN_INSTANCE_MODE=single_org \| multi_tenant` (default `multi_tenant` so existing deployments are unchanged). The mode only affects provisioning, onboarding, and policy. Core agent/turn/provider/grant logic must not branch on it. SaaS-only modules (billing, tenant quotas, abuse handling) activate only in `multi_tenant`. |
| **VPS runtime isolation (Q1 — revised 2026-12-09)** | Shared **Org VPS Runtime** for org workloads (never claimed as private multi-user isolation) + **one cloud computer per (org, member)**: a container running the same agent host as a Mac, joined as that member's computer. Its volume holds the member's sign-ins and workspace. |
| **Provider priority (Q1 — revised 2026-12-09, supersedes the 2026-12-08 order)** | 1) **Member's own subscription on their own computer** (cloud or Mac), signed in through the provider's own flow on the unmodified CLI. 2) **Org runtime signed in by an admin** for org-owned work. 3) **Org API key via the proxy** — optional, for orgs that prefer API billing; it runs only on Pi, for every provider (C4). The **org-shared subscription slot (S3) is dropped**: Anthropic does not permit routing requests through one person's subscription on behalf of others (see Q12). |
| **Subscription credentials (Q11, new 2026-12-09)** | The backend never collects, stores or proxies a subscription's OAuth tokens. Sign-in completes through the provider's flow inside the computer's CLI; the backend may relay the one-time code the user pastes, never keep it. Rejected alternative: backend-held subscription tokens behind the LLM proxy (Anthropic: "developers may not collect, store, or intermediate Claude.ai credentials or session tokens"). |
| **Provider terms (Q12, new 2026-12-09)** | Anthropic (code.claude.com/docs/en/legal-and-compliance, read 2026-12-09): an end user may sign the unmodified Claude Code binary in with their own subscription "including where a platform hosts Claude Code"; third parties may not "route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users"; running Claude Code in hosted sandboxes requires the Commercial Terms. Consequences: one member's subscription is used only by that member's turns; the Claude Code binary is never patched (adapter patches only); org-shared Claude subscriptions are not offered. Other providers' terms must be read before offering anything beyond "own account on own computer". |
| **Who pays for shared bots/tasks (Q8, new)** | **The provider bound to the bot pays**, never the person talking to it. Personal provider → its owner. Org provider → the org, with usage attributed per `(teamId, actorId, connectionId)` and enforced by connection limits. Never switch a bot's provider per speaker (breaks native session/memory and the no-silent-switch invariant). Existing behavior already resolves credentials from the bot's top-level selection (`apps/server/src/lib/agent/db/credential-source.ts`). |
| **Personal computers in `single_org` (Q9, new)** | Allowed by default; admin policy toggle *Allow members to connect personal computers*. Device Bridge stays strictly private to its owner. |
| **Desktop app role (Q2)** | Unchanged: thin client by default + optional Device Bridge + opt-in Full Local Runtime. No bundled MongoDB/Redis/RustFS. |
| **Provider storage (Q3 — revised 2026-12-09)** | Subscription credentials live where the agent host keeps them on the computer (`users/<userId>/<agent>-home` on the cloud computer's volume, or the Mac). `ProviderConnection` remains only for API-key connections; they stay encrypted in the control plane and reach runtimes only as short-lived per-run proxy tokens. |
| **Settings placement (Q13, new 2026-12-09)** | Admin settings show only org-owned things (org runtime sign-ins, org API keys, policies). A member's own sign-ins are managed on their computer (Settings → Computers → that computer), as for a Mac; no "Personal providers" section and no sandbox card in admin settings. |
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
    CloudPC["Cloud computer per member<br/>same agent host as a Mac · own sign-ins + workspace"]
  end

  Web --> CP
  Desktop --> CP
  Desktop -.->|opt-in| DevBridge
  Desktop -.->|opt-in| FullLocal
  DevBridge -->|reverse tunnel| CP
  FullLocal -->|reverse tunnel| CP
  CloudPC -->|reverse tunnel, like a Box| CP
  CP -->|turn + optional per-run proxy token| OrgRT
  CP -->|start on demand · pause when idle| CloudPC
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
Fixed 2026-12-09: Claude/Codex adapters crashed on a duplicate inlined import (empty model lists); Antigravity's Google code (`4/0A…`) refused by the login step; Antigravity's string-id permission requests dropped by OpenAB (turn stuck); `codex-login.mjs` missing `provider-slot.mjs` beside it (every VPS sign-in failed).

### VPS acceptance audit (2026-12-09)
End-to-end review against this plan after the fixes above. The S2/S3 subscription path fails for structural reasons, not one bug:

- **K1 One provider per runtime image.** Only `runtime-codex` is built; OpenAB runs one agent command and one login command per process, yet sandboxes and slots use that image for every provider and the catalog lists codex/claude-code/opencode/pi sandboxes. Every sign-in opened Codex's. Pi has no image stage.
- **K2 Org API key cannot run on the VPS.** The proxy supports only the Claude Code harness (`turn-dispatch.ts` `PROXY_HARNESSES`), the auto-bound org runtime is Codex, and API-key connections never route to a sandbox; the web picker shows the Anthropic key only for a Claude Code runtime.
- **K3 Sign-in and turns use different credential homes.** The login relay sends only an attempt id, so `codex-login.mjs` writes `/home/node/.codex` (read-only root in a sandbox); personal turns send `NGERTIIN_PROVIDER_CONNECTION_ID`, so Claude looks in `providers/<id>/home`; Codex ignores the variable and reads `$HOME/.codex`.
- **K4 The idle sweep can stop a sandbox mid-turn or mid-sign-in.** `isBusy` is always false and activity is touched only at admission (`IDLE_PAUSE_SECONDS=300` on manik).
- **T1** `markProviderSlotRateLimited` has no caller, and a persisted `rate_limited` status never returns to `ready` after `resetsAt` (`slot-concurrency.ts`).
- **T2** Streamed (SSE) proxy responses record 0 tokens, so connection token limits never bind for Claude Code.
- **T3** A new runtime image never reaches an existing sandbox container (reused as is).
- **T4** A Bot/Task bound to a personal connection fails for every member but its owner (`provider_access_denied`), contrary to Q8.
- Medium: an admin may use org connections not granted to them; `assertSignupAllowed` accepts an invitation to any org; `custom-openai` `baseUrl` blocks only metadata hosts (internal hosts reachable with the key attached); proxy leases are per process; a runtime registration left by `single-owner-runtime` is never removed.
- UX: every member sees four "My VPS Sandbox" runtimes; connections needing sign-in appear in the picker; sign-in failures surface only as "Sign-in did not complete".

C1–C4 below retire K1, K3, K4, T1, T3 and the S3 caveats by removing that path. K2, T2 and the medium items stay relevant to the optional API-key path (C4).

Resolution (2026-12-10): K2 by C4 (the org runtime runs Pi); T2 by C4 (streamed usage counted); T4 is moot (members no longer create personal connections: AI Providers adds only org API keys, though the API still accepts `scope: personal`); an admin without a grant is refused (`provider_access_denied`); `assertSignupAllowed` accepts only the primary org's invitations; `custom-openai` base URLs are restricted to public addresses (C4); the `single-owner-runtime` registration is removed on boot; proxy leases stay per process (Deferred 7). The UX items left with the sandbox path (C3).

### VPS acceptance (2026-12-10)
Run on demo.ngerti.in (manik, `single_org`, upgraded in place from C1) with an admin, member B (granted) and member C (not granted). Final images: tag `preview-final-6cfda123`.

| Phase | Result |
| :--- | :--- |
| **S1** | Uninvited sign-up and an invitation to another org on the instance refused (`signup_not_allowed`); invitations to the primary org accepted; B chats from Web. Clean-VPS install not run (Deferred 9). |
| **S4** | `./preflight.sh`, `docker compose up -d --remove-orphans` with `COMPOSE_PROFILES`, `./healthcheck.sh` and `/health/ready` (`cloudComputers`, `orgRuntime`) pass on the upgraded host. Two-host topology not run (Deferred 11). |
| **C1** | B's cloud computer joins within seconds with all six agents; a second one is refused (`cloud_computer_exists`); C cannot see it. Claude Code signed in through the computer page and chatted. Idle stop at 15 minutes; Routine pre-wake 3 minutes ahead (woken 04:32:25 for 04:35); the Routine ran on Claude Code with the sign-in kept across the stop. |
| **C2** | B signed Claude Code in from the computer's page under Settings → Computers; the runtime catalog has no "My VPS Sandbox" entries. The computer was created through `POST /agent/devices/boxes` (the web form's own create was not exercised); an unnamed one is now "Cloud computer", as the form names it. |
| **C3** | Subscription connections archived, no conversation left bound, the four old sandbox containers removed. |
| **C4** | Org `custom-openai` key on Pi through the org runtime: chat and a Routine run, usage recorded per actor (B); C refused; Claude Code or Codex with the key refused with `provider_harness_unsupported`; B's revoked grant fails the bound conversation and its Routine with `provider_access_revoked` (a fresh pick of a key B was never shown stays `provider_not_found`; the proxy's mid-turn recheck is covered by unit tests only); `env` in B's agent shell has no key or proxy token. Anthropic and OpenAI keys not run (Deferred 8). |

Defects the pass found and fixed: an invitation to any org admitted a sign-up; the org runtime id `org-runtime:<teamId>` failed `runtimeId` validation, so no chat could ever reach it (now `org-runtime-<teamId>`, legacy record removed on boot); the org runtime kept reporting Codex after its image moved to Pi (re-probed on boot, retried until it answers); the retired `single-owner-runtime` registration showed as active; a revoked grant read as `provider_not_found` on bound conversations, Routines and the proxy; a key picked with Codex failed on Codex's sign-in before the key check; an unnamed cloud computer was called "Computer 1"; Pi declared ~60 product tools (~115 KB of schema) on every model call, ~39k input tokens for a one-line reply, now deferred to `tool_search` (~8k); pi-acp put "New version available" at the start of conversations (patched out in the image and the desktop bundle).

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

Implemented 2026-12-08 (`apps/server/src/lib/instance/`). Accepted on the VPS 2026-12-10 as an upgrade; the clean-VPS install is Deferred 9.

**Acceptance:** a clean VPS reaches "member B chats from Web" within 10 minutes without API calls; an uninvited sign-up is refused.

### S2 — Provider dispatch wiring (Org API key + Personal subscription)
**Superseded 2026-12-09 for subscriptions** by C1–C3: personal subscriptions move to the member's cloud computer, and the sandbox routing below is removed in C3. The API-key half (proxy, per-run token, `prepareProviderTurnDispatch` for API-key connections) continues as C4.

Goal: grants, revocation, limits, and isolation apply to every turn.

- [x] **Verify first (2026-12-08):** no process-per-slot service needed. The connection rides each ACP session's `_meta` env: the Claude SDK spawns Claude Code per session with that env, and `acp-shim` restarts its adapter when the session home changes. Exception: OpenAB spawns `codex-acp` once per runtime, so per-session meta only reaches Codex shells, not Codex's own auth.
- [x] `prepareProviderTurnDispatch` runs on admission for chat, queued sends, Task (inherits its Bot's binding through `boundProviderConnectionId`), Routine and Bot turns; each turn rechecks; revoked access fails with `provider_access_revoked`. An explicit pick in chat now persists on the conversation.
- [x] `connectionId` is carried per ACP session; mid-turn credential renewal keeps the provider env.
- [x] API-key connections: proxy URL + per-run token mapped to `ANTHROPIC_BASE_URL`/`ANTHROPIC_AUTH_TOKEN` for Claude Code. The proxy refuses a token once its run releases the turn lease (`proxy_token_run_ended`). Other agents with an API-key connection fail at admission with `provider_harness_unsupported` (never at the agent's login). Codex/OpenCode/Pi proxy support is a follow-up (Codex needs a per-session model-provider config).
- [x] Personal subscription: login and turns target the owner's sandbox (`ensureUserSandboxRunning`, `userSandboxRuntimeId`).
- [x] Chat composer has an AI provider picker (only connections the member may use and the selected agent can run); the pick binds the conversation. A personal subscription routes a new chat to its owner's sandbox. Routine picker unchanged.
- [x] UI Copy Principles applied: Routine laptop label + tooltip; shared-subscription caveat moved to the share control's tooltip; billed-to tooltip on the provider label.
- [x] Shell credential exposure, decided 2026-12-08: no in-container UID split (the runtime runs as uid 1000 with `cap_drop: ALL` + `no-new-privileges`, and Claude's Read/Edit tools run in-process). Raw API keys never reach a runtime; `runtime-guard.sh` unsets proxy/Anthropic variables in agent shells; a proxy token is only usable while its run holds the lease. Accepted residual risk on the shared Org VPS Runtime: a concurrent turn's shell may read another live turn's proxy token through `/proc` (same invariant: the shared runtime never claims private multi-user isolation). Personal subscriptions are isolated by their per-user sandbox. Claude Code's bubblewrap sandbox was not enabled: it needs `enableWeakerNestedSandbox` in Docker (container `/proc` stays visible) and its network policy would restrict agents.

Implemented 2026-12-08. Local dev check (Mac, Tauri + Full Local Runtime): composer picker, Local Mac Only personal subscription, provider settings tooltips. Never accepted on the VPS: the subscription half was removed in C3, and the API-key half was accepted as C4.

**Acceptance:** the original P1 and P3 acceptance criteria pass for the API-key and personal-subscription paths (share with B only → C denied; revoke B → B's next turn and Routine fail explicitly; no credential visible from an agent shell; personal quota exhaustion never falls back to an org provider).

### S3 — Org-shared subscription slots
**Dropped 2026-12-09** (Q12): sharing one subscription across members is not permitted for Claude and unverified for other providers. Its containers, routing and UI are removed in C3. Org-owned work runs on the org runtime with the org's own sign-in.

- [x] **One container per org subscription slot**, reusing the P3 sandbox orchestrator under the key `slot-<connectionId>` (runtime id `sandbox_<teamId>_slot-<connectionId>_<provider>`). Dispatch refuses any other target with `provider_slot_isolation_required`, including the shared `org-runtime`. Any member granted the connection may use its container; a member granted a slot can still read that slot's login (inherent to sharing an account; stated in the share tooltip).
- [x] Reuse S2 dispatch: chat, queued sends and Routine/Bot turns route an org subscription to its container. Sign-in relay targets the same container; because the container holds one connection, turns omit `NGERTIIN_PROVIDER_CONNECTION_ID` and use the container's own credential home, where sign-in writes. Revoking the connection removes the container; its volume follows the sandbox retention policy.
- [x] Per-slot concurrency guard, `rate_limited` with `resetsAt`, no fallback (S2 `acquireProviderSlotTurn`).
- [x] Shared-subscription caveat (shared rate limits, readable sign-in, provider ToS) shown as a tooltip on the share control.

Implemented 2026-12-08 and removed in C3; never accepted.

**Acceptance:** two org subscription connections (different accounts) run concurrently without reading each other's credentials.

### S4 — Consolidation & operator docs (former P4)
- [x] In `single_org`, `org-runtime` and `user-sandboxes` (renamed `cloud-computers` on 2026-12-10; the old name still selects it) start by default (`init-env.sh` writes `COMPOSE_PROFILES`; preflight warns when an enabled runtime is missing from it). `single-owner-runtime` retired: `org-runtime` covers it (auto-bound in `single_org`, admin-registered otherwise).
- [x] Split topology: `docker-compose.runtime-host.yml` + `Caddyfile.runtime-host` run `org-runtime` behind TLS on a second host (`RUNTIME_HOST_ONLY=1 ./preflight.sh`). The control-plane host needs no overlay: drop `org-runtime` from `COMPOSE_PROFILES`, set `NGERTIIN_ORG_RUNTIME_ENABLED=0` and point `NGERTIIN_ORG_RUNTIME_URL` at `https://`. Per-user sandboxes stay with the backend (no Docker API between hosts). API-key turns hand a remote runtime the public LLM proxy URL, as MCP/skills already did.
- [x] One-page self-hosting guide (`apps/docs/self-hosting/deployment.mdx`) plus updated `deploy/production/README.md`. `./healthcheck.sh` also checks `/health/ready` reports `userSandbox` ready.

Implemented 2026-12-08. Accepted on the upgraded VPS 2026-12-10; the clean-VPS install and the two-host topology are Deferred 9 and 11.

**Acceptance:** `./init-env.sh && ./preflight.sh && docker compose up -d` (no `--profile`) yields a healthy control plane + runtimes with zero providers until an admin adds one; `./healthcheck.sh` and `/health/ready` cover all of them.

### C1 — Cloud computer image and Docker Box backend
Goal: a member gets a cloud computer on the org's VPS that behaves exactly like a Box: the same agent host, joined through a device join token, woken by work and paused when idle.

- [x] **Image `cloud-computer`:** the runtime image plus every agent CLI the host looks for (`claude`, `codex`, `opencode`, `pi`, `grok`, `agy`), built and pinned in CI next to the other images. Spike: `runtime-codex` + `npm i -g @anthropic-ai/claude-code @earendil-works/pi-coding-agent` was enough; the host found all six agents.
- [x] **Docker backend for Box:** Box today is instabox-only (`box-instabox-*.ts`). Add a backend that creates, starts, stops and removes one container per `(teamId, userId)` through the existing scoped Docker socket proxy (`sandboxes/docker-client.ts` hardening: non-root, `cap_drop: ALL`, `no-new-privileges`, CPU/memory/PID limits), with one named volume at `/home/node`. The container gets a fresh join token (`issueDeviceJoinToken`) and `NGERTIIN_API_URL`; once joined, the saved device credential wins (spike: a restart reconnected without a token and kept Claude signed in).
- [x] **Reach the control plane:** a container on the VPS cannot reach the deployment's own public URL (hairpin). The backend passes a URL the container can reach (spike: the reverse proxy's network), configured once in `init-env.sh`/preflight.
- [x] **Wake and idle reuse Box:** `wakeOfflineBox` already wakes a Box on a send, queued turn, thread or runtime call; `box-free-sweep.ts` already treats a Box as busy while its tunnel moves data or an agent is mid-turn. Make both backend-agnostic instead of writing new lifecycle code. Add Openbot's pre-wake: start the computer shortly before a Routine targeting it is due.
- [x] **Image upgrades:** a container whose image differs from the configured one is recreated on its next start (volume kept), so upgrades need no manual `docker rm`.
- [x] **Capacity guard:** cap concurrently running cloud computers per instance and hold new turns while host memory is low (Openbot pattern), with an explicit, actionable error.

Implemented 2026-12-09 (`box-docker.ts`, `box-docker-sweep.ts`; `docker` Box provider behind the existing Box entry points). Decisions: the container maps the app and files hostnames to `host-gateway` (works behind Caddy and Traefik, and covers file/MCP URLs); `NGERTIIN_CLOUD_COMPUTER_API_URL`/`_NETWORK` override it. Claude Code is the claude-code stage's pinned SDK binary, Pi 1.8.0 from npm, OpenCode/Grok/Antigravity install on first use. Any member creates one per team; admins keep instabox. Idle stop after 15 minutes; Routine pre-wake 3 minutes ahead. Limits reuse the user sandbox quotas; at most `NGERTIIN_CLOUD_COMPUTER_MAX_RUNNING` (8) run, and a start is refused below half a computer's memory free. A leaving member's cloud computer is not handed to the team owner (it holds their sign-ins). Root filesystem stays writable (agents install tools). Accepted on the VPS 2026-12-10; an unnamed computer is called "Cloud computer" since then.

**Acceptance:** member B creates a cloud computer from Settings → Computers, signs Claude Code in on it, chats; with every Mac offline, B's Routine on it runs at its scheduled time (computer woken beforehand); after 15 idle minutes the container stops and the next message wakes it with B still signed in; member C cannot see or use B's computer.

### C2 — Settings and composer
- [x] **Computers → Add computer** offers "Cloud computer" (when the instance has the Docker backend) beside pairing a Mac. One per member per org.
- [x] A member signs agents in and out on their computer's page, as for a Mac. No "Personal providers" in admin settings; no "My VPS Sandbox" card; no provider picker for subscriptions in the composer (choosing the agent on a computer is the choice).
- [x] Admin → AI Providers keeps org API keys (C4) and the org runtime's sign-ins only.
- [x] Copy follows the UI Copy Principles: "Cloud computer", never sandbox/container/box/slot.

Implemented 2026-12-09. `GET /agent/devices` reports `cloudComputers`; on a Docker host `canCreateBox` is once per member for administrators too, so instabox accounts are not offered there. The Cloud computer step has no name, size, plan or sharing fields; it is named "Cloud computer" and goes straight to agent sign-in. AI Providers lists only org API-key connections and adds only those; existing subscription connections stay hidden until C3 archives them. The org runtime's sign-ins stay on its computer page under Computers. The "My VPS Sandbox" runtimes in the catalog leave with C3. Accepted on the VPS 2026-12-10, except the web form's own create (the test created the computer through the API).

### C3 — Remove the subscription `ProviderConnection` path
- [x] Remove subscription routing: `providerSandboxKey`/`providerConnectionRuntimeId`, sandbox targets in `conversation-chat-route.ts`, the `vps_user_sandbox`/`vps_org_slot` backings, per-connection homes (`NGERTIIN_PROVIDER_CONNECTION_ID` in `session-home.mjs`, `acp-shim.mjs`, `codex-login.mjs`, `provider-slot.mjs` slot homes), the provider login relay for subscriptions, slot concurrency/rate-limit code, the sandbox catalog entries and routes, and the sandbox UI.
- [x] Migrate: existing subscription connections are archived; conversations bound to them unbind and keep their computer pin. Deprecated sandbox containers and volumes are removed after the retention window.
- [x] Keep `ProviderConnection` for API keys only.

Implemented 2026-12-10. `ProviderConnection` accepts only `billingMode: api_key` / `backing: control_plane_proxy` for `muse-code`, `openai-api`, `anthropic-api`, `custom-openai`; `local_device` subscriptions went with the rest. `retireSubscriptionConnections` (backend start, idempotent) archives subscription connections and unsets them on conversations and Routines; `runtimeId` is left alone, so a conversation pinned to an old sandbox runtime reports it unavailable (or follows its configured fallback). The sandbox orchestrator is replaced by `retireLegacyUserSandboxes`: on start and hourly it removes every old sandbox container, then each volume after `NGERTIIN_USER_SANDBOX_OFFBOARD_RETENTION_DAYS`. The API-key turn lease stays (`turn-lease.ts`; the proxy refuses a token outside its run) without rate-limit state. Consequences: a Routine no longer holds a provider connection of its own: it runs on its target conversation's binding (its Bot's, via `boundProviderConnectionId`) and computer, so it never bills differently from its Bot (Q8); the migration drops every Routine binding and the Routine form has no provider picker; onboarding skips Mac pairing once an org runtime is online, without requiring an org provider; `/health/ready` reports `cloudComputers` (the Docker proxy) instead of `userSandbox`; the org runtime's `providers` volume and `NGERTIIN_USER_SANDBOX_IMAGE`/`_NETWORK`/`_DISK_MB`/`_IDLE_PAUSE_SECONDS` are gone, while the other `NGERTIIN_USER_SANDBOX_*` names keep configuring cloud computers. `provider-slot.mjs` keeps its name and now holds only shell-credential redaction and the C4-bound proxy env. Accepted on the VPS 2026-12-10; the retired `single-owner-runtime` registration is removed on boot as well (`retireSingleOwnerRuntimes`).

### C4 — Optional org API key path (after C1–C3)
Decided 2026-12-09: **API-key connections run only on Pi**, for every provider. Subscriptions run the vendor CLI on the member's own computer; API keys run Pi on the org runtime. No other harness takes an API-key connection.

Why Pi: one harness covers every API-key provider (Anthropic, OpenAI, Gemini, OpenRouter, OpenAI-compatible endpoints, Muse), and its configuration is per session. Pi 1.8.0 `models.json` takes per-provider `baseUrl`, `api` (`anthropic-messages`, `openai-completions`, `openai-responses`) and `apiKey` with `"$NAME"` environment interpolation, and a `baseUrl` on a built-in provider also applies to its built-in models. `pi-session.mjs` already gives each session home its own agent directory (`PI_CODING_AGENT_DIR` with `auth.json`, `models.json`, `mcp.json`), so the proxy route reaches Pi per session, which Codex and OpenCode (spawn-time auth) cannot do. Product tools keep arriving through the session's `mcp.json`.

- [x] Run the org runtime on the multi-agent cloud-computer image (C1), so it hosts Pi (K2).
- [x] For an API-key turn on Pi, write the session's `models.json` with the connection's provider pointed at `NGERTIIN_LLM_PROXY_URL`. Admission (`prepareProviderTurnDispatch`) accepts an API-key connection only for Pi and refuses every other harness with `provider_harness_unsupported`.
- [x] Remove the Claude Code proxy wiring (`PROXY_HARNESSES['anthropic-api']`, `llmProxyAdapterEnv`'s `ANTHROPIC_BASE_URL`/`ANTHROPIC_AUTH_TOKEN` mapping in `session-home.mjs`/`provider-slot.mjs`, and the web picker's Claude Code rule in `providersForRuntime`).
- [~] Proxy: count streamed usage from the SSE stream (T2) — done; OpenAI-compatible base URLs (chat completions) verified on the VPS; Anthropic messages and OpenAI responses are Deferred 8.
- [x] Restrict `custom-openai` targets to public addresses. Moving proxy leases to Redis stays in Deferred item 7 (one backend replica today).

Implemented 2026-12-10. Decisions: Pi's `apiKey` is `!cat '<OPENAB_CREDENTIALS_DIR>/NGERTIIN_LLM_PROXY_TOKEN'` rather than `"$NGERTIIN_LLM_PROXY_TOKEN"`: OpenAB rewrites that file before every prompt, so a later turn's token reaches a Pi process spawned for an earlier one (the env var is only a fallback where no credentials dir exists). A proxied session gets no `auth.json` (Pi reads it before `models.json`, so a stored login would bill the wrong account), starts on the proxied provider, and the shim restarts Pi when a conversation gains or drops a key. Providers: `anthropic-api` → Pi `anthropic`, `openai-api` → Pi `openai` (`/v1`), `custom-openai` → a `custom-openai` provider (`openai-completions`) whose models are the connection's *Allowed models*, required at admission (`provider_models_required`). `muse-code` keys are refused on Pi (its API shape is unverified). The proxy takes the run token from `x-api-key` as well as `Authorization: Bearer`. Configured base URLs are checked with the BYOS outbound guard at save time and resolved, checked and pinned per request (`pinnedFetch`); production has no opt-out, so a LAN model server (Ollama, vLLM) cannot be an org API-key target. The org runtime gets `OPENAB_AGENT_COMMAND=node /opt/acp-shim.mjs pi` and no sign-in command; preflight requires a cloud-computer digest for it. UI (decided 2026-12-10): Pi is never shown for a key. The new-chat picker lists each usable key under its owner-given name, on every computer that runs Pi (org runtime, a member's Mac or cloud computer); the team runtime's own Pi is hidden, a member's own Pi stays listed for their own sign-in. Picking a key binds the conversation to that connection; the composer's separate provider picker is gone. Residual risk unchanged: an agent shell on the org runtime can read its own turn's token file, usable only while that run holds its lease. Accepted on the VPS 2026-12-10 with a `custom-openai` key. Changes from that pass: the org runtime is `org-runtime-<teamId>` and its agent is re-probed on boot; admission checks the key against the agent before the computer's sign-in; a bound key whose grant was removed fails with `provider_access_revoked` (chat, Routine, proxy); Pi's MCP servers use `exposure: "deferred"`, so the product tools are found through `tool_search` instead of declared on every call (~39k → ~8k input tokens for a one-line turn); pi-acp's startup update notice is patched out (`pi-acp/patch-adapter.mjs`, image and desktop bundle).

Accepted trade-off: Pi is deliberately minimal (read, bash, edit, write; no Claude Code subagents or plan mode). Claude Code, Codex and the other vendor CLIs run only with a member's own subscription on their own computer. Consequence for Q1: priority 2 (an org runtime signed in by an admin) no longer exists, because the org runtime runs only Pi with no sign-in command; org-owned work runs on an org API key, or on a member's own computer.

**Acceptance:** an admin adds an Anthropic key and an OpenAI key; member B (granted) runs a Pi turn on each through the org runtime, the usage view shows non-zero tokens per actor, and C (not granted) is refused; picking the key with a Claude Code or Codex agent is refused with `provider_harness_unsupported`; revoking B fails B's next turn with `provider_access_revoked`; `env` in B's agent shell shows no key or proxy token.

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
8. C4 API shapes not run on the VPS: an Anthropic key (Pi `anthropic-messages`) and an OpenAI key (Pi `openai-responses`) through the proxy, with usage per actor.
9. S1/S4 clean-VPS install: `./init-env.sh && ./preflight.sh && docker compose up -d` on an empty host, first admin, invite, member chats within 10 minutes. Release checklist item before others self-host.
10. P2 manual Mac checks: macOS permissions, the physical ⌘⇧. panic hotkey, and another member refused the Device Bridge.
11. S4 two-host topology (`docker-compose.runtime-host.yml`, org runtime behind TLS on a second host) has never been run.

## Delivery Order

1. **S1** `single_org` instance mode — done.
2. **S4** consolidation and operator docs — done.
3. **C1** cloud computer image and Docker Box backend — done, accepted 2026-12-10.
4. **C2** settings and composer — done, accepted 2026-12-10.
5. **C3** remove the subscription `ProviderConnection` path (S2 subscriptions, S3) — done, accepted 2026-12-10.
6. **C4** optional org API key path — done, accepted 2026-12-10 (`custom-openai`).
7. **Later** SaaS `multi_tenant` add-ons.

Each phase closes only after its acceptance runs on the VPS (sign in → turn → idle → wake), not on unit tests alone: the S2/S3 path passed its unit tests and failed its first real sign-in.
