# Ngertiin thread benchmark

Reusable local performance workload for production UI components. The fixture renders the actual
`ChannelPane` and `Conversation` components using a deterministic, isolated transport. It never
opens or writes a real conversation. The native runner hosts the same production-built fixture
in an actual debug Tauri/WKWebView process with a disposable profile and separate app identity.
This is a renderer/cache benchmark, not a real-provider, full-workspace or production-server
benchmark. Native process RSS is recorded separately from Chromium's post-GC live JS heap.

## Run

From the repository root, dependencies and the Playwright browser engines must already be installed.
Build once for each source revision, then run without competing benchmarks or other heavy tasks.

```sh
(cd apps/web && ../../node_modules/.bin/vite build --config ../../benchmark/vite.config.mjs)
node benchmark/run.mjs before           # Chromium + WebKit, or append chromium / webkit
TAURI_BENCHMARK_BINARY="$PWD/apps/desktop/src-tauri/target/debug/ngertiin-desktop" \
  node benchmark/native-run.mjs before   # macOS debug build, requires a foreground window
# Apply the change, rebuild the fixture, then repeat with a new label.
node benchmark/compare.mjs before after > benchmark/results/comparison.md
```

Set `CHROMIUM_EXECUTABLE` and/or `WEBKIT_EXECUTABLE` if the installed Playwright version uses a
different browser binary. Record and compare identical engine versions. Set `BENCHMARK_DIST`
to a separately built fixture artifact when benchmarking isolated source trees.
Native launch creates only a temporary local profile and signed debug bundle; it terminates
that instance after recording. Do not interact with the machine during native timing.

## Fixed workload, v1

`parameters.json` is the source of truth. Change it only with a new workload version and
rebuild both baseline and comparison artifacts.

