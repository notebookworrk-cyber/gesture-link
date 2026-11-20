# DEVELOPMENT_AUDIT.md — GestureLink 6.0

Baseline: `feat/6.0`, branched from `feat/5.0` at `63921e6`. All observations
below come from reading the repository and running its gates, not from
assumption.

## What already works

The whiteboard is not a prototype. It already has:

- 22 tools (`src/whiteboard/defaults.ts`): select, pan, lasso, pen, pencil,
  marker, highlighter, laser, eraser, nine shapes, text, note, image, ruler.
- Stroke rendering with quadratic midpoint smoothing (`src/whiteboard/render.ts`).
- Undo/redo with coalesced history IDs, selection, grouping, nudging,
  duplication, and keyboard shortcuts.
- IndexedDB persistence of boards with pages, autosave and a `pagehide` flush
  (`src/whiteboard/db.ts`, `src/whiteboard/store.ts`).
- Export to PNG, JPEG, SVG and PDF (`src/whiteboard/export.ts`,
  `src/pages/Whiteboard/ExportDialog.tsx`).
- A document dialog with new/rename/duplicate/delete for boards and pages.
- An inspector for tool properties and a status bar with zoom and page
  navigation.
- A shared camera and one vision session for every workspace
  (`src/vision/VisionEngine.ts`).
- 313 tests across 37 files, plus typecheck, lint and a production build in
  `npm run verify`.

## What is missing for the 6.0 product

1. **No pen subsystem at all.** There is no colour segmentation, no contour or
   principal-axis geometry, no pen tip estimator, no pen profile, no pen
   tracking state machine. `src/vision/calibration.ts` records hand reach bounds
   only; it is not pen calibration.
2. **No click sequencing.** The whiteboard's gesture path is index-fingertip
   cursor plus pinch-to-draw, fist-erase and peace-page-turn
   (`CanvasStage.tsx:706-819`). There is no single-click toggle, no double-click
   eraser, no thumb mouse, no right click, no interaction state machine.
3. **Default ink is not blue.** `defaultBrush.color` is `#1b2124`
   (`src/whiteboard/defaults.ts:44`).
4. **The whiteboard is not the primary destination.** `/` renders the Home
   module grid; the whiteboard is one of nine sidebar entries
   (`src/app/navigation.ts`).
5. **Settings has no pen, hand-mouse, whiteboard or privacy section.** It has
   appearance, camera, tracking, recognition, performance, language,
   accessibility, data and about (`SettingsPage.tsx:80-89`).

## Latency findings

Measured by the user on an i7-6500U: **12 fps, about 80 ms per frame**.

Root causes found in the loop:

1. `updateFramePacing()` applies a single minimum interval to the whole loop
   (`VisionEngine.ts:887-905`), `inference + 12 ms`, capped at 83 ms. On a slow
   machine that throttles every pass, not just inference.
2. MediaPipe runs synchronously on the main thread inside the same callback
   (`VisionEngine.ts:650`). At 80 ms per call the UI thread is blocked for 80 of
   every 83 ms, so pointer input, canvas painting and the overlay all stall.
3. No `FrameReading` is emitted when `detect()` returns null
   (`VisionEngine.ts:670-716`), so the cursor freezes instead of coasting.
4. No background execution path exists: no worker, no `OffscreenCanvas`.

## Consequences for the 6.0 plan

- Adding pen detection to the current loop would make it run at 12 Hz too.
  Performance work is therefore a prerequisite, not a later phase.
- The only way to get a camera-rate cursor on this hardware is to move model
  inference off the main thread and give the pen pass its own cheap path.
- Pen tracking must be calibrated against the real pen and lighting. Detection
  maths can be tested with synthetic frames; accuracy cannot be claimed until
  the user runs it on their camera.

## Gate status at audit time

`npm run verify` passes on `feat/5.0` (typecheck, lint, 313 tests, build).
Working tree clean. No uncommitted user work was found before branching.
