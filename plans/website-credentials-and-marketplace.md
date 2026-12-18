# Website credentials and Marketplace implementation plan

**Status — development implementation, 18 December 2026.** Ngertiin baseline `b84c1a84`. Per-use approval and credential isolation are mandatory.

**Outcome.** A person saves a website login once, reviews each request to use it in chat or Inbox, and lets a Bot finish the approved work without learning either login field. A person looking for GitHub, Google or another app connection starts in Marketplace.

**First usable slice.** On a development Mac, save a disposable login for a controlled HTTPS site. Ask a Bot to retrieve a report. Deny the first request and verify no login occurs. Start a new request, approve once from Inbox, confirm a single login, retrieve the report and end the isolated session. Repeat after restart and check the journal for secret exposure.

## Product decisions

| Area | Direction | Status |
| --- | --- | --- |
| App connections | Manage Google, GitHub and other integrations in Marketplace alongside Composio and MCP. | Requested |
| Website credentials | Save the website URL, username or email, and password for later automation. | Requested |
| Human approval | Require explicit approval whenever a Bot wants to use a saved credential, including automated work. Saving grants no permission to use it. | Required |
| Credential isolation | Only trusted native code may collect, retrieve and submit a full username, email, password or verification code directly to the verified destination. Never send any of them to an LLM, agent, subagent or harness. | Required |
| Approval UI | Reuse the existing human-in-the-loop experience in chat and Inbox. Offer Allow once and Deny. | Implemented for private requests |
| Navigation | Give Credentials its own Personal settings entry. Keep Security focused on Ngertiin sign-in. | Implemented |
| Storage | Start with device-bound macOS Keychain entries and server-side metadata. | Implemented for Apple silicon Mac clients |
| Session reuse | End access with the approved work. Require fresh approval for a new task or Routine occurrence even if cookies survive. | Implemented for the report adapter |
| Scope | Start with owner-only website logins. Keep app connections and AI provider keys separate. | Owner, workspace and device scoped |

The user's approval requirement in their own words follows.

> Nah, namun perlu approval juga, jadi ada human in the loop. Misalnya buat pengen gunain kredensial yang udah tersimpan, tetap muncul approval juga seperti yang sudah-sudah ya untuk menggunakannya.

> Oh iya, bisa nggak pada plan pastikan agar kredensial seperti username, password itu tidak dikirim ke LLM ataupun agent ataupun harness, namun langsung diinputkan ke tempat yang perlu diinputkan, misalnya pada computer use, pada browser, dan lain-lain.

> Lanjutkan plan dan implementasi dengan isolasi wajib

### Mandatory isolation for every input surface

- The owner enters login values in a trusted native prompt. The renderer and server receive only safe metadata. An approval authorizes one native operation and never releases a value, file, read capability or reusable browser session.
- A browser, Computer Use or other integration must have a trusted adapter for the exact destination. It verifies the site, frame, form and submit destination or the native application identity, window and field before use. Only that adapter may transfer values directly from secure storage. An agent-supplied selector, script, command, keystroke sequence or clipboard paste cannot carry a credential.
- Keep both login fields, codes, cookies and tokens out of the LLM, agent, subagent and harness at every step. This includes tool parameters and results, prompts, memory, screenshots, DOM and accessibility observations, network captures, runtime files, environment variables, traces, logs, notifications and exports. Apply this to redirects and post-login pages that echo the account. Release only a validated task result and a sanitized status.
- Fail closed before retrieving the secret if isolation, the foreground input lease or the verified destination is lost. Stop further input on any change. The owner can sign in manually in a separate private context. A shared tab or accessible desktop is never a fallback for saved login values.
- Test each adapter with distinct, disposable username and password markers. Check both positive and refused flows, including concurrent observation, cancellation, retries and reconnects. An adapter remains disabled until its own isolation is verified.

### Development scope and defaults

