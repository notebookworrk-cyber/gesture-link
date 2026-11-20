# Feature status

Honest state of GestureLink 5.0. This file is updated at the end of every
milestone. A feature is only listed under **Completed** when it has been run in
a browser; model accuracy that needs a real hand in front of a camera is never
claimed from a headless test.

Last updated: GestureLink 5.0 (number sequences, hand and face gestures, one
event path, version 5.0.0).

## GestureLink 6.1 (`feat/6.1`, in progress)

This branch is a CV/interaction repair, not a feature release. Phase 0 findings
are in [`TRACKING_ROOT_CAUSE_REPORT.md`](./TRACKING_ROOT_CAUSE_REPORT.md).
Drawing is now authorized only by `DrawingController`; the physical pen has tip
statuses, a calibrated writing end, background rejection, velocity-aware
association and an explicit five-point mapping. `/tracking-debug` exposes live
runtime data for every stage.

Automated gates pass: typecheck, lint, 389 tests in 44 files, production build.
**No webcam acceptance claim is made**: real pen accuracy, cursor latency and
the five-minute hardware soak remain pending. Reports:
`PEN_TRACKING_REPORT.md`, `PEN_TIP_ACCURACY_REPORT.md`,
`DRAWING_ENGINE_TEST_REPORT.md`, `ERASER_TEST_REPORT.md`,
`WHITEBOARD_TEST_REPORT.md`.

## GestureLink 6.0 (`feat/6.0`, in progress)

The product is now whiteboard-first: `/` is the board, Home and the earlier
workspaces live under **Other features** and in Settings → **Other features**.
The physical blue pen has a real segmentation/tracking subsystem, a calibration
dialog, a click-driven drawing state machine and a hand-controlled mouse.

- **Completed in code and unit tests:** worker-based hand inference with a
  main-thread fallback; frame publication at camera cadence; separate video
  fps and inference fps in the preview; pen colour/geometry/tracker modules;
  two-step background-vs-pen calibration; click sequencing (single, double,
  right click, hold latch); typed interaction states; thumb pointer and DOM
  activation; blue default ink; six-locale settings and navigation.
- **Verified:** typecheck, lint, tests (356 tests in 41 files at this milestone)
  and production build, including the emitted `handWorker-*.js` bundle.
- **Hardware pending:** real pen accuracy, real lighting, the feel of the cursor
  and any fps/latency improvement. The previously reported 12 fps / 80 ms was
  measured by the user on their i7-6500U before this work; it is a baseline,
  **not** a new measurement. No new performance or accuracy number is claimed.

See [`DEVELOPMENT_REPORT.md`](./DEVELOPMENT_REPORT.md) for the 6.0 design and
[`DEVELOPMENT_AUDIT.md`](./DEVELOPMENT_AUDIT.md) for the Phase 0 findings.

## GestureLink 5.0 summary

- **Number sequences:** a new reader mode appends stable digits into one
  number. A held digit commits once, repeating it needs a real release, and
  timeout / confirm / backspace / clear are explicit. Unknown is never zero.
  Details: [`NUMBER_SEQUENCE_REPORT.md`](./NUMBER_SEQUENCE_REPORT.md).
- **Hand gestures:** HELLO is a geometric wave (a still open palm never fires);
  other gestures bind to trained labels with their own threshold, cooldown,
  output text, speech switch and hand-count requirement. The library is a
  real workspace. Details: [`RECOGNITION_ENGINE.md`](./RECOGNITION_ENGINE.md).
- **Face gestures:** nod (YES), shake (NO), smile and deliberate eye closure /
  reopening, with roll-compensated geometric motion, blendshape signals that
  stay `null` when missing, and neutral-face calibration. Details:
  [`FACE_GESTURE_TEST_REPORT.md`](./FACE_GESTURE_TEST_REPORT.md).
- **One event path:** every source commits through `SignEventManager`; speech
  deduplicates on the event id and honours `speechText` for whole-number or
  digit-by-digit speech. Details: [`DEVELOPMENT_REPORT.md`](./DEVELOPMENT_REPORT.md).
