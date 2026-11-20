# DRAWING_ENGINE_TEST_REPORT.md — GestureLink 6.1

Status: **IMPLEMENTED — AUTOMATED TESTS PASSED**. Webcam drawing: **NOT TESTED**.

## Central authorization

`src/interaction/drawingController.ts` is the only place that may authorize a
stroke. `canCreateStroke` requires: explicit intent, valid source tracking,
detected tip, sufficient confidence, valid mapping, no tracking loss, no UI
conflict, no mouse posture, inside canvas and not presenting.

All three stroke sources were routed through it:
- physical pen (`CanvasStage` pen frame effect);
- legacy pinch/fist fallback (only when physical pen tracking is disabled);
- real mouse/tablet pointer press/move/up.

## Tests

`tests/drawingController.test.ts` (17 tests):
- idle with valid pen frames → zero strokes;
- camera noise, reacquisition and cursor movement → zero strokes;
- single click arms/stops ink;
- confirmed double click arms eraser exactly once;
- held finger produces no duplicate click;
- tracking loss ends the stroke and reacquisition never reconnects;
- estimated/uncertain/low-confidence/missing mapping/outside canvas all block;
- UI clicks and mouse posture cannot arm ink; leaving mouse posture does not
  resume drawing;
- five simulated minutes without activation → zero strokes;
- repeated occlusion sessions → exactly one stroke per explicit activation.

`tests/whiteboard61.test.ts` (3 tests):
- default ink is blue;
- eraser splits only the hit stroke and undo restores it;
- a controller-driven session creates exactly the authorized points.

`npm test` after these additions: 389 tests passed (44 files). Typecheck and
lint clean.

## Remaining issues

- Tests are deterministic and camera-independent. They prove the safety logic,
  not that a real pen tip lands on the right pixel.
- Long-run memory cannot be inferred from simulated state; a real 5-minute
  webcam session is still required.
