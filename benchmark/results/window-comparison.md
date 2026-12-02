# Thread performance benchmark

Compared `before` against `window-release`. Lower is better for timing, DOM count and heap; RSS is a separate OS metric.

## chromium
| Metric | Before | After | Change |
|---|---:|---:|---:|
| Cold switch p95 (ms) | 303.3 | 130.5 | -57.0% |
| Warm switch p95 (ms) | 241.0 | 62.0 | -74.3% |
| Task mount (ms) | 657.6 | 93.8 | -85.7% |
| Bot traversal frame p95 (ms) | 17.2 | 22.1 | 28.5% |
| Task traversal frame p95 (ms) | 17.1 | 28.7 | 67.8% |
| Task frames >33.4ms | 0.0 | 2.0 | — |
| Task content update p95 (ms) | 33.6 | 34.6 | 3.0% |
| Bot query entries after 12 threads | 12.0 | 6.0 | -50.0% |
| Bot mounted posts | 200.0 | 7.0 | -96.5% |
| Task mounted messages | 600.0 | 8.0 | -98.7% |
| Task DOM elements | 71261.0 | 1494.0 | -97.9% |
| Task live JS heap after GC (MiB) | 51.9 | 27.1 | -47.8% |
| Live JS heap after leaving Task (MiB) | 36.5 | 27.7 | -24.1% |

Warm target (100ms): met. Logical anchor: restored.


## webkit
| Metric | Before | After | Change |
|---|---:|---:|---:|
| Cold switch p95 (ms) | 1103.0 | 231.0 | -79.1% |
| Warm switch p95 (ms) | 1122.0 | 128.0 | -88.6% |
| Task mount (ms) | 2295.0 | 198.0 | -91.4% |
| Bot traversal frame p95 (ms) | 29.0 | 45.0 | 55.2% |
| Task traversal frame p95 (ms) | 47.0 | 68.0 | 44.7% |
| Task frames >33.4ms | 38.0 | 59.0 | 55.3% |
| Task content update p95 (ms) | 80.0 | 36.0 | -55.0% |
| Bot query entries after 12 threads | 12.0 | 6.0 | -50.0% |
| Bot mounted posts | 200.0 | 7.0 | -96.5% |
| Task mounted messages | 600.0 | 8.0 | -98.7% |
| Task DOM elements | 36062.0 | 1150.0 | -96.8% |
| Task live JS heap after GC (MiB) | — | — | — |
| Live JS heap after leaving Task (MiB) | — | — | — |

Warm target (100ms): not met. Logical anchor: restored.


## Tauri (actual WKWebView; fixture renderer)
| Metric | Before | After | Change |
|---|---:|---:|---:|
| Cold switch p95 (ms) | 2217.0 | 165.0 | -92.6% |
| Warm switch p95 (ms) | 1862.0 | 107.0 | -94.3% |
| Task mount (ms) | 3763.0 | 227.0 | -94.0% |
| Bot traversal frame p95 (ms) | 102.0 | 43.0 | -57.8% |
| Task traversal frame p95 (ms) | 135.0 | 75.0 | -44.4% |
| Task frames >33.4ms | 59.0 | 55.0 | -6.8% |
| Task content update p95 (ms) | 204.0 | 42.0 | -79.4% |
| Bot query entries after 12 threads | 12.0 | 6.0 | -50.0% |
| Bot mounted posts | 200.0 | 7.0 | -96.5% |
| Task mounted messages | 600.0 | 8.0 | -98.7% |
| Task DOM elements | 36051.0 | 1151.0 | -96.8% |
| Task live JS heap after GC (MiB) | — | — | — |
| Live JS heap after leaving Task (MiB) | — | — | — |

Warm target (100ms): not met. Logical anchor: restored.


### Native RSS samples (MiB)

WebContent candidate before: 188.2, 105.5, 235.5, 147.0, 61.5

WebContent candidate after: 141.8, 190.4, 177.5, 180.7, 36.5

Rust host before: 31.6, 28.5, 22.0, 29.1, 23.0

Rust host after: 51.8, 32.0, 31.8, 30.3, 27.6

RSS is a series of resident-memory samples, not an allocation profile, physical footprint or proof of a leak. No provider runtime processes were launched.

## Continuous scroll (supplemental)

Fixed 100px per frame, 90 frames.

| Metric | Before | After | Change |
|---|---:|---:|---:|
| chromium Bot frame p95 (ms) | 17.2 | 20.5 | 19.2% |
| chromium Task frame p95 (ms) | 17.5 | 21.0 | 20.0% |
| chromium Task frames >33.4ms | 0.0 | 0.0 | — |
| webkit Bot frame p95 (ms) | 28.0 | 22.0 | -21.4% |
| webkit Task frame p95 (ms) | 57.0 | 22.0 | -61.4% |
| webkit Task frames >33.4ms | 51.0 | 1.0 | -98.0% |