- **Carried forward from 4.0:** stateful recognition and duplicate suppression,
  two-hand tracking with explicit operations, the event-only speech engine,
  the shared vision engine and all studio workspaces.
- **Verification:** 313 unit tests in 37 files, clean typecheck and lint, and a
  successful production build. Real-hand, real-face and real-voice checks are
  pending, not passed. Progress against each requirement is tracked in
  [`IMPLEMENTATION_PROGRESS.md`](./IMPLEMENTATION_PROGRESS.md).

## Latency pass (unreleased on `feat/5.0`)

Applied after the 5.0 release commit, with all gates re-run:

- The 8 Hz pose pass now runs **after** hand results are delivered to views, so
  it cannot add latency to the hand frame. The shoulder frame it produces is
  only needed by the following frame's normalisation.
- Adaptive downscaling reacts faster: the warm-up dropped from 30 to 12 frames,
  the cooldown from 6 s to 3 s, and three consecutive frames over 70 ms step
  down immediately instead of waiting. Widths still only go down.
- Per-frame allocations removed: world landmarks are no longer copied, and
  rolling landmark history is only recorded after a caller asks for it.
- React no longer re-renders the reader and camera preview on every frame.
  State is published only when a value changes, and the landmark overlay uses
  a cached element size instead of a forced layout per frame. It skips all
  canvas work while landmarks are hidden.
- **Frame pacing:** when inference exceeds ~22 ms the scheduler is throttled
  so at least 12 ms of every cycle stays free for painting and input. The cap
  rises fast and falls slowly; low-power mode keeps its explicit 15 fps cap.
  `FrameScheduler.setMinInterval` is covered by a unit test.
- **Fast mode:** a one-click preset (Settings → Performance, or the button that
  appears in a slow preview) applies 320 px inference, one hand, pose off,
  hidden landmarks and a 480p/24 fps camera to the **saved** settings, so it
  also works when defaults were persisted earlier. A second preview button
  switches GPU/CPU delegate for a direct A/B comparison.
- The Gesture Camera now redraws only when the video advances instead of once
  per display refresh, and caches its canvas size and drawing context.
- Removed decorative `backdrop-filter` blur from captions and the whiteboard
  HUD, which forced a re-composite over the moving video.

These are structural changes; **no fps or latency improvement is claimed until
it is measured on the target hardware**. Nothing was changed in the recognition
thresholds or gesture rules.

## GestureLink 4.0 summary (historical)

- **Recognition as events:** a stateful pipeline (`SignSegmenter`,
  `PredictionStabilizer`, `DuplicateSuppressor`, `SignEventManager`) replaced
  the 3.0 frame-streak commit. A prediction is no longer a word: only a
  committed event can reach the sentence, captions or speech. A held sign or
  small hand movement cannot produce a second word. Details:
  [`RECOGNITION_UPGRADE.md`](./RECOGNITION_UPGRADE.md).
- **Two hands:** independent hand states with stable physical slots, temporary
  loss and reacquisition; per-hand numbers with explicit addition,
  subtraction, concatenation or independent display (unknown is never zero);
  combined two-hand temporal classes in model v3 that refuse a missing hand.
- **Speech:** a dedicated event-only engine with duplicate suppression,
  ordered queue, sentence/word/manual/auto modes, preview gate, pause/resume,
  stop, replay and per-phrase cancellation.
- **UI:** per-hand/face/body tracking indicators with measured confidence,
  slot-coloured hand overlays, a recognition debug panel and a Recognition
  settings section with presets.
- **Verification (at 4.0):** 250 unit tests in 32 files, typecheck and lint pass.
  Logic tests for the ten reported bugs are in
  [`TWO_HAND_TEST_REPORT.md`](./TWO_HAND_TEST_REPORT.md) (updated for 5.0) and
  [`SPEAKER_TEST_REPORT.md`](./SPEAKER_TEST_REPORT.md). Real-hand and real-voice
  checks are pending, not passed.

## GestureLink 5.0 components

