# Implementation progress — GestureLink 5.0

Status key:

- **Done (unit)** — implemented and verified by deterministic tests.
- **Done (build)** — typecheck, lint, tests and production build pass; no
  browser interaction was required.
- **Hardware pending** — implemented, but needs a real hand, face or voice in
  front of a webcam. Not claimed as passed.
- **Pre-existing** — inherited from 4.0 and out of scope for this upgrade.

## Requirements

| Requirement | Status | Evidence / note |
| --- | --- | --- |
| Inspect before editing; keep whiteboard, camera, gallery, training, dictionary and calibration working | Done (build) | No logic in those workspaces changed; only navigation, home module list, settings/about version and shared types were touched. Full suite and build pass. |
| Fix duplicate words/speech at the architecture level, not by raising thresholds | Done (unit) | `DuplicateSuppressor` stays disarmed until a neutral release or verified transition; `SignEventManager` is the sole event constructor; speech dedupes on event id. `tests/recognitionEvents.test.ts`, `tests/eventBus.test.ts`. |
| Digits append into one number | Done (unit) | `NumberSequenceComposer.push` appends; `tests/numberSequence.test.ts`. |
| Held digit commits once; release required to repeat | Done (unit) | `DigitEventTracker` latch + release; 14 sequence tests. |
| Timeout, backspace, reset and confirm | Done (unit) | Composer `tick`, `backspace`, `reset`, `confirm`; panel buttons wired in `SignReaderPage`. |
| Unknown hand is never zero | Done (unit) | Unknown readings are filtered before digit commit; `tests/twoHandRecognition.test.ts` and sequence tests. |
| Two-hand independent / concatenation / addition / subtraction | Done (unit) | `NumberComposer` with explicit operation; no default addition. |
| Missing hand produces no fabricated result | Done (unit) | Loss tolerance and combined-result refusal in `tests/twoHandRecognition.test.ts`. |
| Engine enables two hands when a mode needs them | Done (build) | Reader effect sets `maxHands: 2` for number, two-hand and enabled two-hand gestures. |
| HELLO is a wave only; a still open palm never fires | Done (unit) | Geometric `WaveDetector` requires two direction changes over a real span; bound HELLO label ignored. `tests/handGestures.test.ts`. |
| HELP is a trainable steady pose | Done (unit) | Label-bound gesture with threshold and cooldown; `tests/handGestures.test.ts`. |
| Gesture library: enable/disable, output text, speech, threshold, cooldown | Done (build) | Persisted store + `GestureLibraryPage`; each visible control updates the definition. HELLO hides the threshold it does not use. |
| Two-hand gesture requires two visible hands | Done (unit) | `handsVisible >= definition.hands` in `HandGestureRecognizer`; test in `tests/handGestures.test.ts`. |
| YES nod, NO shake | Done (unit) | Roll-compensated geometric oscillator; `tests/faceGestures.test.ts`. |
| SMILE, EYES CLOSED, EYES OPEN | Done (unit) | Blendshape state machines with hold/release; `tests/faceGestures.test.ts`. |
| Deliberate closure is not a blink | Done (unit) | Closure must last the configured duration and reopen stably; blink test. |
| Face calibration | Done (unit) | `FaceCalibrator` medians, neutral capture UI, persisted baselines; tests. |
| Missing blendshapes are never zero | Done (unit) | `faceMetrics` returns `null`; detector emits nothing and the panel reports unavailability. |
| Speech only from committed events | Done (unit) | Only `SignEventManager` emits; explicit "speak" buttons use `SpeechEventManager.manual` with a unique id. |
| Dedupe speech by event id | Done (unit) | `SpeechDeduplicator` + `SpeechQueue`; `tests/eventBus.test.ts`. |
| Whole-number vs digit-by-digit speech | Done (unit) | `speechText` on the finalised event; `tests/eventBus.test.ts`, `tests/numberSequence.test.ts`. |
| All visible strings in six locales | Done (build) | 19 + 48 + 32 + 3 locale keys added per locale; `tests/i18n.test.ts` checks key sets and placeholders. |
| Every new interactive control does real work | Done (build) | Reviewed in reader panels and gesture library; no placeholder recognition or fake confidence. |
| typecheck, tests, lint, build | Done (build) | 37 files / 313 tests, clean typecheck and lint, successful build. |
| Frame-loop latency pass | Done (build + unit) | Pose pass deferred after hand delivery, adaptive width, dynamic frame pacing with 12 ms UI headroom, fewer per-frame allocations, signature-gated React state, cached overlay bounds, video-paced studio redraw, no video-overlay blur. No measured speed claim until a real webcam session. |
| Honest docs, no untested accuracy claims | Done (build) | Seven reports; all real-camera items explicitly marked hardware pending. |

