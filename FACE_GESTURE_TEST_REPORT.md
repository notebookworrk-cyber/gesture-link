# Face gesture test report — GestureLink 5.0

**Legend:** *Unit passed* = deterministic synthetic `FaceReading` values in
Vitest. *Hardware pending* = needs a real face in front of a webcam. No
real-face performance is claimed from a unit test.

## Implemented signals

| Gesture | Signal | How it fires |
| --- | --- | --- |
| YES | geometric nod | Nose offset from the eye line (eye-distance units, roll-compensated) oscillates with two direction changes and a real vertical span. |
| NO | geometric shake | Same oscillator on the horizontal axis. |
| SMILE | `mouthSmileLeft/Right` blendshapes | Score above the calibrated threshold held for 500 ms, then released before it can fire again. |
| EYES CLOSED | `eyeBlinkLeft/Right` blendshapes | Score above the calibrated threshold held for the user-selected duration (default 700 ms). |
| EYES OPEN | same blendshapes | Only after a deliberate closure, and only when the eyes have been stably open for 150 ms. |

A short blink never emits EYES CLOSED: closure time is measured, and
reopening within the noise window is treated as a blink. Blendshape values are
`null` when the landmarker does not return them. The panel reports
"unavailable" and the gestures stay silent; it never converts a missing score
to zero or to "not smiling". The face landmarker is only requested in `face`
mode and is released when the mode or page ends.

## Measures, not guesses

- `faceMetrics` divides the nose offset by the inter-eye distance, so moving
  closer to the camera does not change the signal. It first rotates by the
  measured face roll, so a tilted head is not read as a turn.
- `Oscillator` requires `minReversals` (2) **and** a minimum span inside a
  1600 ms window; it clears after firing. A held pose or a one-way movement
  cannot complete a gesture.
- `FaceCalibrator` takes the **median** of 24 neutral-face samples so one
  blink or expression during calibration cannot shift every later threshold.
  Baselines are stored in `recognition.faceCalibration`, which is part of the
  existing persisted settings block.
- Each gesture has its own cooldown (default 1200 ms) on top of the event
  manager's release rule.

## Tests

`npx vitest run tests/faceGestures.test.ts` — **18 tests, all passing**.

| # | Check | Result |
| --- | --- | --- |
| 1 | Yaw/pitch measured in eye-distance units | Unit passed |
| 2 | Missing blendshapes reported as `null`, not 0 | Unit passed |
| 3 | Still face produces no event | Unit passed |
| 4 | One full nod produces exactly one YES | Unit passed |
| 5 | A single dip produces no YES | Unit passed |
| 6 | Left–right–left shake produces NO, not YES | Unit passed |
| 7 | One-way sideways movement produces nothing | Unit passed |
| 8 | Gesture switches and master switch gate events | Unit passed |
| 9 | Smile fires only after the hold time | Unit passed |
| 10 | No SMILE without blendshapes | Unit passed |
| 11 | A blink is never a deliberate closure | Unit passed |
| 12 | Deliberate closure emits EYES CLOSED then EYES OPEN | Unit passed |
| 13 | Closure time is published only while eyes are shut | Unit passed |
| 14 | Calibration moves the smile threshold | Unit passed |
| 15 | Face loss clears hold state | Unit passed |
| 16 | Reset clears state and cooldown | Unit passed |
| 17 | Calibration stores medians | Unit passed |
| 18 | Invalid faces and empty calibration are rejected | Unit passed |

Full suite at this build: **305 tests in 36 files**, plus typecheck, lint and
production build.

## Hardware pending

The synthetic test face has exact landmark geometry and ideal blendshape
scores. The following need a real webcam and are **not** passed:

1. Whether the default nod/shake amplitudes (0.055 / 0.075 eye-distance
   units) match a person's natural movement at a normal camera distance.
2. Whether `mouthSmileLeft/Right` and `eyeBlinkLeft/Right` scores are returned
   by the installed MediaPipe build on the target browser, and whether the
   calibrated thresholds separate a real smile from a relaxed face.
3. Whether 700 ms is a good boundary between a blink and a deliberate
   closure for the user.
4. Whether the 24-sample neutral calibration can be held still enough, and
   whether face tracking at 30 Hz (every second frame) feels responsive.
5. Speech playback and caption timing on the target machine.

If real use shows different values, tune the constants in
`src/face/FaceGestureDetector.ts` and the settings defaults in
`src/settings/settingsStore.ts`; do not lower thresholds until a real signal
has been observed.