| Area | State | Evidence |
| --- | --- | --- |
| Number sequence mode | Implemented, unit verified | 14 tests in `tests/numberSequence.test.ts`; one finalised event; explicit edits; no unknown-as-zero. |
| Two-hand operations | Implemented, unit verified | Independent, concatenation, addition and subtraction are explicit; missing hand gives no result. |
| HELLO / hand gesture library | Implemented, unit verified | 13 tests in `tests/handGestures.test.ts`; wave-only HELLO, label bindings, two-hand requirement, per-gesture cooldown. |
| Face gestures and calibration | Implemented, unit verified | 18 tests in `tests/faceGestures.test.ts`; geometric nod/shake, blendshape smile/eyes, deliberate closure, medians. |
| Unified event output | Implemented, unit verified | 10 tests in `tests/eventBus.test.ts`; all sources through one manager, dedupe by id, `speechText` honoured. |
| All six locales | Implemented, build verified | `tests/i18n.test.ts` checks identical keys and interpolation placeholders in en/hi/ja/es/fr/de. |
| Real hand / face / voice | Hardware pending | No real camera session; see "User verification needed" below. |

## Completed

| Area | What works |
| --- | --- |
| Application shell | Collapsible sidebar (desktop rail), mobile off-canvas drawer with close control, breadcrumb top bar, camera/tracking status chips, context inspector that is inline at ≥1180 px and a drawer below that, skip link, Escape handling, focus return to the menu button. Navigation groups are Workspace (Home, Sign Reader, Dictionary), Studio (Whiteboard, Gesture Camera, Gallery, Training, Calibration) and System (Settings); the sidebar now identifies the build as 3.0. A shared status strip under every workspace reports the actual model coverage, hands/fps from the engine and pose state, or says when they are unavailable. |
| Design system | Token-driven colour, type, spacing, radius, motion and depth. Dark and light themes, five preset accents plus a custom colour, three densities, larger text, higher contrast and reduce-motion overrides applied through `data-*` attributes on `<html>`. No hardcoded colours in page components. |
| Internationalisation | Six complete UI catalogues (English, Hindi, Japanese, Spanish, French, German) typed against the English key set, so a missing key is a compile error. Every reader, caption and training string is translated in all six languages. Searchable language picker with native language names. Latin, Devanagari and CJK typography overrides (line height, tracking) verified in screenshots. |
| Appearance persistence | Theme, accent, density, layout flags and language survive a reload (zustand `persist`, versioned key `gesturelink.settings.v1`). An inline pre-paint script applies the saved theme to avoid a flash. |
| Home workspace | Module list driven by the build manifest with honest states, live readiness probes (WebGL renderer string, camera permission state, IndexedDB, storage usage/quota, model file availability), privacy notes. |
| Settings | Appearance, Camera, Hand tracking, Performance, Language, Accessibility, Data and storage, About. Real storage estimate; language note states that changing the UI language does not change recognition. Per-setting explanations on every row. |
| Camera management | One shared `MediaStream` for the whole app (`CameraManager`), device/resolution/frame-rate selection, error mapping for denied, missing, busy and unsupported cameras, stop/retry, release when the tab is hidden, optional auto-release 1.2 s after the last workspace detaches. |
| Hand tracking pipeline | MediaPipe Tasks Vision 0.10.35 hand landmarker loaded lazily from local files, GPU request with reported CPU fallback. Inference runs on an offscreen canvas at 640/480/320 px; adaptive quality steps down only, with warmup and cooldown. A `FrameScheduler` runs one request in flight (`requestVideoFrameCallback`, `requestAnimationFrame` fallback), drops a callback that arrives mid-frame instead of queueing it, already applies the low-power rate limit, and always processes the first frame. Visibility pause. Pose lite runs on its own 8 Hz cadence from the same canvas and can be switched off in settings. |
| Tracking math | One Euro smoothing and gesture state machines keyed on a stable hand id, not the MediaPipe handedness label, so a label flip mid-sign no longer resets smoothing or the hold timer. Nearest-position identity assignment expires after 1 s. Finger state detection with adjustable PIP and reach thresholds, geometric shape classification (open palm, fist, point, peace, thumbs up, pinch, three, none), pinch distance normalised by palm span, palm speed and a hold/cooldown/dropout state machine that fires a held shape exactly once. |
| Body-relative features | Every hand reading also carries `canonical` landmarks: origin at the shoulder midpoint, unit = shoulder width, from the MediaPipe pose lite model at 8 Hz. Translation and distance to the camera no longer change the features. When pose is unavailable the hand falls back to its own wrist and reports `source: 'hand'`, so callers can tell which reference was used. |
| Calibration | Six-step guided workspace (setup, four edges, review). Each edge records a short burst of palm positions and keeps the median; a profile needs at least eight samples and real movement, is saved under `gesturelink.calibration.v1`, applies to the engine on load, and can be cleared. The page states that calibration changes position mapping, not recognition accuracy. |
| Diagnostics | Real measured values from the running loop: hand, pose and face p50/p95, processed and dropped frames, long tasks with the longest task, model load time and pipeline latency. The status store publishes them; nothing is estimated. |
| Camera preview | Mirrored preview with a letterbox-aware landmark overlay drawn at device pixel ratio, live capture size, frame rate, inference time, hand count, inference width and the delegate that actually ran. Honest empty, starting, paused and error states. |
| Performance controls | Quality preset, adaptive step-down, delegate (auto/GPU/CPU; the preview always reports what ran) and low-power mode. Capture settings restart the stream, landmarker options reload the model, thresholds and timings apply without a restart. |
| Air Whiteboard | Six brushes with pressure-aware strokes and One Euro smoothing; line/arrow/double-arrow/rectangle/rounded/ellipse/circle/triangle/polygon with fill, outline and corner radius; text, sticky notes and image objects with an inline editor; laser pointer, ruler, eraser (stroke and object modes); marquee/lasso/shift selection, move, eight-handle resize, rotation, grouping, lock, duplicate, align, arrange, nudge, and per-page undo/redo. Structured object model in a zustand store with debounced IndexedDB autosave, per-board and per-page documents (rename, duplicate, delete), infinite canvas with pan/zoom/fit, grid/dots/graph/blank paper with paper colours, and presentation mode that fits the drawing and restores the editor view on exit. Export to PNG, JPEG, SVG and PDF of the canvas only, at 1–3×, with an optional transparent background. |
| Whiteboard input | MediaPipe hand landmarks drive the board: index fingertip cursor, pinch to draw, open palm to pause, two-finger pan (or a configurable quick action), optional fist eraser, motion-range gain and hover. The camera dock shows the live preview, capture size, frame rate, inference time, inference width and the delegate that actually ran; the HUD always explains the tracking state. |
| Gesture Camera | Photo studio on one canvas: the live camera frame, the selected filter and the enabled stickers are composited into a single surface, so the preview is exactly what gets captured. Eight real filters (natural, warm, cool, black and white, vintage, soft contrast, high contrast, monochrome) applied as CSS filter operations with an adjustable strength, six face-anchored sticker families (glasses, hat, crown, ears, mustache, sparkles), camera switching, shutter button, three second countdown, recent shots strip, and a live inspector with the gesture readout, face count, frame rate, inference times, delegate and capture size. Photographs are stored as blobs in IndexedDB with a thumbnail, and never leave the device. |
| Face tracking | The MediaPipe face landmarker is requested only by the studio, loads lazily from the local model file, runs on every second processed frame with two faces, and reports its own delegate and inference time. Sticker anchors come from the eye, forehead, nose, cheek and mouth landmarks, with roll-aware rotation and EMA smoothing. |
| Gesture bindings | Peace starts the countdown, thumbs up moves to the next filter, open palm shows or hides the controls, and pinch (OK) toggles the sticker effects. Every binding is remappable in Settings → Hand tracking, the master switch disables gesture control entirely, and conflicting bindings are reported because only the first action of a pair runs. The countdown is cancelled when the bound shape is released before it finishes. |
| Gallery | Thumbnail grid over the stored photographs, full-size preview, rename, download (real file), delete behind a confirmation, date filter (all, today, 7 days, 30 days) and honest empty and error states. The stored list survives a reload; a deleted photograph does not come back. |
| Sign dictionary | A Library workspace listing every label the user created with its category, description, sample count and last recording date. A segmented filter (all / in model / needs work) and a category picker narrow the list; labels with no samples are marked as such. A label is marked “in model” only when the current classifier has prototypes for it, and the page says plainly that this is not an accuracy claim and that the Training Studio evaluation measures accuracy on held-out recordings. Empty states distinguish “no signs yet” from “no filter match”. Browser-checked at 1440 and 390 px with no console errors or horizontal overflow. |
| Quality gates | At 5.0: typecheck, ESLint, **313 Vitest tests in 37 files** and the production build all pass. Unit coverage includes the stateful sign event pipeline, two-hand tracking, numbers and composition, the v3 two-hand classifier, the event-only speech engine, digit sequences, hand gestures, face gestures, the unified event bus and adaptive width scheduling. At 4.0: `npm run verify`, the Playwright UI check, the fake-camera vision check, the whiteboard check (`scripts/whiteboard-check.mjs`) and the camera check (`scripts/camera-check.mjs`) all passed; a headless check also exercised the Sign Reader modes, number panel, missing-two-hand-model note, tracking indicators and Recognition settings at 1440 px. |
| Build and assets | MediaPipe wasm and both model files are copied from `node_modules` / `models` into `public` by `predev`/`prebuild`, so the app works offline. At runtime the landmarker models are requested from Google's MediaPipe model store first — the same bytes as the bundled copies — because GitHub Pages was measured at roughly 60 s for the 7.8 MB hand model versus about 1 s from Google storage; the local copy remains the automatic fallback, now reached after an 8 s timeout if the CDN stalls. Relative base path and hash routing for static hosting. |
| Assets | SVG app icon (`public/favicon.svg`), local Inter variable font, Lucide icon set. |
| Documentation for 5.0 | `README.md` describes the shipped workspaces, setup, scripts and limits; `SPEC.md` keeps the original 2.0 brief with a 3.0 delta note; `IMPLEMENTATION_PLAN.md` records each 4.0 stage and its deviations; `MODEL_CARD.md` states that the vocabulary is the user's own recordings, that no ISL model or accuracy is bundled and why the public silhouette dataset was rejected. `RECOGNITION_UPGRADE.md`, `TWO_HAND_TEST_REPORT.md` and `SPEAKER_TEST_REPORT.md` document the 4.0 engines. The 5.0 reports are `DEVELOPMENT_REPORT.md`, `RECOGNITION_ENGINE.md`, `NUMBER_SEQUENCE_REPORT.md`, `TWO_HAND_TEST_REPORT.md` (updated), `FACE_GESTURE_TEST_REPORT.md`, `FEATURE_STATUS.md` and `IMPLEMENTATION_PROGRESS.md`. Package version, build manifest and About/version displays read 5.0.0 from one `engineBuild` constant. |

