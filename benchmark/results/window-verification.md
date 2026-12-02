# Thread window implementation — verification

## Scope

The final renderer artifact is the original benchmark baseline archive plus the scoped
performance changes listed in `performance-files.txt` and `window-performance-files.txt`.
The exact hashes, including the pinned long-soak runner and native binary, are in
`window-source-scope-final.json`. Unrelated concurrent workspace refactoring is excluded
from the renderer comparison. The real API workload uses the current server routes.

## Completed

- Shared bounded Task/Bot read cache; immutable reused message rows; no shared live run or credential state.
- Authenticated window-delta protocol with representation hashes, including edits and retractions.
  The server still reads and hashes its bounded authoritative window; this is not a database event-log migration.
- Account-scoped persistent scroll metadata; no persisted transcript or credentials.
- Opt-in approximately 2 MiB server message windows, 8 MiB estimated / 1000-row settled
  Task history guard, separate read-only older-page browser for Tasks and Bots.
- Cache count/byte checks, TTL, virtualized message rows, and logical scroll-anchor restoration.
- 28 focused Node checks passed. Production fixture built. The current renderer typecheck still
  reports the pre-existing diagnostic in unchanged `src/lib/botAvatarMotion.ts`.
- Chromium and WebKit verified shared Task row reuse, append/edit deltas, failed authorization,
  bounded combined cache, persistent scroll reload/account isolation, and older-page browsing.
- Real Hono HTTP/MongoDB/authentication tested in a fresh disposable database:
  200-message full response ~843 KB; unchanged response ~8 KB; one append ~12 KB;
  edit/retract reconstructed from the changed suffix; unrelated account returned 404;
  heavy tail and earlier page returned seven messages each (~1.84 MB).
- Actual Chromium ChannelPane switched between two seeded Bot conversations through authenticated
  real HTTP routes and opened an earlier page. No user account or provider was used.
- Native foreground Tauri/WKWebView renderer comparison completed, with separate RSS samples.
  Two occluded-window duration attempts stalled and were stopped; the corrected visible
  timer-based duration smoke completed four waves with 56 further selections and shared Task reads.
  Inactive cache count was four and DOM nodes were 459 at every sampled wave.

## Results

See `window-comparison.md` (original baseline vs the exact final isolated artifact),
`api-window.json`, `real-api-browser.json`, `window-functional-release.json`,
`window-release.json`, `window-release-tauri.json`, `scroll-window-release.json`,
`window-focused-tests.log`, and `window-soak-visible-smoke-tauri.json`.

The final Chromium post-GC Task heap fell from 51.9 to 27.1 MiB. Native RSS is variable;
WebContent candidates are not definitive attribution or total application physical footprint.
The continuous-scroll workload improved substantially on WebKit; Chromium remained under
33.4 ms per sampled frame but its p95 increased. Full-height traversal stress can be slower
with virtualization. The cold response includes digest metadata, and the repeated local
HTTP latency does not establish a server CPU-speed improvement.

## Long soak

Started 2026-12-02 21:14 local time (UTC+08), PID 12390, on the pinned final artifact.
Chromium runs for eight hours, then the visible Tauri soak runs for eight hours, one
engine at a time. At the first Chromium wave, four inactive entries and 771 DOM nodes
were retained, with 482 JS event listeners and ~27.8 MiB post-GC live JS heap.
Progress is written to `soak-8h-window-job.json` and
`soak-8h-window-chromium-progress.json`, then `soak-8h-window-tauri-progress.json`.
The job is not a completed long-soak result. The wrapper holds idle sleep for both
engines and display idle sleep during the visible native test. Stalled sampling,
a process exit or guard violation fails the run rather than passing it.

## Limits

Unfinished/streaming/uploading work and indivisible oversized messages are intentionally not
silently clipped. The UI can retain explicitly open panes and ongoing runs. This does not
establish leak freedom, whole-product/native-provider RAM limits, or full user-account
end-to-end behavior. No real user data or credential store was reset.
