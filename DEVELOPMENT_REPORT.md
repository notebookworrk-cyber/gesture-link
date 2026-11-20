# Development report — GestureLink 5.0

## Scope

Upgrade the 4.0 reader to reliable number sequences, two-hand modes, hand and
face gestures, and one honest event output path, without breaking the
whiteboard, camera, gallery, training, dictionary or calibration workspaces.
The branch `feat/5.0` starts at the 4.0 two-hand fix `3b484a3`; `feat/4.0` is
left intact. Nothing is pushed to the remote.

## Phases and commits

| Phase | Commit | Result |
| --- | --- | --- |
| 0 — two-hand fix | `3b484a3` (on `feat/4.0`) | Both hands read in every mode; engine sets `maxHands: 2` when needed. 250 tests / 32 files. |
| 1 — number sequences | `c5540b5` | `DigitEventTracker`, `NumberSequenceComposer`, sequence reader mode, settings, 14 tests and 19 locale keys × 6. 264 tests / 33 files. |
| 2 — hand gestures | `b342b5e` | Gesture definitions + persisted store, geometric wave detector, label-bound gestures with threshold/cooldown/hand count, gesture library page and reader mode, 13 tests, 48 locale keys × 6. 277 tests / 34 files. |
| 3 — face gestures | `0be5c57` | Face metrics with roll compensation, shared oscillator, blendshape reads, calibrator, face reader mode and calibration flow, 18 tests, 32 locale keys × 6. 295 tests / 35 files. |
| 4 — unified events | `700d509` | Stable gesture event key and 10 tests proving one event path, release gating and id-based speech dedupe. 305 tests / 36 files. |
| 5 — UI polish | `4b5d5cb` | Gesture library added to the home module list; real HELLO output/cooldown/speech controls; unique accessible names; timed delete confirmation; face cooldown setting; clearer state labels. |
| 6 — release | this change | Seven reports, 5.0.0 version in `package.json`, the lockfile, the build manifest and all About/version displays. |

Each phase was gated before the next one started: typecheck, lint, the full
test suite and a production build. No phase moved a test threshold to hide a
failure; duplicate prevention was fixed in the segmenter and suppressor.

## Architecture decisions

- **Sequence mode is additive.** It is a new reader mode beside the two-hand
  arithmetic modes, not a replacement.
- **Digits 6–9 require a trained label.** Geometric number recognition stays
  0–5. An unknown hand is never zero.
- **HELLO is wave-only.** Its bound label is ignored by label matching so a
  wave cannot double-fire; the library still exposes its output, cooldown and
  speech switch, but no fake confidence control.
- **Face signals stay separate.** Head motion is geometric; smile and eye
  closure come from blendshapes. Missing blendshapes are `null`, never 0, and
  the UI says the gestures are unavailable.
- **Settings are persisted in place.** Face settings live inside
  `recognition`, so the existing shallow persist merge picks them up without a
  storage version bump. Gesture definitions have their own versioned store.
- **One event constructor.** `SignEventManager` is the only place a
  `RecognitionEvent` is created; speech deduplicates on its id.

## Files touched in 5.0

- `src/recognition/`: `DigitEventTracker.ts`, `NumberSequenceComposer.ts`,
  `conf.ts`, `SignEventManager.ts`, `types.ts`.
- `src/gestures/`: `definitions.ts`, `store.ts`, `WaveDetector.ts`,
  `HandGestureRecognizer.ts`; page `src/pages/Gestures/`.
- `src/face/`: `faceMetrics.ts`, `oscillator.ts`, `calibration.ts`,
  `FaceGestureDetector.ts`, `config.ts`, `types.ts`.
- `src/vision/faceTracker.ts`: blendshape output and name→score mapping.
- `src/pages/SignReader/SignReaderPage.tsx` and `ReaderInspector.tsx`: new
  modes, panels and controls.
- `src/settings/settingsStore.ts`: sequence and face settings.
- `src/localization/locales/{en,hi,ja,es,fr,de}.ts`: all new strings in all
  six locales; `tests/i18n.test.ts` enforces identical key sets and
  placeholders.
- `src/app/{moduleStatus.ts,navigation.ts,App.tsx}`, `HomePage.tsx`,
  `SettingsPage.tsx`, `ModulePlaceholder.tsx`: navigation, module list and a
  single version constant.
- `tests/`: `numberSequence.test.ts`, `handGestures.test.ts`,
  `faceGestures.test.ts`, `eventBus.test.ts`; plus the existing suites.

## Gates actually run

```bash
npm run typecheck        # tsc -b --pretty false — clean
npm run lint             # eslint src tests scripts — clean
npx vitest run           # 37 files, 313 tests — all passing
npm run build            # tsc -b && vite build — success
```

The production main chunk is about **1,301 kB (gzip ~395 kB)**. Vite's
"chunks larger than 900 kB" warning is pre-existing and is not a failure;
route-level code splitting is still pending. No test was reported as passing
without being run.

## Latency pass (after the 5.0 release commit)

A follow-up pass targeted frame responsiveness without changing recognition
thresholds:

- `VisionEngine` now runs the optional 8 Hz pose pass after hand frames have
  been delivered. The shoulder frame is one frame old for normalisation, which
  is fine because it changes slowly; hand landmarks are no longer held up by a
  second model.