## GestureLink 6.0 requirements

| Requirement | Status | Evidence |
| --- | --- | --- |
| Whiteboard is the root route; Home under Other features | Done (unit) | `src/app/navigation.ts`, `src/app/App.tsx`, `tests/product6.test.ts`. |
| Earlier features preserved | Done (unit) | All previous routes remain in the nav and Settings → Other features; `tests/product6.test.ts`. |
| Worker inference, no main-thread model pass | Done (build) | `handWorker.ts`, `workerHandTracker.ts`, emitted worker bundle; main-thread fallback retained. |
| Every video frame published | Done (build) | `VisionEngine.emitFrame` called from `processFrame` and on worker results. |
| Physical blue pen as primary cursor | Done (unit) | `src/pen/*`; synthetic-frame tests in `tests/penTracking.test.ts`. |
| No blue background mistaken for the pen | Done (unit) | Colour + aspect/area gates in `findCandidates`; grip gate in `PenTracker`; calibration histogram subtraction. |
| No faked detection, no joined strokes after loss | Done (unit) | `tip: null` on loss, filter reset, reacquire requires 3 frames; tests cover both. |
| Thumb pointer, index left, middle right | Done (unit) | `handMouse.ts`, `ClickSequencer`, `tests/interaction.test.ts`. |
| Single click toggles ink, double click eraser | Done (unit) | `reduceInteraction` + CanvasStage intent; `tests/interaction.test.ts`. |
| No repeated clicks while held; toolbars never start strokes | Done (unit) | Finger-release latch and cooldown; DOM activation is separate from canvas intent. |
| Blue default ink | Done (unit) | `defaultBrush.color = '#3f6df0'`; `tests/product6.test.ts`. |
| Typed interaction state machine | Done (unit) | `src/interaction/stateMachine.ts` with IDLE, PEN_READY, DRAWING, ERASING, SELECTING, SHAPE and TRACKING_LOST. |
| Calibration UI | Done (build) | `PenCalibrationDialog` with 6+6 samples, result summary and retry. |
| Settings sections and six locales | Done (build + i18n tests) | Pen, Hand mouse, Whiteboard, Privacy, Other features; `tests/i18n.test.ts`. |
| Pen state/confidence in the whiteboard | Done (build) | Status bar chip and settings readout from `visionStatus`. |
| Real pen accuracy and measured performance | Hardware pending | Needs the user's webcam, pen and lighting; no numbers claimed. |

## GestureLink 6.1 overhaul

| Requirement | Status | Evidence |
| --- | --- | --- |
| Root-cause report from inspection | IMPLEMENTED | `TRACKING_ROOT_CAUSE_REPORT.md`; seven ranked causes with code references. |
| Zero unintended drawing | AUTOMATED TESTS PASSED | `DrawingController`, 17 controller tests, 5-minute simulated idle test. |
| All stroke sources through one gate | IMPLEMENTED | Pen, legacy gesture and real pointer all call `controller.sample()`. |
| Multi-stage pen detection | IMPLEMENTED | Colour mask, components, bar fit, grip gate, velocity outlier gate. |
| Guided multi-orientation calibration + quality | IMPLEMENTED | 10 pen samples, background histogram, quality report, writing-end choice. |
| Writing-tip estimator with four statuses | IMPLEMENTED | `PenReading.tipStatus`, raw tip, calibrated far/near end. |
| Five-point camera-to-canvas mapping | IMPLEMENTED | `fitAffine`, persisted mapping, debugger capture UI. |
| Real-data tracking debugger | IMPLEMENTED | `/tracking-debug` with A–P overlays and live statistics. |
| Drawing and eraser safety | AUTOMATED TESTS PASSED | `whiteboard61.test.ts`, controller tests. |
| Two-pointer separation | AUTOMATED TESTS PASSED | Pen-grip click suppression, mouse-posture suspension. |
| Real pen accuracy and performance | NOT STARTED | No webcam/video available; no numbers claimed. |

