# WRITING_ENGINE_REPORT.md — GestureLink 6.1.1

Status: **IMPLEMENTED — AUTOMATED TESTS PASSED — SYNTHETIC COORDINATE TEST PASSED**.
Real pen test: **NOT DONE** (no pen/webcam in this environment).

## The single authorization gate

`src/interaction/drawingController.ts` is the only component allowed to decide
whether a coordinate may create ink. Every source — physical pen, legacy gesture
pointer and real mouse/pointer — calls `controller.sample(validity, point, at)`.
The controller returns exactly one of `none | begin | continue | end`; the canvas
never writes a stroke from a raw camera coordinate.

`canCreateStroke()` checks, in order: explicit intent, presentation mode, mouse
posture, UI conflict, canvas bounds, canvas mapping, pointer source, tracking
loss, tracking validity, tip certainty, confidence and mode consistency. The
exact reason list is stored in `lastReasons` and shown in `/tracking-debug`.

## Click semantics (the reason writing could not be switched on in 6.1)

- The click that arms/disarms ink used to be rejected while mouse posture was
  active — but mouse posture is the posture that produces the click. Fixed:
  canvas clicks are accepted in posture; posture only suspends sampling.
- A single click is emitted as soon as the press is confirmed, so the cursor and
  UI never wait for the double-click window. A second press inside the window
  yields one `count: 2` event; the controller **replaces** the intent with
  `erase` instead of applying two toggles. A held finger produces one event and
  a fist produces none.
- Right click returns to pen mode and never creates a stroke.

## Stroke lifetime

- `begin` creates one stroke via `addStroke`; `continue` appends points with the
  existing 0.7 px zoom-aware distance throttle and 6000-point cap.
- Tracking loss ends the active stroke but **keeps the explicit intent**. One
  dropped camera frame therefore cannot switch writing off permanently.
- After reacquisition the mode is restored from the retained intent and the next
  authorized point starts a **new** stroke; a gap is never joined.
- Disarming with a click, changing tool, or a right click ends any active stroke.

## Synthetic proof — canvas without a camera (pass condition 1)

`tests/syntheticDrawing.test.ts` drives the real controller and store with
generated coordinates. Five tests cover: idle creates nothing even after 500
samples; a blue square and circle are drawn; no points are added after stop;
erase removes both shapes and undo/redo restores/removes them; a double click
arms the eraser exactly once.

A dev-only browser self-test (`?selftest=1`) drives the same controller and
`applyCameraCommand` used by the camera path. Measured in Chromium:

```
window.__gestureLinkSelfTest = {
  done: true, begins: 2, continues: 104, strokes: 2, points: 106
}
```

A screenshot confirmed a clean blue square and circle on a previously cleared
page, with the camera off and no pen profile loaded.

## Rejection visibility

Every blocked request reports its exact internal code plus a translated
explanation in `/tracking-debug` (six locales). No threshold is silently
lowered to make a request pass.

## Verification

- `npx vitest run tests/syntheticDrawing.test.ts tests/drawingController.test.ts
  tests/interaction.test.ts tests/product6.test.ts` — all passed.
- Full `npm run verify` on 6.1.1 — 396 passed / 2 skipped in 46 files,
  typecheck, lint and production build clean.
- Real pen writing: **NOT VERIFIED**. Pass condition 3 is not claimed.
