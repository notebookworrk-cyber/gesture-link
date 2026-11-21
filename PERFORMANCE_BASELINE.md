# PERFORMANCE_BASELINE.md — GestureLink 6.1.1

All numbers below are **measured**, not estimated. Where something could not be
measured in this environment it is marked `NOT MEASURED`; no value is invented.

## Environment

- Windows 10 (19045), Intel Core i7-6500U @ 2.50 GHz (2 cores / 4 threads), 8 GB RAM.
- Node v24.18.0, npm 11.16.0, Vitest 4.1.12 (jsdom).
- Browser measurements: Chromium in the OpenCode desktop app, dev server on
  `http://127.0.0.1:5174/?selftest=1`, camera off, no pen profile.

## How to reproduce

```
$env:PERF='1'; npx vitest run tests/penPerformance.test.ts --reporter=verbose
```

The test file is skipped in the normal `npm test` run (`describe.runIf(PERF=1)`).

## Synthetic pen-pipeline timings (Node, 640x480 generated frame)

Latest run after the 6.1.1 changes; each figure is milliseconds.

| Stage | Iterations | Mean | P50 | P95 |
| --- | ---: | ---: | ---: | ---: |
| Complete synthetic pen frame (`findCandidates` + tracker) | 300 | 9.777 | 7.514 | 20.014 |
| `buildColorMask` | 120 | 4.956 | 4.662 | 6.068 |
| `labelComponents` | 120 | 1.972 | 1.459 | 5.605 |
| `fitBar` (single component) | 120 | 0.025 | 0.002 | 0.016 |
| `findCandidates` (full detect) | 120 | 8.790 | 7.174 | 15.202 |
| `PenTracker.update` | 240 | 0.020 | 0.007 | 0.013 |
| `store.appendStrokePoints` (1 point) | 600 | 0.027 | 0.017 | 0.056 |

Derived from the complete-frame samples:

- Effective throughput: **102.277 frames/s** (reciprocal of the mean; this is a
  CPU-only synthetic loop, not video or displayed FPS).
- 22 / 300 samples exceeded 16.67 ms; 3 / 300 exceeded 33.33 ms. These are
  "budget overruns" of the synthetic loop, **not** browser dropped video frames.
- The store figure is the synchronous action cost only. The rAF-coalesced full
  scene redraw it triggers is **NOT MEASURED** here.

A larger early draft of the frame benchmark deliberately repeated detection and
measured mean 14.928 / P50 13.160 / P95 26.875 ms. It is not the real pipeline
and is **not** used as a before/after claim.

## Real-browser measurements (no camera)

- Dev-only `?selftest=1` completed with `begins: 2`, `continues: 104`,
  `strokes: 2`, `points: 106`. A screenshot confirmed a blue square and circle
  rendered on the canvas with no camera, MediaPipe or pen profile.
- JS heap (`performance.memory.usedJSHeapSize`) observed between **25.7 MB and
  41.4 MB** during that dev session (limit 4.31 GB). A full heap snapshot was
  attempted but exceeded the 5 MiB transfer limit, so **no leak conclusion is
  made** and no retained-size number is claimed.
- 4-second idle Chromium trace with camera off: 14 recorded events, 9 `RunTask`
  totalling 0.282 ms, **0 long tasks**. This is an idle page, not a pen or camera
  workload; it does not establish interactive FPS.
- Real camera FPS, real dropped video frames and target-laptop pen latency:
  **NOT MEASURED** — no webcam or physical pen was available.

## Interpretation

The pure-JS detection stages are fast enough that the dominant 6.1 lag was not
mask arithmetic: it was per-frame layout reads, a duplicate gesture pipeline and
per-frame React status publication. Those were removed in 6.1.1; the changes and
their re-measurement are recorded in `PERFORMANCE_OPTIMIZATION_REPORT.md`.

Because no camera session was possible, condition 3 (full physical interaction
without lag) remains unverified. This document must not be read as proof of it.
