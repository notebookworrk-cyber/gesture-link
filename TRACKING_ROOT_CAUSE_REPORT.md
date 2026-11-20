# TRACKING_ROOT_CAUSE_REPORT.md — GestureLink 6.1, Phase 0

Status: **IMPLEMENTED** (audit complete). No webcam claim is made here.

Branch: `feat/6.1`, cut from `feat/6.0` at `8e48dde`.

## Reproduction evidence

The task statement says videos were provided. A bounded search of the workspace
(`D:\gesture link`) and the usual capture folders
(`C:\Users\hp\Videos`, `Desktop`, `Downloads`, and the approved temp folder)
found **no GestureLink demonstration recording**. The only video files present
are unrelated screen captures (`Horizon`, `DEAD SIGNAL`, etc.) from before this
session. They were not used as evidence.

A real webcam was therefore not available for reproduction. The baseline below
comes from source inspection and the automated gates only.

## Baseline

- `npm run verify`: typecheck clean, lint clean, **356 tests in 41 files**,
  production build successful.
- `npm run dev -- --host 127.0.0.1 --port 5174`: server started and returned
  HTTP 200. No browser automation or physical camera is available in this
  environment, so no visual or timing observation was possible.
- Package/engine version at baseline: 6.0.0.

## Architecture as found

1. `VisionEngine.processFrame` draws every video frame into a 160 px-wide,
   CPU-backed canvas, runs `findCandidates`, then `PenTracker.update` with a
   grip derived from the newest hand landmarks. It publishes `frame.pen`.
2. `findCandidates` (`src/pen/detect.ts`) builds an HSV hue-window mask from the
   stored profile, labels connected components, fits an oriented bar from
   second moments and scores colour + shape + size.
3. `PenTracker` (`src/pen/tracker.ts`) gates candidates by distance from the
   hand grip, picks the end farthest from the grip as the writing tip, applies a
   One Euro filter and exposes `phase`, `confidence`, `tip`, `canDraw`.
4. `CanvasStage` (`src/pages/Whiteboard/CanvasStage.tsx:856-1067`) owns all
   interaction decisions in one frame effect: it runs `ClickSequencer`, toggles
   local `penIntentRef`, maps the pen tip to stage pixels, and calls
   `beginDrawAt` / `continueDrawAt` / `eraseAt`.
5. The older gesture path (`CanvasStage.tsx:728-854`) independently calls
   `beginDrawAt(..., 'gesture')` on pinch and `eraseAt` on fist.
6. `thumbToScreen`, `interactiveAt` and `activateElement`
   (`src/interaction/handMouse.ts`) route thumb/index/middle actions to DOM
   controls; `data-hand-hover` styles the target.

## Root-cause candidates, ranked by evidence in the code

### RC1 — Drawing authorization is not central, and click gating is inverted (highest)

`CanvasStage` decides whether ink is allowed from three local refs
(`penIntentRef`, `penModeRef`, `penActiveRef`). There is no single predicate
requiring explicit intent + valid tracking + valid mapping + confidence + no
loss + no UI conflict.

`ClickSequencer` is stepped only when `hand && !penTracked`, where
`penTracked = pen.tip && pen.canDraw && pen.phase === 'tracking'`
(`CanvasStage.tsx:929,944`). While the user is holding the pen but the tracker
is still in `searching`, `reacquiring` or `low-confidence`, `penTracked` is
false. A flexed index finger therefore produces a left click, and
`applyPenClick` toggles `penIntentRef` to `draw`. As soon as tracking reaches a
stable lock, `CanvasStage.tsx:1046-1052` begins a stroke automatically. This is
a direct mechanism for **unwanted strokes** and for strokes that do not match
the user's intent.

There is also no guard preventing a click from being routed to the canvas when
the thumb pointer happens to be over the canvas while the pen is being held.

### RC2 — A second, unguarded stroke source still exists

The gesture effect calls `beginDrawAt(world, 'gesture', false)` whenever
`intent.pinching` is true and a draw tool is selected
(`CanvasStage.tsx:830-841`). It never consults the pen authorization state.
Fist erasing calls `state.eraseAt` directly (`CanvasStage.tsx:793-802`). These
paths can mutate the page even when the pen interaction says drawing is off.

### RC3 — Tip identity can flip; no tip-status vocabulary exists

`PenTracker.resolveTip` chooses the barrel end farthest from the grip, or falls
back to `ends[1]` until a previous tip exists (`tracker.ts:181-193`). The grip
may be up to 700 ms old and its radius is inflated with age
(`VisionEngine.ts:961-976`), so a rotated pen or stale hand can select the
opposite endpoint. `PenReading.estimated` only means "bar touches frame edge";
there is no `TIP_DETECTED / ESTIMATED / UNCERTAIN / LOST` status, no raw tip,
and no calibrated writing-end choice. A low-confidence estimate is consumed as
a normal tip.

### RC4 — Runtime detection is still colour-led; background rejection is weak