1. A login belongs to one owner, backend, workspace, desktop profile and device. The owner can have several matching accounts. No administrator or teammate can read another person's vault, pending requests, reports or event history.
2. Pending requests expire after 24 hours. Allow once grants up to 60 seconds for a single operation, including additional steps. Stop immediately revokes unused approval. If transmission may have started, keep the stop intent and reconcile the receipt. After expiry, allow 60 seconds for a receipt without any right to send more input. If no receipt arrives, record an unknown outcome on the next sweep. Never replay a submission.
3. Reconnect requires the same active sign-in session, device, work, account version and verified document. A new task or Routine occurrence needs a new decision. Overlapping requests for the same Routine are skipped while one is open. A pending request does not hold a model turn or the input lease.
4. The owner sees the latest 100 events and up to ten validated reports. The owner's JSON export contains only event types, times and correlation IDs. No workspace-wide event counts or personal destinations are published. A production retention period has not been set.
5. V1 can save logins for HTTPS sites. Automated submission is disabled by default and limited to the exact configured attendance portal below. Unsupported sites require manual sign-in on a separate, private device. The Bot never receives that session.

### Supported operation and deployment boundary

- Saving and replacing a login requires the native Apple silicon Mac client. The editor accepts public metadata only. AppKit collects both values in secure fields with secure keyboard input, no clipboard shortcuts and no exposed accessibility value. Losing foreground focus cancels the prompt. An active or intervening Ngertiin Computer Use lease invalidates the operation. A running local agent alone does not block storage. The trusted OS, application binary and user account remain prerequisites. This does not protect against a compromised OS or privileged process.
- Ordinary clients can store logins, inspect presence and remove entries. They never advertise a portal, fetch a saved username or password, or submit login fields. Browsers and outdated clients can open the metadata editor and see which client is required.
- For single-Mac development with disposable accounts on HTTPS 127.0.0.1 portals without secondary codes, set `NGERTIIN_SAME_DEVICE_CREDENTIALS=1` and the exact report URL. With the local Acme portal running, `bun run dev:acme` selects its loopback URL and public mkcert CA. Each approved request also requires fresh macOS owner authentication. An active or intervening Computer Use lease blocks submission. This mode does not isolate the account from a malicious process running as the same OS user. Dedicated mode takes precedence when both flags are set.
- For isolated automated sign-in, use a dedicated arm64 macOS development client whose OS account, Keychain, display, files and processes are inaccessible to all agents and harnesses. Keep the execution host separate. Do not provision a shared workstation. A process list is an additional refusal check and cannot establish trust by itself.
- Provision only that debug client with `NGERTIIN_PRIVATE_CREDENTIAL_DEVICE=1`. It runs in client-only mode without a local runtime or file bridge. A known observer, active Computer Use, concurrent input, lost session or changed workspace prevents use. The flag alone is insufficient. Release builds and ordinary clients have no automated sign-in capability.
- Configure the same canonical `NGERTIIN_PROTECTED_REPORT_URL=https://<approved-host>/login` on the trusted client and a `NODE_ENV=development` server. The configured site must speak the [restricted portal protocol](../apps/desktop/src-tauri/src/website/report.rs). A native HTTPS client recognizes one exact form or a two-step variant, supports a native verification-code prompt, and reads four bounded attendance numbers. There is no page script, shared browser, arbitrary navigation, cookie handoff or reusable session. A different page, form, origin, redirect, challenge or extra response field fails closed. A failed or unknown result never authorizes a retry.
- The Bot's `website_sign_in` tool is available only for an eligible owner with a recent verified context. A single call with a purpose requests one login. Desktop supplies the protected context. Private Bot chats receive the approval card and result in the originating DM. The application binds the actual destination, requester and work. No account picker, secret-read tool, selector, file, code or cookie is exposed to the model.
- For rollback, unset the portal URL on the server and client and restart. The server rejects new claims and checks without the configured destination. Its startup sweep invalidates open grants and reconciles in-flight work. Keep the trusted device available to acknowledge any requested Keychain removals before deprovisioning it. Disabling the adapter preserves saved items and Marketplace connections.

## Navigation and user experience

