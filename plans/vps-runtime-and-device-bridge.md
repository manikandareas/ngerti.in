# VPS Runtime, Provider Sharing, and Desktop Device Bridge Plan

Status: **Approved architecture and implementation plan** (decisions Q1–Q5 confirmed and locked on 2026-12-07; ready for phased P0–P4 execution).

## Objective

Evolve Ngertiin's Computer and Runtime architecture from a laptop-bound execution model into a **VPS-first always-on runtime with an optional lightweight Desktop Device Bridge**:

1. **Always-on VPS execution:** Operators/organizations deploy the Ngertiin Control Plane together with always-on VPS runtimes so **Proactive work, Routine, Goals, and Bots** run 24/7 even when user laptops are closed.
2. **Zero-install org member onboarding:** Organization members sign in from Web, Mobile, or Desktop App and immediately use authorized Org VPS Providers and runtimes without installing local runtimes or managing local AI provider logins.
3. **Decoupled AI Provider sharing (Subscription-first + API Key):** Separate `ProviderConnection` access from `Computer` access. Support **Subscription** harnesses (Codex, Claude Code, OpenCode, Pi via ACP) as the primary shared/org workload path alongside **API-Key** providers (including Muse Code API-key mode), with per-member sharing (`everyone` or selected users/roles) and **Personal BYOK Providers**.
4. **Thin Desktop Client + Optional Device Bridge:** Desktop App defaults to a lightweight client. Users optionally enable **Device Bridge** mode so a VPS-hosted agent can drive local **Computer Use (`local_cua`)**, **local browser**, or **local files** (e.g., macOS native/simulator E2E testing) without running a full local AI runtime. Full Local Runtime remains opt-in for zero-trust local execution.
5. **Cleaner UX and targeted technical foundation:** Consolidate fragmented Computer/Runtime settings and terminology, make task/project agent selection context-aware, and replace fragile `local_*` composite string IDs with opaque IDs and structured references.

---

## Locked Decisions and Invariants

### Product & Architecture Decisions (2026-12-07)

| Area | Decision |
| :--- | :--- |
| **VPS Runtime Isolation (Q1)** | **Phased hybrid:** P0–P1 introduces an **Org/Team VPS Runtime** for shared org workloads (explicitly scoped as shared team execution, not private multi-user OS isolation). P3 adds **Per-User Isolated VPS Containers** for Personal Providers and private coding workspaces. |
| **Primary Org Provider Mode (Q1)** | **Subscription-first** for shared org workloads (Codex/ChatGPT primary, Claude Code / OpenCode / Pi via ACP), while **API-Key** providers remain first-class supported. |
| **Desktop App Role (Q2)** | **Thin Client by default** + **Optional Lightweight Device Bridge** (`local_cua`, `local_browser`, optional local files/exec) + **Opt-in Full Local Runtime**. Do **not** bundle full MongoDB/Redis/RustFS server inside the standard Desktop App; self-hosted server remains a Docker/CLI deployment path. |
| **Provider Sharing & Storage Architecture (Q3 — Locked)** | **Unified `ProviderConnection` entity with dual execution backing:** (a) **Subscription connections** run in dedicated isolated credential homes/slots per connection (per-org slot in P1; per-user container volume in P3) authenticated via browser OAuth/device-code relay; (b) **API-Key connections** are encrypted in the control plane and served via a **Scoped LLM Credential Proxy** using short-lived per-run tokens (raw keys never enter runtime env). |
| **Technical Refactor Scope (Q4)** | **Targeted foundation refactor:** Include opaque IDs + structured references, unified Computers/Providers UX & terminology, and Device Bridge capability separation. Defer Redis Pub/Sub data-plane replacement, POSIX `sh -c` → typed Windows RPC migration, and legacy Electron cleanup to separate follow-up tracks. |
| **Offline Local Device Behavior (Q5)** | Default **Routine** and **Goals** to VPS Runtime. If a user explicitly targets a local laptop that is offline, preserve **fail-fast (`runtime_offline`)** and display a proactive UX warning during Routine setup (no deferred local queue in this scope). |

### Non-Negotiable Repository Invariants

