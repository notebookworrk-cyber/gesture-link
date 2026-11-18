# Number sequence report — GestureLink 5.0

## What the user asked for

Digits shown one after another must become one number. A held digit must
commit once, releasing is required before the same digit can repeat, and a
number must be finalisable by timeout or explicit confirmation with
backspace, reset and confirm available. An unknown hand must never be read as
zero.

## Where it lives

| File | Responsibility |
| --- | --- |
| `src/recognition/DigitEventTracker.ts` | Turns stabilised per-hand number readings into discrete digit commits. |
| `src/recognition/NumberSequenceComposer.ts` | Appends digits, tracks the timeout, applies edits, finalises once. |
| `src/recognition/DigitTracker.ts` / `NumberRecognizer.ts` | Geometric 0–5 reading and the confidence/unknown gate. |
| `src/recognition/conf.ts` | Maps persisted settings into tracker/composer options. |
| `src/pages/SignReader/SignReaderPage.tsx` | `sequence` reader mode, panel controls and one `commitManual` call for the final value. |

Sequence mode is a **new reader mode**, not a replacement for the two-hand
number arithmetic modes. Both coexist.

## Rules implemented

- Only the geometric digits 0–5 are accepted here. A trained label is the
  only way to express 6–9; the app does not infer them from finger geometry.
- A digit must stay stable for `stabilityMs` (default 260 ms) and clear
  `minConfidence` before it becomes a digit commit.
- A committed digit is latched. The same digit from the same hand cannot fire
  again until the hand is absent for `releaseMs` (default 220 ms). A different
  digit is a transition and does not need a long pause.
- One hand owns the sequence at a time. A second hand cannot inject digits
  while the first is latched; short dropouts keep the owning hand.
- A missing or unknown hand produces no digit. There is no path that converts
  "unreadable" to `0`.
- Digits append; they never overwrite. The buffer is capped at 16 digits.
- `tick()` finalises after `timeoutMs` (default 1500 ms) of inactivity unless
  `sequenceManualConfirm` is on. Backspace removes the last digit, clear
  resets everything, and confirm finalises explicitly.
- A finalised number produces exactly **one** `RecognitionEvent` with
  `source: 'number-sequence'`. The live buffer is never sent to the hand
  segmenter, so it cannot produce a second word. The reader still feeds
  `manager.update(null, …)` to re-arm duplicate suppression after release.
- `speechText` carries either the whole number (`123`) or spaced digits
  (`1 2 3`) according to `sequenceSpeechFormat`. The sentence builder and
  captions keep the display text, speech uses the speech text.

## Tests

`npx vitest run tests/numberSequence.test.ts` — **14 tests, all passing**.
They cover: hold-to-commit once, release required to repeat, transition to a
different digit, ignoring an unknown hand, single-hand ownership, appending,
timeout finalisation, manual confirmation, backspace, reset, the digit cap,
speech text formatting and event identity.

`tests/twoHandRecognition.test.ts` also covers the underlying per-hand number
reading and the explicit addition / subtraction / concatenation / independent
operations, including the missing-hand case.

## Controls that really work

In the `sequence` panel: timeout selector, speech-format selector,
manual-confirm switch, backspace, clear, confirm and speak. The timer meter
and progress values come from the composer state, not a fabricated estimate.

## Hardware pending

No real hand has produced a digit sequence in this repository. Hold timing,
release timing, the 1500 ms timeout and whether the camera at a given distance
separates 0–5 reliably need a webcam session. Those items are not marked as
passed.