| Surface | Responsibilities |
| --- | --- |
| Settings → Personal → Security | Signed-in devices, two-factor authentication and passkeys for Ngertiin |
| Settings → Personal → Credentials | Website logins, device availability, access history and revocation |
| Marketplace → Explore / Connected / Custom MCP | Discover apps, connect accounts, manage Personal and Workspace connections, configure MCP |
| Settings → AI Providers | Model provider subscriptions and API keys |
| Settings → Computers | Devices that execute work and their availability |

### Marketplace consolidation

Inventory providers by capabilities, connection method, identity, owner and workspace. Present each application once with the applicable account choices. Preserve the provider's actual behavior and permissions.

| Provider | Preserve during the move |
| --- | --- |
| GitHub | Personal OAuth authorship, GitHub App identity and repository-specific restrictions |
| Linear | Personal authorship and workspace integration identity |
| Gmail, Google Drive, Google Calendar | Workspace-specific Google OAuth grants or Composio, existing permissions and proactive delivery where applicable |
| Other catalog apps | Existing Composio accounts, scopes, reconnect and disconnect behavior |
| Custom MCP | Direct remote MCP connections and their existing authentication and scope |

Move discovery and management first. Keep existing grant IDs, callbacks, token refresh, account selection, Bot permissions and background jobs intact. A connected app is not an automatic grant to every Bot. Sharing a Bot never transfers the owner's personal account.

Show the connected account, scope, status and available actions. Surface the connection method where it affects behavior. Never silently exchange a personal identity for the workspace identity or switch providers. Keep workspace Google OAuth client administration in General and update its links and copy.

Route old Settings links, chat Connect cards, onboarding, search and OAuth return paths to the correct Marketplace entry. Remove the old Personal credentials tab only after these paths work. Existing users should not need to reconnect solely because the UI moved.

### Credentials list and editor

Follow the Members and AI Providers layouts. Use the existing shadcn-based controls, semantic colors and focus styles in Paper and Ink.

- Show Add credential, search, icon, display name, domain, masked username, device or availability, last used and an actions menu. Use a local icon fallback to avoid leaking private hostnames to an icon service. If the account hint would repeat either input in full, use a neutral mask or refuse the save.
- Support Edit, View activity, Disable, Enable and Delete. Confirm deletion. Distinguish disabled, device offline, missing secret, locked store and deleted states.
- Require Website URL, Username or email and Password. Derive an editable display name from the hostname. Show the normalized destination before saving. Accept multiple accounts per origin.
- Keep the password masked during entry. Edit by replacing it. Omit retrieval, copy and reveal of stored passwords in V1. Clear transient values on completion, cancellation or account change.
- Explain that every use needs approval. Keep saving and authorization separate, including when the editor was opened from a Bot request.
- Include empty, loading, no results, failure and retry states. Keep keyboard navigation and localized labels usable in narrow windows.

### Approval card and Inbox

Use one durable request for both surfaces. Show the requesting Bot, work or Routine, a short purpose, verified origin, masked account, device and the one-login limit. Render destination and account from trusted application data. Treat the Bot's reason as explanatory text only.

Example copy for an owner viewing a private request follows.

> **Sarah wants to sign in to Portal HR**<br>
> Download the December attendance report for your payroll review.<br>
> hr.company.com · v••• · MacBook<br>
> This approval covers one login attempt.<br>
> **Deny** · **Allow once**

Only the owner can choose an account and decide. The development adapter is unavailable in shared conversations. Any future integration with shared conversations must deliver sensitive details privately and expose at most a generic waiting status to others. Keep the request out of shared notifications, external chat integrations and other members' API responses.

| Scenario | Expected flow |
| --- | --- |
| One matching login | Show approval. After authorization, perform one protected login and resume the same work. |
| Several matching logins | Ask the owner to select one account on the approval card. Bind the decision to that exact account and version. |
| No matching login | Offer Add credential, Sign in manually or Cancel. Saving returns to an unapproved request. |
| Denied | Continue independent work or explain what remains blocked. Do not repeat the same request without a meaningful change or user instruction. |
| Password rejected | Report failure without exposing values. A retry requires fresh approval. |
| OTP, CAPTCHA, passkey or unsupported sign-in | Use the native code prompt for the exact supported challenge. Otherwise stop, tell the owner to sign in privately, and never infer success or share the session. Do not store verification codes. |
| Changed destination, account or device | Invalidate the request or grant. Show the updated context for a new decision. |
| Already authenticated | Check access to the session for this work. An existing browser cookie cannot authorize a new assignment. |

