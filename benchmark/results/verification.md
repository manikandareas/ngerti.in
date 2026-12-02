# Verification boundary

- Baseline: source commit `75bfca44616323aaf907a802b0e04fc375c0da1a`, measured before modifying app code.
- Final comparison: isolated archive of that commit plus the 30 paths listed and hashed in
  `source-scope.json`. The final browser, native, scroll-after, and functional runs used the same
  production-built artifact. Concurrent unrelated work in the shared working tree was excluded.
- 25 focused Node tests passed (see `focused-tests.log`).
- Chromium and WebKit functional checks passed for latest-message opening, offscreen rail jump,
  restoration of Task reading position, and releasing the temporary find-mode tree.
- Native Tauri: real debug host + WKWebView, disposable profile, fixture transport; no provider
  runtime or authenticated backend was launched. No native crash or page error in recorded runs.
- 210 additional selections on Chromium's pre-final isolated candidate: 5 cached queries,
  763 DOM elements and 481 JS listeners at every soak checkpoint. Post-GC heap rose about 1 MiB
  (not an eight-hour leak guarantee). Final native four-wave soak used the final artifact.
- Final browser timings had contention: machine observation showed load averages
  7.74 / 6.98 / 5.58 and 22% system-wide free memory. WebKit had a 3.418 s cold-open outlier.
  Earlier isolated candidate measurements are retained under `iterations/`; do not discard the
  final slower measurements. Continuous scroll and end-to-end traversal are separate workloads.
- Full app typecheck is not green: four diagnostics in unchanged baseline files
  `botAvatarMotion.ts` and `AddIntegrationModal.tsx` (see `typecheck.log`). Both files match the
  baseline archive byte-for-byte. No diagnostics in the measured performance overlay.
- Unmeasured: real API authorization/recovery, multi-agent live runs, split-pane aggregate memory,
  long-duration WKWebView allocation profiling and live workspace end-to-end verification. The
  active dev API and web servers stopped during concurrent work; the deterministic fixture was
  kept independent.
