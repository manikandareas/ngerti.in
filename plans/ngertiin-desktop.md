# Ngertiin Desktop feature parity for Windows and Ubuntu

**Implementation plan · 27 December 2026 · Baseline `dc2c3f21` · Private candidate verification**

See the [reference and verification guide](ngertiin-desktop-verification.md) for the implementation decisions, Mac entry points and reproducible scenarios. This plan preserves the original proposed scope and baseline findings below. The private candidate record identifies the builds, actual test results, pending device checks and rollback pair. A checklist entry here does not certify a target.

**Goal.** A user installs Ngertiin on Windows or Ubuntu, signs in to their existing server, and can work in the same three modes as on macOS. They can let a Bot use their computer, take control back immediately, and continue the same work after restarting. They do not need a source checkout, Rust, Bun or a system Node installation to launch the app.

**Development workflow.** Develop on the current Apple Silicon Mac. Build, install and exercise each target throughout development using native CI runners and, where available, interactive test machines. The owner can wait until a candidate is ready to try the installer. Their first Windows test should validate the experience, with compilation, packaging and automated checks already complete.

**What could block delivery.** Windows Projects needs changes in the server and OpenAB as well as the desktop. Computer Use needs a supported driver, a working approval path and reliable local interruption on each OS. Resolve those questions early. A working installer alone leaves all three open.