Approval permits authentication for the displayed purpose. Sensitive actions after login retain their own permission and approval requirements.

## Implementation references

The current implementation keeps website login data separate from app grants and from file-backed non-login inputs.

| Existing code | Reuse or change |
| --- | --- |
| [Settings navigation](../apps/web/src/views/settings/settingsNav.ts), [personal connections](../apps/web/src/views/cloud/PersonalConnection.tsx), [Marketplace catalog](../apps/web/src/views/cloud/composio-catalog.tsx) | Consolidate app discovery while preserving personal and workspace identity. |
| [Personal token routes](../apps/server/src/routes/personal-credential-tokens.ts), [proactive mail](../apps/server/src/lib/proactive-mail.ts) | Preserve owner, membership and conversation checks and existing delivery behavior. Never reuse an OAuth token handout for passwords. |
| [Pending decisions](../apps/server/src/lib/agent/db/pending-decision.ts), [decision answers](../apps/server/src/lib/agent/decision-answer.ts), [decision routes](../apps/server/src/routes/agent/routes-conversation-decisions.ts) | Reuse request visibility and wake-up behavior. Generic reply permissions cannot authorize a credential. |
| [Inbox items](../apps/web/src/views/inbox/inboxItems.ts), [secure input card](../apps/web/src/components/agent/panel/SecretCard.tsx) | Reuse card interaction and navigation. Current secret input writes runtime files. Keep persistent passwords out of this path. |
| [Browser tool](../apps/server/src/lib/claude-code-preview/preview-tools/local-browser.ts), [form fill](../apps/server/src/lib/claude-code-preview/preview-tools/local-browser-fill.ts) | Retain origin validation principles. The existing fill uses saved files and page JavaScript. It cannot establish the required password isolation on its own. |
| [Agent instructions](../apps/server/src/lib/agent/prompts/atlas-agent-system.md) | Use the report adapter only when available. Never request login fields in chat or runtime files. |
| [Native credential store](../apps/desktop/src-tauri/src/credential_store.rs) | Existing Keychain code handles Ngertiin renewal credentials. Use a separate service namespace and access policy for website logins. |
| [Trigger worker](../apps/server/src/lib/agent/trigger-worker.ts), [Audit log](../apps/web/src/views/AuditLogView.tsx) | Integrate durable continuation and redacted event history. Verify actual delivery and export behavior. |

## Architecture and trust boundaries

```mermaid
sequenceDiagram
    actor Owner
    participant Bot
    participant Server as Ngertiin server
    participant Desktop as Trusted desktop
    participant Store as macOS Keychain
    participant Site as Approved website
    Bot->>Server: Request sign-in for current work and tab
    Server->>Desktop: Verify device, browser context and actual origin
    Desktop-->>Server: Verified destination and context reference
    Server->>Owner: Private approval in chat and Inbox
    alt Denied or expired
        Server-->>Bot: Access unavailable
    else Allow once
        Owner->>Server: Approve selected account and version
        Server->>Server: Recheck permissions and atomically consume approval
        Server->>Desktop: Dispatch one bound operation
        Desktop->>Desktop: Verify live context, origin and login form
        Desktop->>Store: Read approved version locally
        Desktop->>Site: Perform protected sign-in
        Site-->>Desktop: Result or human verification
        Desktop-->>Server: Sanitized outcome and operation receipt
        Server-->>Bot: Resume with status and permitted typed result
    end
```

### Responsibilities