Calibration subtracts background and pen histograms once, but the saved profile
stores only the resulting hue window, saturation floor and geometry
(`profile.ts:179-220`). At runtime `buildColorMask` uses only that hue window
(`color.ts:50-96`). A blue mousepad that matches the window and forms an
elongated component can pass `findCandidates`. `PenTracker.pick` only subtracts
0.2 when no grip exists and the pen was not recently tracked
(`tracker.ts:160-163`); with a typical candidate score near 0.8 it still passes
the 0.52 threshold.

### RC5 — No velocity-aware temporal association or outlier rejection

Association uses a fixed centroid jump of 0.45 normalised units
(`tracker.ts:165-169`). A fast pen movement can exceed this; the score penalty
is only 0.25, so a high-colour-score candidate still wins. There is no
orientation continuity, no velocity prediction, and no rejection of an unrelated
blue object that appears near the last position.

### RC6 — Camera-to-canvas mapping is an uncalibrated direct scale

`CanvasStage.tsx:987-990` maps `tip.x` with `(mirror ? 1 - x : x) * stage.width`
and `tip.y * stage.height`. It ignores camera aspect ratio, preview
letterboxing (`object-fit: contain` in `cameraPreview.module.css:124-134`),
device pixel ratio and any five-point calibration. A correct camera coordinate
can therefore land at the wrong place on the canvas. Direction consistency
depends on the single `mirror` boolean.

### RC7 — Mouse posture does not suspend canvas ink

`sequencer.armed` only controls the visibility of the thumb pointer
(`CanvasStage.tsx:961-970`). It is not consulted when ink is appended
(`CanvasStage.tsx:1046-1052`). If the drawing intent is active and the user
enters mouse posture, the pen can keep drawing while UI clicks are being
routed. Leaving mouse posture also leaves the old intent intact.

## What is not yet established

- Real pen hue/shape under the user's lighting (no webcam).
- Whether the demo videos show a mirrored cursor, a lag, an end-swap or a false
  blue object; no recordings were accessible.
- Actual fps, cursor latency, reacquisition time and tip error. No numbers are
  claimed.

## Phase 0 conclusion

The highest-priority defect is architectural: the canvas has no single drawing
authorization gate, and camera-driven clicks can toggle that gate while the pen
is held but not yet fully tracked. Phase 1 will introduce a central typed
`DrawingController` and route every stroke source through it. No detection or
UI work will be done before the idle invariant is proven by automated tests.

## Phase log

| Phase | Status | Changes | Tests | Result | Remaining |
| --- | --- | --- | --- | --- | --- |
| 0 — Reproduction and audit | IMPLEMENTED | This report; branch `feat/6.1` | `npm run verify` (356 tests), dev server HTTP 200 | Baseline green; no video evidence available | Webcam reproduction with the physical pen |
| 1 — Zero unintended drawing | IMPLEMENTED — AUTOMATED TESTS PASSED | `src/interaction/drawingController.ts`; all stroke sources in `CanvasStage.tsx` routed through it; `ClickSequencer` no longer emits a duplicate late single; pen-grip posture suppresses hand clicks | 17 controller tests (`tests/drawingController.test.ts`), existing 15 interaction tests, typecheck, lint | Idle path with valid pen frames creates zero strokes; loss ends strokes; UI/mouse clicks cannot arm ink; 5-minute simulated run passes | No webcam idle run yet; Phase 2 must now repair detection before drawing is trusted |
| 2 — Detection and tip | IMPLEMENTED — AUTOMATED TESTS PASSED | `src/pen/{color,detect,tracker,profile,mapping}.ts`, `PenCalibrationDialog`, `PenDebugPage` | 30 pen tests, i18n parity, typecheck, lint | Tip status, calibrated writing end, background rejection, velocity outlier gate and real-data debugger all in place | Webcam proof and labelled tip-error measurement |
| 3 — Mapping and tracking | IMPLEMENTED — AUTOMATED TESTS PASSED | `src/pen/mapping.ts`, `mappingStore.ts`, mapping applied in `CanvasStage` | 6 mapping + 22 tracking tests | Affine five-point fit, mirror-aware direct mode, persisted mapping | Physical five-point capture on target camera |
| 4 — Drawing and eraser | IMPLEMENTED — AUTOMATED TESTS PASSED | `DrawingController`, eraser preview, store tests | 17 controller + 3 whiteboard tests | Ink only after explicit activation; eraser split and undo verified | Real pen drawing accuracy |
| 5 — Two-pointer integration | IMPLEMENTED — AUTOMATED TESTS PASSED | Pen-grip click suppression, mouse-posture suspension, DOM activation | Controller tests + existing interaction tests | UI clicks cannot arm ink; mouse posture clears intent | Webcam click comfort and toolbar targeting |
| 6 — Performance and verification | IN PROGRESS | Debugger instruments fps, inference rate, pen-pass ms and dropped frames | Full suite: 389 tests in 44 files; typecheck/lint clean | No invented numbers; instrumentation ready | Webcam timing, CPU/memory, five-minute soak, acceptance gate |