| Start here | Question |
| --- | --- |
| [Scope](#scope) | Which systems, modes and features count? |
| [Delivery sequence](#delivery-sequence) | What must work first, and what can proceed independently? |
| [Implementation tasks](#implementation-tasks) | Which code changes and which checks close each task? |
| [Candidate handoff](#candidate-handoff) | What should the owner receive and try? |
| [Decisions still open](#decisions-still-open) | What could prevent full parity? |

## Scope

The requested outcome is functional parity with the current Tauri application. Match each user action, its result and its safeguards. A Windows shortcut or a GNOME consent dialog can differ from the Mac interaction. A hidden feature, an inactive menu item, a simulated driver or a different execution machine leaves an open gap.

### Proposed support matrix

| Target | Package | Automated coverage from the Mac | Interactive acceptance |
| --- | --- | --- | --- |
| macOS 14+ ARM64 | Existing `.app` and preview ZIP | Local development and existing `macos-15` checks | Regression on the current Mac, including an existing profile |
| Windows 11 x64 | Per-user NSIS setup `.exe` with WebView2 bootstrap | `windows-2025` x64 build, installed application and WebDriver | Standard Windows 11 user, physical or interactive VM, plus hardware-specific checks |
| Ubuntu Desktop 24.04 LTS amd64 | `.deb` built on 24.04 | `ubuntu-24.04`, WebKitGTK and Xvfb | GNOME Wayland first, separate Xorg run where available |
| Ubuntu Desktop 26.04 LTS amd64 | Try the same `.deb` first | Install that artifact on `ubuntu-26.04` | GNOME Wayland with its own permission and shortcut checks |

Windows 11 and Ubuntu 24.04 are the proposed first acceptance targets. Record Ubuntu 26.04 separately. Advertise it only after it passes. Windows ARM64, additional Linux distributions, WSL, MSI, AppImage, new providers and public distribution are separate decisions. Keep the current macOS package, identity and data location intact.

[GitHub's runner table](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) includes x64 runners for these builds. The [Windows image runs Windows Server](https://github.com/actions/runner-images/blob/main/images/windows/Windows2025-Readme.md). [Tauri's WebDriver example](https://v2.tauri.app/develop/tests/webdriver/ci/) uses a virtual X display on Linux. Neither environment establishes Windows 11 or GNOME Wayland behaviour. An ARM guest on this Mac also leaves x64 acceptance open.

### Mode boundaries

The reference is the actual [host wiring](../apps/web/host/main/local-runtime/cli-host.ts), [reported capabilities](../apps/web/host/main/local-runtime/tunnel-status.ts) and [desktop preference](../apps/desktop/src-tauri/src/local_runtime.rs). Each mode can use remote workspace features when the server and account permit them.

| Mode | What runs on this computer | What must remain true |
| --- | --- | --- |
| Thin Client · `client_only` | Tauri, the workspace UI and account gateway. Users can view and control an authorized remote Computer | Fresh-account default. No local tunnel, harnesses or automatic requests for screen permissions |
| Device Bridge · `device_bridge` | A scoped reverse tunnel for local browser, approved file transfer and Computer Use when ready | Bots and AI credentials stay on the remote runtime. No local shell, harness, OpenAB daemon or independent live desktop stream |
| Full Local · `full_local_runtime` | Local host, OpenAB, selected harnesses, local commands, projects, task terminals, browser, files, Computer Use and personal screen sharing | Local execution stays bound to its owner, device and selected connection. The account server continues to own Ngertiin's lifecycle |

**Three separate checks.** Watching a remote Box from Windows proves the viewer. Watching the Windows computer from another authorized device proves its screen host. A Bot operating an approved Windows application proves Computer Use. Run all three independently. A Linux Box's virtual Xvnc desktop cannot stand in for a person's Ubuntu session.

### Evidence and completion

Track a result per feature, OS, architecture, desktop session and candidate revision. Start each cell as **untested**. Use **passed**, **failed** or **blocked** with the observed reason. Record the highest evidence available in that cell.

| Evidence | Required observation |
| --- | --- |
| Built | The native target compiles and package contents match the target manifest |
| Installed | The actual installer works in a clean environment and launches outside the checkout |
| Automated | The installed app completes the relevant flow against an isolated API, with simulated dependencies explicitly identified |
| Interactive | The target desktop completes the real interaction, including denial, recovery and cleanup where relevant |
| Provider verified | A real authorized connection runs the selected harness with the expected billing route, independently of fixture runs |

**Ready for owner testing** requires installed and automated evidence for the candidate's advertised flows, no known unsafe behaviour, and a visible list of native checks still outstanding. **Full parity** requires all in-scope Mac outcomes to pass on the named target, including interactive and provider evidence where applicable. A platform limitation remains a gap until the equivalent outcome works or the owner accepts an explicit difference.

## Delivery sequence

| Order | Work | Depends on | Exit condition |
| --- | --- | --- | --- |
| 1 | D0 baseline and D1 native build | Current checkout | A packaged Thin Client opens on both target runners. Mac continues to build. Verify the full runtime bundle again after D4 and D8 |
| 2 | D2 native feasibility probes | D1 test executable | Each risky integration has a working proof or a recorded blocker on each target |
| 3 | D3 workspace and desktop shell, D4 host lifecycle | D1 | Verified account flows work. Mode changes start and stop only the intended processes |
| 4 | D5 files and browser, D6 harnesses and D7 projects | D3–D4, relevant D2 results | Bridge and Full Local complete their respective tasks, including native Windows project operations |
| 5 | D8 screen sharing and control, D9 protected credentials | D2–D5, with D8 input isolation required to close D9 | Owner takeover, emergency stop, isolation and fresh consent work under adverse conditions |
| 6 | D10 candidate and final acceptance | D3–D9 results per target | Reproducible installers, evidence by feature, the owner's final test and a correction path |

Start D2 as soon as the first executable runs. Continue independent tasks while an interactive environment or an upstream capability is unavailable. A failed native probe blocks the affected feature. Keep that result explicit through handoff. Do not wait for the owner's first install to discover build, runtime or protocol failures.

## Implementation tasks

### D0 · Establish the Mac reference and the test environment

- [ ] Exercise the current Tauri build with a disposable verified account and a test workspace. Record the working mode, prerequisite, expected result and denial behaviour for each row in D3–D9. Check actual entry points in [the desktop bridge](../apps/desktop/src-tauri/src/bridge.js) and [workspace client](../apps/web/src/workspace-client.ts). Treat API declarations alone, including open-at-login and updater methods, as unverified until a working Mac flow is found.
- [ ] Inventory current Mac shortcuts, tray activity and notifications, supported local session imports, provider setup, screen behaviour and existing limitations. Separate production features from debug experiments. Preserve existing account data, selection, opt-outs and the current permission policy.
- [ ] Check access to target runners, available disk, CI minutes and permission to push a working branch. Use a branch build with read-only repository permissions and private artifacts. If hosted CI is unavailable, use equivalent native machines or record which builds are blocked. Local edits alone cannot trigger remote checks.
- [ ] Prepare a disposable backend with verified test email, two accounts, team changes, a remote Computer and a temporary Git repo. Start the backend outside Tauri. For packaged tests use a reachable trusted HTTPS origin accepted by [the profile](../apps/desktop/src-tauri/src/profile.rs). Keep development loopback exceptions out of release builds. Use test credentials and redact logs.

**Proof.** Every claimed Mac feature has a reproducible starting state. A contributor can distinguish a baseline gap from a regression and can run the same scenario on either target.

### D1 · Build a real installer on every target

1. Extend [desktop checks](../.github/workflows/checks.yml) with independent native jobs. Keep the existing Mac Swift checks. Install the pinned repository toolchains and frozen dependencies, including the separate web install. Add MSVC, the Windows SDK and matching Edge WebDriver on Windows. Add GTK, WebKitGTK 4.1, AppIndicator, WebKitWebDriver and Xvfb on Ubuntu. Preserve a failed job's diagnostics while other targets finish.
2. Fix native compile barriers first. Audit unconditional Unix imports in [workspace local files](../apps/desktop/src-tauri/src/workspace_local_files.rs), signals, process groups, file permissions and platform-only tests. Separate OS-specific operations at their existing call sites. Keep unsupported operations unavailable until the real implementation exists. Do not weaken a shared check to obtain a green build.
3. Update [Tauri configuration](../apps/desktop/src-tauri/tauri.conf.json), [build selection](../apps/desktop/scripts/build.ts), [icons](../apps/desktop/scripts/generate-icons.ts) and [toolchain discovery](../apps/desktop/scripts/toolchain.ts). Generate the right ICO, PNG sizes and tray assets. Keep Apple formats and tools on macOS. Align [script profiles](../apps/desktop/scripts/profile.ts) and Rust locations, executable extensions, path separators and private directory checks. Resolve packaged resources from the installed layout instead of requiring `Contents/MacOS`.
4. Use the current web assets for the first installed Thin Client probe. Then extend [runtime packaging](../apps/desktop/scripts/local-runtime.ts) around the existing [target map](../apps/web/local-runtime/prepare.mjs). Map `win32-x64` to the Node `win-x64` archive and `linux-x64` to `linux-x64`. Pin and verify each archive separately. Stage Node, OpenAB, host, session reader, setup worker, adapters, jobs, required native helpers, licenses and notices. Validate executable names, contained paths, file types and architecture in the installed copy. Fail a full bundle missing a required asset.
5. Adapt [package verification](../apps/desktop/scripts/verify-package.ts), [local installation](../apps/desktop/scripts/install-package.ts) and [preview archives](../apps/desktop/scripts/archive-preview.ts). Use the [Windows NSIS installer](https://v2.tauri.app/distribute/windows-installer/) and [Debian bundle](https://v2.tauri.app/distribute/debian/). Declare actual runtime dependencies. Exercise WebView2 installation and Debian dependency resolution on fresh images.

**Proof.** Run the existing desktop lint, typecheck and tests per supported target. Build and install the package, run from a path with spaces as an ordinary user, load the bundled UI, relaunch, focus the first instance and uninstall. Use a fresh job with no checkout for the installed smoke test. Prove bundled executables are used even if developer tools exist on the runner. Never hand off the preliminary Thin Client build as a full candidate.

### D2 · Resolve the highest-risk native features early

Use a disposable editor, a test account and sample media. Run the probes on an interactive target when available. Keep CI simulations labelled. Record the tested OS, desktop, driver version, dependency, failure and recovery for each result.

| Probe | Windows 11 | Ubuntu GNOME | Required result |
| --- | --- | --- | --- |
| Native app control | Evaluate scoped UI Automation and foreground input | Evaluate AT-SPI and portal-mediated input on Wayland, XTest separately on Xorg | Identify one approved window, observe it, type and verify a harmless value, deny another app, stop during input |
| Personal screen | [Windows Graphics Capture](https://learn.microsoft.com/en-us/windows/apps/develop/media-authoring-processing/screen-capture) and a compatible encoder | [ScreenCast](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.ScreenCast.html), [RemoteDesktop](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.RemoteDesktop.html) and PipeWire | Decode a moving frame in the actual Ngertiin viewer, map input to the selected source and handle revoked permission |
| Emergency stop | Register an available global shortcut and test a conflict | Probe [GlobalShortcuts](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.GlobalShortcuts.html) at runtime. Test Xorg key grabs separately | Stop from outside the focused app, including when the network or runtime is stalled. Confirm no further input |
| Owner verification | Test [Windows Hello or PIN](https://learn.microsoft.com/en-us/windows/win32/api/userconsentverifierinterop/nf-userconsentverifierinterop-iuserconsentverifierinterop-requestverificationforwindowasync), cancellation and missing configuration | Test a native authentication agent that verifies the signed-in owner, including missing or cached authorization | A specific pending action needs its intended human. A wrong identity, stale result or failed check grants nothing |
| Media and webview | Test microphone consent, recording and video decode in WebView2, including missing codecs | Test WebKitGTK media permission handling and available GStreamer codecs | Record and replay a short sample, verify transcription with an authorized service, deny and retry without restarting |

**Driver decision.** [The existing Mac integration](../apps/web/host/main/local-runtime/cua-stream.ts) discovers a Codex-installed `cua_repl`. [The server tool](../apps/server/src/lib/claude-code-preview/preview-tools/local-cua.ts) expects JavaScript with a particular API. Prove supported third-party use and protocol compatibility before reusing any driver. Evaluate [Cua Driver's platform coverage](https://cua.ai/docs/cua-driver/concepts/platform-support) and [tool contract](https://cua.ai/docs/cua-driver/reference/mcp-tools) as a separate candidate. Its GNOME helper, Shell restart, toolkit coverage and portal limitations need explicit evaluation. No driver is selected yet.

If a supported driver exposes structured actions, negotiate that contract end to end and keep the existing Mac contract for compatible hosts. Do not evaluate model-supplied JavaScript in the privileged host or translate arbitrary scripts by string replacement. If no driver qualifies, evaluate a bounded native action set against the same tasks. Report missing actions individually. A browser-only demonstration cannot close native Computer Use.

**Ubuntu constraint.** The [GNOME 46 portal list](https://github.com/GNOME/xdg-desktop-portal-gnome/blob/46.2/data/meson.build) lacks the shortcut backend present in [GNOME 50](https://github.com/GNOME/xdg-desktop-portal-gnome/blob/50.0/data/meson.build). [Ubuntu 26.04](https://documentation.ubuntu.com/release-notes/26.04/summary-for-lts-users/) needs Wayland coverage. Test the active portal and actual binding. If reliable local interruption cannot be established, keep automated input unavailable and leave parity open.

### D3 · Deliver the complete workspace and native shell

Keep the current [Rust gateway](../apps/desktop/src-tauri/src/gateway.rs), [window host](../apps/desktop/src-tauri/src/host.rs) and [restricted renderer permissions](../apps/desktop/src-tauri/capabilities/main.json). Inject the real platform into the bridge, which currently reports `darwin` on every OS. Expose an action only when its handler exists. Use live host status for permission and availability changes. An old client or unavailable host must receive an explicit unsupported result for an action it cannot perform.

| Area | Implementation and acceptance |
| --- | --- |
| Workspace authentication | Follow [workspace requests](../apps/web/src/workspace-request.ts) through `/_workspace/` and its session cookie. Verify email code, enabled social login, MFA, account and team switch, session revocation, logout, restart and changing server. Check passkeys against the actual relying party and origin. If loopback cannot satisfy them, use a supported browser return with state validation or record the gap. Never relax origin checks |
| Native renewal | Exercise `/_desktop/login` and the `/v1/` path independently. Port [CredentialStore](../apps/desktop/src-tauri/src/credential_store.rs) using the [CLI's existing native stores](../apps/cli/src/secret.rs) as references for Windows Credential Manager and Linux Secret Service. Isolate by manager and server, restrict access to renewal credentials, rotate, revoke and clear. Simulate a locked or missing store without a plaintext fallback |
| Workspace behaviour | Against the live test API, exercise onboarding, DM and group, selected Bot reply, streaming, queue, stop, approval, reconnection, drafts, search, Board, Goals, Routine, files, Marketplace and Settings. Check external OAuth return, cancelled or stale callback, remote Box viewing and release of input on close |
| Window and tray | Preserve single instance, zoom, native decorations, drag, maximize, scaling, geometry, clipboard, file drop, keyboard shortcuts and both themes. Update [tray activity](../apps/desktop/src-tauri/src/tray_menu.rs) for working, unread, attention, offline, open, stop and quit. Verify [Linux tray menu](https://v2.tauri.app/learn/system-tray/) access without hover or left-click assumptions. If no tray is available, leave a reliable route to reopen or quit. Test icon selection, persistence and reset on each OS surface |
| Notifications and power | Port native show, permission, click-to-open, dismissal and cleanup. Route to the correct account and conversation. Clear stale events on switch. Exercise minimize, lock, sleep, wake, network loss and background work. Check that [visibility changes](../apps/desktop/src-tauri/src/power.rs) release viewer input and resume fresh state without duplicate subscriptions |
| Files and voice | Test upload, paste, preview, download, reveal, linked files, HTML preview outside the privileged bridge and [private cloud export](../apps/desktop/src-tauri/src/cloud_export.rs). Preserve scope, byte limits, cancellation, safe replacement and temporary-file cleanup. Exercise [dictation](../apps/web/src/components/agent/panel/useVoiceDictation.ts) from recording to the composer, including denied and missing microphones |
| Mode selection | Replace Mac-specific assumptions in [onboarding](../apps/web/src/views/onboarding/OnboardingFlow.tsx), [This Computer](../apps/web/src/views/settings/ThisComputerCard.tsx), [status text](../apps/web/src/views/settings/thisComputerPresentation.ts), desktop shortcuts and server prompts. Show only relevant steps and the actual registered emergency shortcut. Give actionable recovery in Indonesian and English |

**Proof.** Start with no runtime prerequisites installed. Sign in, complete a conversation and a remote approval, reopen a downloaded file, receive a notification, restart and switch accounts. The previous account's streams, previews, notices and device state must disappear. Repeat in the installed webview on both targets.

### D4 · Supervise Device Bridge and Full Local

- [ ] Resolve Node and OpenAB consistently across [runtime launch](../apps/desktop/src-tauri/src/local_runtime.rs), [setup](../apps/desktop/src-tauri/src/local_setup.rs), [local session import](../apps/desktop/src-tauri/src/local_sessions.rs) and the [bundle reader](../apps/web/host/main/local-runtime/bundle-manifest.ts). Support Windows executable suffixes. Stage the same resources for [development](../apps/desktop/scripts/dev-bundle.ts) and installed runs.
- [ ] Replace the Mac-only startup memory measurement and runtime supervision with platform equivalents. Evaluate Windows system memory, process tree usage and pressure notifications, and Linux `MemAvailable`, pressure and applicable cgroup limits. Calibrate using measured low-memory behaviour. Preserve retry, explicit unavailable status, shutdown under pressure and recovery. A missing measurement must never report healthy.
- [ ] Launch with a small environment allowlist. Include required Windows system, home, temporary and application paths or Linux display, Wayland, XDG and session bus variables. Preserve path casing and delimiters. Keep unrelated secrets out of child environments. Resolve CLI and browser locations when launched from the desktop menu.
- [ ] Use [Windows Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects) and Unix process groups for owned descendants. Track process identity across restarts. Port the Windows cleanup gap in [OpenAB process management](../apps/web/host/main/local-runtime/openab-process.ts). Never terminate an unrelated process based on its executable name or a recycled PID.
- [ ] Reconcile [desktop project identity](../apps/desktop/src-tauri/src/project_folders.rs) with [existing CLI identity](../apps/web/host/main/device-identity-core.ts). Keep saved IDs, distinguish CLI and desktop roles, and test supersession, explicit takeover, revoke and an offline restart. Reuse the current mode preference, including prior opt-outs.
- [ ] Keep capability reports, server admission, host checks and UI consistent. Derive availability from the actual mode, installed components, current session and permissions. Invalidate grants and close stale streams on mode, user, team, server or device changes. Keep account and native approval boundaries intact across reconnects.

**Wire compatibility.** Keep `client_only` disconnected from the local tunnel. Map `device_bridge` to `bridge` and `full_local_runtime` to `full_runtime`. Reuse the current [host protocol](../apps/web/host/main/local-runtime/tunnel-protocol.ts) and [server schema](../apps/server/src/lib/agent/devices/local-runtime/protocol.ts). Propagate changes through [presence updates](../apps/server/src/lib/agent/devices/local-runtime/holder.ts) and [stream authorization](../apps/server/src/lib/agent/devices/local-runtime/holder-receiver.ts). The shared capability enum is closed. Introduce any required project or driver protocol version as an optional, validated field and test older peers. Never infer Windows project support from `exec`, interactive terminal support from a shell command, or input control from `desktopOpen`.

**Proof.** Run Thin Client → Bridge → Full Local → Thin Client twice. Observe registrations, tunnel capabilities, process trees, memory and active streams. Repeat with a child crash, CLI conflict, revoked account and failed measurement. No stale host, duplicate Computer, orphan helper or leaked authorization may survive the transition.

### D5 · Local files, browser and SSH

| Task | Windows work | Ubuntu work | Shared checks |
| --- | --- | --- | --- |
| Private files | Apply user-scoped ACLs, validate opened handles and file identity, account for junctions, reparse points, hard links, alternate streams, reserved names and path aliases | Preserve owner, mode and descriptor-relative no-follow checks, including symlinks and hard links | Reject traversal, directory swaps, a changed target during consent, stale grants and partial saves. Test spaces, Unicode, long names and cancellation |
| Device Bridge transfers | Replace the Swift confirmation helper with an owner-verified native dialog | Bind the native prompt to an authenticated owner action using the D2 result | Preserve [Bridge policy](../apps/web/host/main/local-runtime/bridge-files.ts). New transfers default on, with a Settings opt-out. Allow once or share that folder until Bridge stops. A fresh save in the designated Ngertiin download folder keeps its exception. Replacements always prompt. A denial or timeout transfers no bytes |
| Local browser | Find an installed compatible Edge or Chrome executable outside PATH and verify an isolated launch | Check packaged Chromium or Chrome, including Snap restrictions on profile locations | Extend [discovery](../apps/web/host/main/local-runtime/cli-chromium.ts) and [browser connectors](../apps/web/host/main/local-runtime/cli-browser.ts). Test navigation, tabs, observation, recording, replay, project preview, download and restart. Keep the user's normal browser profile separate. Report missing browser independently of WebView availability |
| SSH join | Discover the Windows OpenSSH client and explain a missing optional component | Resolve the installed OpenSSH client | Preserve [host validation, trusted host keys, cancellation and stdin transport](../apps/desktop/src-tauri/src/ssh_join.rs). Connect from each desktop to a supported Unix target. The current [remote bootstrap](../apps/desktop/src-tauri/src/ssh_join.sh) still targets a POSIX host |

**Proof.** A remote Bot completes a permitted browser action and a file round trip through Bridge. Reject an overwrite and confirm the original is unchanged. Stop and restart Bridge, verify the previous folder grant is gone, then disable transfers and verify the server cannot dispatch them. No local harness or shell may start.

### D6 · Full Local providers, setup and recovery

Keep [the existing provider list](../apps/web/src/api/local-agent-providers.ts), [installer](../apps/web/host/main/local-runtime/agent-cli-install.ts) and runtime adapter inventory distinct. An adapter in a package proves only that its files are present.

| Profile | Required checks on both platforms |
| --- | --- |
| Codex / ChatGPT · ACP | Discover native executable and supported account storage. Verify subscription and API-key configurations independently, including a missing or expired selected connection |
| Claude Code · ACP | Check native launcher, shell dependencies, account detection, permissions and cancellation without Apple Keychain assumptions |
| OpenCode · ACP | Validate actual installed binary, configured provider, selected model, session resume and availability of a working install method |
| Pi · ACP | Verify CLI discovery, shell selection, RPC adapter, tool approval and resume after restart |
| Muse Code · SDK/MSP | Verify configured SDK and API-key route. Keep subscription unverified until independently demonstrated. Do not advertise automatic installation without a working path |
| Grok, Antigravity, dsh and Hermes | Inventory the current Mac surface and package entries. Report any working Mac behaviour that lacks coverage. Keep deferred runtime activation separate pending explicit scope decisions |

- [ ] Verify detection, install or guided prerequisite, sign-in, status, usage, model list, update and removal where the reference supports them. Do not assume bundling Node provides npm, Git, vendor CLIs or subscriptions. Missing prerequisites should affect only the relevant feature.
- [ ] Preserve per-owner homes, chosen connection, server admission, persisted sessions, tool approvals and cancellation. Port the shell credential refresh behaviour in [shell-guard.ts](../apps/web/host/main/local-runtime/shell-guard.ts) to supported Windows shells. Verify credential rotation during a long session without printing or copying secrets into transcripts.
- [ ] Test local setup sync, app-owned and inherited skills, and [Claude and Codex session import](../apps/web/host/main/local-sessions.ts). Import only the selected material. Verify account change mid-import, attachment integrity and cancellation.
- [ ] Check [direct attachments](../apps/web/host/main/local-runtime/attachment-stream.ts) separately from the jobs disabled on Windows in [config.ts](../apps/web/host/main/local-runtime/config.ts). Port required job execution and safe [idle session cleanup](../apps/server/src/lib/claude-code-preview/session-home-reclaim-job.mjs). Keep a home when its activity cannot be determined. Exercise stale cleanup after a crash without deleting live work.

**Proof.** For each agreed profile, start a new conversation, attach a file, approve or deny a tool, stop an active run, verify native termination and resume after restart. Record actual billing evidence separately. Fixture providers prove orchestration only. Use authorized accounts for live checks, with no silent provider switch or paid fallback.

### D7 · Projects, Code Tasks and interactive terminals

Windows currently hits two independent blockers. [Project admission](../apps/server/src/lib/agent/projects/host.ts) returns `project_computer_unsupported` for Windows, and [OpenAB's interactive terminal](../apps/runtime/openab/crates/openab-gateway/src/adapters/runtime_terminal.rs) declares Unix-only availability. A successful [one-shot command](../apps/web/host/agent/local-exec.ts) leaves both issues open.

1. Trace all callers in [the projects module](../apps/server/src/lib/agent/projects/). Separate repository-relative paths from OS-native absolute roots. Reuse the fixed [host file program](../apps/server/src/lib/agent/projects/file-program.ts) pattern for data-driven operations. Prefer native path APIs and Git argument arrays. Replace POSIX-only quoting, `unset`, `pwd -P`, shell pipelines and leading-slash validation in the Windows path. Clear inherited Git overrides. Keep existing Mac and Ubuntu semantics.
2. Support local drive roots, spaces, Unicode, case differences, CRLF, long paths and executable discovery. Define explicit handling of UNC and device paths before accepting them. Verify containment and identity at use time. Keep unsupported paths closed with a specific explanation. Support reveal and opening a file in a discovered editor.
3. Exercise root inspection, project creation, file read/write and revision conflict, import, search, Git status/diff, worktree creation, parallel Code Tasks, build/preview, review, commit, restore/rewind, retention, checkout cleanup and recovery after disconnection. Use disposable repositories. Test remote push and PR operations only against an authorized test destination.
4. Implement [ConPTY](https://learn.microsoft.com/en-us/windows/console/createpseudoconsole) behind the existing OpenAB terminal transport. Retain Unix PTY on Ubuntu. Update [ACP capability reporting](../apps/runtime/openab/crates/openab-gateway/src/adapters/acp_server.rs) and [server admission](../apps/server/src/lib/claude-code-preview/runtime-terminal.ts) together. Preserve the task checkout, working directory, quotas, streaming, resize, UTF-8, Ctrl+C, close, exit status and child cleanup.
5. Permit Windows projects only for a tested capable host. Recheck manager access, current owner, device binding and checkout lease before each mutation. Old clients and unsupported hosts must still refuse safely. Test both an older server with a new desktop and a new server with an older desktop.

**Proof.** Adapt the existing [native project](../scripts/project-workspace-native-e2e.ts), [terminal](../scripts/project-workspace-terminal-e2e.ts) and [attachment](../scripts/project-workspace-attachments-e2e.ts) scenarios. From the installed app select a folder, create a task, edit, run and interrupt a command, restore a checkpoint and reopen after restart. Verify a second task and uncommitted work remain intact.

### D8 · Personal screen, Computer Use and immediate local stop

Build on the [Mac host lifecycle](../apps/web/host/main/local-runtime/mac-screen.ts), [input lease](../apps/web/host/main/local-runtime/desktop-input.ts), [server relay](../apps/server/src/lib/claude-code-preview/runtime-desktop.ts) and [viewer](../apps/web/src/views/DesktopPanes.tsx). Keep personal screen access owner-only. Preserve the separate Box isolation model. Running several terminals remains possible while one foreground input lease is held.

**Screen sharing in Full Local**

- [ ] Implement the selected capture backend per OS. Restrict helper communication to the owning process and user. Retain the authenticated tunnel, display ownership, idle cleanup, frame limits and viewer ticket checks. Expose only sources the user granted. Keep any personal screen transport off public network interfaces.
- [ ] Verify the current RFB and H.264 path with real decoded frames on WebView2, WebKitGTK and the existing Mac viewer. If decode fails, test another encoding already supported by the viewer before adding a dependency. Report an actionable error if none works. Check first frame, frame pacing, CPU, memory and idle release against the Mac reference using the same workload.
- [ ] Map logical coordinates to the actual capture source across scaling, monitor change, rotation and resize. Check focus, window fitting and restoration against [the Mac screen helper](../apps/web/local-runtime/mac-screen-host.swift). Record any compositor restriction on moving or resizing another app's window. Invalidate stale coordinates before sending more input.
- [ ] On Windows respect [input integrity restrictions](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput), lock and secure desktop transitions. On Wayland bind input and capture to the granted portal session. Handle source changes, withdrawn consent and expired restore tokens. Never silently switch to another screen or request elevated privileges to continue.

**Bot control in Bridge and Full Local**

- [ ] Connect the D2 driver through [the tunnel](../apps/web/host/main/local-runtime/tunnel-streams.ts), server tool and [approval flow](../apps/server/src/lib/claude-code-preview/preview-tools/local-cua-approval.ts). Advertise only operations supported by the selected host. Bind every operation to current owner, team, device, Bot, thread, run, permission and target application. Preserve existing conversation-level policy, native consent and per-use credential approval.
- [ ] Test foreground and background behaviour separately. Pause or refuse if the intended window cannot be identified, authority changes or the user takes over. Never redirect keystrokes to whichever window happens to be active. Keep raw commands, credentials and private observations out of chat and diagnostic artifacts.
- [ ] Keep view-only as the initial state. Make human takeover exclusive across sessions and viewers. Reconnect as a viewer. Release control on close, permission loss, account switch, lock or disconnect. Invalidate queued input from an earlier lease. Do not auto-resume a locally stopped operation.

**Emergency stop in both modes**

- [ ] Port [the visible indicator, tray action and shortcut](../apps/desktop/src-tauri/src/cua_guard.rs). Replace reliance on macOS Carbon and `SIGUSR1` where unavailable. Use an authenticated local control path independent of network round trips and the busy runtime lock. Retain an OS-level way to stop the bound input helper if it stalls.
- [ ] On stop, refuse new input, cancel pending actions, release held keys and buttons, revoke the lease and close the affected driver. Send `user_local_stop` to the server when connected. Reflect confirmed stop separately from a request still awaiting confirmation. Preserve unrelated terminal work and future Routine schedules.

**Proof.** Run the disposable editor scenario from D2 with a second viewer. Deny access, then approve one app. Take control during typing, drop the connection, lock the machine and revoke permission. Repeat emergency stop offline and with a stalled helper. Check actual input and process exit, measure stop latency, and confirm that no queued action runs after reconnect. Check that the previous window bounds are restored where supported.

### D9 · Protect saved website credentials

The [Mac implementation](../apps/desktop/src-tauri/src/website/mod.rs) has architecture, configured portal and debug-only restrictions for protected execution. Establish exactly which save, readiness and use flows D0 observed. Match that scope. A general-purpose production website vault would expand the current contract.

1. Keep native account renewal, app OAuth, provider login, Bridge file approval and website credentials separate. Design a protected entry surface and store for each target. Windows user storage and the [Linux Secret Service](https://specifications.freedesktop.org/secret-service/latest/ch10.html) alone do not demonstrate isolation from another process under the same user.
2. Require fresh human approval for **every Bot use** of a saved website credential. Bind approval to the person, site, item revision, device, operation and expiry. Saving, an earlier approval, Full Access, a file grant or an unlocked vault cannot authorize another use.
3. Exclude agent observation and input during protected entry. Recheck scope and isolation after every native dialog. Invalidate the operation if a control lease intervenes, even briefly. Keep secrets out of the renderer, clipboard, logs, model context, screenshots and test artifacts. Fail closed if isolation is unavailable.
4. Exercise save, cancel, unlock, authorize once, deny a second use, switch team mid-dialog, expire the request, revoke the device and interrupt after submission. Reconcile uncertain outcomes before any replay.

**Proof.** Use a disposable account and controlled test portal. Verify the intended operation occurred once and a second attempt needs another human decision. If the only verified path is a development fixture, report that exact scope and leave production availability unclaimed.

### D10 · Produce test candidates without publishing a release

| When | Run | Keep |
| --- | --- | --- |
| Each authorized working-branch update | Desktop compiler, lint and targeted checks on all three build OSes. Run affected web, runtime and server checks alongside them | Per-target result, failing step and sanitized logs |
| Once installers exist | Build in clean native jobs. Download into fresh test jobs. Install, launch and run [Tauri WebDriver](https://v2.tauri.app/develop/tests/webdriver/ci/) against the isolated API. Exercise both a new profile and an upgrade from the previous candidate | Exact package, checksum, target, app and runtime versions, source SHA, compatible server revision, scenario results and skipped checks |
| Before handoff | Re-run failed scenarios on the corrected build. Repeat Mac regression. Check interactive targets where available, including real permission prompts, two monitors, suspend/resume and microphone | One result per actual OS and session, with unresolved limitations and signing status |

Use a separate private candidate job or workflow. The current [release workflow](../.github/workflows/release.yml) expects a single Mac preview, publishes images and prepares a draft. Running it is unnecessary for these tests. Keep untrusted changes away from credentials and privileged runners. Never include profiles, tokens, private repositories or user recordings in artifacts.

**Compatibility and rollback.** Test server and desktop together on an isolated environment before enabling new capabilities. An installed client connected to the current server can still encounter the Windows project refusal. Keep the previous installer and compatible backend revision available. If a new feature fails, withdraw only its advertised capability, stop its helpers and preserve the profile, drafts, credentials, projects and other modes. Verify rollback against a disposable upgraded profile. Never silently change execution machine or billing to recover.

## Candidate handoff

Provide one download per tested platform, with an adjacent checksum and short instructions in Indonesian. The file names below are proposed. Every handoff identifies the exact tested build and where it can connect.

Before handoff, account for every D0 outcome. Classify any remaining gap as missing implementation, an unavailable prerequisite or pending interactive verification. A build with missing implementation is a partial preview. Only a build with all in-scope paths implemented and the automated criteria met qualifies for the requested final owner test.

| Artifact | Intended use |
| --- | --- |
| `Ngertiin-<version>-windows-x64-setup.exe` | Install as an ordinary Windows 11 user. State signing status, network requirements and any missing system component |
| `ngertiin_<version>_amd64.deb` | Install with dependency resolution. List the Ubuntu releases and desktop sessions actually tested |
| Existing macOS preview ZIP | Regression reference for the same source revision |
| Per-target test summary | Show passed, failed, blocked and untested features. Identify real provider checks, optional prerequisites, remaining interactive checks and recovery instructions |

Include a compatible test server or clearly identify the required server build. Users should not need to compile the app, set environment variables, install development tools or disable OS protections. Explain optional browser, Git, SSH, provider and account requirements only when relevant.

### Final owner walkthrough

Use Windows first if that is the available device. The same walkthrough applies to Ubuntu with its own permission dialogs. Complete CI and any available interactive checks before asking the owner to participate.

| Try | Expected result |
| --- | --- |
| 1. Install, sign in, send a message and reopen the app | The correct workspace and history return. Thin Client does not start local Bots |
| 2. Minimize, open a notification, record a voice message and download a file | The right conversation opens. Permission denial has a recovery path. The file opens locally |
| 3. Enable Bridge, ask a remote Bot to use a test browser and transfer a sample file | The Bot uses the selected computer. Denying a replacement leaves the file untouched. Turning transfers off takes effect |
| 4. Approve control of a disposable editor, then use the local stop shortcut while another app is focused | The active indicator is visible. Input stops immediately and remains stopped after reconnect |
| 5. Enable Full Local, connect one authorized provider and open a disposable Git project | A local Bot completes a task, uses an attachment and an interactive terminal, then resumes after restart |
| 6. From another authorized device, view the personal screen, take over and disconnect | The selected display is readable, the pointer lands correctly and only one party controls input |
| 7. Where protected login is supported, approve a sample use and decline the next request | The second operation does not execute. No secret appears in the conversation |
| 8. Lock, wake, switch account, return to Thin Client and quit | No stale viewer, permission, notification, local Bot or helper remains for the previous account |

For a failure, capture only the candidate version, OS build, desktop session, attempted action, expected result and sanitized error. Reproduce on the matching target, correct it from the Mac, regenerate the installer and repeat the affected flow. Windows results never close Ubuntu verification.

## Decisions still open

| Decision | Proposed default | What resolves it |
| --- | --- | --- |
| Target versions and formats | Windows 11 x64 NSIS and Ubuntu 24.04 GNOME amd64 DEB first, then verify the same DEB on 26.04 | Clean installs and interactive evidence on each claimed system |
| Interactive machines | Use authorized CI throughout, then an interactive VM or physical machine when available. The owner can be the first real-device tester at the end | Access to the target session. Until then label the candidate ready for testing only if the automated criteria pass |
| Native Computer Use | Retain the Mac path. Select a supported target driver only after D2 | Demonstrated app scoping, permissions, cancellation, licensing, packaging and reliability on that OS |
| GNOME desktop differences | Require a tested local stop and explicit permission handling | Prove interruption on the installed session. Keep any remaining shortcut, background input or window-management difference visible |
| Protected credentials | Match the verified Mac scope and require fresh approval | Demonstrate owner verification and isolation on each target, or keep the feature blocked |
| Provider coverage | Qualify the five current profiles independently and document the remaining inventory | Actual Mac baseline, vendor support and authorized live account evidence. Additional runtime activation requires a scope decision |
| Signing and release | Private test artifacts with explicit signing status | Signing credentials and release approval are separate from implementing and testing the port |

**First implementation change.** Establish D0, then add the D1 Windows and Ubuntu build jobs alongside the Mac job and make the installed Thin Client open the packaged workspace. Use that executable for D2 before investing in a particular native driver.