- **Server** owns identity, membership, access decisions, request state, scheduling, cancellation, audit and recovery. Derive Bot, owner, work and device bindings from authenticated context. Recheck them at dispatch.
- **Desktop** owns secure entry, Keychain access and the isolated HTTPS operation. Only the trusted native operation may retrieve the secret. Never expose a general read-password bridge to the renderer or agent.
- **Bot** can request a website sign-in for its current work and receive a sanitized result. It cannot enumerate the vault, choose another owner's credentials, supply arbitrary password targets or mint grants.
- **Web UI** can show safe metadata and approvals. On an unsupported client, direct the owner to the trusted device for secret entry. Never fall back to ordinary web storage.

### Native isolation probe

Apply these checks to each proposed adapter with disposable credentials and a controlled site. A failed browser check blocks that browser from handling saved credentials.

1. Identify the actual browser host, its process privileges, browser data stores and bridges. Verify that the Bot's terminal, arbitrary page evaluation, computer use and other sessions cannot access the protected operation or its cookies.
2. Use a clean browser context inaccessible to agent scripts before login. Protect the entire authentication flow, including redirects, frames, network observation, screenshots, accessibility reads and clipboard. Pausing observation after untrusted code has already run is insufficient.
3. Normalize scheme, hostname and port. Match exact HTTPS origins, verify the live document and form destination immediately before use, and reject unsupported redirects, embedded origins and ambiguous forms. Never authorize a lookalike domain or HTTP downgrade.
4. Keep secrets out of prompts, JavaScript supplied by the Bot, runtime files, process arguments, traces, recordings, crash reports and audit exports. Verify with unique synthetic markers.
5. Prove the Bot can retrieve the intended report through a constrained authenticated interaction without arbitrary access to session material. End or isolate that context on completion, cancellation, logout and revocation.
6. If the shared host or browser cannot enforce these boundaries, keep automatic login disabled for that environment. Preserve manual takeover. Record the missing isolation capability before expanding scope.

Do not claim multi-user isolation from folder prefixes or a shared privileged desktop. Require separate execution domains before enabling this feature across mutually untrusted users or organizations.

## Persistence and API

Use the current MongoDB backend for metadata and decisions. Store credentials separately in a device-local Keychain namespace scoped by backend, owner, workspace, device, credential ID and version.

| Record | Fields and invariants |
| --- | --- |
| `website_credentials` | ID, owner user ID, team ID, device ID, name, sanitized login URL, normalized origin, masked username, version, status, created/updated/last-used/deleted timestamps. Exclude password and full username. Strip URL userinfo, fragments and sensitive query data. |
| Native secret | Full username and password, bound to the matching metadata version. Never serialize into server documents, browser storage, chat or the model context. |
| `credential_access_requests` | Request ID, owner, team, Bot, conversation, originating run, durable work ID, optional Routine occurrence, device, browser context and document binding, verified origin, purpose, selected credential ID and version, status, decision actor, expiry, operation ID and outcome timestamps. |
| Decision projection | Reference to the authoritative request and safe status in chat and Inbox. Keep terminal decisions for audit after the open card disappears. |
| Execution receipt | Unique operation ID, device, state, timestamps and sanitized outcome. Persist enough information to reconcile reconnects and duplicate deliveries without replaying a login. |

Index owner/workspace/device/origin for matching, owner/status/expiry for pending requests and operation ID for deduplication. Allow several accounts per site. Enforce expiry during authorization even if background cleanup has not run.

For create and rotation, coordinate a staged native write and versioned metadata acknowledgment. Activate only matching versions. Reconcile orphaned writes after a crash. Disable access immediately on deletion or revocation, then confirm native removal when the device is reachable. Track pending cleanup explicitly. Do not report remote erasure until confirmed.

### Implemented routes

All routes below are relative to `/teams/:teamId` and require the owner's current human session and membership. CLI and agent tokens cannot use them. The [route handlers](../apps/server/src/routes/website-credentials.ts) reject unknown input fields. Native operations additionally require the enrolled device proof.