- `src/vision/adaptiveQuality.ts` makes downscaling responsive: 12-frame
  warm-up, 3 s cooldown, and an urgent step-down after three consecutive
  inference reports over 70 ms. The pure decision function has 7 unit tests.
- The per-frame `worldLandmarks` copy was removed, and landmark history is
  recorded only once `historyFor()` is called by a consumer.
- `CameraPreview` reuses its slot map, publishes indicator state only when a
  value changes, reads canvas bounds from a `ResizeObserver`, and skips overlay
  drawing while landmarks are hidden.
- `SignReaderPage` publishes numbers, composition, reading and debug state
  through signature-gated helpers instead of on every frame.
- Frame pacing now adapts to the measured inference time: when it exceeds
  ~22 ms, `FrameScheduler.setMinInterval` leaves 12 ms of headroom for the UI.
  The Gesture Camera redraws only when the video advances, and decorative
  blur over moving video was removed from captions and the whiteboard HUD.
- A `setFastMode` store action applies the low-cost combination to persisted
  settings: 320 px, one hand, pose off, landmarks hidden, 480p/24 fps. It is
  offered in Performance settings and as a button in a slow preview; another
  preview button toggles GPU/CPU delegate so the user can compare them.

Gates after this pass: typecheck clean, lint clean, **313 tests in 37 files**,
production build successful. No fps or latency number is claimed: that needs a
real webcam on the target machine.

## GestureLink 6.0 — whiteboard-first build

### Why the loop changed first

The user's measured baseline on the target laptop was 12 fps (~80 ms per
frame). Reading the loop showed three causes: one min-interval throttling the
whole pipeline, synchronous MediaPipe inference inside the frame callback, and
no frame published when the model returned null. Adding pen segmentation on top
would have made that worse, so inference moved into a module worker before any
pen work began. The worker receives transferable `ImageBitmap`s and returns
plain landmark arrays; at most one frame is in flight. The in-thread tracker is
kept as an explicit fallback, and the preview prints `worker` or `main` next to
the measured rates so the two tiers cannot be confused.

The loop now publishes every video frame with the newest landmarks. In worker
mode there is no pacing cap on the cheap passes: painting, pen segmentation and
overlay updates run at camera cadence while the model runs at its own rate. The
preview reports video fps, inference passes/s, inference ms, processing width,
delegate and mode.

### Pen subsystem

- `src/pen/color.ts` builds a hue-window mask from the **calibrated** profile.
  There is no hardcoded blue and no acceptance based on colour alone.
- `src/pen/components.ts` and `geometry.ts` find connected components and fit
  an oriented bar from second moments. A full-frame blue field and a blue
  square are both rejected by the area/aspect gates.
- `src/pen/grip.ts` locates the thumb/index pinch and only accepts a barrel that
  passes through that shaft. This is what stops a blue desk from becoming a
  cursor.
- `src/pen/tracker.ts` implements SEARCHING → REACQUIRING → TRACKING with
  LOW_CONFIDENCE and LOST. A new lock needs three consecutive good frames;
  a loss reports `tip: null`. The filter resets across a loss so no line is
  interpolated from a stale position.
- `src/pen/profile.ts` implements two-step calibration (empty scene, then pen)
  using subtracted hue histograms. A blue background contributes to both steps
  and cancels out. The profile is stored in localStorage.
- `PenCalibrationDialog` collects six frames per step, shows the guide box and
  progress, refuses to save when the difference is too small, and applies the
  result to the live engine.

### Interaction rules

`ClickSequencer` arms only after a held open posture, requires a deliberate
press, latches until the finger is seen released, owns the double-click window
and applies a cooldown. `reduceInteraction` keeps drawing, erasing, selection
and tracking loss in one typed state. In the canvas, a DOM click over a toolbar
activates that control and never changes pen intent, and the pen only draws
when the tip is over the canvas. Clicks are suppressed while the pen is in the
grip, because a flexed index during writing is visually identical to a click;
the user releases the pen to toggle ink (click) or the eraser (double click).

Tracking loss ends the current stroke. When the pen is reacquired a new stroke
starts only if the drawing intent is still active, so strokes are never joined.
The eraser is a mode, not a stroke.

### Verification boundary

All of the above is covered by deterministic unit tests on synthetic frames.
The automated browser has no real camera image, so real pen hue, real grip
association, real click comfort and any speed improvement remain **hardware
pending**. The 12 fps figure in `DEVELOPMENT_AUDIT.md` is the user's historical
measurement, not a result of this build. Run `npm run verify` and then test with
the physical pen before recording new numbers.

## Verification boundary

The automated browser camera is synthetic: it has no hands and no face. All
accuracy, timing and feel checks with real hands, a real face and real voice
remain with the user and are listed in `FEATURE_STATUS.md`. The unit tests
prove state-machine behaviour on deterministic inputs only.

## How to reproduce

```bash
git checkout feat/5.0
npm ci                # only if dependencies are missing
npm run verify        # typecheck + lint + tests + build
npm run dev
```

Then open Sign Reader and try, in order: count, two-hand number with explicit
operation, sequence, gesture and face. Record samples in Training Studio and
train before expecting a bound gesture to fire.
