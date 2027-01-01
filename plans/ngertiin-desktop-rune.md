# Ngertiin Desktop rebuild with Rune

**Master plan · updated 1 January 2027 · R2, R5 and R6 implemented and exercised on macOS ARM64 · R7 implemented with physical device checks open · R0, R1, R3 and R4 in progress · R8–R9 open**

[Reference build, observed results and reproduction steps](ngertiin-desktop-rune-baseline.md) · [Runnable Rune prototype](../apps/desktop-rune) · [Final visual parity with Tauri](#r85--final-visual-parity-with-tauri)

The first demonstration is two desktop windows showing the same conversation. In Rune, sign in to the existing server, select the same team and Bot, send a message once, watch the reply stream, restart and reopen the thread. Compare the interaction and result with Tauri using separate client profiles.

## Approved decisions

1. Build the entire primary desktop UI in Rust with [Anomaly Rune](https://github.com/anomalyco/rune).
2. Preserve every current desktop feature and match the UI and UX of `apps/desktop` exactly. Keep the design, interactions, visible states, shortcuts, safeguards and recovery behavior.
3. Keep Tauri usable as the reference until full parity is demonstrated. Switch the default desktop only at R9.
4. Use MongoDB Vector Search for team Knowledge and the deployment's existing `OPENAI_API_KEY` for embeddings. Provision the index explicitly. Keep keys on the API server.

Everything below describes the proposed implementation and how to verify it. Library choices, platform coverage, performance targets and milestone completion remain subject to evidence. This plan does not authorize deployment or retirement of Tauri.

## Reference and scope

| Reference | How to use it |
| --- | --- |
| [Ngertiin d3043dc9](https://github.com/manikandareas/ngerti.in/tree/d3043dc9097c9d2fa353cfc4e488f9d34c3993a8) | Starting point for R0. Record the actual installed build, OS, server revision and enabled capabilities with each observation. Track changes shipped in Tauri after this revision and reconcile them before R9. |
| [Rune 0923d43a](https://github.com/anomalyco/rune/tree/0923d43a23f5d0b846db416328bfa67d36d8c8de) | Pre-release source reviewed for planning. Pin all Rune dependencies to one URL and revision, commit the lockfile and test each deliberate upgrade. Check Rust 1.99 requirements against desktop's declared 1.90 and each build runner. |
| [Existing desktop plan](ngertiin-desktop.md) and [verification guide](ngertiin-desktop-verification.md) | Reuse D0–D10 scenarios and platform boundaries. Their older baselines and results do not certify Rune. |
| [Build](../apps/desktop/scripts/build.ts), [host](../apps/desktop/src-tauri/src/host.rs), [bridge](../apps/desktop/src-tauri/src/bridge.js), [client](../apps/web/src/workspace-client.ts) | Follow the production path from the installed desktop to the shared React workspace and native services. Exclude galleries, inactive compatibility methods and Electron-only paths unless a live desktop flow depends on them. |

Start on macOS ARM64. Track Windows x64 and Linux x64 separately, including GNOME Wayland and Xorg where applicable. Use the [current target matrix](../apps/desktop/scripts/target.ts) and the existing plan's proposed OS versions for test selection. Distinguish support in source, installed behavior and physical-device verification. Record a difference from the Mac experience even when it predates Rune. Preserve restrictions on protected actions until the target provides the required isolation.

## Architecture

| Proposed location | Responsibility |
| --- | --- |
| `apps/desktop` | Working Tauri reference, existing installer and rollback path throughout migration. |
| `apps/desktop-rune/src/design` | Generated tokens, typography, icons, motion and reusable Rune controls. |
| `apps/desktop-rune/src/workspace` and `features` | Navigation, tabs, focus, view state and product screens. Keep stable keys for account, team, thread, message and content block. |
| `apps/desktop-rune/src/client` | Typed requests, session changes, event processing, cache and stream recovery against the existing server. |
| `apps/desktop-rune/src/platform` and `preview` | Window integration, native input, dialogs, media surfaces and isolated web content. |
| `packages/desktop-core` | Extract only Rust services needed by both hosts. Remove Tauri handles from shared code at the boundary. Keep OS drivers and validation with the operations they protect. |
| `apps/web`, `apps/server`, `apps/runtime`, `apps/cli` | Preserve independent web delivery, server authority, harness protocols and CLI ownership. Reuse the existing local runtime bundle. |

Keep network, file, parsing and decode work off the UI thread. Send bounded updates to Rune. A streaming reply changes the active block, a remote frame changes the viewer surface. Neither should rebuild unrelated tabs. Cancel obsolete work on scope changes and reject late results.

Use typed Rust calls for trusted in-process UI actions. Inventory [gateway](../apps/desktop/src-tauri/src/gateway.rs) consumers before removing any routes. Preserve loopback services needed by helpers, callbacks and runtime processes. Keep origin, identity, membership, device, grant and expiry checks at each trust boundary. Keep native renewal separate from workspace cookies, provider authentication and billing.

Only interactive web content may use an isolated browser surface. Keep the primary UI native. Retain Node, OpenAB, setup and session workers, project programs, provider adapters and OS helpers from [local runtime packaging](../apps/desktop/scripts/local-runtime.ts). Removing Node or adding providers is a separate decision.

## Dependency map

Review [web dependencies](../apps/web/package.json), [desktop tooling](../apps/desktop/package.json) and [native dependencies](../apps/desktop/src-tauri/Cargo.toml) against actual callers. The following map groups dependencies by user outcome. A candidate supplies building blocks. Each row still needs a working Ngertiin flow.

| Current implementation | Proposed Rune or Rust path | Work to prove |
| --- | --- | --- |
| React, React DOM, hooks, Context | Rune state, views, handlers and stable element keys | Preserve lifetime, focus, selection, tab history and drafts. |
| Tailwind, CSS, PostCSS, clsx, Base UI | Rune layout, `rune-headless`, custom `rune-kit` theme | Match sizing, breakpoints, keyboard navigation, overlays, focus traps and accessibility. |
| Framer Motion, CSS transitions, canvas-confetti | Rune motion, easing, layers and canvas | Reproduce timing, interrupted motions, clipping and reduced motion. |
| Lucide, Hugeicons, Font Awesome, brand assets | Export the same SVG paths and render through Rune | Preserve view boxes, strokes, asset provenance, licenses and notices. |
| DiceBear core/styles, pixel avatars, Sharp | Preserve seeded SVG output and animation frames. Retain build-time asset generation as needed | Match existing and newly generated identities, pause hidden animation. |
| TanStack Query, React Virtual | Scoped Rust cache, Rune virtual rows and scroll anchors | Preserve [query behavior](../apps/web/src/lib/query/client.ts), cache budgets, dynamic row heights and scroll position. |
| Streamdown, CJK, code, Shiki, Mermaid | Kit Markdown, Rune highlights and Mermaid | Compare incomplete fences, tables, links, diagrams, multilingual text, copy and selection. |
| DOM composer, clipboard, file drop | Rune TextEdit, inline pills, clipboard and drop events | Match mention serialization, paste, undo, IME, multi-file and folder handling. |
| Pierre trees, diffs and edit | FileTree, DiffView and CodeEditor | Match Git status, search, split/unified review, annotations, editing and conflict handling. |
| Monaco YAML and JSON | Rune CodeEditor plus required language services | Inventory active validation, diagnostics, commands, selection and formatting. |
| ANSI-to-React, strip-ansi, xterm and FitAddon | AnsiLog for logs, [alacritty_terminal](https://docs.rs/alacritty_terminal/) with Rune grid for interactive PTYs | Exercise real terminal input, resize and replay through the existing transport. |
| noVNC and IpcVncChannel | Evaluate [vnc-rs](https://docs.rs/vnc-rs/latest/vnc/) with a Rune framebuffer surface | Verify negotiated encodings, transport framing, resize, cursor, throughput and control lease. |
| Recharts, XYFlow | Rune line/bar charts, custom area fills and tooltips, NodeGraph where used | Match scales, empty values, colors and hover. Keep development-only graphs out of release scope. |
| MediaRecorder, AudioContext, media elements | Rune Recorder and media playback, existing recording pipeline where needed | Check real microphone permission, level, discard, retry, codecs, transcription and preview playback. |
| PDF, HTML artifacts, project previews | Mac PDF rasterization where sufficient, evaluate full viewer support per OS. Use isolated NativeView content for interactive HTML | Verify page navigation, zoom, selection, sandbox, focus, links and overlays. |
| Fetch, SSE, WebSocket, AbortController | Reuse reqwest, Tokio, tokio-util, futures-util, tokio-tungstenite and serde | Preserve error bodies, cancellation, event ordering, reconnect and bounded buffering. |
| localStorage, session cookies, browser sign-in | Scoped private state and an authenticated session migration path | Prove continuity, expiry, logout and clean account separation. |
| cron-parser, js-yaml, fflate, uqr, opencc-js | Evaluate croner, serde_yaml_ng, zip/flate2, qrcode and opencc-fmmseg | Compare server schedules, timezone boundaries, YAML semantics, archive limits, QR scans and Chinese conversion. |
| Locale JSON, PostHog | Reuse translation dictionaries and evaluate rune-i18n. Preserve opt-in event transport | Match placeholders, fallback, locale changes, redaction and disabled telemetry. |
| Tauri window, menu, tray, dialogs, shortcuts, notifications, power | Rune desktop shell, rune-notify and existing OS drivers | Verify platform gaps, close/reopen, tray availability, notification routing, lock and wake. |
| Tauri-managed Rust services | Reuse Axum, native auth, profile, filesystem, process supervision, platform keyrings and capture drivers | Isolate host-specific callbacks. Retain C, Objective-C and platform helpers where required. |
| Tauri CLI, tauri-build, Vite and packaging scripts | Cargo and Rune CLI with existing resource preparation and installer hooks | Preserve app identity, permissions, signing, notices, offline resources and upgrades from existing installers. |

Upstream references for implementation include the [React port guide](https://github.com/anomalyco/rune/blob/0923d43a23f5d0b846db416328bfa67d36d8c8de/REACT.md), [desktop shell matrix](https://github.com/anomalyco/rune/blob/0923d43a23f5d0b846db416328bfa67d36d8c8de/ELECTRON.md), [kit](https://github.com/anomalyco/rune/tree/0923d43a23f5d0b846db416328bfa67d36d8c8de/crates/rune-kit-core/src) and [bundler](https://github.com/anomalyco/rune/blob/0923d43a23f5d0b846db416328bfa67d36d8c8de/crates/rune-cli/README.md).

## Delivery checklist

Check a task only after observing its outcome. Use the gap register below for partial coverage. Later work can proceed independently while a gap remains visible.

During R3–R8, record each unfinished visual detail and each screen still awaiting comparison in the [visual backlog](#visual-backlog). Keep implementing the feature. Fix blocked actions, unreadable content, broken keyboard access and unsafe states in the originating milestone. Finish the remaining visual work together in R8.5, before the R9 switch.

### R0 — Capture the reference

- [x] Run the installed Tauri app against the test API with disposable verified accounts, two teams and a disposable project. Record build, OS, display scale, fonts, locale, zoom, mode and capabilities. Scope is the rebuilt macOS ARM64 development bundle.
- [ ] Walk every reachable page, tab, dialog, menu, shortcut and permission branch. Include loading, empty, success, denied, error, offline, reconnect and restart where applicable. Map actions to the current client call, route, event and persisted state.
- [x] Capture Paper and Ink screenshots and short interaction recordings with repeatable data. Inventory assets, local CSS overrides, accessibility behavior and platform differences. Keep sensitive material out of captures and Git. The initial inventory covers the Mac walkthrough and source differences. The clips sample states only.
- [ ] Measure cold launch to usable workspace, idle CPU and memory, scroll frame times, input latency during streaming, tab switching, large diffs and remote viewing. Separate UI processes from the complete process tree including local workers.

### R1 — Prove the first working flow and major risks

- [x] Launch an independent Rune window with native chrome, sidebar, conversation list, history, composer and both themes. Use an isolated desktop home and test identity. Never run two supervisors against one live device profile.
- [ ] Complete the first demonstration above with the real API. Verify immediate Bot feedback, partial replies, manual scroll during streaming, resize, queue, approval, stop, network interruption, restart, draft restoration and account switching. Confirm one user action creates one message.
- [ ] Exercise mention chips, selection, IME composition, undo, paste, folder drop and attachment retry. Compare serialized messages and cursor restoration with Tauri.
- [ ] Render an interactive artifact and project preview. Verify [sandbox behavior](../apps/web/src/components/agent/artifacts/artifactSandbox.ts), navigation, keyboard focus, popup clipping and resize. Give untrusted content no desktop bridge, app cookies, credentials or filesystem authority. Test WKWebView, WebView2 and Linux embedding separately. Wayland requires compatible compositor connections.
- [x] Edit a Unicode file, inspect a split diff and operate a real PTY with keyboard, mouse, colors, scrollback, resize, Ctrl+C, exit and replay. Reuse the scenarios in [terminal.mjs](../apps/desktop/tests/native/terminal.mjs) with a native Rune driver. Verified on macOS ARM64 using the [window](../apps/desktop-rune/src/terminal.rs) and the [project probe](../apps/desktop-rune/src/fixture_test.rs).
- [ ] Decode real Box and personal display streams, take control, release it and reconnect view-only. Check latency and stale input after disconnect using [viewer.mjs](../apps/desktop/tests/native/viewer.mjs) as a reference.
- [ ] Verify microphone recording and discard, audio/video playback and interactive PDF behavior on each target. Verify session transfer using an isolated upgrade fixture. Record a chosen implementation or an open blocker for each risk.

### R2 — Share desktop services

- [x] Share the boundaries used by both clients in [desktop-core](../packages/desktop-core/src/lib.rs). Validate the server profile, browser sign-in callback, gateway path, account cookies and transfer destination. Build Tauri and repeat the affected login, gateway, renewal and logout checks.
- [x] Keep admission, queue, scheduling, persistence, events and recovery on the server. Show stop intent separately until the active run disappears. Resume by stream ID and check the saved conversation before retrying uncertain delivery.
- [x] Scope the [read cache](../apps/desktop-rune/src/client/cache.rs) and [stream readers](../apps/desktop-rune/src/turn.rs) to the server, account, team and conversation. Expire reads after 30 seconds, refresh on foreground, allow one retry for eligible unanswered reads and never automatically replay a mutation.

Tauri owns the local runtime in the paired setup. Rune uses scoped workspace requests and streams for project operations, terminal sessions and display viewing. The selected host retains filesystem access, SSH, export and protected device operations. Recheck runtime supervision, OS callbacks and emergency controls when packaging the standalone modes in R8.

### R3 — Match the design system

- [x] Generate Rust colors from [shared tokens](../packages/design-tokens/src/tokens.mjs) and verify sRGB and alpha. Render fonts, line heights, spacing, icons, seeded avatars, uploaded portraits, borders, shadows and scrollbars with the shared Rune controls.
- [x] Reproduce [motion defaults](../apps/web/src/styles/transitions-root.css) and local overrides. Check 150/250/400 ms timings, dropdown and modal scale, panel travel, easing, interruption and reduced motion in the Rune runtime.
- [x] Exercise hover, press, selected, disabled, keyboard focus, validation, overlays, drag and accessibility semantics. Check 720 × 500, 1280 × 900 and 1920 × 1080 at 50%, 100% and 200% zoom.
- [ ] Close the shared-control and display comparisons in [R8.5](#r85--final-visual-parity-with-tauri). Keep R3-01 and R3-02 open until the installed builds match.

### R4 — Restore the workspace and account

- [x] Exercise onboarding, email verification, browser OAuth, MFA, passkey registration and sign-in, recovery, workspace session renewal and revocation, account/team switching, invitations and permissions with the local API, a test issuer and a virtual authenticator.
- [x] Verify the account, security, team, membership and preference screens on macOS. Exercise Instructions, Memories, Computers, Usage, AI Providers and Archived with a disposable workspace.
- [x] Exercise the Mac titlebar, File, View and Window menus, secondary window, app icon, sidebar, secondary sidebar, search, dock, navigation history and keyboard shortcuts. Restore supported tabs per account, team and chat according to [workspace persistence](../apps/web/src/app/workspacePersistence.ts). Skip dead PTYs.
- [x] Check the eight locale selections, keyboard navigation, clipboard, zoom, second launch, close and reopen. Exercise notification routing, geometry and lock/suspend/wake state transitions in Rune tests.
- [ ] Check live OAuth and physical passkeys, VoiceOver, tray activation, OS notification delivery, physical lock, suspend and wake. Compare remaining settings, shortcuts, eligible tab types and window behavior with Tauri. Repeat on Windows and Linux.

### R5 — Complete conversations and agent interaction

- [x] Open and create DMs and groups, select the responding Bot, search, archive and restore, keep drafts separate, copy messages and upload files or folders. The server checks the expected Bot against current recipients before saving a post. Only the addressed Bot answered in a two-Bot group.
- [x] Exercise the [transcript](../apps/desktop-rune/src/transcript/mod.rs) with streaming Markdown, earlier pages, charts, artifacts, media and document previews. Check bottom following, manual scroll anchors and composer resizing in Rune, then exercise a 180-line reply and Back to latest in the native window.
- [x] Record, review, discard and request transcription from the composer. Verify the recording lifecycle with a simulated microphone and the transcription route with a mocked provider. Track physical and provider checks in R5-02.
- [x] Exercise queue, withdrawal, progress, versioned questions, approval, refusal, explicit retry, stop and reconnect. Verify single admission, reject stale decisions, preserve public replies and exclude private runtime inputs.

### R6 — Complete productivity and integrations

The current workspace uses connections and activity views. The standalone messaging and dashboard routes were retired.

- [x] Exercise a private Board, ticket moves, comments, revision conflicts and archive. Capture a Goal through the offline runtime, pause it, stop a separate manual run, resume the Goal and stop its continuation. Check paused Routine exclusion from the UTC agenda, timezone changes and removal.
- [x] Check personal and team skill lists, personal skill history and removal, ZIP preview, rejection of unconfirmed activation, import with schedules disabled and the receipt after stage removal. Keep inherited skills outside app-owned editing.
- [x] Exercise Marketplace, connection lists, team tools, Box usage and audit reads. Check denial outside the current team and the unconfigured integration states.
- [x] Save, inspect, remove and restore personal and team Memory. Deliver one automatic Loop and enforce its run limit. Move a real BullMQ schedule from Jakarta to Makassar, observe exactly one attributed channel message and check both Warsaw daylight-saving transitions.
- [x] Contribute, search and report through a signed-in Rune client against [MongoDB Vector Search and OpenAI](../deploy/knowledge/README.md) before and after restart. Check semantic ranking, long text, spoofed team fields and cross-team reporting.
- [x] Load the live Composio catalog and remove a pending Slack connection. Exercise Bot grants, revocation, stale updates, viewer denial and private audit export. Use isolated services for OAuth return, wrong identity, delivery, denial after revocation and Cloud monitoring, retry and lifecycle controls.
- [x] Run one read-only Composio test action, one OpenCode ACP turn via the configured DeepSeek gateway, and the live Instabox account check. Verify BYO account removal and denial in a second team.
- [x] Confirm live Slack OAuth with owner consent. Rune saw the personal connection move from pending to active, removed it through Composio and verified its absence from the connection list. No Slack messages were sent and no Bot was granted access. Live delivery was excluded at the owner's request.
- [x] Exercise an active managed Cloud allocation in an isolated Instabox Pro workspace. Start from Rune, replay the start without creating a second machine, pause, resume with the same disk, reject a stale pause and reconcile both usage entries. Verify deletion of all test machines and snapshots.

### R7 — Complete Code and Computer

- [x] Exercise two managed tasks, tree and search, Unicode edits, Git patch review, restore and undo, retention reads, editor discovery, project terminal and approved file import. Reject stale writes, cross-task bindings and denied overwrites.
- [x] Exercise the Rune viewer with a disposable Box, two viewers and one input lease. Confirm view-only entry, handoff, release on disconnect and view-only reconnect. Check Escape with the transport still held by the worker.
- [x] Require a fresh owner decision for each saved website login. Check revision binding in Rune and refusal, expiry, revocation and uncertain recovery without replay on the isolated server.
- [x] Remove and recreate a clean archived worktree. Protect active tasks and refuse stale retention changes, cross-checkout transfers and overwrites. Check image, audio and PDF previews and exact downloads. Verify Cloud ZIP contents, retries, team scope and refusal on a local workspace.
- [x] Exercise SSH transport and cancellation, then install CLI 0.27.3, enroll a Linux device in a disposable home on `manik`, confirm online identity, forget the device and verify it stays removed. Open a Unicode file through the production editor launcher in an isolated VS Code profile. Check Chromium recording, browser handoff and exclusion of protected frames.
- [x] Drop active sockets and pending login choices on team change, lock, sleep and session changes. Reject delayed viewer input and stale login revisions. Exercise protected entry on a test Keychain and TLS portal. Verify X11 keyboard and pointer release and emergency shortcut dispatch on a private Linux display.
- [x] Open the personal Mac viewer from a cold start through the installed development host and a synthetic H.264 source. Check two viewers, exclusive input, handoff, disconnect and view-only reconnect. Check offline stop via the HUD, app menu, shortcut and instrumented tray action with an inert control lease. Cancel the real AppKit login and verification alerts and check field clearing.
- [ ] Check physical display changes, OS grants and revocation, human approval and actual Bot control on supported devices. Verify the physical tray click separately. The macOS run did not capture the owner's screen, operate their input devices or grant permissions.

### R8 — Package, upgrade and recover

- [ ] Exercise Client Only with no local tunnel, Device Bridge with scoped capabilities and no local Bot shell, and Full Local with owned runtime workers. Verify setup, session import, restart, memory pressure, opt-out, CLI coexistence, explicit takeover and descendant cleanup.
- [ ] Verify Codex/ChatGPT, Claude, OpenCode and Pi through ACP and Muse Code through its existing SDK/MSP path. Track actual provider and billing evidence separately. Never silently switch billing.
- [ ] Build and install macOS `.app`, Windows per-user NSIS and Linux `.deb` candidates without a checkout or system Node. Preserve platform identity, permissions, resources, signing requirements and native prompts. Prove upgrades from each existing installer.
- [ ] Rehearse the migration and rollback below on each target. Record the exact package pair and restored results.

### R8.5 — Final visual parity with Tauri

The target is an identical UI and interaction sequence in the installed Rune and Tauri apps on each supported platform. Start this pass after the feature and installer work. Use the current installed Tauri build as the reference, reconcile changes since R0 and record both build revisions. Preserve Tauri as the reference throughout the pass.

- [ ] Reconcile the [R0 walkthrough](ngertiin-desktop-rune-baseline.md#r0-walkthrough), the R3–R8 feature inventory and the [visual backlog](#visual-backlog). Add any missing screens, dialogs, overlays, menus, state changes and return paths. Include first launch, upgrade, restart and recovery.
- [ ] Reproduce each state with separate profiles, the same test data, role, runtime, language, fonts, window bounds, display scale, zoom, scroll position and input sequence. Match the selected Bot, avatar seed, timestamps and message history. Record the OS and desktop session separately for macOS ARM64, Windows x64, GNOME Xorg and Wayland.
- [ ] Capture both installed apps at native resolution. Compare Paper, Ink and a live system-theme change at 1280 × 900 and 100% zoom first. Repeat at 720 × 500 and 1920 × 1080, at 50% and 200% zoom, across display scales and on both sides of layout breakpoints. Check all eight locales for wrapping, truncation and fallback glyphs.
- [ ] Compare side by side and overlay the full-resolution images. Inspect bounds, baselines, line breaks, colors, opacity, icons, spacing, radii, shadows, clipping, layering and scrollbars. Investigate font rasterization separately. A global pixel similarity score cannot clear a visible mismatch.
- [ ] Replay hover, press, focus, selection, disabled, drag, validation, loading, empty, success, denied, offline and error states where applicable. Compare recordings at the same elapsed times for entrance, midpoint, interruption, reversal and exit. Check easing, travel, scale, reduced motion, caret and scroll stability. The sampled R0 clips cannot establish timing.
- [ ] Fix shared tokens, fonts and controls first, then shell geometry, feature layouts and local motion. Repeat every affected comparison after a shared fix. Verify the final result with native input in both apps and check for regressions in previously matched screens.

#### Visual backlog

These rows identify where to start. The existing captures under `.dev/desktop-rune-evidence/` span different builds, fixtures and window sizes. Treat the differences below as leads until reproduced under matching conditions. Use the [Mac staging and capture instructions](ngertiin-desktop-rune-baseline.md#current-mac-builds) to replace stale or missing evidence.

| ID | Screen and starting evidence | Remaining comparison or implementation |
| --- | --- | --- |
| V01 · R3 | Shared controls, `r34/design-controls.png` and `r34/design-portraits.png` | Compare the 13 px base type, line height, fallback fonts, 8 px sheet inset and 14 px radius against current Tauri. Check seeded and uploaded avatars, crown, runtime badge, blink, idle motion and focus rings. |
| V02 · R4 | Server selection, sign-in, onboarding and security, `ink/fresh-login.png` and `ink/create.png` | Match artwork, field sizes, verification errors, MFA, browser return, account switch and first Bot screens. Keep codes and enrollment material out of captures. |
| V03 · R4 | Workspace, `ink/reply.png` and `r34/ink-1280x900.png` | Recheck native window controls, sidebar width, row timestamps, unread markers, team badge, Marketplace icons, details panel, tray and notification appearance. |
| V04 · R4 | Preferences, `paper/preferences.png` and `r34/preferences-1280x900.png` | Reconcile the Settings rail, including Credentials, Teams, Sign out and the search hint. Compare tab underline, row dividers, theme selector and icon grid. Recheck the stacked 200% layout and every populated Settings section. |
| V05 · R4 | Search, tabs and dock, `ink/search.png`, `r34/search-720x500.png` and `r34/dock-720x500.png` | Recapture the fully opened search dialog. Compare result groups, scrim, keyboard selection, tab overflow, drag, expansion, restored active tab and narrow-window behavior. |
| V06 · R5 | Conversations, `paper/composer.png`, `paper/thinking.png`, `ink/attach.png` and `ink/reply.png` | Match bubble tails, dates, timestamps, sender labels, runtime and voice controls, attachment chips and access prompts. Replay sending, streaming, approval, retry, rich content, resizing and long-history scrolling. |
| V07 · R6 | Productivity and integrations, `paper/board.png`, `ink/inbox.png`, `paper/marketplace.png` and `ink/skills.png` | Match column layout, ticket details, Goal and Routine controls, calendar rows, memory, knowledge, skill scope and import confirmation. Compare Marketplace categories, cards, connection and grant dialogs, team tools, audit filters and usage charts. Include loading, empty, unconfigured and denied states. |
| V08 · R7 | Code and Computer, `ink/code.png`, `ink/fresh-computers.png` and `ink/choose.png` | Match task tabs, file tree, editor, Git diff, history, terminal grid, browser toolbar, recording and transfer prompts. Compare device cards, viewer scaling, live and disconnected states, pending and held control, and masked one-use login prompts. Use synthetic screen content and accounts. |
| V09 · R8 | Packaged app and lifecycle, `ink/restart-shell.png` and `ink/restart-history-loading.png` | Compare launch, loading, upgrade, recovery, lock, wake and reopened windows in each supported mode. Check flashes, jumps and restored geometry. |

For each distinct screen, state and platform, add a row below using the parent ID and a sequence number. Start with **Needs comparison**, change to **Mismatch** when reproduced, then **Fixed, awaiting recheck** and **Verified**. Record a missing dependency as **Blocked** with the exact condition needed to resume. Keep captures and recordings private.

| ID · target · screen/state | Builds, fixture and steps | Tauri expectation → Rune observation | Fix location and revision | Private reference, before, after and motion evidence | Status |
| --- | --- | --- | --- | --- | --- |
| V04-01 · macOS ARM64 · Paper Preferences | Rune `eb35ec6b` starting point. Record the current Tauri revision. Sign in as the same team owner, open Settings → Preferences → Appearance at 1280 × 900, 100%. | The Tauri capture shows Credentials and a search shortcut hint. The Rune scene shows Teams and Sign out and omits that hint. Confirm visibility with matching roles and capabilities. | [Settings rail](../apps/desktop-rune/src/account/settings.rs) and [Preferences](../apps/desktop-rune/src/workspace/overlays.rs) | `paper/preferences.png` and `r34/preferences-1280x900.png`. Matched pair pending. | Needs comparison |
| V07-01 · macOS ARM64 · Knowledge | Use the same team and synthetic text in both clients. Contribute, search, expand a result, report it, then switch teams. | Check notice visibility, long excerpts, empty results, errors, dialog focus and scroll position in both themes. | [Library](../apps/desktop-rune/src/productivity/library.rs) | Capture both clients with the same index state. | Needs comparison |
| V07-02 · macOS ARM64 · Connections | Open the same catalog, pending connection, granted Bot and revoked state. | Compare status, refusal, cancellation and retained selection. | [Integrations](../apps/desktop-rune/src/integrations) | Mask identities and never capture an authorization URL. | Needs comparison |
| V08-01 · macOS ARM64 · Code | Open two checkouts, review changes, preview a file and record the local browser page. | Compare task selection, diff alignment, preview scale, recording controls and transfer progress. | [Code](../apps/desktop-rune/src/code) | Match scale and replay the same input sequence. | Needs comparison |
| V08-02 · macOS ARM64 · Computer | Open a synthetic Box with two viewers. Take and release control, press Escape, reconnect and review a test login. | Compare lease status, pointer mapping, disconnected state and one-use confirmation. | [Computer](../apps/desktop-rune/src/computer) | Capture only synthetic display contents and masked prompts. | Needs comparison |

### R9 — Compare and switch

- [ ] Confirm every reachable screen and state has a matched comparison in [R8.5](#r85--final-visual-parity-with-tauri). Keep the switch blocked while any required comparison is missing, blocked, visibly different or awaiting recheck. Reopen affected rows if either build changes.

- [ ] Recheck every R0 outcome and every subsequent Tauri change against installed Rune candidates. Resolve all feature, interaction, visual, safety and recovery differences. Track missing hardware or provider evidence as open.
- [ ] Compare performance under matched conditions. Repeat the first demonstration and the full owner walkthrough. Verify the rollback pair immediately before switching.
- [ ] Once parity is demonstrated, move the default desktop entry points, build scripts, CI and packaging to Rune under `apps/desktop`. Retain a recoverable Tauri revision and package. Treat publication as a separate action.

## Upgrade and rollback

1. Close the old app, acquire exclusive profile ownership and stop only owned workers. Verify a private backup and the matching Tauri binary before any migration. Use disposable copies for rehearsals.
2. Inventory manager ID, server origin, certificate settings, device binding, mode, project root, window geometry, theme, locale, tabs, drafts, attachment references and permissions. Separate server records from local state. Do not duplicate live processes, leases, pending input or external actions.
3. Use versioned, repeatable imports and atomic writes. Keep the old profile untouched until checks pass. Preserve [credential store](../apps/desktop/src-tauri/src/credential_store.rs) service names and account scoping. Use supported authenticated handoff for workspace sessions. If continuity cannot be proven, record the gap and require safe sign-in. Never export raw secrets into migration files.
4. Test interruption, retry, revoked credentials, server switch and a second launch. Confirm device identity, history, drafts, settings and account isolation. Check that rollback preserves newer user work and never reactivates revoked authority.
5. On failure, stop Rune and its owned workers, preserve new work separately, restore the verified compatible profile and Tauri package, revalidate the session and reconcile server activity before resuming. Block cutover if either direction loses data.

## Acceptance and gap register

Use matching data, display settings and interaction sequences. Compare screenshots, element bounds and motion frames. Inspect font rasterization differences individually. Reject silent differences in wrapping, layout, colors, interaction timing or keyboard behavior. Headless captures help isolate visual defects. Confirm native behavior in the installed app with real input and the test API.

Proposed performance targets are faster cold launch, near-zero idle CPU, at least 30% lower idle UI memory, smooth scrolling at 60 FPS or the display refresh rate, responsive input during streaming and no Full Local regression. Report measured values, sample counts and process scope. These are hypotheses until R0 and matched Rune measurements exist.

Maintain one row per observed difference and target. Include build revisions, reproduction steps and a private evidence reference in the follow-up. Split the initial entries as observations arrive. A successful build, a simulated device and a real provider run establish different results.

| ID | Scope | Tauri expectation | Rune status | Next check |
| --- | --- | --- | --- | --- |
| R0-01 | macOS ARM64 | Current reference and feature inventory | Fresh Tauri host and workspace, both themes, partial walkthrough | Complete menu, error, permission and accessibility branches |
| R0-02 | All targets | Comparable baseline | Mac relaunch, idle samples, frame intervals, input during streaming, mode switches and a 2,000-line diff | Attribute WebKit processes and measure cold start, workspace tabs and real viewer latency |
| R0-03 | Windows and Linux | Installed Tauri behavior | Source inventory only | Repeat on Windows x64, GNOME Xorg and Wayland |
| R1-01 | macOS ARM64 | Sign in, send once, stream and restore | Matched OpenCode DM, private tool input excluded. Interrupted a 180-line task in Rune and restored all lines, one message and the draft after restart | Verify public DM deltas with an eligible Pi Bot and test extended outages |
| R1-02 | Embedded content | Interactive previews | Isolated bundled WKWebView form with escaped project text | Exercise actual artifacts, project URLs, clipping, focus, WebView2 and Linux embedding |
| R1-03 | Code | Unicode and PTY | Native editor and split diff. Fixed default UTF-8 shell. Rune grid passed paste, pointer, scroll, resize, replay, interrupt and exit on Mac | Repeat with the other target shells |
| R1-04 | Computer | View, control, release and reconnect | Rust decoded a synthetic Box frame over the real tunnel. Control released on disconnect. Reconnect was view-only | Verify real Box and personal pixels, stale input, visible rendering and latency |
| R1-05 | Composer | Preserve inputs and attachments | Mention, Unicode undo, internal folder drop, interrupted PUT retry and cross-client attachment history | Check system IME, Finder drop and Tauri caret behavior |
| R1-06 | Media and upgrade | Record, play, read and transfer sessions | Physical Mac mic discarded in memory. Audio, video and PDF exercised. Ad hoc re-signing interrupted Keychain restore | Rehearse a signed Tauri upgrade and rollback. Repeat media on Windows and Linux |
| R2-01 | Shared services | Both clients retain scoped identity and safe recovery | Tauri built and passed profile, gateway, login and renewal checks. Rune exercised two accounts, invitations, cache invalidation and late reads against the disposable HTTPS API. Switching from Orbit Lab to Studio hid the in-flight response and controls. Returning to Orbit Lab reattached to the run and Stop reached Run ended | Repeat with signed upgrades and each OS in R8. Keep one runtime supervisor per device profile |
| R3-01 | Design system | Shared tokens, type, icons, portraits and motion | [Generation](../apps/desktop-rune/build.rs) uses Bun and installed web dependencies. [Control tests](../apps/desktop-rune/src/design/tests.rs) cover both themes, system selection, interruption and reduced motion. Compared seeded user and team layers against web SVGs and rendered an uploaded WebP in both themes | Verify font rasterization, wrapping, animation frames and visual differences with matching Tauri data |
| R3-02 | Responsive layout | Controls remain usable at 50–200% zoom | Checked three sizes and zoom levels, pointer tab reordering and native zoom limits. Stacked narrow Preferences tabs after observing a clipped label | Repeat native resizing across displays |
| R4-01 | Workspace identity | Account and team isolation, sign-in and security | Verified native HTTPS selection, email, first Bot, account and team switching and Keychain restart. The server extended the session deadline after the client returned. The [account probe](../apps/desktop-rune/scripts/account.ts) covers roles, invitations, TOTP, recovery, revocation and browser passkey registration with a virtual authenticator | Check live identity providers, a physical authenticator and the absolute expiry boundary |
| R4-02 | macOS ARM64 shell | Restore eligible tabs, keyboard navigation and window lifecycle | Restored Inbox, Board and Marketplace with Board active, a multiline draft and the send shortcut. [Persistence](../apps/desktop-rune/src/workspace/navigation.rs) skips dead terminals. Verified F6, Tab, Shift+F10 and reopening in the same process | Check VoiceOver, OS delivery, tray input and physical sleep. Additional windows currently share navigation. Compare feature-specific shortcuts and tab types as R5–R7 land |
| R4-03 | Settings | Preserve account, team and device scope | Checked six additional sections against the local API. Usage uses a rolling UTC range. Notification previews require explicit selection. The OS reported that permission had not been requested | Compare remaining task and Code preferences, populated archive and memory actions, device changes and the website credential flows in R7 |
| R5-01 | Conversations and run controls | Route one reply, preserve the reading position and recover without duplicating a send | [Fixture](../apps/desktop-rune/src/fixture_test.rs) covered DM privacy, group selection, archive, queue, reconnect, abort, both approval decisions, question revisions, upload retry and scoped PDF, WAV and MP4 downloads. Native Rune also exercised search, group mentions, draft restoration, Unicode, audio and video previews, a versioned answer and a 180-line reply | Check visual differences and flicker against installed Tauri in V06. Verify public Pi deltas and long network outages. Unrecognized approval effects offer refusal and require review in the workspace |
| R5-02 | Voice and rich content | Speak, review, transcribe and open generated content | The microphone test keeps recorded bytes in memory and discards on navigation. Chart and artifact tests cover public content. HTML and SVG remain inert in the transcript | Verify physical capture through the composer, provider transcription and subscription behavior. Interactive web content remains in the R1-02 sandbox checks |
| R6-01 | [Productivity](../apps/desktop-rune/src/productivity) | Preserve team, scope, revision and scheduling intent | The paired API exercised Board, Goal, Loop, both Memory scopes, skill history and ZIP staging. [Cron](../apps/desktop-rune/scripts/cron.ts) verified real delivery. [Knowledge](../apps/desktop-rune/scripts/knowledge.ts) used a verified test account, local API, OpenAI and a disposable Linux replica with a team-filtered vector index | Provision the index on a supported target before enabling Knowledge. Existing 8.0 installations and external documents were left intact |
| R6-02 | [Marketplace and integrations](../apps/desktop-rune/src/integrations) | Respect active grants and team boundaries | The [integration probe](../apps/desktop-rune/scripts/integrations.ts) loaded 198 catalog entries, denied access to an unclaimed Slack link and removed it. Composio returned a live read-only test receipt. On 1 January 2027 the [live Slack probe](../apps/desktop-rune/scripts/slack.ts) verified owner approval, activation and removal of a separate personal connection. Local services covered OAuth identity mismatch, grant, delivery, revocation, audit ZIP scope and Cloud lifecycle including idempotent retry. The live [Instabox check](../apps/desktop-rune/scripts/instabox.ts) verified encrypted BYO binding, size discovery, team isolation and removal | No live Slack messages or Bot grants. Managed Cloud was exercised separately in R6-04 |
| R6-03 | OpenCode and DeepSeek | Verify the selected provider independently from the scripted productivity flows | The OpenAB ACP adapter ran OpenCode 1.18.23 against the configured DeepSeek gateway. One synthetic agenda turn converted 09:00 Makassar to 01:00 UTC, HTTP 200, 168 tokens, normal turn end, no tool calls | This checks the selected gateway and ACP path only |
| R6-04 | [Rune Cloud controls](../apps/desktop-rune/src/integrations/cloud.rs) and [managed fleet](../apps/server/src/lib/cloud-compute) | Preserve one allocation, disk contents and accurate usage across retries and resume | On 1 January 2027 the [supplier probe](../apps/server/scripts/cloud-qualify.ts) restored a modified file from a 20 GiB checkpoint. A separate Rune client test reached ready twice on one live Linux VM with Pi 1.8.0. The disk marker survived resume, the previous generation's pause returned 404 and the current one returned 202. The ledger reconciled before and after deletion. Final inventory showed zero machines and zero snapshots | Isolated local server, synthetic account and real supplier. The supplier reported US$0.00127 in usage against a US$0.10 ceiling, with no overage. Final invoice, production deployment and visual parity were outside this test |
| R7-01 | [Code](../apps/desktop-rune/src/code) | Keep project tasks and file versions distinct | Two tasks, cleanup, Git restore and undo, stale edits, imports, previews, PTY and private ZIP passed. Isolated Chromium produced a decodable four-frame MJPEG. The [editor probe](../apps/desktop-rune/scripts/code-editor.ts) used the production project program and macOS opener through a scoped test adapter. SSH verified Linux install, join, online identity, cancellation and owner removal | The SSH home and loopback tunnel were disposable. Text uploads are limited to 48 KiB. Recordings are silent at 4 fps up to 120 seconds or 20 MiB |
| R7-02 | [Computer](../apps/desktop-rune/src/computer) | Start view-only and release input on loss of access | Two viewers shared a synthetic Box and separately a personal Mac host with generated H.264. Cold opens passed twice after shortening the 202-byte socket path and retrying the initial upgrade on delayed display publication. Escape, lock and team change discarded control. Linux Xvfb exercised input release and Ctrl+Shift+F9. The installed Mac HUD, app menu, shortcut and instrumented tray action stopped an inert Bot lease with the API suspended. The tray released control in about 5 ms | Physical screen, permissions, actual Bot input and a manual tray click remain open. The local host owns Bot stop. Retain the [OpenH264 notice](../apps/desktop-rune/licenses/openh264.txt) |
| R7-03 | [Website access](../apps/desktop-rune/src/computer/access.rs) | Require owner approval on each use | Revision binding, stale callbacks, team change, refusal, expiry, revocation and uncertain submission without replay passed. The [native probe](../apps/desktop/tests/native/protected-login.mjs) used a test Keychain, simulated decision and private TLS page. [AppKit](../apps/desktop-rune/scripts/protected-entry.ts) displayed both production prompts and cleared the generated fields on cancellation | Human approval and biometric or system restrictions still need target-device checks |
| R8-01 | Each installer | Existing user can upgrade and recover safely | Unverified | Rehearse both directions with private test profiles |

The R3 and R4 observations use the development tree based on `8dbc0a1b`, Rune `0923d43a`, macOS 26.3 ARM64 and isolated HTTPS fixtures. Follow the [Mac staging steps](ngertiin-desktop-rune-baseline.md#current-mac-builds), run `cargo test --locked` and `bun --no-env-file scripts/account.ts` in `apps/desktop-rune`, then sign in to the disposable workspace. Open two tabs, switch accounts, switch back, quit and reopen the same signed build. Use ⌘J to reveal the restored dock. Set `NGERTIIN_TEST_PASSKEY_BROWSER` to a Chromium executable for the optional browser registration check. Private captures and probe logs are under `.dev/desktop-rune-build/finish`, `.dev/desktop-rune-evidence/r34`, `.dev/desktop-rune-build/r34` and `.dev/desktop-rune-account`.

R2 and R5 were exercised on the development tree based on `eb35ec6b`, Rune `0923d43a` and macOS 26.3 ARM64. Follow the [paired fixture steps](ngertiin-desktop-rune-baseline.md#repeat-the-experiment) with separate client sessions. Run `check` after `seed`, then open the task with the verified attachment. Switch to Studio during the paused run, return to Orbit Lab and check that only the original task reattaches. Use `desktop-test-permission` for each decision, `desktop-test-question` for the versioned choice, `desktop-test-pause` for queue and stop, and `desktop-test-scroll` for a long reply. The local OpenCode fixture does not establish live provider or billing behavior. Private build and test logs are in `.dev/desktop-rune-build/r25` and the adjacent R2 logs.

R6 and R7 used the development tree based on `41045617`, Rune `0923d43a` and macOS ARM64. Run `seed` and `check` in the paired fixture. From `apps/desktop-rune` run `cargo test --locked`, then use `bun --no-env-file scripts/<name>.ts` for `cron`, `integrations`, `slack`, `box`, `code-browser`, `code-editor`, `protected-entry` and `cloud-export`. Run `integrations.ts --live` for the live catalog and unclaimed Link, `instabox.ts --live` for the BYO account and `slack.ts --live` for a supervised personal connection. Type `start` to serve the local consent page. Only the owner's click creates the Link. The probe checks the connection and removes it after verification or timeout. Follow the [Knowledge setup](../deploy/knowledge/README.md) for the billable embedding probes.

For R6-04, follow the [separately authorized supplier exercise](../deploy/cloud/computer/README.md#separately-authorized-supplier-exercise) with a clean snapshot and a fresh budget. The one-off Rune test used a disposable replica set and a synthetic authenticated session on the local Cloud routes. The live worker joined the VM through a temporary device relay. Verify both generations against supplier inventory, check a private file across resume, reconcile the ledger, then remove the allocation and test snapshot. The BYO account probe does not provision a managed Computer.

Run the ignored `linux_ssh_transport` test with `NGERTIIN_TEST_SSH_HOST` set to an already trusted target. The separate `linux_ssh_enrollment` probe requires a fresh verified fixture account, a local CLI release and checksum, the fixture API reachable through loopback forwarding and an isolated `NGERTIIN_TEST_SSH_HOME` created with `mktemp -d /tmp/ngertiin-rune67.XXXXXXXX`. Stage the public fixture CA as `ca.pem`, Node as `bin/node` and the Linux bundle under `runtime/`. Remove the test directory and close the tunnel after the device is forgotten.

For the native viewer walkthrough start the disposable fixture with `NGERTIIN_TEST_BOX=synthetic`, run `box-start`, open Disposable Box, take and release control, disconnect with Escape, reconnect and run `box-close`. Private build and test logs are in `.dev/desktop-rune-build/r67`, `r67-next` and `r67-live`. The Linux database, search volumes and private display were removed. No persistent device enrollment, public release or production database change occurred. V07 and V08 stay open through R8.5.