| Method and route | Purpose |
| --- | --- |
| `GET /website-credentials` | Search the owner's metadata and display availability, including pending physical removal. |
| `POST /website-credentials/sync` | Register or refresh a device, inspect item presence, reconcile removal and receive work references. |
| `POST /website-credentials/stage` and `/commit` | Coordinate creation or replacement of a versioned native item using metadata only. |
| `DELETE /website-credentials/:id` | Revoke access immediately and schedule physical removal. |
| `POST /website-credentials/:id/disable` or `/enable` | Change availability without reviving earlier approvals. |
| `GET /website-credentials/:id/activity` | Return one credential's redacted activity. |
| `GET /website-credentials/activity` and `/activity/export` | Return private recent activity and reports, or export allowlisted events only. |
| `GET /credential-access` | Project the same private open requests into chat, Home and Inbox. |
| `POST /credential-access/:id/approve` | Check owner, revision, device, context and account version before granting one attempt. |
| `POST /credential-access/:id/deny`, `/manual` or `/cancel` | Decline, close for private manual sign-in or request a stop. |
| `POST /credential-access/:id/claim`, `/check` or `/receipt` | Atomically claim, recheck or reconcile one device-bound operation. |

## Approval, cancellation and recovery

```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Approved: Owner allows once
    Pending --> Denied: Owner denies
    Pending --> Expired: Request timeout
    Pending --> Cancelled: Stop or revoke
    Approved --> Executing: Atomic claim
    Approved --> Expired: Grant timeout
    Approved --> Cancelled: Binding invalidated
    Executing --> Completed: Login confirmed
    Executing --> Failed: Rejection confirmed
    Executing --> Unknown: Outcome uncertain
    Unknown --> Completed: Success reconciled
    Unknown --> Failed: Failure reconciled
```

- A generic chat message, generic decision endpoint, teammate, workspace administrator, model-generated answer or notification action cannot substitute for the owner's explicit decision. Guard answer, resolve, dismiss, update and bulk pathways server-side.
- Simultaneous decisions use an atomic expected-state and version check. Only one decision wins. Reflect the outcome in all clients. Make duplicate network delivery harmless.
- Claim an approved grant once before native use. Bind it to one immutable operation. Recheck active membership, work, version, device, context and destination. An authorized continuation may have a new run ID, so verify its server-recorded relationship to the original work.
- Deduplicate at the native boundary as well as the server. A lost response after submission is an unknown outcome. Reconcile the existing receipt and protected operation state before any new attempt. Never replay automatically.
- A multi-step login may continue within the same protected transaction and origin. A new submission after rejection requires new approval. Human verification remains under owner control.
- Stop or revoke invalidates unused grants. If dispatch already occurred, record cancellation intent, request native stop and reconcile the result. Do not label an in-flight action cancelled solely because the user requested it.

### Routine example

| Time | Behavior |
| --- | --- |
| 08:00 | The scheduled occurrence starts and opens the HR portal. |
| 08:01 | Login is required. Persist a private request and show Needs your input. Release idle model work and foreground input control. |
| 08:15 | The owner approves from Inbox. Validate the occurrence, device and page before consuming the grant. |
| 08:16 | After confirmed login, resume the report task once through the existing queue. |
| 08:18 | Deliver the report, close the authorized browser context and record the outcome. |

Retain pending decisions across restart. Avoid duplicate prompts for identical pending work. Never let one approval authorize multiple occurrences. Skip overlapping credential requests for the same Routine until the current request has a terminal state. Stopping one run and stopping the Routine remain separate actions.

## Activity and audit

Record credential creation, update, disable, enable and deletion, access requested, approved, denied, expired and cancelled, and login started, succeeded, failed or unknown. Correlate request, operation, Bot, work and timestamps. Record reconciliation separately.

Show the owner a readable timeline in Credentials. Integrate permitted events into Audit log, including direct management actions without a conversation. Enforce visibility in server responses and exports. Exclude passwords, usernames in full, OTPs, cookies, raw browser observations, sensitive URLs and untrusted free-form text from shared records. Avoid exposing private login history to workspace members through counts, search or error messages.

## Delivery checklist

Checked items describe the controlled development scope. See the verification record for remaining live checks.

### 0. Prove feasibility