## Gate notes

- **5.0 gates:** typecheck clean, ESLint clean, `npx vitest run` = 313 tests in
  37 files, `npm run build` successful. The production main chunk is about
  1,301 kB (gzip ~395 kB); Vite still prints its pre-existing 900 kB chunk
  warning. Every phase was gated before the next one started.
- **4.0 baseline (historical):** `npm run verify` passed end to end: typecheck,
  ESLint, 250 tests, production build (1,223 kB app JS, 376 kB gzip; Vite prints
  its 900 kB chunk warning).
- `npm run check:ui`, `npm run check:vision`, `scripts/whiteboard-check.mjs` and
  `scripts/camera-check.mjs` all passed on the production preview. The vision
  check initially failed because a CDN model fetch could stall indefinitely;
  `handTracker.ts` now applies an 8 s timeout before falling back to the bundled
  local copy, and the harness ignores the resulting `net::ERR_ABORTED`.
  Measured synthetic-camera values during the passing run ranged from fps 6–20
  and inference 24–354 ms with both GPU and CPU delegates reported honestly.
- The new UI paths were checked separately in headless Chrome: the number and
  two-hand modes, operation selector, confirm button, honest missing-model note,
  left/right/face indicators and Recognition settings. No page errors occurred.

## Implemented but not verified

