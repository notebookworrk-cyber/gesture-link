# ERASER_TEST_REPORT.md — GestureLink 6.1

Status: **IMPLEMENTED — AUTOMATED TESTS PASSED**. Webcam erasing: **NOT TESTED**.

## Behaviour

- Erasing uses the same calibrated physical pen tip as drawing.
- Eraser mode requires an explicit confirmed double click (or a real eraser
  pointer press). Merely selecting a tool or moving the pen cannot erase.
- A visible circular eraser preview is drawn on the overlay canvas from the
  live `eraser.size` setting.
- Undo history is opened once per continuous erase session and reset when the
  pen is lost, leaves the canvas or drawing is stopped.
- Erase points are throttled by `eraser.size / 5` world units.
- `eraseAt(..., 'stroke')` splits only intersecting stroke segments and keeps
  unrelated objects; `'object'` mode is preserved from earlier builds.

## Tests

- `tests/drawingController.test.ts`: double-click arms eraser exactly once;
  mouse-posture and tracking loss suspend it.
- `tests/whiteboard61.test.ts`: an erase at one point splits only the hit
  stroke, leaves a distant stroke untouched, and `undo()` restores both.

## Remaining issues

- Real tip accuracy during erasing is unverified without a webcam.
- The precise stroke-segment split depends on the existing store implementation
  and was tested with deterministic points only.