- [x] Run the native isolation probe and record supported devices, browser boundaries and failure modes.
- [x] Review the open decisions, including session lifetime, metadata visibility and overlapping Routines.
- [x] Retain manual sign-in for unsupported paths.

### 1. Consolidate Marketplace

- [x] Inventory existing grants, account identities, scopes, entry points and proactive dependencies.
- [x] Build unified app details and connection management. Preserve provider-specific capabilities.
- [x] Verify existing grant displays, callback contracts and navigation before retiring the Personal credentials tab in Security. Live provider consent remains a separate check.

### 2. Build Credentials settings

- [x] Add navigation, searchable list, editor, activity, disable and deletion flows.
- [x] Inspect the empty list, search, unavailable host, locked state, failed fetch, retry and narrow-window layout in the development client.
- [ ] Complete the state matrix in both themes, including system Keychain prompts on a provisioned Mac.
- [x] Keep real secret entry unavailable until native storage is connected.

### 3. Implement secure storage

- [x] Implement owner-scoped metadata, indexes and a separate native Keychain service.
- [x] Handle creation, rotation, offline removal, logout, account switching and account deletion.
- [x] Verify persistence across restart and absence of secret values in ordinary app storage.

### 4. Implement HITL

- [x] Add a dedicated decision type and owner-only private card in chat and Inbox.
- [x] Implement account selection, denial, expiry, invalidation and atomic grant consumption.
- [x] Verify concurrent decisions, duplicate delivery and rejection of generic resolution paths.

### 5. Integrate isolated website login

- [x] Bind protected sign-in to the native context and exact HTTPS destination.
- [x] Handle multi-step login, rejection, native OTP, private manual fallback, unknown outcomes and session teardown.
- [x] Update runtime capabilities and instructions only for supported environments.

### 6. Integrate Routine and Audit log

- [x] Persist waiting work, resume once, deduplicate notifications and handle cancellation and reconnects.
- [x] Implement private activity and restricted workspace audit views, including export redaction.
- [x] Keep existing approval rules for sensitive actions after authentication.

### 7. Verify and roll out

- [x] Exercise the private Tauri UI against the local API and the native adapter separately against a disposable TLS portal.
- [ ] Complete the matrix below in one interactive Bot session with the real native prompts on a dedicated Mac. Verify live provider consent and background delivery separately.
- [x] Enable protected login only on verified capabilities. Keep Marketplace independent of the protected-login flag.
- [x] Verify rollback disables new grants, invalidates pending access and preserves existing app connections and user data.

## Verification matrix

| Case | Required observation |
| --- | --- |
| Existing OAuth and Composio connections | Same identity, permissions and background behavior after Marketplace move |
| Save and restart | Metadata and matching native version available to the owner |
| No matching login | Add, manual sign-in and cancel are available. Save alone never signs in. |
| Multiple accounts | Only the owner-selected account is used |
| Deny or expire | Zero submissions and no repeated prompt for unchanged work |
| Approve from chat and Inbox concurrently | One decision and at most one native submission |
| Changed credential, destination or device | Stale approval refused |
| Shared Bot or workspace switch | No disclosure or transfer of another owner's login or session |
| Wrong password | Failure shown without automatic retry |
| Redirect, different port or lookalike site | Protected fill refused outside the approved origin |
| MFA or CAPTCHA | Owner takeover with no code retained |
| New task with existing cookies | No inherited access without the required approval |
| Routine restart, overlap or stop | Pending work recovered once, no duplicate authorization, cancelled work stays stopped |
| Offline device or lost acknowledgment | No silent device switching or duplicate submission |
| Protected login on unsupported host | Manual fallback without secret release |
| Computer Use, browser and other input adapters | Refuse unverified targets or observers before secret retrieval. No username, password, OTP or session data reaches any agent, LLM or harness, even after login. |
| Logs, screenshots, exports and model context | No synthetic secret markers, session tokens or unauthorized personal details |
| Credential deletion with device offline | Access blocked immediately, physical deletion confirmed only after device acknowledgment |

## Verification record

Development checks on 18 December 2026 used disposable identities and temporary databases. No personal login was used.

