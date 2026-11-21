# PERFORMANCE_OPTIMIZATION_REPORT.md — GestureLink 6.1.1

Scope: remove lag from the whiteboard/pen path by doing less work per frame, not
by adding caching layers or new inference. No new feature, model or threshold
change is part of this pass.

## Changes that reduce per-frame work

| # | Change | Before | After | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Cached stage rectangle (`stageRectRef` in `src/pages/Whiteboard/CanvasStage.tsx`) | `getBoundingClientRect()` + `elementFromPoint()` on every pen frame — synchronous layout while the cursor moves | One numeric bounds test; rect refreshed on resize/scroll only | Code inspection; resize/scroll listener added |
| 2 | Single ink pipeline | Legacy pinch/fist **ink** commands ran whenever the gesture feature was on | Ink commands gated by `legacyInk` (pen disabled); the hand cursor overlay continues to update with the pen enabled, because removing it hid the tracker | Code inspection |
| 3 | Throttled interaction status | `useInteractionStatus.set(...)` on every camera frame | ~150 ms throttle and skip when the snapshot is unchanged | `publishInteraction(now)` in `CanvasStage` |
| 4 | ~~Adaptive pen pass~~ — **reverted** | Pen pass every camera frame | Same as before: every camera frame. The skip/throttle starved raw frames needed by pen calibration and could stop tracking. | Removed from `penPass()` after real-user breakage |
| 5 | Immediate single click (`src/interaction/clickSequencer.ts`) | Confirmed single click held until the double-click window expired | Emitted on confirmation; a second press becomes one `count: 2` upgrade | `tests/interaction.test.ts`, `tests/product6.test.ts` |
| 6 | No per-frame React state for the cursor | Cursor state lived in refs + one overlay rAF; unchanged by this pass | Still refs + coalesced rAF | Code inspection |

Counts 1–4 are structural (work removed), not measured wall-clock deltas. No
before/after FPS percentage is claimed, because the pre-change frame callback was
not benchmarked on real hardware.

## Re-measurement

The same `PERF=1` benchmark from `PERFORMANCE_BASELINE.md` was run again after
the changes. Results (ms):

| Stage | Mean | P50 | P95 |
| --- | ---: | ---: | ---: |
| Complete synthetic pen frame | 9.777 | 7.514 | 20.014 |
| `buildColorMask` | 4.956 | 4.662 | 6.068 |
| `labelComponents` | 1.972 | 1.459 | 5.605 |
| `findCandidates` | 8.790 | 7.174 | 15.202 |
| `PenTracker.update` | 0.020 | 0.007 | 0.013 |
| `store.appendStrokePoints` | 0.027 | 0.017 | 0.056 |

Interpretation, honestly stated:

- The pure-JS mask/components/geometry code was **not** rewritten in 6.1.1, so
  unchanged microbenchmark numbers are expected. They show the optimisations did
  not regress detection or store insertion.
- The removed costs (layout thrash, duplicate hand pipeline, per-frame React
  publication) are not represented in this Node benchmark. Their reduction is
  established by code structure, not by a fabricated timing.
- Browser idle trace: 0 long tasks in 4 s, 9 `RunTask` totalling 0.282 ms;
  JS heap observed 25.7–41.4 MB. Neither is a pen/camera workload.

## Known remaining cost

`useWhiteboard.subscribe(() => scheduleDraw())` still redraws the whole scene on
every store change; each appended point triggers one rAF-coalesced full redraw.
This is left as-is deliberately: changing the renderer is outside the recovery
scope, and no measured evidence justifies a riskier rewrite without real
hardware. It is the first candidate for a measured follow-up if large pages
still lag after a real pen session.

## Verification

- `npm run verify` on 6.1.1: TypeScript clean, ESLint clean, 396 tests passed /
  2 skipped in 46 files, production build succeeded.
- `PERF=1 npx vitest run tests/penPerformance.test.ts`: 2 tests passed.
- Real camera/pen FPS, dropped frames and target-laptop latency: **NOT
  MEASURED**. Condition 3 of the recovery is not claimed.
