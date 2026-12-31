# Rune desktop R0 and R1 observations

31 December 2026 – 1 January 2027 · macOS ARM64 · [Master plan and open checks](ngertiin-desktop-rune.md#acceptance-and-gap-register)

The two clients displayed the same private conversation on the test API. The native window is a fixture-only prototype. Tauri still owns the local runtime and remains the default desktop. Neither milestone has passed full acceptance.

## Current Mac builds

Use the **1 January** pair in the ignored `.dev/desktop-rune-build/` directory. `Measured.app` contains the rebuilt Tauri host, the production Vite workspace, a local [timing observer](../apps/desktop-rune/scripts/reference-metrics.js) and the newly compiled OpenAB with UTF-8 terminal defaults. `Rune Lab.app` is the signed development prototype with a microphone usage description. Both passed ad hoc signature verification. Check the six inputs with `shasum -a 256 -c JAN-SHA256SUMS` in that directory. The December captures below belong to the earlier pair. The latest headless scene captures and their UI trees live under `.dev/desktop-rune-evidence/january/`. The app and fixtures changed during the walkthrough. The hashes below identify the final copies, including the last folder-drop fix.

| Final local input | SHA-256 |
| --- | --- |
| Rune executable | `0659124396d3f4abd6d018e0aff15cfd15654f40015a348ebabec0cd46a4ca6c` |
| Measured Tauri executable | `3d9d335362553ea278ee6f35d3867e5aeb28aee583ac47cad86a81c80e8ef59a` |
| Tauri workspace module | `dd6a3092c6ed7626fa75871b3b520121db17c710a3561eb368a4a1e6198236dc` |
| OpenAB executable | `d290c46602dcb1486e564b6a733da69864b8cff77e2b2ec09ad4d4a955fb13c4` |

From [apps/desktop-rune](../apps/desktop-rune), [mac-lab.sh](../apps/desktop-rune/scripts/mac-lab.sh) stages a separate pair from a supplied, freshly rebuilt and signed development app. The script verifies the runtime layout and adds the observer only to the copy. Supply a bundle containing the current OpenAB build. Staging alone cannot update an old runtime. The local desktop installation is untouched.

```sh
bash scripts/mac-lab.sh "/absolute/path/to/development.app"
# Set LAB to the new staging directory printed by the script.
export TAURI_BIN="$LAB/Measured.app/Contents/MacOS/ngertiin-desktop"
export NGERTIIN_TEST_OPENSSL=/opt/homebrew/opt/openssl/bin/openssl
bun --no-env-file scripts/fixture.ts "$TAURI_BIN"
```

After steps 1 and 2 under Repeat the experiment, launch the Rune executable in a second shell with the printed disposable directory and the same LAB directory. FFmpeg prepares a synthetic video and a four-second test tone. The two-page PDF comes from [the fixture generator](../apps/desktop-rune/scripts/media.ts). Recording uses the physical microphone only when the operator chooses Record 3 s. Obtain permission before doing so.

```sh
NGERTIIN_RUNE_FIXTURE="$FIXTURE" "$LAB/Rune Lab.app/Contents/MacOS/ngertiin-desktop-rune"
```

For a separate, non-interactive Box check, run `bun --no-env-file scripts/box.ts` with the same OpenSSL prerequisite. The script creates a separate database and synthetic display and removes them on exit. It does not access a personal screen.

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

One warm navigation showed the mode controls and the composer at 795 ms from the document time origin. A single Refresh changes action took 409 ms to expose the expanded file header for a 2,000-line addition. The fixture file was named `bulk-review.txt` in the disposable checkout, staged with `git add --intent-to-add`. Tauri reported +2,000 for that file and accepted the split layout. An earlier 331 ms sample only discovered an untracked file. Neither number measures full diff layout. Cold launch, WebKit memory attribution, tab changes and real remote viewing remain unmeasured. These small samples do not establish performance targets.

## R1 results and limits

| Area | Observed on the Mac | Remaining check |
| --- | --- | --- |
| Native window and DM | Both clients showed the same message once and the same final Bot reply. Rune showed immediate thinking feedback. The integration check sent a mention, verified the exact sender and counted the message ID. | [Server preparation](../apps/server/src/routes/agent/chat-preview-prepare.ts) enables public partial DM text only for eligible Pi turns. The offline OpenCode fixture emitted pending tool input and exposed no preview, as required. Exercise Pi independently. Initials, palette, controls, shortcuts and tabs still differ. |
| Task lifecycle | Rune showed partial text, queue, Stop, deny and allow once. The [API probe](../apps/desktop-rune/src/fixture_test.rs) resumed after the first delta, checked one admission, withdrew a queued follow-up and confirmed stop. | A sustained network outage, abnormal process termination and approvals outside the fixed fixture read remain open. |
| Scroll and reconnect | Send `desktop-test-scroll` to a fresh Task, scroll up while new lines arrive and choose Reconnect stream. The window drops its reader and reattaches to the same stream ID at the last consumed offset. The top line stayed at 1 through reconnect and typing. Scrolling down revealed later lines. All 180 numbered lines appeared in order, exactly one user message remained, and the Unicode draft survived refresh and process restart. | The status strip changed the bottom of the visible range from 15 to 14. Test other widths and a long offline interval. |
| Session and scope | The same Rune executable restored the account, active conversation, Paper, history and draft. Changed teams and accounts and signed out. The dedicated Mac Keychain service scopes the fixture entry to the test origin and manager. | Replacing the ad hoc signed Rune executable while logged in led to a Keychain prompt. Only the temporary test entry was removed. Fresh login worked. Signed Tauri-to-Rune migration and rollback remain open. |
| Composer and transfers | Inserted a mention, pasted Unicode, undid the paste, switched teams and restored the draft. Tests cover selection, IME preedit and commit, deduplication and stored attachment labels. A truncated PUT failed and an explicit retry delivered the sample to the offline provider. Native folder selection in Tauri and Rune's sample folder button produced 198 B DEFLATE ZIPs. Both clients displayed each ZIP once on refresh. Dragging the sample folder into the DM and Task composers worked on three successive drops. Releasing it over history was rejected. | Equal size does not imply byte equality. Real system IME, cursor comparison against Tauri, Finder drop, nested directories and multi-file recovery remain open. The fixture permits only small flat folders inside Samples. |
| Code and terminal | Native Unicode editor, split diff and local save. A separate worktree rejected a stale save with HTTP 409 and preserved the source. In Code → Terminal, the [Rune grid](../apps/desktop-rune/src/terminal.rs) and shell agreed on 123 × 44 and 173 × 48 after zoom. The shell reported UTF-8 and preserved Unicode without a locale override. Paste, ANSI colors, physical pointer press and release in SGR mode, scrolling to lines 1 and 75, detach, replay, Ctrl+C (130) and exit 7 passed. | Repeat on the other shells. The [runtime change](../apps/runtime/openab/crates/openab-gateway/src/adapters/runtime_terminal.rs) supplies a UTF-8 locale to isolated Unix terminals. The Linux branch remains unverified. |
| Interactive preview | Rune NativeView hosted an ephemeral WKWebView with a bundled form and escaped project text in an opaque sandbox. The form accepted keyboard input and retained it through resize. The page reported no exposed parent, bridge, cookie or storage round trip. | Exercise actual project origins, arbitrary [artifacts](../apps/web/src/components/agent/artifacts/artifactSandbox.ts), overlay clipping, WebView2 and both Linux sessions before expanding allowed content. |
| Media | Rune recorded three seconds from the Mac microphone in memory and discarded the sample. The only WAV in the fixture was the generated test tone. Audio advanced to 4/4 s. Video paused at 0.5 s and advanced after restart. The PDF moved from page 1 to 2 at 100%, zoomed to 125% and retained that zoom on return. | Physical microphone denial, playback fidelity, other formats and Windows/Linux devices remain open. |
| Box and personal display | The [Rust probe](../apps/desktop-rune/src/box_test.rs) decoded the 128 × 96 synthetic RFB frame over the real API and tunnel, requested control and sent a test pointer after confirmation. The fixture confirmed the pointer, automatic release after disconnect and view-only reconnect. | This exercises the protocol. Across three pairs of runs, the time from open request to validated pixels was 26/20, 28/19 and 129/23 ms (first connection/reconnect). A visible native viewer, actual Box and personal displays, stale input rejection and end-to-end latency still need verification. |

The Mac build passed eight unit tests plus the separately invoked workspace and synthetic Box integration tests. Binary Clippy with warnings denied, Rust formatting, TypeScript, Prettier, signature verification and the staging script passed. Cargo warned about the debug linker's unwind table size and the Keychain dependency excluded by the test configuration. Tauri remains the default. No production account, remote host, deployment or paid provider was used.