## GestureLink 6.1.1 recovery

Status key: **IMPLEMENTED**, **AUTOMATED TESTS PASSED**, **SYNTHETIC TEST PASSED**,
**CAMERA TEST PASSED**, **PEN TEST PASSED**, **HARDWARE VERIFIED** are kept
strictly separate. Only the first three are true below.

| Requirement | Status | Evidence |
| --- | --- | --- |
| Canvas works without a camera | AUTOMATED TESTS PASSED + SYNTHETIC TEST PASSED | `tests/syntheticDrawing.test.ts` (5 tests) and browser `?selftest=1` (`strokes 2, points 106`, screenshot confirmed) |
| Rejection reason recorded and displayed | IMPLEMENTED + AUTOMATED TESTS PASSED | `DrawingController.lastReasons` → `useInteractionStatus` → `/tracking-debug`; 6 new keys in all six locales |
| Single click never delayed; double click not two toggles | AUTOMATED TESTS PASSED | `ClickSequencer` emits on confirmation; double is one `count: 2` upgrade; `tests/interaction.test.ts` |
| Held finger does not repeat | AUTOMATED TESTS PASSED | Finger release latch and cooldown; controller tests |
| Thumb pointer / index left / middle right | IMPLEMENTED | Two-pointer separation: pen-grip flexes cannot arm clicks |
| Mouse posture suspends ink | AUTOMATED TESTS PASSED | Posture no longer rejects the arming click; sampling still suspended |
| Intent survives tracking loss; new stroke after reacquisition | AUTOMATED TESTS PASSED | `tests/drawingController.test.ts` |
| No per-frame React state or duplicate inference | IMPLEMENTED | Cached stage rect, throttled status, legacy ink early-return; pen-pass throttle reverted because it starved calibration |
| Real pipeline profiled with actual numbers | IMPLEMENTED | `tests/penPerformance.test.ts` (`PERF=1`), `PERFORMANCE_BASELINE.md` |
| Camera works without drawing | NOT VERIFIED | No webcam available |
| Full physical interaction without lag | NOT CLAIMED | Conditions 1 and 2 are not both proven; no hardware measurement |
| Existing features preserved | AUTOMATED TESTS PASSED | Full suite 396 passed / 2 skipped in 46 files; build clean |

## Still open

| Item | Status |
| --- | --- |
| Real-hand accuracy, wave timing, nod/shake amplitude, blink vs deliberate closure, real voice playback | Hardware pending — user webcam/browser session required. |
| Route-level code splitting for the ~1.30 MB main chunk | Pre-existing, not fixed in 5.0. |
| Caption size/font/colour controls in Settings, keyboard shortcut overlay, recorded-landmark replay | Pre-existing gaps listed in `FEATURE_STATUS.md`. |
| JSON landmark replay harness for reproducible hardware regressions | Not built. |

## Suggested user verification order

1. Start the camera in Sign Reader; confirm the preview reports a live stream and the delegate that ran.
2. Count and shape modes: move a hand in and out of frame, confirm one word per released sign.
3. Two-hand number: show 5 and 2, switch operations, remove one hand, confirm no result is fabricated.
4. Sequence: sign 1 → 2 → 3, confirm `123`, hear whole or digit speech according to the setting, test backspace, clear, timeout and confirm.
5. Gesture library: train a label, bind HELP, enable/disable it, change text, threshold, cooldown and speech, then wave for HELLO.
6. Face: calibrate a neutral face, nod, shake, smile, blink briefly, then close the eyes deliberately.
7. Record observed fps, inference time, delegate and any timing that needed tuning.

Only after this session should any accuracy or timing claim be added to the docs.
