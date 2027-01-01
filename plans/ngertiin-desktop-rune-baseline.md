# Rune desktop measurements and verification

31 December 2026 – 1 January 2027 · macOS ARM64 and Linux x64 · [Master plan and open checks](ngertiin-desktop-rune.md#acceptance-and-gap-register)

The two clients displayed the same private conversation on the test API. Rune used both a disposable fixture and its normal server selection flow with an isolated debug profile. Tauri still owns the local runtime and remains the default desktop. Neither milestone has passed full acceptance.

The [paired Linux benchmark](#paired-linux-benchmark) compares visible release clients with the same workloads. The [Linux walkthrough](#linux-workspace-verification) covers the preview, composer, settings, recovery and Computer checks. The earlier Mac observations below retain their original scope.

## Current Mac builds

The initial **1 January** pair is in the ignored `.dev/desktop-rune-build/` directory. `Measured.app` contains the rebuilt Tauri host, the production Vite workspace, a local [timing observer](../apps/desktop-rune/scripts/reference-metrics.js) and the newly compiled OpenAB with UTF-8 terminal defaults. `Rune Lab.app` is the signed development prototype with a microphone usage description. Both passed ad hoc signature verification. Check the six inputs with `shasum -a 256 -c JAN-SHA256SUMS` in that directory. The December captures below belong to the earlier pair. The latest headless scene captures and their UI trees live under `.dev/desktop-rune-evidence/january/`. The app and fixtures changed during the walkthrough. These hashes identify that first pair. The [follow-up](#january-verification-follow-up) records the updated binaries and measurements.

| Final local input | SHA-256 |
| --- | --- |
| Rune executable | `0659124396d3f4abd6d018e0aff15cfd15654f40015a348ebabec0cd46a4ca6c` |
| Measured Tauri executable | `3d9d335362553ea278ee6f35d3867e5aeb28aee583ac47cad86a81c80e8ef59a` |
| Tauri workspace module | `dd6a3092c6ed7626fa75871b3b520121db17c710a3561eb368a4a1e6198236dc` |
| OpenAB executable | `d290c46602dcb1486e564b6a733da69864b8cff77e2b2ec09ad4d4a955fb13c4` |

From [apps/desktop-rune](../apps/desktop-rune), [mac-lab.sh](../apps/desktop-rune/scripts/mac-lab.sh) stages a separate pair from a supplied, freshly rebuilt and signed development app. The default run verifies the runtime layout, builds a debug Rune app and adds the observer only to the Tauri copy. For release comparisons, supply the rebuilt Tauri release bundle and append `--matched-release` to the first command. This uses the [paired release profile](../apps/desktop-rune/scripts/benchmark/release.toml) for Rune and keeps the signed Tauri copy unchanged. Record the source build separately because the script cannot determine its optimization flags from the signature. Supply a bundle containing the current OpenAB build. Staging alone cannot update an old runtime. The local desktop installation is untouched.

```sh
bash scripts/mac-lab.sh "/absolute/path/to/development.app"
# Set LAB to the new staging directory printed by the script.
export TAURI_BIN="$LAB/Measured.app/Contents/MacOS/ngertiin-desktop"
export NGERTIIN_TEST_OPENSSL=/opt/homebrew/opt/openssl/bin/openssl
bun --no-env-file scripts/fixture.ts "$TAURI_BIN"
```

After steps 1 and 2 under Repeat the experiment, launch the Rune executable in a second shell with the printed disposable directory and the same LAB directory. FFmpeg prepares a synthetic video and a four-second test tone. The two-page PDF comes from [the fixture generator](../apps/desktop-rune/scripts/media.ts). The sample recorder and the conversation microphone both use the selected physical input. Obtain permission before recording.

```sh
NGERTIIN_RUNE_FIXTURE="$FIXTURE" "$LAB/Rune Lab.app/Contents/MacOS/ngertiin-desktop-rune"
```

For a separate, non-interactive Box check, run `bun --no-env-file scripts/box.ts` with the same OpenSSL prerequisite. The script creates a separate database and synthetic display and removes them on exit. It does not access a personal screen. On a Linux test host with Xtigervnc, xauth, xsetroot and xdotool, add `--xvnc` to verify the private X display and pointer through the same tunnel.

## December reference identity

The installed copy in `~/Applications` was dated 6 December. It was excluded and left untouched. Local HEAD and the remote main branch both pointed to `c469c92357ed17f8e86df2944c6364ac0e764766`. The last change to the desktop, web or server was `d3043dc9097c9d2fa353cfc4e488f9d34c3993a8`. A scoped Git diff against that revision was empty.

The reference was a separate development app bundle, version 0.2.0, identifier `in.ngertiin.desktop.development`. The debug Rust host and production Vite workspace were rebuilt from this checkout. The 30 December OpenAB runtime bundle was reused after validation, its host scripts rebuilt, and the resulting app ad hoc signed and verified. This run covers a packaged development build. Distribution signing and installer behavior remain open.

| Measured file | SHA-256 |
| --- | --- |
| Excluded installed executable | `7092a06302ec59364b1e5e86733155b7dc26ff9e6705e3a26a87c893b1ef3439` |
| Rebuilt executable | `fb9564e40212859cea6f84f515b48613ecbce11085f49b187b3ab880431ec310` |
| Bundled `web/index.html` | `f58b7bfdc3d82b30c7955c9001d1660afd02b738cc4c5c99d2f446e8c127d965` |
| Bundled `web/assets/index-oE-6OdY-.js` | `dd6a3092c6ed7626fa75871b3b520121db17c710a3561eb368a4a1e6198236dc` |

The Mac used for the December run retains `Reference.app` and `Ngertiin Rune.app` under the ignored `.dev/desktop-rune-build/` directory. Both passed `codesign --verify` after staging. Run `shasum -a 256 -c SHA256SUMS` there to verify the measured files. To use this reference from `apps/desktop-rune`, set `TAURI_BIN="$PWD/../../.dev/desktop-rune-build/Reference.app/Contents/MacOS/ngertiin-desktop"` before starting the fixture. Launch it through the fixture to isolate the device profile.

For a repeat, build the reference using the [desktop build scripts](../apps/desktop/scripts/build.ts). Verify the executable path of the running process, the bundled HTML and its actual module entry before accepting captures. The bundle name, modification date and version alone do not identify the renderer. Rebuild commands for the two measured inputs, from the repository root with `WEB_OUT` set to a new, empty staging directory, are

```sh
git rev-list -1 HEAD -- apps/desktop apps/web apps/server
cargo build --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --bin ngertiin-desktop
(cd apps/web && NODE_ENV=production ./node_modules/.bin/vite build --config vite.workspace.config.ts --outDir "${WEB_OUT:?set an absolute staging path}")
```

## Repeat the experiment

Use Rust 1.99 or newer, Cargo, the repository's Bun dependencies, Git, OpenSSL with `-addext` and the platform build prerequisites. Rune and Rune Kit share revision `0923d43a23f5d0b846db416328bfa67d36d8c8de`. Run from [apps/desktop-rune](../apps/desktop-rune). A server without a native desktop can run the build, unit checks and scene capture with the required rendering libraries and fonts. The commands below were verified on the Mac. Linux VPS execution remains unverified.

```sh
cargo build --locked
cargo test --locked
out=$(mktemp -d)
for scene in paper ink code; do
  target/debug/ngertiin-desktop-rune --scene "$scene" --snap "$out/$scene.png" --tree "$out/$scene.tree"
done
```

For live behavior, start the [private fixture](../apps/desktop-rune/scripts/fixture.ts) from the same directory. Pass the absolute executable inside a freshly built desktop bundle. On the test Mac, `NGERTIIN_TEST_OPENSSL` pointed to `/opt/homebrew/opt/openssl/bin/openssl`. The existing fixture verifies the downloaded MongoDB archive or accepts an explicit `NGERTIIN_TEST_MONGOD` path.

```sh
bun --no-env-file scripts/fixture.ts "${TAURI_BIN:?set the absolute Tauri executable path}"
```

1. Enter `tauri`. Use only the disposable profile it launches. Sign in as `rune@example.test`, then enter `code rune@example.test` in the fixture console to get the test inbox code. Select Orbit Lab. Open Settings → Computers → Settings → Run Bots on this Mac. Wait for Connected.
2. Enter `seed`. It creates or locates Dara and prints the test message for this DM. Enter `check` to run the live Rust integration test. It uses its own verified session. Wait for `Check exit 0` before requesting another login code. Run it before modifying the sample project.
3. Use the signed Rune executable above in a second shell. For non-media development, `NGERTIIN_RUNE_FIXTURE="<absolute directory printed by the fixture>" cargo run --locked` also starts the prototype. Sign in again with a fresh test code. The clients share the API and use separate sessions. Only Tauri starts workers. Rune accepts the private fixture CA on loopback, disables proxying and redirects, and never imports a Tauri session.
4. Open Dara in both windows. Send the message printed by `seed` once in Rune. Compare the sender, count and reply. Change the theme, leave a draft, quit Rune and reopen it with the same environment. Compare the thread, history and draft. Switch to Studio and back. For Tasks, use the [offline provider](../apps/desktop/tests/native/offline-acp.mjs) markers `desktop-test-pause`, `desktop-test-normal` and `desktop-test-permission` in a fixture task.
5. Sign out of Rune before quitting it to clear its fixture Keychain entry. Close the reference, then enter `quit` in the fixture console. The fixture removes its private project, database, temporary CA and inbox. Sign out before replacing an ad hoc signed executable. Keep codes, cookies, profiles and full logs out of evidence.

## R0 walkthrough

macOS 26.3 (25D125), ARM64, 1280 × 900 logical window, 2× backing scale, 100% zoom, English UI, UTC+8. The exercise used verified test identities, Orbit Lab and Studio, a throwaway Git project, a real local API and database, test storage, and the offline OpenCode ACP process. Full Local connected after setup. The December walkthrough used no live provider, external billing, microphone grant or remote control grant.

| Tauri surface observed | Contract and durable state |
| --- | --- |
| Email, code, workspace selection, settings, sign-out | [Client](../apps/web/src/workspace-client.ts) and [account](../apps/web/src/workspace-account-settings.ts). Email request and verification, `/auth/me`, `/auth/sessions` and `/teams` own account and membership. The client remembers its selection. |
| Flow, empty and populated DMs, composer, message menu, details and files | [Agent client](../apps/web/src/workspace-agent.ts). Query `/agent/conversations` with team, mine and channel filters. Post to `/:id/channel-messages` under that collection. Reconcile the transcript with scoped `replyPreview` events from `/teams/:teamId/agent-changes`. Only public channel messages belong in the DM. |
| Tasks, queue, stop, decisions | [Turn stream](../apps/web/src/workspace-turn.ts). Resume `/agent/chat` with the same stream ID and offset. The server owns admission, queue and terminal state. `/agent/chat/:streamId/abort` expresses intent. Queue entries and decisions belong to the selected conversation. |
| Inbox, Board and ticket, Marketplace, Connectors, Skills, Bot Templates and Manage | Board data uses `/agent/boards`. [Connector catalog](../apps/web/src/views/cloud/useCatalog.ts) uses the team catalog. The walkthrough checked navigation and visible states. Writes, installation, grants and failure branches remain open. |
| Add to message, project picker, Code and local computer status | [Transfers](../apps/web/src/workspace-attachments.ts) create a group, upload without workspace cookies and finalize the group. [Terminal](../apps/web/src/workspace-terminal-streams.ts) binds a project session to the expected workspace, owner and device. Local computer status briefly showed offline on restart, then recovered. |
| General, Preferences, Keyboard, Members, Providers, Credentials, Instructions, Memories, Usage and Archived | Verified navigation, Paper and Ink, focusable controls and the ⌘, / ⌘K / ⌘J shortcuts. No credential content was used. Full keyboard order, VoiceOver, reduced motion and permission branches remain open. |

The [CSS entry](../apps/web/src/index.css) imports 17 sheets including two onboarding sheets. Follow [tokens](../packages/design-tokens/src/tokens.mjs), base and transition variables first, then navigation, workspace, session, settings, bot bubble, composer, task turn and chat overrides. The base is 13 px with `-apple-system`, BlinkMacSystemFont, SF Pro Text, Inter and system fallbacks. Check the 8 px sheet inset and 14 px radius along with actual glyphs, wrapping and mono fallback. The tracked public tree contains 109 files, including 72 SVGs and 32 PNGs. Preserve the 29 Bot avatar assets and seeded identities. The [platform inventory](../apps/desktop/scripts/target.ts) ships Node and OpenAB for all three targets and adds the permission and screen helpers on Mac. Windows and Linux behavior still needs installed runs.

### Measurements and private captures

The ignored local directory `.dev/desktop-rune-evidence/` holds 47 PNGs, two 2 fps walkthrough clips assembled from sampled states, three Rune scene trees, `checks.txt`, `samples.jsonl`, `launch-seconds.tsv` and `SHA256SUMS`. Verify from that directory with `shasum -a 256 -c SHA256SUMS`. Examples include `ink/fresh-login.png`, `paper/thinking.png`, `ink/reply.png`, `rune/rune-restored.png`, `rune/rune-diff.png` and `rune/rune-preview.png`. The clips do not establish animation timing.

One warm-cache Tauri process relaunch under memory pressure showed a window in the 2.005–2.455 s sample and history with composer in the 6.062–6.182 s sample. The computer was still reconnecting. Six idle samples one second apart gave the following medians.

| Process scope | CPU | RSS |
| --- | ---: | ---: |
| Tauri host | 0.0% | 31.8 MiB |
| Tauri host and child processes including local workers | 0.05% | 78.7 MiB |
| Rune host using the workers owned by Tauri | 0.0% | 56.9 MiB |

The OS-managed WebKit processes were outside the descendant count. The two scopes differ. These numbers cannot establish a memory improvement. Accessibility round trips varied too much to measure tab latency. The January follow-up measured a subset of these interactions inside WebKit.

### January measurements

The observer runs in the development copy on loopback. With the Tauri window visible, Ctrl+Shift+M displays and resets the current sample batch. Press it again to hide the output. Mode, input and diff measurements end after two animation callbacks. They approximate renderer response. They exclude system input dispatch before the browser event and any later compositor work. Scroll samples are animation callback intervals during the 100 ms following scroll events. No keystroke content is stored.

| Tauri interaction | Count | Median | p95 |
| --- | ---: | ---: | ---: |
| Switch between Flow and Code, selected state present | 5 | 95 ms | 346 ms |
| Type individual keys while the task is streaming | 11 | 22 ms | 35 ms |
| Scroll through task history manually | 26 | 17 ms | 18 ms |
| Frame intervals during streaming and typing | 121 | 17 ms | 21 ms |

One warm navigation showed the mode controls and the composer at 795 ms from the document time origin. A single Refresh changes action took 409 ms to expose the expanded file header for a 2,000-line addition. The fixture file was named `bulk-review.txt` in the disposable checkout, staged with `git add --intent-to-add`. Tauri reported +2,000 for that file and accepted the split layout. An earlier 331 ms sample only discovered an untracked file. Neither number measures full diff layout. The follow-up below adds process attribution, workspace tabs and a private Xvnc source. These small samples do not establish performance targets.

## R1 results and limits

| Area | Observed on the Mac | Remaining check |
| --- | --- | --- |
| Native window and DM | Both clients showed the same message once and the same final Bot reply. Rune showed immediate thinking feedback. The integration check sent a mention, verified the exact sender and counted the message ID. | [Server preparation](../apps/server/src/routes/agent/chat-preview-prepare.ts) enables public partial DM text only for eligible Pi turns. The offline OpenCode fixture emitted pending tool input and exposed no preview, as required. Exercise Pi independently. Initials, palette, controls, shortcuts and tabs still differ. |
| Task lifecycle | Rune showed partial text, queue, Stop, deny and allow once. The [API probe](../apps/desktop-rune/src/fixture_test.rs) resumed after the first delta, checked one admission, withdrew a queued follow-up and confirmed stop. | The follow-up forces repeated resume timeouts. A machine-wide outage, abnormal process termination and approvals outside the fixture remain open. |
| Scroll and reconnect | Send `desktop-test-scroll` to a fresh Task, scroll up while new lines arrive and choose Reconnect stream. The window drops its reader and reattaches to the same stream ID at the last consumed offset. The top line stayed at 1 through reconnect and typing. Scrolling down revealed later lines. All 180 numbered lines appeared in order, exactly one user message remained, and the Unicode draft survived refresh and process restart. | The status strip changed the bottom of the visible range from 15 to 14. Test other widths and loss of the underlying network. |
| Session and scope | The same Rune executable restored the account, active conversation, Paper, history and draft. Changed teams and accounts and signed out. The dedicated Mac Keychain service scopes the fixture entry to the test origin and manager. | Replacing the ad hoc signed Rune executable while logged in led to a Keychain prompt. Only the temporary test entry was removed. Fresh login worked. Signed Tauri-to-Rune migration and rollback remain open. |
| Composer and transfers | Inserted a mention, pasted Unicode, undid the paste, switched teams and restored the draft. Tests cover selection, IME preedit and commit, deduplication and stored attachment labels. A truncated PUT failed and an explicit retry delivered the sample to the offline provider. Native folder selection in Tauri and Rune's sample folder button produced 198 B DEFLATE ZIPs. Both clients displayed each ZIP once on refresh. Dragging the sample folder into the DM and Task composers worked on three successive drops. Releasing it over history was rejected. | Equal size does not imply byte equality. System IME, exact cross-client selection parity, Finder drop, nested directories and multi-file recovery remain open. The fixture permits only small flat folders inside Samples. |
| Code and terminal | Native Unicode editor, split diff and local save. A separate worktree rejected a stale save with HTTP 409 and preserved the source. In Code → Terminal, the [Rune grid](../apps/desktop-rune/src/terminal.rs) and shell agreed on 123 × 44 and 173 × 48 after zoom. The shell reported UTF-8 and preserved Unicode without a locale override. Paste, ANSI colors, physical pointer press and release in SGR mode, scrolling to lines 1 and 75, detach, replay, Ctrl+C (130) and exit 7 passed. | Repeat on the other shells. The [runtime change](../apps/runtime/openab/crates/openab-gateway/src/adapters/runtime_terminal.rs) supplies a UTF-8 locale to isolated Unix terminals. The Linux branch remains unverified. |
| Interactive preview | Rune NativeView hosted an ephemeral WKWebView with a bundled form and escaped project text in an opaque sandbox. The form accepted keyboard input and retained it through resize. The page reported no exposed parent, bridge, cookie or storage round trip. | Exercise actual project origins, arbitrary [artifacts](../apps/web/src/components/agent/artifacts/artifactSandbox.ts), overlay clipping, WebView2 and both Linux sessions before expanding allowed content. |
| Media | Rune recorded three seconds from the Mac microphone in memory and discarded the sample. The only WAV in the fixture was the generated test tone. Audio advanced to 4/4 s. Video paused at 0.5 s and advanced after restart. The PDF moved from page 1 to 2 at 100%, zoomed to 125% and retained that zoom on return. | Physical microphone denial, playback fidelity, other formats and Windows/Linux devices remain open. |
| Box and personal display | The [Rust probe](../apps/desktop-rune/src/box_test.rs) decoded the 128 × 96 synthetic RFB frame over the real API and tunnel, requested control and sent a test pointer after confirmation. The fixture confirmed the pointer, automatic release after disconnect and view-only reconnect. | This exercises the protocol. Across three pairs of runs, the time from open request to validated pixels was 26/20, 28/19 and 129/23 ms (first connection/reconnect). See the follow-up for the visible synthetic viewer and Xvnc input checks. A managed Box and a physical personal display remain open. |

The initial Mac build passed eight unit tests plus the separately invoked workspace and synthetic Box integration tests. Binary Clippy with warnings denied, Rust formatting, TypeScript, Prettier, signature verification and the staging script passed. Cargo warned about the debug linker's unwind table size and the Keychain dependency excluded by the test configuration. Tauri remains the default. No production account, remote host, deployment or paid provider was used.

## January verification follow-up

On 1 January 2027 the development tree based on `71999ff7` used Rune `0923d43a` on macOS 26.3 ARM64. The private directory `.dev/desktop-rune-build/verify-1OlPVo/` holds `SHA256SUMS`, `timings.json`, the two signed development apps and individual probe logs. Run `shasum -a 256 -c SHA256SUMS` there. The workspace module and OpenAB hashes match the initial January pair.

| Input | SHA-256 prefix | Observations |
| --- | --- | --- |
| Tauri | `3f1ce25124a9` | Files and Diff tabs, split diff, scroll and Code idle |
| Tauri with revised timing observer | `52ee3966bd7a` | Process relaunch and chat idle |
| Rune | `305d75a40c03` | Normal server selection, display controls and physical microphone |
| Rune | `531998f9275e` | Focus, Unicode draft, account settings and chat idle |
| Rune with pre-rendered crown | `589e6c9d2630` | Sidebar scroll and final unit checks |

### Launch, tabs and memory

For a launch sample, quit Tauri, wait for the old process to exit and enter `tauri` again. Subtract the fixture's spawn epoch from the observer's DOM and paint epochs. The DOM mark requires an editable composer and mode controls. The second mark follows two animation callbacks with visibility checks. It does not measure display scanout. Ignore sign-in runs and missing marks. An earlier hidden-window sample delayed by 29 seconds was excluded.

| Run with a restored session | Editable DOM | Two animation callbacks |
| --- | ---: | ---: |
| 1 | 5,054 ms | 5,099 ms |
| 2 | 2,467 ms | 2,550 ms |
| 3 | 1,674 ms | 1,771 ms |

The medians were 2,467 and 2,550 ms. These are fresh processes with warm OS caches. No reboot or cache purge was performed. Rune's debug first-frame log stops before workspace readiness and cannot be compared with these marks.

In a visible Tauri Code workspace, switch between Files and Diff and confirm the selected tab. Repeat with the 2,000-line addition above in split view. Read and reset the observer between batches.

| Interaction | Samples | Median | p95 |
| --- | ---: | ---: | ---: |
| Files ↔ Diff, small checkout | 10 | 37 ms | 60 ms |
| Files ↔ Diff, 2,000 added lines in split view | 10 | 38 ms | 147 ms |
| Animation intervals during six scroll inputs in the diff | 32 | 17 ms | 44 ms |

The following are independent medians of ten one-second `ps` samples per run. Each cell reports CPU and summed RSS in MiB. The three WebKit processes were matched by launch time, role and joint exit with the host. Workers include descendants of the Tauri host. The disposable API and database are separate. Summed RSS can count shared pages more than once.

| Idle view | Host | WebKit | Combined UI | Workers | Combined app |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tauri Code | 0.10% / 32.25 | 0.40% / 134.10 | 0.95% / 166.75 | 0.10% / 69.56 | 2.10% / 245.30 |
| Tauri chat | 0.20% / 38.05 | 1.00% / 118.13 | 1.20% / 155.65 | 0.00% / 42.29 | 1.20% / 197.93 |
| Rune chat, debug client | 1.65% / 104.83 | — | 1.65% / 104.83 | Owned by Tauri | — |

Window occlusion, worker activity and build profiles were not controlled across runs. These observations do not establish the proposed memory reduction, cold launch or frame-rate targets. A sidebar warning attributed six full repaints in six frames to the rotated chief avatar crown. The [generator](../apps/desktop-rune/scripts/design.ts) now applies the same tilt at build time. All 28 cell centres matched the source glyph. Rune tests checked placement in Paper and Ink with both motion settings. In a separate disposable workspace, three round trips between rows 22 and 1 no longer logged that transform warning. See `last-restart.log` and `sidebar.log`.

### Recovery, account and media

- Set `NGERTIIN_TEST_AUDIO=1 NGERTIIN_TEST_DISCONNECT=1` when starting the paired fixture and run `check` after `seed`. The [workspace probe](../apps/desktop-rune/src/fixture_test.rs) closed the reader after the first task delta. A private loopback listener stalled the TLS handshake for the isolated reconnecting client. After 46 seconds of timeouts the original stream ID and offset recovered the exact reply with one persisted user message. The API and other clients stayed online. The DM runtime was offline OpenCode. Public Pi deltas remain unverified.
- Both clients accepted `A雪B`, a mid-string insertion and undo, then restored the text after a process restart. In Rune, moving between a group and Dara and restarting restored focus and the insertion point before B. Typing y produced `A雪yB`. A Tauri restart also placed the caret at the beginning in one run. Exact caret equivalence requires a controlled repeat.
- Run `bun --no-env-file scripts/account.ts` with the virtual authenticator as described in the master plan. The fixture aged one disposable login. The real renewal path capped expiry at 30 days from creation. After the deadline the API returned 401 and Rune cleared local session cookies. Fresh verification, switching, TOTP, recovery and revocation passed. In Settings, a personal Memory moved from Active to Removed and back. Workspace displayed its own record. Unarchive returned the same task ID to the sidebar.
- The Mac composer reached Stop, Transcribe and Discard with a physical microphone. Discard ended the recording. Only generated WAV data was submitted to the real team transcription route with the synthetic upstream. The upload now uses the same `dictation.wav` name as Tauri.
- The final Rune run passed 117 tests with 13 opt-in tests skipped by the default command. Separate runs covered accounts, workspace, display, private export and isolated Chromium recording. Four focused server suites passed 38 tests. The separate cron probe delivered exactly once after a Jakarta to Makassar schedule change, removed the trigger and checked both Warsaw DST boundaries. See `scroll-checks.log`, `account-boundary.log`, `timeout-flow.log`, `cloud-export.log`, `code-browser.log` and `cron.log`.

### Display transport

For the native window, start the paired fixture with `NGERTIIN_TEST_BOX=synthetic`, enter `box-start`, then launch Rune with `NGERTIIN_RUNE_HOME="$FIXTURE/Client"` and `NGERTIIN_RUNE_LOCAL_CA="$FIXTURE/ca.pem"` instead of fixture mode. Select the private HTTPS origin. The earlier normal-profile viewer listed the Box as online but failed the WebSocket handshake. The debug loopback profile now uses the same explicit CA for HTTP and WebSocket connections. The native window opened the disposable frame view-only, took and released control, exited with Escape and reopened view-only. Enter `box-close` before shutting down.

Four independent `scripts/box.ts --xvnc` runs used a 420 × 300 Xtigervnc display inside an isolated local Linux container with a private socket relay. The Mac Rust client validated the frame, rejected input without the lease, handed control between two viewers, released on disconnect and reconnected view-only. Linux xdotool independently confirmed the requested pointer position. The initial open includes deliberate late display publication and retry. Input timing includes polling and container dispatch.

| Interval | Four runs in ms | Median |
| --- | --- | ---: |
| First validated frame | 833, 1,110, 944, 1,055 | 999.5 ms |
| Second viewer | 76, 93, 79, 92 | 85.5 ms |
| View-only reconnect | 106, 127, 108, 106 | 107 ms |
| Pointer send to observation | 82, 117, 64, 66 | 74 ms |

These timings cover local transport and decoding. Box provisioning was simulated. The Mac screen helper reported Accessibility granted and Screen Recording unavailable. The personal display was left unopened and no Bot input was sent to it. A second display, installed Windows x64 and GNOME Xorg or Wayland clients were unavailable. Both disposable clients were signed out, input was released and the temporary profiles, services and containers were removed.

## Paired Linux benchmark

On 1 January 2027 the two release clients used the same verified account, team, HTTPS API, foreground window size, Paper theme, input method and local worker tree. Rune reached an editable workspace sooner and used 72% less idle UI RSS. Tauri updated more frequently while scrolling. Neither client reached zero idle CPU. The server had no physical display or GPU, so these numbers describe the Linux software-rendering path.

### Build and measurement scope

- Working tree based on `5746e7d4`. Rust 1.99.0, Rune `0923d43a`, Tauri 2.12.5, Wry 0.57.1, WebKitGTK 2.52.6. Both used Cargo release with size optimization `s`, thin LTO, 8 codegen units, stripping and panic abort. The reference used the production Vite workspace with no timing script injected.
- SHA-256 prefixes for this full series were `45dc2568b44b` (Rune), `208d446df394` (Tauri), `a57e592f6da0` (sorted Vite asset manifest), `34a94134a374` (OpenAB) and `2d06a8dd49bb` (local host module). Numeric samples are local under `.dev/closure/benchmark/round4/`. The [report script](../apps/desktop-rune/scripts/benchmark/report.py) checks the paired sample counts and cache conditions.
- Ubuntu 24.04.4 x86-64, kernel 6.8.0-155-generic, eight virtual CPUs on AMD EPYC 9355P, 31 GiB memory. Xvfb 1600 × 1100, 24-bit, Openbox, 1280 × 900 client area, 1× display scale, 100% zoom, DejaVu Sans, `C.UTF-8`, IBus US English. The GTK host used `WEBKIT_DISABLE_DMABUF_RENDERER=1`.
- One Tauri Full Local host served both clients from a second private 1280 × 900 Xvnc display. Only that host started a supervisor. Both measured UIs ran as clients with separate sign-ins. Rune connected with the fixture CA and Tauri used its Client Only gateway. Each measured window was active and unobstructed. The database, API, display servers, editor and measurement tools are outside the client totals.

### Measured delays

All times are in milliseconds. Each result gives median / nearest-rank p95. The p95 equals the maximum for 12 launches. The clock starts before spawning a new process or sending the input. Pixel sampling includes observer overhead. A visible update here means a change in the X server image, before any physical display scanout.

| Workload | Samples per client | Rune | Tauri |
| --- | ---: | ---: | ---: |
| Application files cold, history and composer visible | 12 | 288.94 / 1,187.38 | 1,308.62 / 1,570.62 |
| Application files cold, typed letter visible | 12 | 376.81 / 1,285.71 | 1,428.42 / 1,690.38 |
| Application files warm, history and composer visible | 12 | 162.83 / 209.66 | 1,241.51 / 2,218.22 |
| Application files warm, typed letter visible | 12 | 250.56 / 304.95 | 1,366.39 / 2,359.37 |
| Insert during a streaming reply | 60 | 7.69 / 12.53 | 65.26 / 97.24 |
| Wheel event to first visible change | 18 | 22.74 / 25.45 | 21.09 / 29.93 |
| Time between visible scroll updates | 738 Rune, 987 Tauri | 21.25 / 23.95 | 16.69 / 18.88 |
| Files ↔ Diff with 1 added line | 24 | 25.68 / 29.69 | 116.19 / 140.18 |
| Files ↔ Diff with 2,000 added lines | 24 | 30.09 / 33.40 | 136.32 / 172.68 |
| Viewer key to selection on the source | 120 | 3.96 / 7.16 | 4.99 / 15.24 |
| Viewer key to selection on the viewer | 120 | 15.08 / 31.20 | 16.95 / 36.55 |

The slowest viewer sample was 81.85 ms on Rune and 701.28 ms on Tauri. The latter included 252.25 ms before the source changed. Both remain in the sample set. All 48 clients accepted the key, cleared it and exited successfully. WebKit logged one child-process shutdown error during rapid teardown. That child exited. A calibration run that missed the first glyph in Tauri's task composer yielded no input series. Both tasks received the same initial warm-up reply before the measured insertions.

A second series of 48 launches checked the production web changes for composer focus, undo and display retries. Both clients now restored the same two Pi replies. The native releases were unchanged. The new Vite manifest starts with `1a5e681bce80`. With 12 pairs per cache condition, median launch to a visible letter was 338.67 ms (Rune) and 1,415.86 ms (Tauri) cold, then 257.68 ms and 1,402.04 ms warm. Median idle UI RSS was 142.42 and 516.62 MiB respectively. One WebKit child again logged an error on shutdown and exited. These samples are separate in `recheck/launch.jsonl`. Use `python3 -B scripts/benchmark/report.py --launch-only recheck` from the extracted evidence bundle to recompute the second series. The measurements predate subsequent Rune fixes to cross-window focus and the timing of native preview attachment.

The third series used the final paired release flags, Rune `691a9d443e54`, the same Tauri shell and Vite manifest `bd7f7c24cc67`. Recompiling the Rune crate with the [benchmark configuration](../apps/desktop-rune/scripts/benchmark/release.toml) reproduced its SHA-256. Both foreground clients restored the four Pi replies from the crash test. Each saw the same ten idle workers after the Full Local host restarted. All 48 launches exited cleanly, leaving the same eight message IDs. The figures below are independent of the earlier series. The complete workload tables refer to the first series.

| Final release measurement | Rune | Tauri |
| --- | ---: | ---: |
| Cold launch to visible letter, median / p95 ms | 370.46 / 447.41 | 1,456.44 / 1,582.35 |
| Warm launch to visible letter, median / p95 ms | 256.28 / 341.77 | 1,428.95 / 1,963.34 |
| Idle UI, CPU % / RSS MiB / PSS MiB | 3.44 / 145.13 / 87.12 | 13.06 / 530.64 / 289.66 |
| Idle UI plus workers, CPU % / RSS MiB / PSS MiB | 4.42 / 748.07 / 350.20 | 15.04 / 1,133.42 / 552.54 |

The private evidence bundle `.dev/closure/benchmark/rune-vs-tauri.zip` includes all three series, the measurement scripts, checksums and a standalone interactive report. Run `python3 scripts/benchmark/report.py --launch-only final-release` for the final 12 cold pairs, 12 warm pairs and 30 idle samples per client.

### Process costs

Each cell gives median CPU as a percentage of one core, RSS in MiB and PSS in MiB. The [sampler](../apps/desktop-rune/scripts/benchmark/metrics.py) reads process CPU ticks and `smaps_rollup` once per second. RSS includes shared mappings in each process. PSS apportions them. The totals group processes before computing the median. The sender is separate and its worker descendants are counted only in the worker row.

| Scope | Seconds each | Rune CPU / RSS / PSS | Tauri CPU / RSS / PSS |
| --- | ---: | ---: | ---: |
| Idle native client host | 30 | 2.99 / 142.33 / 84.47 | 2.01 / 154.02 / 60.63 |
| Idle WebKit children | 30 | No active web view | 9.11 / 352.62 / 206.05 |
| Idle UI tree | 30 | 2.99 / 142.33 / 84.47 | 11.81 / 506.69 / 266.73 |
| Same idle local worker tree | 30 | 1.00 / 1,041.49 / 394.62 | 1.00 / 1,041.49 / 394.55 |
| Idle UI plus workers | 30 | 3.99 / 1,183.82 / 479.07 | 13.09 / 1,548.22 / 661.33 |
| UI watching a stationary editor | 12 | 4.00 / 163.49 / 104.77 | 5.03 / 849.36 / 602.61 |
| UI during selection changes | 12 | 7.08 / 161.24 / 102.52 | 7.06 / 871.87 / 625.11 |
| UI plus workers during selection changes | 12 | 8.49 / 842.01 / 378.06 | 8.92 / 1,551.62 / 899.83 |
| Source host during selection changes | 12 | 7.53 / 749.00 / 521.29 | 8.06 / 750.58 / 473.70 |

The idle worker tree contained 19 processes after opening Pi. It contained 14 during the earlier viewer measurements for both clients. These totals model the cost of the same shared runtime. A deployment with a Rune-owned Full Local host remains a separate comparison.

### Repeating the paired run

Use a private X11 test display with XTEST, Python 3.12, python-xlib 0.33 and Pillow 10.2. Start the [fixture](../apps/desktop-rune/scripts/fixture.ts) with `NGERTIIN_TEST_PI_CLI` set to the installed Pi CLI. Start the sole Full Local host on a second private display. Keep it and the verified test account online between samples. Build Rune from `apps/desktop-rune` with `cargo build --locked --release --config scripts/benchmark/release.toml`. Check that the profile matches `[profile.release]` in [the Tauri manifest](../apps/desktop/src-tauri/Cargo.toml). Set `FIX` to the temporary directory printed by the fixture. Use a fresh private staging directory `STAGE` containing independent release copies in `usr/bin` and the Tauri resources in `usr/lib/Ngertiin`. The two test home directories are `$FIX/rune-home` and `$FIX/c-home`. The Tauri client uses `$FIX/Client` with a distinct manager ID, UI port and project root, the same loopback origin and CA, and Client Only mode. Avoid copying any session or runtime data.

The [driver](../apps/desktop-rune/scripts/benchmark/run.py) requires `NGERTIIN_TEST_SESSION=1`. Set `WORKER` to the local runtime process and `SENDER` to the host that owns it. Start each interaction with the chosen test window in front. Use window-relative coordinates, with the exception of the independent source editor. Use the [pixel checks](../apps/desktop-rune/scripts/benchmark/screen.py) to realign the regions for another scale or font.

```sh
export NGERTIIN_TEST_SESSION=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 GTK_IM_MODULE=ibus
measure_desktop() {
  python3 -B scripts/benchmark/run.py --root "$FIX" --stage "$STAGE" \
    --worker "$WORKER" --sender "$SENDER" "$@"
}
# Run with both clients closed after confirming the same restored chat.
measure_desktop launch --pairs 12 --idle 30 > "$RESULTS/launch.jsonl"
python3 -B scripts/benchmark/report.py "$RESULTS"
```

1. Use two new worktrees at the same `main` commit. Start each task with `desktop-test-normal` on the same device using OpenCode, Offline fixture, Medium and Auto Mode. Send `desktop-test-scroll` once to each for warm-up, then twice for timing. The [offline ACP fixture](../apps/desktop/tests/native/offline-acp.mjs) emits one line every 140 ms for 180 lines. Check the exact 8,568-character response and one saved post per send. The final task histories each contained eight messages.
2. Start `measure_desktop stream "$APP" "$PID" --composer X Y --area 400 365 460 242` about 2.4 seconds after the measured send. Use `451 784` in Rune and `411 770` in Tauri with the right task panel closed and the left sidebar visible. Each batch inserts and removes `m` 30 times at 500 ms intervals. Run `scroll "$APP" "$PID" --area 400 365 460 242` after each completed 180-line reply from the bottom, including warm-up. Three up/down cycles at 48 steps each way give 864 wheel events across all three histories. The [workloads](../apps/desktop-rune/scripts/benchmark/workloads.py) sample visible changes within the same rectangle.
3. On one shared worktree, mark `bulk-review.txt` for addition with `git add --intent-to-add`. Write numbered lines such as `Review line 0001 · Project notes and decisions.` with a final newline. Refresh the split review. Run `tabs "$APP" "$PID"` with `--files 443 80 --diff 492 80 --area 300 292 454 146` for Rune or `--files 328 55 --diff 390 55 --area 300 116 454 84` for Tauri. Use four batches of six round trips with 2,000, 1, 1 and 2,000 added lines. Confirm each destination stays painted after refresh.
4. Open the personal screen, approve sharing, then take control of the disposable GTK editor with 18 capital M characters. Run `viewer "$APP" "$PID" --source "$SOURCE_DISPLAY" --authority "$SOURCE_AUTHORITY" --editor 77 328 184 13 --area X Y 132 10` with `360 401` (Rune) or `360 345` (Tauri). Five batches of 12 Ctrl+A / End pairs must change both the source and viewer pixels. Run `usage "$APP" "$PID" --seconds 12` once after batch one with the editor stationary, then during the last two batches. End each session at the source.
5. Before measuring launch, restore the same Pia DM with one 1,508-unit UTF-16 Pi reply, an empty composer and no dialog. Alternate first client and cache condition every pair. The driver verifies zero or full file page residency with `mincore` after advising eviction or reading the private copies. This covers the Rune executable and Tauri's executable and 899 UI files. OS libraries and browser caches remain available. After detecting history and placeholder, the driver clicks the field, waits 80 ms, types `m`, verifies a visible glyph, removes it and checks that the placeholder returns. The idle samples begin three seconds after the final warm launch.

Keep each output in a fresh results directory as `<workload>-<app><batch>.jsonl`. Use prefixes `stream`, `scroll`, `tabs-small`, `tabs-large`, `viewer`, `viewer-usage` (stationary) and `viewer-active` (during input). Use matching batch suffixes on both sides. The report reads numeric samples and binary hashes. Do not publish logs, profiles, local paths or captures with credentials.

## Linux workspace verification

These checks used disposable accounts, a local HTTPS API and real input to foreground desktop clients. The granted display, editor, uploads, credentials and messages were test data. The private side-by-side captures are under `.dev/closure/pair/`.

### Interactive previews

- Open the HTML artifact in an offline Code reply, the project's HTML file and the user-entered URL of its development server. In the [native preview](../apps/desktop-rune/src/preview.rs), type `Review · 雪 123`, press Apply, follow a local anchor, resize, reload and return to the composer with Escape. On X11 the embedded WebKitGTK child stayed within its bounds. With the interactive benchmark report, toggling percentiles, reloading and resizing to 720 × 500 retained usable controls. The native child now waits for the parent window before mounting. Escape returns focus to the source field. Closing the workspace panel or its last tab returned typing to the active composer. On nested Wayland a separate GTK window accepted `Wayland 123`, resized to 760 × 480 and closed with the window manager. The two toolkits have separate Wayland connections.
- The [outer document](../apps/desktop-rune/src/preview.html) carries the HTML as encoded data. The child has an opaque origin and only the scripts sandbox flag. The [inner policy](../apps/desktop-rune/src/preview/head.html) permits inline code and embedded assets. The ephemeral view has no workspace bridge, workspace cookies or filesystem grant. External navigation, popups, downloads and permission requests are refused. The host receives only fixed close, blocked-link and error signals.
- [Local project preview](../apps/desktop-rune/src/preview/local.rs) reads one UTF-8 HTML document of up to 1 MiB on an explicit loopback HTTP port of 1024 or higher. It builds a fresh request without credentials, redirects or a proxy. Query strings and user information are rejected. Sites needing external scripts, styles, routing or live connections use the separate project browser. The new embedded flow still needs direct WKWebView and WebView2 checks.

### Input and draft restoration

Both desktop clients used IBus Hangul. Typing `gksrmf` produced `한글`. The first Return committed the composition without sending. The next deliberate Return delivered one post. With `A · 雪🙂日本 end`, move the caret left four places and extend left twice. Switching conversations and restarting preserved the backward selection of `日本`. Shift+Left included the whole emoji. Replacing that range and undoing the edit restored it. The Rust offsets were 18 → 12 UTF-8 bytes. WebKit records positions in UTF-16 units against serialized text, including mention chips.

Both processes were also terminated separately with a new IBus preedit over the selection. Reopening preserved the last committed text, selection direction and attachment state in the draft checks. The active desktop DM now requests focus like a task. A hidden pane cannot claim it. Linux Ctrl+Z and Ctrl+Shift+Z use WebKit's own editor history. Dragging `Sample 雪.txt` and the Samples folder from PCManFM, dropping on the composer, retrying an interrupted PUT and sending a group mention produced the expected attachment and recipient. A Mac Finder drag and macOS system IME remain device checks.

### Settings, windows and notifications

- Use Settings search with `/`, Enter and Escape. Open task preferences and change queue defaults, edit and send keys, reading speed, tool activity, suggestions, desktop links, voice, discard confirmation and the automatic project panels. The [preference model](../apps/desktop-rune/src/workspace/preferences.rs) keeps the account's automatic-title choice on the API and the device choices local. The [17 Code bindings](../apps/desktop-rune/src/code/commands.rs) support reassignment, conflicts and reset. Ctrl+Shift+G opened the assigned Git review. Verified Changes, Links, Subagents, project search, a 120 × 39 terminal, queued edit, withdrawal, stop and resume.
- With the GTK chooser and PCManFM, select and drop a 900 × 450 PNG with a Unicode name. Crop to 150%, save and remove distinct 256 × 256 WebP portraits for the account and workspace. Export a private workspace ZIP with 18 files, reject a changed staged copy, then import the original. Check the returned team ID before removing the imported copy. Both ZIP and activity exports were created with mode 0600.
- Filter saved website credentials, disable at revision 2, restore at revision 3 and remove at revision 4. The audit view displayed 20 events. Cancel and then save the activity export. Only event ID, action, credential ID and time appeared. Exercise Paper and Ink, switch accounts and verify sign-out cancellation.
- Additional Rune windows kept independent navigation in one process. The same conversation shared its draft. Alternating between two windows before the 250 ms save timer expired preserved the selection and the ordered insertion `XYZ123456789` without clicking the field again. Ctrl+W closed one window. Alt+F4 hid the workspace and the native tray reopened Board and Settings. Opt-in desktop notifications reached Dunst from Rune and Tauri. Clicking one returned to the correct chat. The Linux run does not establish VoiceOver, hardware-backed passkeys, external identity providers, physical suspend/wake or native Mac and Windows delivery.

An isolated D-Bus service sent the logind signals `LockedHint` and `PrepareForSleep` to the release client. Both windows hid their content. Wake while locked kept the workspace covered. Unlock restored the committed draft and caret. Lock dismissed a live preview and cleared its local URL. The machine itself stayed awake throughout this test.

### Pi, interrupted delivery and recovery

- Start the fixture with `NGERTIIN_TEST_PI_CLI` pointing to an installed Pi executable. Run `pi-login`, restart the single Full Local host, then run `seed-pi` and `check`. [The provider](../apps/desktop-rune/scripts/pi.ts) emits deterministic responses on loopback. Pi 1.8.0, pi-acp, OpenAB, the channel tool and the authenticated API ran normally. The [probe](../apps/desktop-rune/src/fixture_test.rs) observed 41 growing public snapshots, one admitted message, an exact 1,508-unit UTF-16 reply and no private marker.
- Open the same Pia DM in the two foreground clients using independent profiles. Send once and terminate Rune during the stream. Tauri kept receiving the reply. Rune restored the conversation at line 24, the partly edited Unicode draft and its insertion point. Both reached all 40 lines. After two runs the server had exactly two sends and two replies. A later API check and the final side-by-side crash test brought that count to four sends and four exact replies with eight distinct IDs. The final run used Rune `691a9d443e54` and Vite manifest `bd7f7c24cc67`. An insertion after restarting produced `Keep 雪🙂 drXaft` without a click. Scrolling up held the reading position. At the bottom the next reply stayed visible even when a permission card closed.
- Run the ignored `network_interruption` test in a disposable VM with its own interface and access to the fixture. After the first delta, disconnect only the guest NIC. On Linux 6.8.0-163 under QEMU the link stayed down for 47 seconds. The reader recovered after 53 seconds with one admission and all 180 lines. The [retry window](../apps/desktop-rune/src/client/recovery.rs) is bounded at 120 seconds.
- For the native window use `bun scripts/link.ts "$FIX"` and the temporary profile it prints. The relay forwards opaque TLS bytes. Use `down` during the reply and `up` after 51 seconds. Rune caught up. With `lag`, interrupt the connection after the server commits but before the receipt arrives and terminate the client. Relaunching reconciled the existing post without resending. Disconnecting before delivery left zero posts and kept the draft. Starting offline then reconnecting restored the signed-in workspace. Use `quit` to discard the relay profile.

### Computer access and revocation

- The Linux Full Local host shared a private Xvnc desktop with a real GTK editor. The [Rune viewer](../apps/desktop-rune/src/computer) and Tauri opened view-only, refused input before takeover and controlled the editor after approval. A display mode change closed the old session. Delayed input had no effect. A refusal left the viewer disconnected until an explicit retry. The new approval opened view-only. The Box probe also verified a complete image across a multi-part transport read.
- Grant one Bot access through Settings or the group details. The grant followed that Bot between its DM and group. The second member retained no grant. In Auto Mode an owner decision was required for each [live control request](../apps/server/src/routes/agent/channel-permissions.ts). Restarting either client restored its pending card. The card named the selected Bot, application and operation. Only the addressed Bot replied. Full Access still required confirmation at the host. The approved click changed the editor and a separate approved type entered the expected Unicode text. The public record excluded the typed argument and technical results.
- Denial, expiry, removing the grant during host confirmation, a different process reusing a window ID and a password field all prevented input. The [dispatch check](../apps/server/src/lib/claude-code-preview/preview-tools/device-dispatch.ts) rechecks the live conversation and grant before release. No decision is replayed on restart. With the API paused, a real XFCE tray click ended viewer control in 4.62 ms and cancelled a pending Bot request in 3.62 ms. Ctrl+Shift+F9 and the [host stop button](../apps/desktop/src-tauri/src/cua_guard/indicator.rs) also worked with the consent dialog open. These are single observations.
- In an isolated GNOME Shell 46 Wayland session with PipeWire and the GNOME portal, the [nested portal test](../packages/desktop-core/src/native_control/screen/driver.rs) exercised cancel, view only, interactive control and release. Use `NGERTIIN_TEST_SESSION=1` with a disposable focused editor. Set `NGERTIIN_TEST_PORTAL_INPUT=1` and `NGERTIIN_TEST_PORTAL_REVOKE=1` for the interactive case. Turning off remote control in the prompt prevented input. Accepting it permitted a key. Stop sharing in the GNOME panel closed both types of session within 106 ms of the test click. After revocation or loss of the portal service, capture and input failed closed.
- The X11 and nested Wayland results cover OS controls on virtual displays. Physical monitors, Mac Screen Recording and Accessibility changes, a physical menu bar click and Windows screen sharing still need those devices. The Windows GNU target compiled. The environment had no Mac SDK or directly attached display.
