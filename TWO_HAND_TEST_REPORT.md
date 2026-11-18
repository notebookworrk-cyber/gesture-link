# Two-hand test report — GestureLink 5.0

Status legend: **Unit passed** = deterministic synthetic frames in Vitest.
**Hardware pending** = needs a real webcam and a real signer. No hardware
claim is made from a unit test.

The 4.0 bug fix that started this branch (`3b484a3`) is preserved: both hands
are read in every reader mode and the engine is explicitly switched to
`maxHands: 2` when a mode needs two hands. 5.0 adds number sequences, hand
gestures, face gestures and one event path on top of it.

| # | Requirement | Coverage | Result |
| --- | --- | --- | --- |
| 1 | Hold the same sign for five seconds → exactly one event | `tests/recognitionEvents.test.ts`: 5 s of identical frames through `SignEventManager` | Unit passed: 1 event |
| 2 | Slight movement while holding → no duplicate | Same suite: high palm motion with the same key for 6 s | Unit passed: 1 event, no re-arm |
| 3 | Genuinely different sign → two events | Same suite: sign A, then stable sign B | Unit passed: 2 events with distinct ids |
| 4 | Left = 5, right = 2, read independently | `tests/twoHandRecognition.test.ts`: per-hand readings through `TwoHandTracker` + `NumberRecognizer` | Unit passed: 5 and 2 |
| 5 | Addition → 7 | `tests/twoHandRecognition.test.ts`: `NumberComposer` | Unit passed: 7 |
| 6 | Concatenation → 52 | Same suite | Unit passed: 52 |
| 7 | One hand disappears → no fabricated result | Same suite: hand removed and loss tolerance exceeded | Unit passed: no zero, no fabricated hand |
| 8 | Held sign with auto-speak → one speech event | `tests/speakerEngine.test.ts` | Unit passed (see speaker report) |
| 9 | Duplicate recognition id → no duplicate speech | `tests/eventBus.test.ts` + `tests/speakerEngine.test.ts` | Unit passed |
| 10 | Dynamic two-hand sign uses the combined temporal sequence | `tests/twoHandRecognition.test.ts`: model v3 refuses single-hand vectors; combined frame requires both hands | Unit passed for the refusal and combined-vector path |

Additional unit coverage: handedness/identity assignment (including mirrored
preview and label flips), temporary loss and reacquisition, confidence
hysteresis, neutral release re-arming, event subscription/unsubscription, and
the debug-state snapshot.

## 5.0 additions

| Requirement | Coverage | Result |
| --- | --- | --- |
| Addition is never assumed; subtraction and independent mode are explicit too | `tests/twoHandRecognition.test.ts` | Unit passed |
| Unknown hand is never zero | `tests/twoHandRecognition.test.ts`, `tests/numberSequence.test.ts` | Unit passed |
| A second hand cannot inject digits into another hand's sequence | `tests/numberSequence.test.ts` | Unit passed |
| A two-hand gesture requires both hands to be visible | `tests/handGestures.test.ts` | Unit passed |
| Every recognition source commits through one manager | `tests/eventBus.test.ts`: count, shape, model, two-hand, number, number-sequence, gesture and face | Unit passed |
| A second commit of any source waits for a neutral release | `tests/eventBus.test.ts` | Unit passed |
| Wave gestures use a stable event key so repeats are guarded | `tests/eventBus.test.ts` + `tests/handGestures.test.ts` | Unit passed |
| Speech uses `speechText` when present and dedupes by id | `tests/eventBus.test.ts` | Unit passed |

Wave and gesture commits are applied by `commitManual` with the same release
guard as the segmenter. In gesture mode the reader also feeds neutral updates
to the manager each frame, so a held pose cannot leave the suppressor armed.

## Reproduce

```bash
npm run typecheck
npm run lint
npx vitest run tests/twoHandTracker.test.ts tests/recognitionEvents.test.ts \
  tests/twoHandRecognition.test.ts tests/numberSequence.test.ts \
  tests/handGestures.test.ts tests/eventBus.test.ts
npm run verify
```

Full gates at this build: typecheck, lint, **305 tests in 36 files** and the
production build all pass.

## Real-camera session still required

The automated browser camera is synthetic and contains no hands, so items 1–4,
7, 10 and all of the gesture/sequence rows must also be performed with real
hands. Record:

- the number of committed events for a five-second hold and for slight movement;
- whether a genuine A → B transition produces exactly two words;
- left/right number readings and the selected operation result;
- under temporary occlusion, whether the reader reports lost rather than a new sign;
- whether releasing one digit and signing it again produces a second digit,
  and whether 6–9 come only from trained labels;
- whether HELLO fires once for a real wave and never for a still palm;
- fps, inference latency, delegate and the per-hand indicators on the target machine.

Until that session is done, these items are **hardware pending**, not passed.
Recorded video replay is not available; a JSON landmark replay harness would
be the next step for reproducible hardware regression tests.
