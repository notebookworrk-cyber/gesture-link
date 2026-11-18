# Recognition engine — GestureLink 5.0

This document describes the code that actually runs. It separates what is
**proven by unit tests** from what still needs a person in front of a camera.
No accuracy number is claimed here.

## One pipeline, many sources

```
camera → VisionEngine / FrameScheduler
             ├─ hand landmarker → TwoHandTracker → HandReading × 2
             ├─ face landmarker (only when requested) → FaceReading
             └─ pose lite (optional) → shoulder frame

source layer (one mode at a time in the reader)
  ├─ count / shape / model / number / two-hand
  ├─ DigitEventTracker → NumberSequenceComposer
  ├─ HandGestureRecognizer (wave detector + trained-label bindings)
  └─ FaceGestureDetector (oscillators + blendshape state)

        SignEventManager (the ONLY event constructor)
             └─ RecognitionEvent {id, key, text, source, hands, ...}
                    ├─ sentence builder + history
                    ├─ captions
                    └─ SpeechEventManager → SpeechQueue → speechSynthesis
```

Raw predictions are never events. Every output path subscribes to
`SignEventManager`; nothing else creates a `RecognitionEvent`. Sources are
labelled `count`, `shape`, `model`, `two-hand`, `number`, `number-sequence`,
`gesture` and `face`, so the UI can state what produced a word.

## Frame acquisition

`VisionEngine` owns one `MediaStream`, one offscreen canvas and one
`FrameScheduler`. One inference runs at a time; a callback arriving mid-frame
is dropped rather than queued. Hand landmarks are produced every processed
frame; the face landmarker runs on every second frame and its `FaceReading`
object is reused on skipped frames. The reader compares object identity and
only feeds a new face reading to the face detector, so a reused frame cannot
be counted twice. The optional 8 Hz pose pass runs **after** hand results are
delivered, so it never delays a hand frame; its shoulder frame is used by the
next frame's normalisation. The landmarker loads lazily and reports the
delegate that actually ran; no delegate is assumed.

Frame cost is also bounded by adaptive inference width: a 12-frame warm-up,
a 3 s cooldown and an urgent step-down after three consecutive slow reports.
Widths only decrease. When inference exceeds roughly 22 ms the scheduler also
leaves at least 12 ms of each cycle for painting and input, so a slow model
cannot starve the interface. Per-frame allocations are kept out of the hot path:
landmark history is recorded only when a consumer calls `historyFor()`, and
the landmark arrays returned by the detector are not copied.

`TwoHandTracker` assigns stable physical slots. Identity comes from matched
position, not MediaPipe's handedness label, so a label flip cannot reset
smoothing or the hold timer. A hand that disappears enters `lost` and is
reacquired within a tolerance; it never becomes a different hand.

## The event gate (the duplicate fix)

`SignEventManager` composes three components:

- `PredictionStabilizer` requires a reading to stay the same for
  `stabilityMs` and refuses candidates below the confidence floor.
- `SignSegmenter` treats a commit as a **state transition**: a candidate must
  be held for `minDurationMs`, then confirmed; a genuinely different sign may
  start a new segment only after `transitionMs`. A held sign stays in
  `waiting_for_release` afterwards.
- `DuplicateSuppressor` is the permanent guard. Once an event is consumed it
  stays disarmed. Neither elapsed time nor hand jitter can re-arm it: only a
  neutral state held for `releaseMs`, or a verified transition into a
  different sign, can. Event ids are also recorded, so a repeated id is
  rejected even if suppression is switched off.

`commitManual` runs explicitly confirmed readings (numbers, sequences, wave
gestures, face gestures) through the same guard. This is why a sequence, a nod
or a wave cannot fire twice without a real release.

Each event gets a unique id. `SpeechEventManager` deduplicates on that id
before it creates a speech event, and `SpeechQueue` deduplicates again on the
speech id. The spoken text is `speechText ?? text`, which lets a finalised
number be displayed as `123` and spoken as `1 2 3` when the user chooses
digit-by-digit speech. Sentence mode joins committed events and speaks only
at a sentence boundary; automatic mode stays silent until the user allows it.

## Source rules

### Geometric numbers

`NumberRecognizer` counts extended fingers for 0–5 only. An unknown hand is
reported as unknown, never as zero. Digits 6–9 are available **only** from a
trained model label; the app does not pretend geometry recognises them.
`NumberComposer` combines per-hand numbers using the selected operation:
independent, concatenation, addition or subtraction. Addition is never
assumed; a missing hand after the loss tolerance produces no combined result
rather than a fabricated zero.

### Number sequences

`DigitEventTracker` turns per-hand number readings into digit events: one
held digit commits once, the same digit needs a release before it can repeat,
and a second hand cannot inject digits while one hand owns the sequence.
`NumberSequenceComposer` appends digits into one number and finalises it by
timeout or explicit confirm. Backspace, clear and confirm are explicit
operations. A finalised number is one event; the live buffer is never fed to
the hand segmenter. See `NUMBER_SEQUENCE_REPORT.md`.

### Hand gestures

`WaveDetector` is geometric and requires an open palm plus at least two
horizontal direction changes over a real span. A still palm never fires HELLO;
vertical movement alone never fires it. `HandGestureRecognizer` binds other
gestures to trained labels with a per-gesture confidence threshold and
cooldown. A definition without a bound label cannot fire. HELLO's label, if
one is bound, is deliberately ignored by label matching so a wave cannot
double-fire. A two-hand gesture requires `handsVisible >= definition.hands`,
so it cannot fire from one hand. The last match stays latched until the hand
leaves, so the panel does not flash for one frame.

### Face gestures

`faceMetrics` measures nose offset from the eye midpoint in eye-distance
units, roll-compensated, so a head turn and a head tilt stay separate. An
`Oscillator` fires only after two real direction changes over a minimum span
inside a window: these drive geometric YES (nod) and NO (shake). Smile and eye
closure use MediaPipe blendshapes and stay `null` when the landmarker did not
supply them — a missing signal is never treated as a score of zero, and the
panel says the gestures are unavailable. A blink is never a deliberate eye
closure: the eyes must stay shut for the configured duration, then reopen
stably before EYES OPEN is emitted. `FaceCalibrator` stores the median of a
neutral-face capture; baselines live in the persisted `recognition` settings
block. See `FACE_GESTURE_TEST_REPORT.md`.

## Verification boundary

Deterministic unit tests cover the event gate, numbers, two-hand rules,
digit sequences, wave and label gestures, face state machines, calibration
and speech deduplication. The browser camera used in checks is synthetic and
contains no hands or face. Real-hand timing, real-face amplitude, real-voice
playback and device performance are **not verified** and are listed as
hardware-pending in `FEATURE_STATUS.md`.