- **Single application lifecycle:** Ngertiin control plane owns identity, admission, queue, persistence, events, scheduling, cancellation intent, and recovery. Harnesses own inner model/tool loops; adapters own protocol/process/capability/native-session binding.
- **Protocol alignment:** Codex/ChatGPT, Claude Code, OpenCode, and Pi use **ACP**. Muse Code retains **SDK/MSP** in API-key billing mode (Muse subscription remains unverified).
- **Strict auth/billing separation:** Never silently switch subscription billing to API-key billing, Org provider to Personal provider, or an offline Computer to another machine.
- **Server-validated authorization:** Recheck org membership, `ProviderGrant`, `DeviceGrant`, and capability flags on admission and before every tool/turn/routine dispatch.
- **Honest security boundaries:** Shared Org VPS Runtime (P1) must **never** claim multi-user private OS isolation; private user files and personal subscription credentials require separate execution domains (P3 Per-User Containers or opt-in Local Runtime).
- **Private Device Bridge:** An org member's Desktop Device Bridge is strictly private to its owner's sessions and never auto-shared with other org members.
- **Scope boundary:** Conversation sharing, Group Chat (`channel`), and Team-Owned Bots are explicitly deferred to a separate session and plan.

---

## Target Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients (No Runtime Required)"]
    Web["Web / Mobile Client"]
    Desktop["Desktop App (Thin Client)"]
  end

  subgraph Bridge["Optional Local Modes on User Mac"]
    DevBridge["Device Bridge (Lightweight)<br/>local_cua · local_browser · local_files"]
    FullLocal["Full Local Runtime (Opt-in)<br/>Zero-trust local harness + local repo"]
  end

  subgraph VPS["VPS / Self-Hosted Stack (24/7 Always-On)"]
    CP["Control Plane (Backend + Mongo + Redis + RustFS)<br/>Auth · Grants · Schedules · LLM API-Key Proxy"]
    OrgRT["P1: Org VPS Runtime (Shared Team)<br/>Isolated Subscription Slots + Headless Browser"]
    UserRT["P3: Per-User VPS Sandbox (Docker)<br/>Personal Subscription + Private Workspaces"]
  end

  Web -->|"HTTPS / SSE"| CP
  Desktop -->|"HTTPS / SSE"| CP
  Desktop -.->|"Opt-in toggle"| DevBridge
  Desktop -.->|"Opt-in toggle"| FullLocal
  DevBridge -->|"Reverse Tunnel (capabilities: cua, browser)"| CP
  FullLocal -->|"Reverse Tunnel (full harness)"| CP
  CP -->|"Dispatch + Per-Run Proxy Token"| OrgRT
  CP -->|"Dispatch + Per-Run Proxy Token"| UserRT
  OrgRT -.->|"local_cua / local_browser call frame"| CP