| Area | State | What is missing |
| --- | --- | --- |
| Number sequence with a real hand | Digit tracking, append, release-to-repeat, timeout, edits and one finalised event are unit verified. | No real hand produced a sequence. Hold/release timing and the 1500 ms timeout need a webcam session; 6–9 must come from trained labels, not geometry. |
| HELLO and trained gestures | Wave detector, label bindings, thresholds, cooldown and hand-count rules are unit verified. | Wave amplitude and timing, and whether a trained label separates HELP from other poses, are unmeasured. |
| Face gestures and calibration | State machines, roll-compensated metrics and median calibration are unit verified with synthetic faces. | No real face was in front of a camera. Nod/shake amplitudes, blendshape availability, smile threshold and blink-vs-closure duration need tuning from real observations. |
| Unified speech output | Event-id dedupe, `speechText`, sentence boundaries and auto gating are unit verified. | Real browser voice playback and sentence timing on the target machine are unmeasured. |
| Recognition with a real hand | The pipeline runs end to end with the synthetic browser camera. | No real hand was in front of the webcam. Shape classification, smoothing feel and hold timing need a person to move a hand in front of a camera. The synthetic device has no hand, so "No hand" in the stats is correct. |
| Whiteboard gestures | Pinch-to-draw, the fingertip cursor, palm pause, two-finger pan and the HUD states were exercised with the synthetic camera and the geometric gesture classifier. Pinch detection now also accepts a curled index finger (tips actually touching), and the HUD says when the active tool cannot draw. | No real hand drove the board. Cursor feel, the pinch distance and pan gain need a person in front of the camera; the classifier thresholds may need tuning after real use. |
| Camera gestures | The bindings (peace → countdown, thumbs up → next filter, open palm → controls, pinch → effects), the countdown rules and the conflict warning are implemented and unit tested. | No real hand triggered them. The synthetic device has no hand, so the browser test could only confirm that the readout honestly reports "No shape" and that the bindings are editable. Hold timing and the countdown cancellation need a person in front of the camera. |
| GPU delegate | The preview reported `GPU` in headless Chrome with SwiftShader. | The 940M path was not measured. The reported delegate in a real session is the only claim that will be made. |
| Pose and shoulder frame | The pose lite model loads CDN-first with a local fallback, runs at 8 Hz, and `LandmarkNormalizer` is unit tested for translation and scale invariance. | No real shoulders were in front of the webcam, so the shoulder frame, its 0.5 visibility gate and the hand-relative fallback were only exercised with synthetic landmarks. |
| Motion-aware recognition | A window is 1.1 s of frames resampled to 12 slots (912 values). Every frame combines 69 hand-shape values, the primary hand's shoulder-space position at triple weight, the second hand's offset and a presence flag. The buffer emits at most one window per 350 ms and needs a 600 ms span; a window model is trained from converted takes and refuses vectors from another layout. Unit tests cover speed invariance, direction sensitivity, window bounds, take conversion and grouped evaluation. | No real hand performed a sign. Movement capture, the 350 ms emission rate, the stationary-sign case, two-handed signs and whether the threshold separates real signs are unmeasured; accuracy is not claimed. |
| Calibration | The six-step page, burst capture, median retention, profile validation, persistence and clear path are implemented; profile maths is unit tested. | No person recorded a real reach box. The 1.2 s burst length and the 0.12 minimum span may need tuning after real use. |
| Adaptive quality | It stepped 480 → 320 px when inference exceeded the budget under SwiftShader. | Behaviour on the Intel HD 520 / 940M pair is unmeasured; thresholds may need adjustment after real use. |
| Face landmarker | `models/face_landmarker.task` ships, is served locally and now runs inside the Gesture Camera for the sticker anchors. | No real face was in front of the webcam, so the anchor placement and the sticker fit were never seen on a face. The synthetic device has no face, which is why the studio honestly draws no sticker in the browser test. |
| Sign Language Reader | Three recognition modes with the difference stated in the interface: **count** counts extended fingers from the landmarks and reads numbers; **shape** reports the seven geometric control hand shapes the engine already classifies and says they are controls, not sign words; **model** runs the locally trained classifier. A window model (`featureKind: 'window'`) compares a time-normalised ~1.1 s sequence — 12 resampled frames of hand shape, weighted shoulder-space position and the second-hand offset — so a sign that travels through space can be recognised; an older frame model still scores one reading. A temporal stabiliser only accepts a reading that stays the same for a short hold, and a sign is not re-emitted until it is released. Optional auto-add appends accepted signs to a sentence. The sentence builder supports space, undo-last, clear, copy, a real `.txt` download, saving to IndexedDB, and reading aloud through `speechSynthesis`, which is a queue: utterances play one at a time instead of cancelling each other, a language without a browser voice is refused with an honest message, and reading aloud again appends rather than cutting off. The transcript list loads and deletes saved sentences. Committed signs are announced through an always-on polite live region, independent of the caption preset. Reading history can be exported as a real JSON file with the reader mode, label id, confidence and ISO timestamps of each accepted sign. All strings exist in the six catalogues. | The synthetic camera has no hand, so the browser can only be checked for an honest "no hand" state. The window path, its timing, stabilisation, speech playback and transcript persistence across a reload have not been exercised with a real hand in a browser. There are no unit tests for the stabiliser yet. |
| Captions | `CaptionEngine` turns readings into on-screen lines with six modes (live, words, sentences, subtitle, large, bilingual), configurable punctuation, capitalisation, line length, line count, duration, font, size, colour, background, outline, position and auto-scroll, with presets. The reader renders the caption area and the inspector switches mode and visibility. Bilingual mode only adds a second line when a real translation exists; the UI says that no translation model is bundled. | No browser run has checked the line timing, expiry, bilingual fallback or the subtitle and large presets on screen, and the engine has no unit tests. Caption size, font and colours have no Settings controls. |
| Training Studio | Label management with four categories and an optional description; a take records up to 300 frames of the tracked hand and is converted to time-normalised windows on stop, using the same 1.1 s length and 350 ms stride as the live window buffer. A take too short to describe a sign is reported as such, and a successful take reports how many samples it saved. A named label must be selected before recording; per-label sample counts and review with individual removal. Training builds greedy farthest-point prototypes per label (1–12) in the model's own feature layout: window samples are preferred, and older single-frame samples are ignored and reported rather than mixed in. The model stores `featureKind`/`featureLength` and refuses a vector from another layout instead of comparing a prefix; version-1 models still load as frame models. Evaluation uses a held-out group split, so windows from one take never appear in both sets, and reports accuracy, unknown rate, sample counts, per-label precision and recall, plus how many test samples were excluded for using the other layout. Dataset export writes a real JSON file; import validates it and reports empty or invalid files. Labels, samples, models and transcripts are designed to survive a reload. | No end-to-end browser run with the synthetic camera yet. The unit tests cover window features, the buffer, take conversion, prototype building and the held-out evaluator, but not real classifier accuracy, which is unmeasured and will only be reported from a recorded evaluation. |
| Bundle output | Production build succeeds. At 4.0: 1,223 kB app JS (gzip 376 kB), 136 kB vision chunk, 51 kB React chunk. At 5.0: about 1,301 kB main JS (gzip ~395 kB). | The main chunk exceeds Vite's 900 kB warning threshold; route-level code splitting is still pending. |
| GitHub Pages deployment | `.github/workflows/deploy.yml` installs with `npm ci`, runs the production build and uploads `dist` with the official Pages actions on every push to `main`. | The workflow has not been observed running on the remote, and the published URL has not been opened. |

