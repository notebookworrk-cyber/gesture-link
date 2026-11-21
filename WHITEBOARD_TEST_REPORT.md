# WHITEBOARD_TEST_REPORT.md — GestureLink 6.1.1

Status: phase 1 (canvas without camera) **SYNTHETIC COORDINATE TEST PASSED**;
camera path **NOT VERIFIED** (no webcam); full physical interaction **NOT
CLAIMED**.

## Verification performed

| Area | Evidence | Result |
| --- | --- | --- |
| Drawing authorization | `tests/drawingController.test.ts` | Passed |
| Interaction sequencing | `tests/interaction.test.ts` | Passed |
| Pen tracking and tip | `tests/penTracking.test.ts` | Passed |
| Calibration | `tests/penCalibration.test.ts` | Passed |
| Mapping | `tests/penMapping.test.ts` | Passed |
| Drawing engine / eraser | `tests/whiteboard61.test.ts` | Passed |
| **Canvas without camera** | `tests/syntheticDrawing.test.ts` (5 tests) | **Passed** — idle, square + circle, stop, erase + undo/redo, double-click eraser |
| Locale parity | `tests/i18n.test.ts` | Passed, including 6 new rejection-reason keys per locale |
| Full suite | `npm run verify` | 396 passed / 2 skipped in 46 files |
| Static checks | `npm run typecheck`, `npm run lint` | Clean |
| Production build | `npm run verify` | Succeeded |
| Dev server | `http://127.0.0.1:5174/` | HTTP 200 |
| **Browser self-test** | `?selftest=1` in Chromium | **Passed**: `begins 2, continues 104, strokes 2, points 106`; screenshot showed a blue square and circle with the camera off |

## Debugger coverage

`/tracking-debug` renders, from live runtime data only: camera frame,
segmentation mask, barrel endpoints, grip point, hand landmarks, raw tip,
stabilised tip, canvas-mapped point, confidence, pen state, tip state, drawing
state, active pointer, **last rejection reasons (exact code + translation)**,
video fps, inference rate, pen-pass cost and dropped frames. The same rejection
reason is shown as a chip in the whiteboard status bar. Five-point mapping
capture and reset are available there.

## Not verified

- No physical pen, webcam or demonstration video was available. Every
  acceptance item that needs real camera input remains **WEBCAM TESTED: NO**.
- Real camera FPS, dropped video frames and target-laptop latency are
  **NOT MEASURED**; see `PERFORMANCE_BASELINE.md` for what *was* measured.
- No trained model exists; no accuracy figure is reported.

## Pass conditions in order

0. Whiteboard holds a camera lease when the pen is enabled, so pen frames are
   delivered even with *Air drawing* off (was the reason nothing tracked).
1. Canvas works without camera — **PASSED** (synthetic + browser self-test).
2. Camera works without drawing — **NOT VERIFIED**.
3. Full physical interaction without lag — **NOT CLAIMED**.

## Next implementation step

Run `/tracking-debug` with the actual pen and follow detection → tip status →
mapping → cursor → ink in that order, then capture labelled frames for the
hardware acceptance run. Do not mark condition 3 until 1 and 2 are both proven.