```

---

## Phase P0 — Foundation: Opaque Identity, Decoupled Provider Model, and Computers UX

Goal: Establish clean data contracts and remove UI/terminology friction before adding VPS provider slots and Device Bridge modes.

### P0.1 — Opaque Runtime & Execution Target Identity
- [x] Introduce stable opaque UUIDs (`runtimeId`, `computerId`, `providerConnectionId`) with structured reference fields (`{ kind, ownerId, teamId, deviceId, provider, providerConnectionId }`) across server models and API DTOs.
- [x] Add a backward-compatible resolver in `apps/server/src/lib/agent/devices/local-runtime/address.ts` so existing `local_<userId>_<deviceId>[_<provider>][_<instanceId>]` records in MongoDB continue resolving cleanly without destructive migration.
- [x] Remove hardcoded provider regex parsing (`LOCAL_ID`) from `apps/web/src/lib/agentName.ts` and read structured metadata returned by the runtime/computer catalog API.
- [x] Keep `runtimeMatchesProjectComputer` (`apps/server/src/lib/agent/projects/computer.ts`) working against structured `computer: { ownerId, deviceId }` references.

### P0.2 — First-Class `ProviderConnection` & `ProviderGrant` Registry
- [x] Add MongoDB collection `agent_provider_connections` with indexes on `{ teamId, scope, ownerId, archivedAt }` and `{ _id, teamId }`:
  - `connectionId` (opaque UUID)
  - `teamId`, `ownerId` (creator/owner), `scope`: `'org' | 'personal'`
  - `provider`: `'codex' | 'claude-code' | 'opencode' | 'pi' | 'muse-code' | 'openai-api' | 'anthropic-api' | 'custom-openai'`
  - `billingMode`: `'subscription' | 'api_key'`
  - `backing`: `'vps_org_slot' | 'vps_user_sandbox' | 'control_plane_proxy' | 'local_device'`
  - `label`, `status` (`'ready' | 'sign_in_required' | 'rate_limited' | 'disabled' | 'revoked'`)
  - `access` (for `scope === 'org'`): `{ everyone: boolean, userIds: string[], managerIds: string[] }`
  - `limits` (optional): `{ allowedModels?: string[], maxMonthlySpendUsd?: number, maxDailyRuns?: number }`
  - `encryptedSecret` (envelope-encrypted via `DATABASE_CREDENTIAL_ENCRYPTION_KEY`, populated only for `billingMode === 'api_key'`)
  - `slotRef` (for subscription slots: `{ hostId, slotId, accountLabel, planLabel, lastVerifiedAt }`)
- [x] Implement server-side authorization helper `requireProviderAccess(actorId, teamId, connectionId, needed: 'use' | 'manage')`:
  - `scope === 'personal'`: strictly `actorId === connection.ownerId` (even team admins cannot use another member's personal provider).
  - `scope === 'org'`: owner, managers, or users granted via `everyone` / `userIds` (rechecked against active team membership).
- [x] Add CRUD & grant endpoints under `apps/server/src/routes/agent/routes-providers.ts`:
  - `GET /teams/:teamId/providers` (returns visible Org connections the user may use/manage + user's own Personal connections)
  - `POST /teams/:teamId/providers` (create Org or Personal connection)
  - `PATCH /teams/:teamId/providers/:connectionId` (rename, limits, model allowlist, disable/enable)
  - `PUT /teams/:teamId/providers/:connectionId/access` (share Org connection with `everyone` or specific `userIds` / `managerIds`)
  - `DELETE /teams/:teamId/providers/:connectionId` (revoke/remove; immediately blocks subsequent turns while preserving conversation transcripts)
- [x] Record audit log entries on every provider grant change, revocation, and sign-in/sign-out.

### P0.3 — Unified Computers & Providers UX Simplification
- [x] Consolidate settings navigation (`apps/web/src/views/settings/settingsNav.ts`):
  - Merge fragmented `This computer → Local exec / Local runtime` controls into a single coherent **Computers** surface (with a dedicated **This computer** card when running in Desktop App) and move low-level technical flags under an **Advanced** disclosure.
  - Add a dedicated **AI Providers** settings section separating **Team / Org Providers** (with *"Share with..."* member picker) and **My Personal Providers**.
- [x] Standardize user-facing vocabulary across pickers, banners, and settings (`apps/web/src/components/agent/panel/agentBannerCopy.ts`, `RuntimeSelector.tsx`, `boxPresentation.ts`):
  - **Computers:** `VPS (Team)` · `My VPS Sandbox` · `This computer` · `Other computers`
  - **Providers:** clearly badge source & billing (`Codex · Org Shared (Subscription)` vs `Codex · Personal (Subscription)` vs `OpenAI · Org Shared (API Key)`).
  - Remove raw internal terms (`box`, `local exec`, `runtime instance`, `host`) from primary user-facing copy.
- [x] Make the Task composer **context-aware**:
  - Inside a **Project**, automatically pin/lock the Computer to the Project's bound Computer and let the user pick only eligible **AI Providers / Models** (preventing wrong-computer selection errors before submit).
  - For standalone Tasks/Routines, default to the available **VPS Runtime** rather than a sleeping laptop.

**P0 Acceptance Criteria:**
- Existing `local_*` conversations, Bots, and Projects remain readable and runnable with zero data loss.
- Admin creates an Org Provider connection, shares it with User A only, and confirms User A sees and can select it while User B receives `403/404` on direct API access.
- Settings shows one unified Computers page and one AI Providers page with clean non-technical labels.

---

## Phase P1 — Always-On Org VPS Runtime (Subscription-First + API Key Proxy)

Goal: Enable a single-host VPS deployment (`deploy/production/`) to run 24/7 shared org workloads with Subscription harnesses as the primary path, API-key proxy as the secondary path, and zero-install onboarding for org members.

### P1.1 — Production Org VPS Runtime Profile
- [x] Extend `deploy/production/docker-compose.yml` with an explicit `org-runtime` profile (distinct from `single-owner-runtime` and never attached to the internal `data` network containing MongoDB/Redis):
  - Runs non-root OpenAB/ACP host daemon connected to the control plane over the internal network using a scoped VPS host credential.
  - Enforces container resource limits (`mem_limit`, `cpus`, `pids_limit`) so heavy agent jobs cannot starve MongoDB/Redis/Backend.
  - Mounts persistent volumes: `org-runtime-providers` (isolated per-connection credential homes) and `org-runtime-workspaces` (shared team repos/worktrees).
  - Includes headless Chromium/Playwright capability for web E2E testing directly inside the VPS without touching any user laptop.
- [x] Update `deploy/production/init-env.sh`, `preflight.sh`, and `healthcheck.sh` to validate optional `org-runtime` configuration and report runtime readiness via `/health/ready`.

### P1.2 — Subscription-First Harness Slots on Org VPS Runtime
- [x] Implement **Provider Slot Isolation** in the VPS runtime host:
  - Each Org Subscription `ProviderConnection` gets an isolated credential home directory (`/var/lib/ngertiin/providers/<connectionId>/home`, mode `0700`, files `0600`).
  - When dispatching a turn on connection `X`, the ACP adapter spawns/attaches with `HOME` / provider config paths scoped exclusively to slot `X` — never inheriting another connection's auth directory.
  - Enforce that agent shell/workspace tools execute with a separate workspace `HOME` / working directory so agent bash commands cannot read `/var/lib/ngertiin/providers/*` (isolated UID/GID or unprivileged wrapper for tool execution vs credential-holding ACP adapter process).
- [x] Implement **Headless Browser Sign-In Relay** for Org Subscription connections:
  - Admin/Manager clicks **Sign in** on an Org Subscription connection (Codex device-code primary; Claude Code / OpenCode / Pi OAuth flow) from the Web UI.
  - Control plane streams device-code / auth URL from the VPS runtime slot to the Admin's browser, tracks completion, and updates `slotRef` status + plan metadata.
- [x] Add **Shared Subscription Transparency & Concurrency Guard**:
  - Surface clear UI notice when sharing a Subscription connection with multiple org members (explaining shared rate limits and provider ToS responsibility).
  - Track active concurrent turns per subscription slot, expose live quota/rate-limit state (`rate_limited` with `resetsAt`), and never fall back to another connection when rate-limited.

### P1.3 — Scoped LLM Credential Proxy for API-Key Providers
- [x] Add an internal control-plane proxy endpoint (`/internal/llm-proxy/:provider/*`) authenticated by a **short-lived per-run JWT** minted by the backend when admitting a turn:
  - Token claims: `{ runId, teamId, actorId, connectionId, allowedModels, exp }`.
  - Backend proxy verifies signature, rechecks `requireProviderAccess`, checks spend/daily limits, decrypts the stored API key in memory, forwards the request upstream, and records token/cost usage against `(teamId, actorId, connectionId)`.
  - Raw API keys are **never** written to VPS runtime disk or injected into container environment variables.
- [x] Support OpenAI API, Anthropic API, Muse Code (API-key mode), and custom OpenAI-compatible endpoints through this proxy.

### P1.4 — Always-On Routine, Goals & Zero-Install Org Member Flow
- [x] Update Routine and Goal creation flows (`apps/server/src/routes/agent/trigger-run-execute.ts` and Web Routine UI):
  - Default target execution to an active **Org VPS Runtime** + user's authorized Provider Connection.
  - If a user explicitly binds a Routine to a personal laptop (`This computer` / `Other computer`), show a clear inline warning: *"This computer may sleep when closed. For 24/7 schedules, choose a VPS runtime."* Keep fail-fast `runtime_offline` behavior if offline when triggered.
- [x] Update post-login onboarding for new org members:
  - When an Org VPS Runtime and at least one granted Org Provider are online, skip mandatory Mac pairing and land the member directly in a ready-to-chat workspace on Web/Mobile/Desktop.

**P1 Acceptance Criteria:**
- Clean VPS deployment with `--profile org-runtime` starts healthy; Admin signs into Codex (Subscription) via browser device-code flow and optionally adds an Anthropic/OpenAI API key.
- Admin shares the Org Codex Subscription with User A and User B (not User C). User A signs in on Web only (no Desktop App, no Mac paired), runs a Task and a scheduled Routine at +2 minutes, and receives real streamed output while User A's laptop is disconnected.
- User C cannot see or dispatch against that Org Provider. Revoking User A's grant immediately causes User A's next turn and next Routine firing to fail explicitly with `provider_access_revoked`.
- Inspecting `env` and filesystem from inside an agent shell turn on the VPS runtime cannot reveal any raw API key or another connection's credential files.

---

## Phase P2 — Desktop Thin Client & Lightweight Device Bridge (VPS Brain → Local Computer Use)

Goal: Make the macOS Desktop App lightweight by default, introduce an explicit **Device Bridge** mode so VPS-hosted agents can drive local GUI/browser/files for E2E testing, and keep Full Local Runtime strictly opt-in.

### P2.1 — Desktop Execution Modes (`apps/desktop/src-tauri/`)
- [ ] Introduce a persistent per-account Desktop mode preference in `apps/desktop/src-tauri/src/local_runtime.rs` & tray menu (`tray_menu.rs`):
  1. **`client_only` (Default when VPS runtime is available):** Pure thin client. Does **not** spawn bundled `node` / `openab` / local harness daemons; minimal RAM/CPU footprint.
  2. **`device_bridge` (Opt-in lightweight companion):** Opens a single authenticated reverse tunnel advertising **bridge capabilities only** (`capabilities: ['cua', 'local_browser', 'local_files?']`, `harnessHost: false`). No AI provider credentials live on the Mac.
  3. **`full_local_runtime` (Opt-in):** Runs the full local harness runtime (Codex/Claude/OpenCode/Pi locally) for zero-trust local credentials or offline-capable local coding.
- [ ] Prevent Desktop + CLI `deviceId` collisions: detect active local CLI credential/tunnel and surface a clear status choice instead of silently kicking the other off with `TUNNEL_CLOSE_SUPERSEDED`.

### P2.2 — Capability-Scoped Tunnel & Strict Owner Privacy
- [ ] Extend device tunnel handshake (`apps/server/src/lib/agent/devices/local-runtime/protocol.ts` and `holder.ts`) to advertise explicit `mode` (`'bridge' | 'full_runtime'`) and `capabilities` (`'cua' | 'browser' | 'files' | 'exec' | 'harness'`).
- [ ] Enforce strict **Device Bridge privacy** in `apps/server/src/lib/agent/devices/box-access.ts` and `preview-tools/device-tool.ts`:
  - A `device_bridge` device is **strictly private to its `ownerUserId`** — cannot be granted to other org members and is never listed as a shared team Computer.
  - Only sessions whose `actorId === device.userId` (and matching `teamId`) may invoke `local_cua`, `local_browser`, or `local_files` over that bridge.

### P2.3 — Hardened Remote Computer Use (`VPS Runtime → Desktop Bridge`)
- [ ] Connect VPS Runtime turns to the owner's active Desktop Bridge via existing `local_cua` (`apps/server/src/lib/claude-code-preview/preview-tools/local-cua.ts`) and `local_browser` (`device-tool.ts`) dispatch:
  - When a user asks a VPS-hosted agent to run E2E tests against a local macOS app, iOS Simulator, Tauri app, or VPN-gated local browser, the VPS runtime invokes `local_cua` / `local_browser` → Control Plane validates owner & capability → routes frame over the owner's Device Bridge tunnel → Desktop executes and returns screenshot/DOM/result back to the VPS runtime.
- [ ] Implement mandatory Desktop safety UX for remote control:
  - **Per-app approval card** (reusing `approveAppForComputerUse`) before touching any native macOS app for the first time in a session.
  - **Persistent native HUD/tray indicator** while a remote VPS agent holds a `local_cua` foreground input lease (*"Remote agent controlling this Mac — Press ⌘⇧. to stop"*).
  - **Local Panic / Emergency Stop hotkey** in Tauri (`apps/desktop/src-tauri/`) that immediately kills the active `cua` stream on the Mac and emits an explicit `user_local_stop` frame back to the VPS run.
  - **Tool guidance in agent system instructions:** Prefer headless browser inside the VPS for standard web E2E tests; use `local_cua` / `local_browser` on the user's Mac only when local GUI, native apps, simulators, or local network access is required.

**P2 Acceptance Criteria:**
- Launching Desktop App in `client_only` mode consumes no local `node`/`openab` child processes while fully operating VPS Tasks, Bots, and Routines.
- Toggling on **Device Bridge** exposes `local_cua` and `local_browser` exclusively to the owner's VPS turns.
- A VPS-hosted Codex agent successfully drives a local macOS app E2E step on the owner's Mac via `local_cua` after explicit per-app approval, displays the native control indicator, and halts immediately when the local Panic Stop hotkey is pressed.
- Another org member in the same team cannot see or invoke the owner's Device Bridge.

---

## Phase P3 — Per-User Isolated VPS Sandboxes & Personal BYOK Providers

Goal: Deliver true multi-user execution privacy on a shared VPS so individual org members can run **Personal Subscription** and **Personal API-Key** providers 24/7 on the VPS without cross-user data or credential exposure.

### P3.1 — Per-User VPS Sandbox Orchestrator
- [ ] Add a lightweight container orchestrator service/module for VPS deployments (Docker Engine API over scoped socket proxy, never exposed to runtime containers):
  - Provisions one isolated non-root container + dedicated persistent volume per `(teamId, userId)` on first use (`ngertiin-sandbox-<hash>`).
  - Enforces strict isolation: separate Linux namespaces, dropped capabilities (`--cap-drop=ALL`), read-only rootfs where feasible, no access to `data` network (Mongo/Redis) or other users' volumes, per-user CPU/RAM/disk quotas.
  - Supports **idle auto-pause** (stop container after configurable inactivity, preserving volume) and **automatic wake on demand** when a Task or Routine targets that user's sandbox.

### P3.2 — Personal Providers (BYOK) on VPS & Zero-Trust Local Parity
- [ ] Enable `scope: 'personal'` Provider Connections backed by:
  - **`vps_user_sandbox` (Personal Subscription):** User authenticates Codex / Claude Code / OpenCode / Pi via browser device-code/OAuth directly into their own isolated VPS container volume. Credentials are unreachable by other org members and by the shared Org VPS Runtime.
  - **`control_plane_proxy` (Personal API Key):** User saves personal API keys encrypted in the control plane; usable from their VPS sandbox (and Org runtime if permitted) via the Scoped Credential Proxy with strict `actorId === ownerId` enforcement.
  - **`local_device` (Zero-Trust Personal):** User enables `full_local_runtime` on their Mac if they do not want personal credentials stored on or routed through the org's VPS at all.
- [ ] Enforce explicit connection identity across Tasks, Projects, and Routines:
  - Always display provider ownership badge (`Org Shared` vs `Personal`).
  - Never silently switch from an exhausted Org Provider to a user's Personal Provider (or vice versa).
  - Removing a user from an organization immediately revokes their Org Provider grants, halts their per-user sandbox, and queues volume retention/cleanup per org policy.

**P3 Acceptance Criteria:**
- User A and User B each run Personal Codex Subscription turns and private Git repositories in their own VPS sandboxes simultaneously; neither container can inspect the other's processes, network, files, or auth tokens.
- User A's Personal Routine wakes User A's paused VPS sandbox on schedule, completes using User A's Personal Provider, and re-pauses after idle timeout.
- When User A's Personal Provider quota is exhausted, Ngertiin stops with an explicit quota error and does **not** fall back to the Org Provider.

---

## Phase P4 — Production Consolidation: Single Default VPS Runtime (Retire `--profile`)

Goal: Once **P1–P3** are complete and verified mature (isolated org provider slots, API-key proxy, Desktop Device Bridge, and per-user VPS sandboxes), promote the VPS runtime to the **single default production deployment topology** so operators run `docker compose up -d` with no `--profile` flag required.

### P4.1 — Promote `runtime` to Default Service & Retire Legacy Profiles
- [ ] Gate: P1, P2, and P3 acceptance criteria must all pass before removing the rollout gate.
- [ ] In `deploy/production/docker-compose.yml`:
  - Remove `profiles: ['org-runtime']` so the hardened VPS `runtime` service starts automatically under plain `docker compose up -d` for both solo self-hosters and organizations.
  - Retire the legacy `single-owner-runtime` profile after verifying solo self-hoster parity (isolated provider slots, headless browser, and per-user sandbox support strictly supersede it).
- [ ] Guarantee **secure-by-default** startup:
  - Container boots with zero pre-enabled providers or grants until an Admin explicitly signs in / creates a `ProviderConnection` and assigns grants via UI.
  - Default resource limits (`cpus`, `mem_limit`, `pids_limit`) remain enforced via `.env`-overridable defaults, and runtime stays isolated from the internal `data` network (MongoDB/Redis).

### P4.2 — Advanced Split-Topology Overlay & Operator Docs
- [ ] For advanced deployments that run Control Plane and Worker Runtimes on separate hosts, provide an explicit opt-out overlay (e.g., `deploy/production/docker-compose.control-plane-only.yml`) rather than forcing `--profile` on standard single-host setups.
- [ ] Update `deploy/production/init-env.sh`, `preflight.sh`, `healthcheck.sh`, `deploy/production/README.md`, and `apps/docs/self-hosting/deployment.mdx` so standard deployment is documented as a single default `docker compose up -d` flow.

**P4 Acceptance Criteria:**
- A clean Linux VPS host running `./init-env.sh && ./preflight.sh && docker compose up -d` (with no `--profile` flag) brings up Control Plane + hardened VPS Runtime healthy and ready, with zero active providers until configured by an Admin.
- Both a solo self-hoster and a multi-user org complete onboarding on this single default topology without touching legacy `single-owner-runtime` or `--profile org-runtime`.
- `./healthcheck.sh` and `/health/ready` verify both control plane and default VPS runtime readiness cleanly.

---

## Deferred / Separate Follow-Up Tracks (Out of Scope Here)

1. **Conversation Sharing, Group Chat (`channel`), and Team-Owned Bots:** Separate brainstorming and implementation plan (addressing `owner_removed` bus factor and team-owned bot identity).
2. **Typed Host RPC for Project Workspaces:** Replace POSIX `sh -c` commands in `apps/server/src/lib/agent/projects/host.ts` and `operations.ts` with typed host RPC methods to unlock native Windows support and remove 1MB stdout/shell-quoting constraints.
3. **Tunnel Data-Plane Upgrade:** Move high-throughput stream relay off fire-and-forget Redis Pub/Sub (`apps/server/src/lib/agent/devices/local-runtime/stream-relay.ts`) to Redis Streams or direct replica-to-replica routing with backpressure.
4. **Legacy Electron Removal:** Clean up `apps/web/electron/` local-runtime remnants once Tauri desktop distribution and Device Bridge parity are complete.

---

## Suggested Delivery Order & Milestones

1. **Milestone 1 (P0):** Opaque IDs + `ProviderConnection` / `ProviderGrant` backend & UI + unified Computers/Providers Settings & terminology cleanup.
2. **Milestone 2 (P1):** Org VPS Runtime Compose profile + Subscription-first isolated slots + API-Key Credential Proxy + Routine VPS defaulting + zero-install org member onboarding.
3. **Milestone 3 (P2):** Desktop App `client_only` default + lightweight `device_bridge` mode + hardened remote `local_cua` / `local_browser` with native HUD & local Panic Stop.
4. **Milestone 4 (P3):** Per-user isolated VPS Docker sandboxes + Personal BYOK Providers (Subscription & API Key) + auto-pause/wake lifecycle.
5. **Milestone 5 (P4):** Promote hardened VPS runtime to the sole default `docker compose up -d` service, retire `--profile org-runtime` and legacy `single-owner-runtime`, and update operator scripts/docs.