## Partial

| Area | State |
| --- | --- |
| Settings surface | Camera, Hand tracking (including the camera gesture bindings), Performance, Language and Accessibility are implemented. Caption **mode** and **visibility** live in the Sign Reader inspector; caption size, font and colours have engine support but no Settings controls yet (the `large` preset follows the larger-text accessibility flag). |
| Accessibility settings | Large text, contrast and reduce-motion are wired. Captions are wired through the reader inspector but are still not exposed in the Accessibility section. |
| Module status | Statuses come from `src/app/moduleStatus.ts`. Every workspace, including the new Gesture Library, reads "Ready"; the shared engine still reads "In build" until the cross-workspace summary ships. |
| Gesture events | The engine emits one event per held shape with cooldown, and workspaces can subscribe; the whiteboard consumes fingertip, pinch, palm, peace and fist states directly, the camera maps the same events to its actions, and the reader consumes the shared hand reading. |
| Global Gesture Intelligence Engine | The vision engine, classifier and caption pipeline are shared across workspaces, but there is no aggregated cross-workspace dashboard yet. |

## Not implemented

- Replay of the recorded landmark window in the reader's history. The export
  contains the committed readings with timestamps, confidence and reader mode,
  not raw landmark sequences.
- Full second-hand landmark shape in the **single-hand** model layout. The new
  two-hand model does include both hands as one observation, but a v2 single-hand
  model still only uses the other hand's offset and presence.
