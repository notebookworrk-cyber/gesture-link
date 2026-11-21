# PEN_TRACKING_REPORT.md — GestureLink 6.1

Status: **IMPLEMENTED — AUTOMATED TESTS PASSED**. Webcam verification: **NOT DONE**.

## Pipeline

`camera frame → 160 px CPU copy → HSV mask → connected components → oriented bar fit →
shape/colour score → grip + velocity association → tip selection → One Euro filter →
PenReading → central DrawingController → canvas`

## What changed

- `src/pen/color.ts`: the hue window now also rejects pixels in hue bins that
  were dominated by the recorded empty scene. Background rejection comes from
  the user's own calibration, not a hardcoded blue.
- `src/pen/components.ts` / `geometry.ts`: 8-connected components and second-moment
  bar fitting remain the geometry core.
- `src/pen/detect.ts`: candidates carry the frame pixel aspect so grip distance
  is measured in frame-width units, and expose contour/geometry scores.
- `src/pen/tracker.ts`:
  - fixed velocity-aware association with outlier rejection;
  - calibrated writing end (`far` / `near` relative to the grip);
  - `TIP_DETECTED / ESTIMATED / UNCERTAIN / LOST` status;
  - raw and smoothed tip are reported separately;
  - the motion model is cleared on loss so a returning pen is not rejected;
  - ink is allowed only for a detected, fresh, hand-associated tip.
- `src/pen/profile.ts`: calibration now stores the background histogram, a
  measured quality report (contrast, shape consistency, orientation coverage)
  and the chosen writing end.
- `src/components/pen/PenCalibrationDialog.tsx`: ten pen samples collected at
  different angles, a quality readout and a writing-end choice.
- `src/pages/Debug/PenDebugPage.tsx`: live debugger with the actual camera frame,
  mask, barrel geometry, endpoints, grip, hand landmarks, raw/stabilised/mapped
  points and live frame statistics.

## Tests performed

- `npx vitest run tests/penTracking.test.ts tests/penCalibration.test.ts`
  — 30 tests passed, including tip status, writing-end selection, velocity
  outlier rejection, background rejection and calibration quality.
- Full `npm test` after integration — 386 tests passed (before the final
  whiteboard test file was added).
- `npm run typecheck` and `npm run lint` clean.

## Remaining issues

- No physical pen has been held in front of a camera in this environment. Real
  hue, occlusion and grip behaviour are unknown.
- No labelled dataset exists, so precision/recall and tip error are not
  measurable yet. No accuracy number is claimed.
- The debugger is instrumented but has not been read with a real camera.

## Next step

Run the debugger with the physical pen, confirm each overlay stage visually,
capture a small labelled set and only then set acceptance thresholds.

## 6.1.1 recovery changes

Status: **IMPLEMENTED — AUTOMATED TESTS PASSED**. Real pen test: **NOT DONE**.

- `PenReading.tipStatus` from `src/pen/tracker.ts` is now the single source of
  truth for tip certainty. `CanvasStage` no longer re-derives a stricter status
  from phases/staleness, which could silently block valid writing.
- `HAND_GRACE_MS = 900`: a tracked pen remains `detected` through short gaps in
  MediaPipe hand landmarks (hand inference is slower than the pen pass), then
  honestly becomes `uncertain`. The threshold was relaxed by 0.02 confidence,
  not blindly lowered.
- Explicit drawing intent survives tracking loss; a reacquired pen starts a new
  stroke rather than joining the old one.
- ~~The pen pass skips hidden tabs and throttles itself when a pass costs more
  than 7 ms.~~ **Reverted after real-user breakage:** raw pen frames are needed
  by calibration, so the pass runs on every camera frame again.
- `/tracking-debug` shows the exact authorization rejection code and its
  translated explanation in all six locales.

## 6.1.1 verification actually performed

- `npm run verify`: 396 tests passed / 2 skipped in 46 files; typecheck, lint
  and production build clean.
- `npx vitest run tests/penTracking.test.ts tests/penCalibration.test.ts` passed
  as part of the full suite.
- `?selftest=1` in Chromium proved the canvas drawing path with generated
  coordinates and **no camera** (2 strokes, 106 points).
- Real camera FPS, real dropped frames, real pen accuracy and target-laptop
  latency: **NOT MEASURED**. No accuracy or hardware figure is claimed.