| Parameter | Meaning |
|---|---|
| viewport | 1280×800 logical pixels, reduced motion in browser runner |
| threads | 12 distinct Bot channels |
| messagesPerChannel | 200 per Bot, deterministic mixed Markdown/code user/agent posts |
| taskMessages | 600 loaded Task messages (history stress, not the API's default cold tail) |
| roundTrips | 8 A→B→A loops, 16 warm switches |
| fixtureLatencyMs | 60ms synthetic detail API latency |
| scrollFrames | 60 animation-frame samples traversing the loaded transcript end-to-end |
| streamUpdates | 20 simulated latest-message text replacements |
| settleMs / idleMs | consistent settling and snapshot wait durations |
| warmCacheTargetMs | 100ms p95 engineering target, not a universal hardware guarantee |
| warmThreadLimit / warmPayloadBudgetBytes | 5 inactive snapshots / 12 MiB approximate retained payload |

Measure first correct-thread DOM availability + two animation frames (paint proxy), nearest-rank
p50/p95/max, API detail reads, query entries, mounted messages, DOM elements, scroll frame durations,
logical message-ID/offset restoration, and latest-message update time.
Chromium additionally collects GC and reachable JS heap plus DOM/listener counters. WebKit does
not use CDP; absence of heap measurements is deliberate. Tauri samples host RSS and newly observed
WebContent process candidates at the same checkpoints. OS paging, browser JIT/GC, hardware load,
fonts and caches can affect measurements. Do not equate serialized bytes, JS heap, DOM count and RSS.

### Longer repeated-switch stress

Rebuild once, then run:

```sh
BENCHMARK_SOAK_WAVES=15 node benchmark/run.mjs soak-after chromium
BENCHMARK_SOAK_WAVES=15 TAURI_BENCHMARK_BINARY="$PWD/apps/desktop/src-tauri/target/debug/ngertiin-desktop" \
  node benchmark/native-run.mjs soak-after
```

Each wave visits all 12 channels, mounts Task, returns to Bot and samples after idle. 15 waves
exercise 210 additional selections. Compare post-GC live heap and resource counts across waves;
a stable DOM/query count alone is not proof that the entire application is leak-free. Long
real-API/provider, split pane, attachment and 8-hour unattended soak remain separate workloads.

## Results and scope

- `results/before.json`, `results/before-tauri.json`: initial baseline, clean source at the
  recorded Git commit, before implementation.
- `results/after.json`, `results/after-tauri.json`: repeated local working-tree renderer comparison.
- `performance-files.txt`: exact performance-change source paths; use an isolated Git archive of
  the baseline plus these files to separate changes from concurrent work.
- `results/after-isolated*.json`: scoped comparison built from baseline + listed performance paths.
- `results/comparison.md`: derived numbers; raw results are authoritative.

For later improvements, preserve workload version, machine/engine details and recording conditions.
Keep raw measurements under descriptive labels rather than replacing a prior milestone. Never
interpret fixture performance as validation of authentication, runtime execution, or correctness
of a new transport contract.

### Additional checks

Run `BENCHMARK_VERIFY_ONLY=1 node benchmark/run.mjs functional` to check that the latest
message is visible on open, a jump to an offscreen Task turn mounts the right row, revisiting
the Task restores its message ID and pixel offset, and the temporary find-mode tree is released.
Run `BENCHMARK_SCROLL_ONLY=1 node benchmark/run.mjs scroll-before` and then `scroll-after`
against the matching artifacts for the separate fixed 100px/frame scroll workload
(`scroll-parameters.json`). These measurements supplement, not replace, the full-transcript
traversal stress metric.

For an isolated comparison while unrelated work is present, extract the baseline commit into
a temporary directory (include `apps/web`, `packages` and `assets`), copy the benchmark
fixture/configuration, symlink the existing root and web dependency directories, and overlay
only the paths in `performance-files.txt`. Build there using the same build command;
set `BENCHMARK_DIST` to that isolated output. The overlay hash manifest in
`results/source-scope.json` records the measured source. Never reset the shared working tree.

## Window synchronization workload (v1)

The separate `window-parameters.json` fixes message sizes, repeated request rounds,
page/history budgets, and soak duration. This complements (does not replace) the original renderer workload.

```sh
# Actual HTTP routes, real auth sessions and a fresh disposable local MongoDB.
# Choose your local Mongo port; never use a production server/database.
(cd apps/server && MONGODB_URI=mongodb://127.0.0.1:27029 \
  MONGODB_DB=ngertiin_benchmark_$(date +%s) NGERTIIN_JWT_SECRET=benchmark-only \
  bun --no-env-file --preload ./src/test-preload.ts ../../benchmark/api-window.ts)

# Test the shared Task projection, delta merge, authorization failure, persistent
# scroll anchor after reload, and older-message paging in real browser engines.
BENCHMARK_WINDOW_VERIFY=1 node benchmark/run.mjs window-functional both

# Add real authenticated HTTP conversation reads to a Chromium ChannelPane smoke.
# Set BENCHMARK_DIST to the absolute production fixture artifact before running the API command.
# BENCHMARK_REAL_UI=1 enables the integrated UI case.
BENCHMARK_SOAK_DURATION_MS=28800000 BENCHMARK_SOAK_INTERVAL_MS=60000 \
  node benchmark/run.mjs soak-8h chromium
BENCHMARK_SOAK_DURATION_MS=28800000 BENCHMARK_SOAK_INTERVAL_MS=60000 \
  TAURI_BENCHMARK_BINARY="$PWD/apps/desktop/src-tauri/target/debug/ngertiin-desktop" \
  node benchmark/native-run.mjs soak-8h
```

The API workload checks unchanged, appended/shifted, edited, retracted,
different-account, large-tail and backward-page responses. It drops only its fresh
benchmark database. The opt-in window is limited to roughly 2 MiB of message
documents; an indivisible oversized message is kept rather than silently truncated.
The UI's settled history budget is 8 MiB estimated retained payload / 1000 rows;
older pages use a separate read-only dialog and can be accessed without retaining all pages.
The shared inactive query budget is five entries / 12 MiB across Bot and Task windows.
The disk cache contains only account-scoped scroll coordinates and opaque row identifiers.

Duration-mode runs checkpoint progress to `results/<label>-<engine>-progress.json`
or `results/<label>-tauri-progress.json`. A running checkpoint is not a successful
eight-hour result. Keep the machine awake and run one engine at a time on low-RAM
machines. Sleep/suspension gaps invalidate the workload. Native duration runs require a visible window: an occluded WKWebView can suspend work.
Their timer-based stress measurements are not comparable to foreground paint timing.

To run both eight-hour memory workloads sequentially without competing resident
browser processes, use the pinned fixture, the existing native executable, and
`benchmark/soak-sequential.sh soak-8h`. The job status file distinguishes queued,
running, completed and failed engines. On macOS the wrapper prevents idle
sleep for the duration of the test and display sleep during the visible native test. The Chromium soak includes an additional
shared Task cache read each wave; the Tauri duration mode uses timer-based
navigation and scroll rather than measuring background animation-frame cadence.
Safety guards stop a run if the configured cache/DOM/live-heap or native RSS
ceiling is exceeded. They are benchmark failure criteria, not app memory limits.