- Per-label unknown thresholds. The reader uses one configurable threshold;
  distance distributions per label were not built.
- Migration of older single-frame samples. They remain in IndexedDB, are not
  converted, and are ignored (with a visible count) by a window model.
- Speech synthesis in languages the browser has no voice for, and any translation model. The caption language selector only chooses a voice language; no translation is bundled, and bilingual mode stays single-line without one.
- Keyboard shortcut overlay behind the top-bar help affordance.
- Route-level code splitting for the bundles listed above.

## User verification needed

Nothing in this repository has put a real hand or face in front of a webcam, so
these checks remain with the user and are not marked passed:

1. Run `npm run dev`, start the camera and confirm the preview reports a live
   stream, the delegate that actually ran, capture size and measured fps.
2. Move a hand in/out of frame and across distances; confirm stable ids, the
   hold/cooldown behaviour and that the HUD reports tracking loss honestly.
3. Record at least two takes per label from different angles in Training
   Studio, train, evaluate, and write down the measured accuracy and per-label
   precision/recall from that held-out set.
4. In Sign Reader, perform a stationary sign and a moving sign; confirm the
   window model emits once per released sign, reports unknown honestly and
   that the spoken word is not repeated every frame.
5. Record the status-strip and diagnostics values observed on the target
   hardware; no fps or inference number in this document is a hardware claim.
