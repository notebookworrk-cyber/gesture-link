# RECOVERY_REPORT.md — GestureLink 6.1.1

Purpose: recover the writing regressions introduced by the 6.1 overhaul without
reverting the whole release, and with less per-frame complexity rather than more.

## 0. Protected state

- Working branch: `feat/6.1`.
- Backup branch: `recovery/6.1.1-backup`, created at `63e72b7` before any edit.
- 6.1 commits inspected:
  - `0fd5671` — `fix(6.1): centralize drawing authorization and enforce idle invariant`
  - `9a6215c` — `fix(6.1): rebuild pen tip, tracking, mapping and debugger`
  - `63e72b7` — `perf(debug): reuse scratch canvas and image buffers in tracking debugger`
- No destructive Git operation was used. All 6.1.1 changes are targeted edits on
  top of `63e72b7`.

## 1. Regressions and their actual causes

| Symptom | Cause found by inspection | Fix |
| --- | --- | --- |
| Pen stayed `off` because calibration never saved a profile | `PenCalibrator.build()` required an absolute hue-histogram peak of 150. A short, dim blue pen produces ~124, so `build()` returned null, no profile was saved, `penPhase` stayed `off` and writing could never start. | Threshold replaced with a small noise floor (40) plus a relative-dominance check (≥12% of total difference). A regression test uses a short dim pen; a no-pen case is still rejected. |
| No pen frames ever reached the whiteboard | The camera was only leased by `CameraPreview`, the calibration dialog and `/tracking-debug`. With *Air drawing* off (default), the whiteboard mounted none of them, so closing Settings stopped the stream and writing was impossible. | `CanvasStage` now holds a camera lease and calls `start()` whenever pen tracking is enabled. |
| A click can never arm writing | `DrawingController.handleClick` rejected every canvas click while `mousePosture` was true. Mouse posture is *exactly* the posture that produces a click, so ink could never be switched on. | `handleClick` now accepts canvas clicks in mouse posture. Posture still suspends *sampling*, which is a separate decision. |
| Writing stops permanently after one dropped frame | `setTrackingLoss(true)` and `sample()` cleared `intent`. A single uncertain pen frame switched writing off for the rest of the session. | Intent survives tracking loss. The active stroke ends, and reacquisition always begins a **new** stroke. |
| Every click felt delayed | `ClickSequencer` held the confirmed single click back until the double-click window expired. | Single click is emitted immediately after the press is confirmed; a second press inside the window is one `count: 2` event, and the controller *replaces* the intent with eraser instead of toggling twice. |
| Cursor lagged behind the real tip | The frame callback called `getBoundingClientRect()` and `elementFromPoint()` for every pen frame, forcing synchronous layout while transforming the pointer. | Cached `stageRectRef`, refreshed only on resize/scroll; bounds are a numeric test. |
| Two competing ink pipelines per frame | Legacy pinch/fist ink commands ran alongside the pen. | Legacy **ink** is gated by `legacyInk` (only when pen tracking is disabled). The hand cursor overlay still updates with the pen enabled — skipping it entirely hid the tracker. |
| Debugger caused avoidable React work | `interactionStatus` was replaced on every camera frame. | Publication throttled to ~150 ms and skipped when the snapshot is unchanged. |
| Valid writing was silently rejected | `CanvasStage` re-derived `tipStatus` from phases/staleness with stricter rules than the engine, producing a different answer from `PenReading.tipStatus`. | The engine's `pen.tipStatus` is the single source of truth. |
| Hand inference gaps stopped the pen | Hand landmarks update more slowly than the pen pass; requiring a hand on every pen frame marked the tip uncertain. | `HAND_GRACE_MS = 900` keeps a tracked pen `detected`, then honestly reports `uncertain`. |
| ~~Expensive pen passes competed with ink~~ | Investigated, but a throttled/skipped pen pass also stopped the raw frames that calibration depends on. | **Removed after real-user breakage.** The pen pass runs on every camera frame again; no hidden-tab skip or adaptive throttle. The other latency reductions remain. |

## 2. Rejection reasons are no longer silent

`DrawingController.lastReasons` is published to `useInteractionStatus` and shown
in `/tracking-debug` and as a chip in the whiteboard status bar, with both the
exact internal reason code (title tooltip) and a translated explanation in all
six locales. No threshold is lowered automatically to make a rejected write
succeed; the reason is exposed so the real cause can be fixed.

## 3. Pass conditions — in order

| # | Condition | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Canvas works without a camera | **SYNTHETIC COORDINATE TEST PASSED** | `tests/syntheticDrawing.test.ts` (5 tests): idle creates nothing; blue square + circle; no points after stop; erase + undo/redo; double click arms eraser once. Dev-only `?selftest=1` drives the real `DrawingController` and renderer in the browser with generated coordinates and exposes `window.__gestureLinkSelfTest`. |
| 2 | Camera works without drawing | **NOT VERIFIED — NO CAMERA IN THIS ENVIRONMENT** | The camera effects are instrumented in `/tracking-debug`, but no webcam or labelled capture was available. |
| 3 | Full physical interaction without lag | **NOT CLAIMED** | Conditions 1 and 2 have not both been proven. No hardware performance run was possible. |

Claiming condition 3 now would be false. The remaining acceptance run needs the
user's webcam and physical pen.

## 4. Verification actually performed

- `npm run verify` on `6.1.1`: TypeScript clean, ESLint clean, **396 tests passed
  and 2 skipped in 46 files**, production build succeeded.
- `PERF=1 npx vitest run tests/penPerformance.test.ts`: 2 tests passed; real
  numbers are in `PERFORMANCE_BASELINE.md`.
- No webcam, physical pen, or GestureLink demonstration video was found or used.
  No camera/pen/accuracy number is claimed.

## 5. What deliberately did NOT change

- No wholesale revert: the 6.1 detection, calibration, mapping and debugger
  work is intact.
- No new feature, model training, UI redesign or threshold guessing.
- All other workspaces (ISL reader, gestures, gesture camera, speech, gallery,
  training, dictionary, calibration) keep their existing code and routes.
