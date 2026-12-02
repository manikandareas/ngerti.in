# Thread performance benchmark

Compared `before` against `after-isolated`. Lower is better for timing, DOM count and heap; RSS is a separate OS metric.

## chromium
| Metric | Before | After | Change |
|---|---:|---:|---:|
| Cold switch p95 (ms) | 303.3 | 142.4 | -53.0% |
| Warm switch p95 (ms) | 241.0 | 83.4 | -65.4% |
| Task mount (ms) | 657.6 | 126.2 | -80.8% |
| Bot traversal frame p95 (ms) | 17.2 | 32.2 | 87.2% |
| Task traversal frame p95 (ms) | 17.1 | 46.7 | 173.1% |
| Task frames >33.4ms | 0.0 | 22.0 | — |
| Task content update p95 (ms) | 33.6 | 37.7 | 12.2% |
| Bot query entries after 12 threads | 12.0 | 6.0 | -50.0% |
| Bot mounted posts | 200.0 | 7.0 | -96.5% |
| Task mounted messages | 600.0 | 8.0 | -98.7% |
| Task DOM elements | 71261.0 | 1487.0 | -97.9% |
| Task live JS heap after GC (MiB) | 51.9 | 27.1 | -47.9% |
| Live JS heap after leaving Task (MiB) | 36.5 | 27.7 | -24.3% |

Warm target (100ms): met. Logical anchor: restored.


## webkit
| Metric | Before | After | Change |
|---|---:|---:|---:|
| Cold switch p95 (ms) | 1103.0 | 3418.0 | 209.9% |
| Warm switch p95 (ms) | 1122.0 | 247.0 | -78.0% |
| Task mount (ms) | 2295.0 | 671.0 | -70.8% |
| Bot traversal frame p95 (ms) | 29.0 | 85.0 | 193.1% |
| Task traversal frame p95 (ms) | 47.0 | 161.0 | 242.6% |
| Task frames >33.4ms | 38.0 | 59.0 | 55.3% |
| Task content update p95 (ms) | 80.0 | 53.0 | -33.8% |
| Bot query entries after 12 threads | 12.0 | 6.0 | -50.0% |
| Bot mounted posts | 200.0 | 7.0 | -96.5% |
| Task mounted messages | 600.0 | 8.0 | -98.7% |
| Task DOM elements | 36062.0 | 1143.0 | -96.8% |
| Task live JS heap after GC (MiB) | — | — | — |
| Live JS heap after leaving Task (MiB) | — | — | — |

Warm target (100ms): not met. Logical anchor: restored.


## Tauri (actual WKWebView; fixture renderer)
| Metric | Before | After | Change |
|---|---:|---:|---:|
| Cold switch p95 (ms) | 2217.0 | 197.0 | -91.1% |
| Warm switch p95 (ms) | 1862.0 | 104.0 | -94.4% |
| Task mount (ms) | 3763.0 | 603.0 | -84.0% |
| Bot traversal frame p95 (ms) | 102.0 | 52.0 | -49.0% |
| Task traversal frame p95 (ms) | 135.0 | 68.0 | -49.6% |
| Task frames >33.4ms | 59.0 | 44.0 | -25.4% |
| Task content update p95 (ms) | 204.0 | 61.0 | -70.1% |
| Bot query entries after 12 threads | 12.0 | 6.0 | -50.0% |
| Bot mounted posts | 200.0 | 7.0 | -96.5% |
| Task mounted messages | 600.0 | 8.0 | -98.7% |
| Task DOM elements | 36051.0 | 1144.0 | -96.8% |
| Task live JS heap after GC (MiB) | — | — | — |
| Live JS heap after leaving Task (MiB) | — | — | — |

Warm target (100ms): not met. Logical anchor: restored.
Soak live heap MiB (after GC where supported): —, —, —, —; cache entries: 5, 5, 5, 5

### Native RSS samples (MiB)

WebContent candidate before: 188.2, 105.5, 235.5, 147.0, 61.5

WebContent candidate after: 145.9, 201.7, 140.5, 178.2, 136.0, 122.5, 174.6, 137.0, 197.5

Rust host before: 31.6, 28.5, 22.0, 29.1, 23.0

Rust host after: 39.7, 29.0, 25.1, 26.6, 30.3, 26.8, 28.8, 27.7, 29.6

RSS is a series of resident-memory samples, not an allocation profile, physical footprint or proof of a leak. No provider runtime processes were launched.

## Continuous scroll (supplemental)

Fixed 100px per frame, 90 frames.

| Metric | Before | After | Change |
|---|---:|---:|---:|
| chromium Bot frame p95 (ms) | 17.2 | 21.1 | 22.7% |
| chromium Task frame p95 (ms) | 17.5 | 23.6 | 34.9% |
| chromium Task frames >33.4ms | 0.0 | 1.0 | — |
| webkit Bot frame p95 (ms) | 28.0 | 22.0 | -21.4% |
| webkit Task frame p95 (ms) | 57.0 | 22.0 | -61.4% |
| webkit Task frames >33.4ms | 51.0 | 0.0 | -100.0% |