6. In **sequence** mode sign 1 → 2 → 3, confirm `123`, switch between whole
   and digit-by-digit speech, then test backspace, clear, timeout and confirm.
   Confirm that an unreadable hand produces nothing rather than a zero.
7. In **gesture** mode, wave once for HELLO (a still palm must do nothing),
   train a label, bind HELP and confirm the threshold, cooldown, output text,
   speech switch and two-hand requirement each change behaviour.
8. In **face** mode, calibrate a neutral face, nod, shake, smile, blink briefly
   (must do nothing) and then close the eyes deliberately. Record the timing
   that felt natural and any threshold that needed tuning.

## Explicit non-goals for this build

- No pre-trained Indian Sign Language model is bundled. MediaPipe ships a
  seven-gesture generic recogniser, which is not a sign language model, so it is
  not used as one. Recognition runs on classes trained locally.
- No accuracy figure will be published without a measured evaluation on real
  recordings.

## Evaluated and rejected: public hand-shape dataset

The Kaggle dataset `aryarishabh/hand-gesture-recognition-dataset` (CC0) was
downloaded and trained on 2026-11-16 to see whether it can feed the sign reader.
It cannot, and nothing from it ships.

- Contents: 24,000 images, 20 classes, 50x50 grayscale binary hand silhouettes
  from an IR camera (900 train / 300 test per class). Labels are the numbers
  `0`-`19` only; the dataset documents no gesture or sign meaning.
- Measured: a 625-pixel -> 96-ReLU -> 20-softmax model trained in Node reached
  **99.87 % test accuracy (5,992 / 6,000)** after 20 epochs, with a 100 %
  validation slice. A nearest-centroid baseline that never iterates reaches
  98.40 %, and train/test share 0 identical images, so the score is real
  separability rather than leakage.
- Rejected because the silhouettes need background removal and cropping before
  a webcam frame can match them, the classes carry no sign-language labels, and
  the existing pipeline consumes MediaPipe's 21 landmarks (69 features), which
  50x50 silhouettes cannot provide. Class `0` also mixes two poses, so part of
  the score comes from the dataset's own label noise.