| Boundary | Observed result |
| --- | --- |
| Shared host | Page evaluation in the ordinary browser could recover a synthetic login field. This ruled out shared browser automation. An observed Tauri host refused automated use even with the development opt-in. Native storage is checked separately. |
| Tauri and local API | A separate test profile opened Credentials in Paper and Ink, including a narrow window. The list supported search, manual-only sites, disable, enable, removal with offline cleanup pending, and recovery from a simulated service failure. A failed fetch hid stale rows and Retry restored them. Chat and Inbox displayed the same private request. With two accounts, approval required a selection. Stop, restart, activity and the redacted JSON export were exercised. |
| Marketplace | Existing test grants distinguished personal GitHub OAuth from a restricted GitHub App, personal Linear from workspace access, and a Composio Gmail account from another workspace's Drive account. Navigation and the custom MCP entry were checked. These fixtures do not establish live provider consent or background delivery. |
| [Server probe](../apps/server/scripts/probe-website-credentials.ts) and [recovery](../apps/server/scripts/probe-website-recovery.ts) | A real local MongoDB replica set, account sessions, application routes and Bot tool registration covered denial, concurrent approvals, duplicate claims, owner separation, revoked sessions, stale documents, rotation, incomplete writes, overlapping Routines, cancellation, expiry, restart and receipt reconciliation. A fresh process delivered the continuation once and stopped retrying after transcript acknowledgment. |
| [AppKit fields](../apps/desktop/src-tauri/tests/website-prompt.m) | A standalone process instantiated the real AppKit controls with synthetic values and substituted an offscreen test response for modal presentation. Username, password and verification fields returned no accessibility value through the implemented accessor. The controls handled clipboard shortcuts, cleared after use and withheld input on cancellation or revocation. |
| [Native probe](../apps/server/scripts/probe-website-native.ts) and [adapter cases](../apps/desktop/src-tauri/src/website/tests.rs) | An isolated test Keychain service, local TLS portal and authenticated application API exercised a fresh desktop process, one-time submission, two-step login, a synthetic code, rejection, CAPTCHA, redirects, changed forms, echoed fields, interrupted responses and revocation between steps. Repeated delivery of the same operation caused no second submission. The checked logs and returned data contained no synthetic secret markers. |

To repeat the two automated probes, use an arm64 development Mac with the desktop build dependencies, OpenSSL and a local MongoDB replica set. Set `MONGODB_URI` to the local replica set in the development environment. From the repository root run the following commands. Each probe selects its own temporary database. The native fixture trusts a temporary loopback certificate only inside its test binary. These checks do not require the private-device flag.

```sh
cd apps/server
bun --env-file=../../.env scripts/probe-website-credentials.ts
bun --env-file=../../.env scripts/probe-website-native.ts
```

The native probe supplies disposable values inside the test process. Interactive system prompts and the on-screen modal are outside this check. It cannot certify OS isolation, a real human unlocking Keychain, third-party login forms, or an external model run. Keep protected login off on shared hosts and in release builds. A private manual sign-in does not resume automated access.

## Deferred scope

Cross-device encrypted synchronization, shared workspace passwords, external password manager integrations, password generation, credential import/export and TOTP storage require separate scope decisions. Permanent approval and automatic retries are outside V1.

## Review log

| Date | Record |
| --- | --- |
| 2026-12-18 | Initial plan saved for review. Mandatory per-use human approval captured. Storage, timing and session policies remain proposals. |
| 2026-12-18 | Owner required direct trusted entry and isolation from all LLMs, agents and harnesses. The shared Chromium probe could read a synthetic password through page evaluation. Shared tabs and general Computer Use are ineligible for saved logins. A separate native macOS Keychain and HTTPS report probe returned one report and one submission for two deliveries of the same operation. This covers only the controlled report form. |
| 2026-12-18 | Owner authorized implementation with mandatory isolation. The development defaults bind a single operation to one owner, workspace, device, session and account version. The only automated destination is the configured report portal. Production rollout and general browser access remain disabled. |
