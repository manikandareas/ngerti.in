# Ngertiin Desktop rebuild with Rune

**Master plan · updated 1 January 2027 · R0 and R1 in progress · R2 complete · R3–R9 open**

[Reference build, observed results and reproduction steps](ngertiin-desktop-rune-baseline.md) · [Runnable Rune prototype](../apps/desktop-rune)

The first demonstration is two desktop windows showing the same conversation. In Rune, sign in to the existing server, select the same team and Bot, send a message once, watch the reply stream, restart and reopen the thread. Compare the interaction and result with Tauri using separate client profiles.

## Approved decisions

1. Build the entire primary desktop UI in Rust with [Anomaly Rune](https://github.com/anomalyco/rune).
2. Preserve every current desktop feature and match the UI and UX of `apps/desktop` exactly. Keep the design, interactions, visible states, shortcuts, safeguards and recovery behavior.
3. Keep Tauri usable as the reference until full parity is demonstrated. Switch the default desktop only at R9.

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

Use typed Rust calls for trusted in-process UI actions. Inventory [gateway](../packages/desktop-core/src/gateway.rs) consumers before removing any routes. Preserve loopback services needed by helpers, callbacks and runtime processes. Keep origin, identity, membership, device, grant and expiry checks at each trust boundary. Keep native renewal separate from workspace cookies, provider authentication and billing.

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

- [x] Extract profile, auth, gateway, runtime supervision, transfers, project folders, SSH, export, notifications and device control only as callers need them. Keep Tauri building and rerun each affected Tauri scenario.
- [x] Preserve server ownership of admission, queue, scheduling, persistence, events and recovery. Maintain cancellation intent separately from confirmed stop. Reconcile uncertain external effects before replay.
- [x] Verify scoped cache and stream cleanup on logout, account, team and server changes. Preserve 30-second default freshness, foreground refresh, bounded read retries and no automatic mutation retries.

The [core](../packages/desktop-core/src/lib.rs) owns services and OS drivers. The [Tauri shell](../apps/desktop/src-tauri/src/shell.rs) implements the [host callbacks](../packages/desktop-core/src/host.rs) and remains the only local supervisor. Rune uses the shared profile, transport and file operations with the `host` feature disabled.

[Stop](../apps/desktop-rune/src/stop.rs) checks the active run after requesting cancellation. [Delivery checks](../apps/desktop-rune/src/client.rs) compare the saved message ID with history and the queue. A queued receipt must match the stream ID. Reconnecting sends an empty message list with the original stream ID and cursor. If upload finalization is uncertain, Rune reads the same transfer.

[Rune](../apps/desktop-rune/src/client/scope.rs) retires snapshots, requests and streams together, rejects late results and refreshes stale conversations on focus or visibility. A read can retry once after a transport failure before the first response. The [gateway](../packages/desktop-core/src/gateway.rs) returns 409 for requests from a superseded account so they cannot trigger logout of the new account.

#### R2 verification

The application and local test API used `8dbc0a1b6213` plus the R2 changes, Rune `0923d43a`, Rust 1.99 and Ubuntu 24.04 x64. The Linux reference was Tauri 0.2.0 extracted from the rebuilt amd64 Debian package with verified staged assets, user-local WebKitGTK 2.52.6 and a private Xvfb display. The API used disposable verified accounts, two teams and an offline OpenCode fixture. Private evidence is under `.dev/r2/evidence/`.

| Repeat | Observed result |
| --- | --- |
| Run `cargo test --locked` in each desktop Cargo project and check the core separately with `--no-default-features --lib`. | 14 shell tests, 68 core tests with the host enabled, 3 with it disabled and 24 Rune tests passed. [Gateway](../packages/desktop-core/src/gateway_scope_tests.rs) and [client](../apps/desktop-rune/src/client/tests.rs) checks cover stale responses, idle streams, file grants, retry bounds and interrupted writes. |
| Run the [packaged smoke scenarios](../apps/desktop/scripts/installed-smoke.ts), isolated Cloud export and [native checks](../apps/desktop/tests/native). | The three modes, single host, account switch, logout and restart, renewal, MFA, setup, session import, projects, terminal, SSH, transfers, export, notifications and control passed. Chromium Headless Shell exercised browser sessions and project previews on loopback pages with its sandbox disabled for this fixture. A nested Mutter 46 session verified view-only and interactive PipeWire capture. GNOME Shell 46 verified the emergency shortcut and cleanup. Box and microphone inputs were synthetic. |
| Use the [two-client fixture](ngertiin-desktop-rune-baseline.md#repeat-the-experiment), run `check` and run `bun --no-env-file scripts/box.ts` in `apps/desktop-rune`. | Rune 0.1.0 passed live reconnect with one admission, queue inspection and withdrawal, stop confirmation, approval, attachment, project, PTY and synthetic Box checks. In the window, switch teams mid-reply, refocus before and after expiry, change server, sign out and change account. Old data stayed out of the new view. A read-only draft directory prevented submission. Restoring the pre-acknowledgement draft and checking delivery left one server message. |

### R3 — Match the design system

- [ ] Generate Rust colors from [shared tokens](../packages/design-tokens/src/tokens.mjs) with correct sRGB and alpha handling. Match fonts, line heights, wrapping, spacing, icons, avatar seeds, borders, shadows and scrollbars.
- [ ] Reproduce [motion defaults](../apps/web/src/styles/transitions-root.css) and local overrides. Check 150/250/400 ms timings, dropdown and modal scale, panel travel, easing, interruption and reduced motion.
- [ ] Compare controls side by side with identical fixtures in Paper, Ink and system theme. Include hover, press, selected, disabled, keyboard focus, validation, overlays, drag and accessibility. Verify 720 × 500 minimum, 1280 × 900 default, wide layouts, display scaling and 50–200% zoom.

### R4 — Restore the workspace and account

- [ ] Complete onboarding, email verification, browser OAuth, MFA, passkeys, recovery, session renewal, revocation, account/team switching, invitations, permissions and settings.
- [ ] Match titlebar, window geometry, native menus, tray, app icon, notifications, shortcuts, sidebar, secondary sidebar, search, tabs, dock and navigation history. Restore eligible tabs according to [workspace persistence](../apps/web/src/app/workspacePersistence.ts). Never restore a dead PTY as a live session.
- [ ] Check every existing locale, keyboard-only use, screen reader, clipboard, zoom, lock, suspend, wake, second launch and close-to-tray behavior.

### R5 — Complete conversations and agent interaction

- [ ] Cover DMs, groups, selected Bot identity, search, archive, drafts, attachments, voice, copy, streaming Markdown, charts, media, artifacts and long histories. Verify bottom following, manual scroll anchors and composer resizing without flicker.
- [ ] Exercise queue, progress, questions, approval, refusal, retry, stop and reconnect. Confirm private context stays scoped and only the addressed Bot answers. Preserve user-facing content without exposing private runtime instructions.

### R6 — Complete productivity and integrations

- [ ] Verify Board, Goals, Routine, calendar, memory, knowledge, skills and import. Compare scheduling, timezone and stop behavior with the server. Keep app-owned and inherited skills separate.
- [ ] Exercise Marketplace, Composio, connections, OAuth returns, team tools, messaging, audit, active cloud resources, monitoring, dashboards and integration settings. Check access changes and denial states.

### R7 — Complete Code and Computer

- [ ] Cover concurrent project tasks, file tree, search, edit, Git review, restore, undo, cleanup, editor handoff, terminal, SSH, browser sessions, recording, previews, uploads, downloads and export. Exercise stale writes, lost leases and denied transfers.
- [ ] Verify Box viewing, personal display viewing and Bot control independently. Test two viewers, one foreground input lease, display changes, revoke, lock and emergency stop from HUD, tray and global shortcut while offline. Confirm held input is released and never replayed.
- [ ] Verify fresh owner approval for every saved website credential use. Test refusal, expiry, team change, revocation and uncertain submission. Preserve platform restrictions on protected entry and use.

### R8 — Package, upgrade and recover

- [ ] Exercise Client Only with no local tunnel, Device Bridge with scoped capabilities and no local Bot shell, and Full Local with owned runtime workers. Verify setup, session import, restart, memory pressure, opt-out, CLI coexistence, explicit takeover and descendant cleanup.
- [ ] Verify Codex/ChatGPT, Claude, OpenCode and Pi through ACP and Muse Code through its existing SDK/MSP path. Track actual provider and billing evidence separately. Never silently switch billing.
- [ ] Build and install macOS `.app`, Windows per-user NSIS and Linux `.deb` candidates without a checkout or system Node. Preserve platform identity, permissions, resources, signing requirements and native prompts. Prove upgrades from each existing installer.
- [ ] Rehearse the migration and rollback below on each target. Record the exact package pair and restored results.

### R9 — Compare and switch

- [ ] Recheck every R0 outcome and every subsequent Tauri change against installed Rune candidates. Resolve all feature, interaction, visual, safety and recovery differences. Track missing hardware or provider evidence as open.
- [ ] Compare performance under matched conditions. Repeat the first demonstration and the full owner walkthrough. Verify the rollback pair immediately before switching.
- [ ] Once parity is demonstrated, move the default desktop entry points, build scripts, CI and packaging to Rune under `apps/desktop`. Retain a recoverable Tauri revision and package. Treat publication as a separate action.

## Upgrade and rollback

1. Close the old app, acquire exclusive profile ownership and stop only owned workers. Verify a private backup and the matching Tauri binary before any migration. Use disposable copies for rehearsals.
2. Inventory manager ID, server origin, certificate settings, device binding, mode, project root, window geometry, theme, locale, tabs, drafts, attachment references and permissions. Separate server records from local state. Do not duplicate live processes, leases, pending input or external actions.
3. Use versioned, repeatable imports and atomic writes. Keep the old profile untouched until checks pass. Preserve [credential store](../packages/desktop-core/src/credential_store.rs) service names and account scoping. Use supported authenticated handoff for workspace sessions. If continuity cannot be proven, record the gap and require safe sign-in. Never export raw secrets into migration files.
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
| R0-03 | Windows and Linux | Installed Tauri behavior | R2 exercised the extracted Linux package under Xvfb and separate nested Wayland probes | Repeat the full walkthrough on installed Windows x64, GNOME Xorg and Wayland |
| R1-01 | macOS ARM64 | Sign in, send once, stream and restore | Matched OpenCode DM, private tool input excluded. Interrupted a 180-line task in Rune and restored all lines, one message and the draft after restart | Verify public DM deltas with an eligible Pi Bot and test extended outages |
| R1-02 | Embedded content | Interactive previews | Isolated bundled WKWebView form with escaped project text | Exercise actual artifacts, project URLs, clipping, focus, WebView2 and Linux embedding |
| R1-03 | Code | Unicode and PTY | Native editor and split diff. Fixed default UTF-8 shell. Rune grid passed paste, pointer, scroll, resize, replay, interrupt and exit on Mac | Repeat with the other target shells |
| R1-04 | Computer | View, control, release and reconnect | Rust decoded a synthetic Box frame over the real tunnel. Control released on disconnect. Reconnect was view-only | Verify real Box and personal pixels, stale input, visible rendering and latency |
| R1-05 | Composer | Preserve inputs and attachments | Mention, Unicode undo, internal folder drop, interrupted PUT retry and cross-client attachment history | Check system IME, Finder drop and Tauri caret behavior |
| R1-06 | Media and upgrade | Record, play, read and transfer sessions | Physical Mac mic discarded in memory. Audio, video and PDF exercised. Ad hoc re-signing interrupted Keychain restore | Rehearse a signed Tauri upgrade and rollback. Repeat media on Windows and Linux |
| R2-01 | macOS ARM64 | Native services in the reference app | Rust targets checked for both clients. The Linux runner lacked the Apple SDK for the Objective-C build and native execution | Build with the Apple SDK and repeat native prompts, Keychain, notifications and device checks on Mac |
| R2-02 | Windows x64 | Native services in the reference app | Both clients passed Rust checks and Tauri linked for Windows GNU | Run the Windows shell, credential, notification, input and capture checks on Windows |
| R8-01 | Each installer | Existing user can upgrade and recover safely | Unverified | Rehearse both directions with private test profiles |
