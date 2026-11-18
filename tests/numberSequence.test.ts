import { describe, expect, it } from 'vitest'
import {
  DigitEventTracker,
  defaultDigitTrackerOptions,
  type DigitCommit,
} from '@/recognition/DigitEventTracker'
import {
  NumberSequenceComposer,
  defaultSequenceOptions,
  type SequenceFinal,
} from '@/recognition/NumberSequenceComposer'
import type { NumberReading, TwoHandNumbers } from '@/recognition/NumberRecognizer'
import type { HandSlot } from '@/recognition/types'
import { eventToSpeech } from '@/speech/types'

const reading = (
  slot: HandSlot,
  value: number | null,
  known = value !== null,
  confidence = 0.9,
): NumberReading => ({ slot, value, confidence, known })

/** One readable right hand, with the left hand absent. */
const rightHand = (value: number | null): TwoHandNumbers => ({
  left: reading('left', null),
  right: reading('right', value),
  bothKnown: false,
})

const commit = (digit: number, at: number, slot: HandSlot = 'right'): DigitCommit => ({
  id: `dg_${at}`,
  digit,
  slot,
  at,
  confidence: 0.9,
  heldMs: 300,
})

interface Step {
  digit: number | null
  ms: number
}

/**
 * Drives the tracker and composer with a deterministic 40 ms frame clock.
 * This is the same order the reader uses: digit commit, append, timeout tick.
 */
function drive(
  steps: Step[],
  options: {
    tracker?: Partial<typeof defaultDigitTrackerOptions>
    sequence?: Partial<typeof defaultSequenceOptions>
  } = {},
) {
  const tracker = new DigitEventTracker({ ...defaultDigitTrackerOptions, ...options.tracker })
  const composer = new NumberSequenceComposer({
    ...defaultSequenceOptions,
    ...options.sequence,
  })
  const commits: DigitCommit[] = []
  const finals: SequenceFinal[] = []
  let now = 0

  for (const step of steps) {
    const end = now + step.ms
    while (now <= end) {
      const next = tracker.update(rightHand(step.digit), now)
      for (const digit of next) {
        commits.push(digit)
        composer.push(digit)
      }
      const final = composer.tick(now)
      if (final) finals.push(final)
      now += 40
    }
  }

  return { tracker, composer, commits, finals }
}

describe('number sequences', () => {
  it('test 1: 1 then 2 produces 12', () => {
    const { commits, finals } = drive([
      { digit: 1, ms: 400 },
      { digit: 2, ms: 400 },
      { digit: null, ms: 1600 },
    ])
    expect(commits.map((entry) => entry.digit)).toEqual([1, 2])
    expect(finals).toHaveLength(1)
    expect(finals[0]!.text).toBe('12')
  })

  it('test 2: 1 then 2 then 3 produces 123', () => {
    const { finals } = drive([
      { digit: 1, ms: 400 },
      { digit: 2, ms: 400 },
      { digit: 3, ms: 400 },
      { digit: null, ms: 1600 },
    ])
    expect(finals).toHaveLength(1)
    expect(finals[0]!.text).toBe('123')
  })

  it('test 3: 2 then 0 then 5 produces 205', () => {
    const { commits, finals } = drive([
      { digit: 2, ms: 400 },
      { digit: 0, ms: 400 },
      { digit: 5, ms: 400 },
      { digit: null, ms: 1600 },
    ])
    expect(commits.map((entry) => entry.digit)).toEqual([2, 0, 5])
    expect(finals[0]!.text).toBe('205')
  })

  it('test 4: holding 1 for four seconds produces one digit and one event', () => {
    const { commits, finals } = drive([{ digit: 1, ms: 4000 }])
    expect(commits).toHaveLength(1)
    expect(finals).toHaveLength(1)
    expect(finals[0]!.text).toBe('1')
  })

  it('test 5: small flicker between 1 and 2 does not duplicate digits', () => {
    const flicker: Step[] = []
    for (let index = 0; index < 8; index += 1) {
      flicker.push({ digit: index % 2 === 0 ? 1 : 2, ms: 100 })
    }
    const { commits, finals } = drive([...flicker, { digit: 2, ms: 400 }, { digit: null, ms: 1600 }])
    expect(commits).toHaveLength(1)
    expect(commits[0]!.digit).toBe(2)
    expect(finals[0]!.text).toBe('2')
  })

  it('test 6: a real pose change appends the next digit', () => {
    const { commits } = drive([
      { digit: 4, ms: 400 },
      { digit: 7, ms: 400 },
    ])
    expect(commits.map((entry) => entry.digit)).toEqual([4, 7])
  })

  it('test 7: backspace removes the final digit and reopens the number', () => {
    const composer = new NumberSequenceComposer()
    composer.push(commit(1, 100))
    composer.push(commit(2, 200))
    composer.push(commit(3, 300))
    expect(composer.text).toBe('123')

    composer.backspace(400)
    expect(composer.text).toBe('12')
    expect(composer.snapshot(400).finalised).toBe(false)
    expect(composer.tick(1500)).toBeNull()
    expect(composer.tick(2000)?.text).toBe('12')
  })

  it('test 8: a completed number is finalised once and is not repeated', () => {
    const composer = new NumberSequenceComposer({ ...defaultSequenceOptions, timeoutMs: 500 })
    composer.push(commit(1, 0))
    expect(composer.tick(400)).toBeNull()
    const final = composer.tick(600)
    expect(final?.text).toBe('1')
    expect(composer.tick(5000)).toBeNull()
    expect(composer.snapshot(5000).finalised).toBe(true)
  })

  it('never finalises on its own in manual-confirm mode', () => {
    const composer = new NumberSequenceComposer({
      ...defaultSequenceOptions,
      manualConfirm: true,
    })
    composer.push(commit(9, 0))
    expect(composer.tick(60_000)).toBeNull()
    expect(composer.confirm(60_001)?.text).toBe('9')
    expect(composer.confirm(60_002)).toBeNull()
  })

  it('test 9: an unknown or missing hand is never zero', () => {
    const tracker = new DigitEventTracker()
    const unknownZero: TwoHandNumbers = {
      left: reading('left', 0, false, 0.9),
      right: reading('right', null),
      bothKnown: false,
    }
    for (let now = 0; now <= 2000; now += 40) {
      expect(tracker.update(unknownZero, now)).toEqual([])
      expect(tracker.update(rightHand(null), now)).toEqual([])
    }

    const composer = new NumberSequenceComposer()
    expect(composer.snapshot(0).digits).toEqual([])
    expect(composer.tick(5000)).toBeNull()
  })

  it('ignores a second hand while one hand owns the sequence', () => {
    const tracker = new DigitEventTracker()
    const both = (left: number, right: number): TwoHandNumbers => ({
      left: reading('left', left),
      right: reading('right', right),
      bothKnown: true,
    })
    const commits: DigitCommit[] = []
    for (let now = 0; now <= 2000; now += 40) {
      commits.push(...tracker.update(both(5, 1), now))
    }
    // The right hand wins the deterministic tie-break and is latched.
    expect(commits.map((entry) => entry.digit)).toEqual([1])
    expect(commits[0]!.slot).toBe('right')

    // The left hand changing pose cannot inject a digit into the same number.
    for (let now = 2040; now <= 4000; now += 40) {
      commits.push(...tracker.update(both(2, 1), now))
    }
    expect(commits).toHaveLength(1)
  })

  it('requires a release before the same digit can repeat', () => {
    const { commits, finals } = drive([
      { digit: 1, ms: 400 },
      { digit: null, ms: 400 },
      { digit: 1, ms: 400 },
      { digit: null, ms: 1600 },
    ])
    expect(commits.map((entry) => entry.digit)).toEqual([1, 1])
    expect(finals[0]!.text).toBe('11')
  })

  it('speaks the whole number or the digits according to the setting', () => {
    const whole = new NumberSequenceComposer({ ...defaultSequenceOptions, speechFormat: 'whole' })
    whole.push(commit(1, 0))
    whole.push(commit(2, 10))
    expect(whole.confirm(20)?.speechText).toBe('12')

    const digits = new NumberSequenceComposer({
      ...defaultSequenceOptions,
      speechFormat: 'digits',
    })
    digits.push(commit(1, 0))
    digits.push(commit(2, 10))
    expect(digits.confirm(20)?.speechText).toBe('1 2')

    const event = {
      id: 'evt',
      key: 'sequence:seq_1:12',
      text: '12',
      speechText: '1 2',
      confidence: 0.9,
      source: 'number-sequence' as const,
      hands: ['right' as const],
      startedAt: 0,
      committedAt: 20,
      durationMs: 20,
    }
    expect(eventToSpeech(event, 'word', { lang: 'en' }).text).toBe('1 2')
  })

  it('keeps sequences separate from the two-hand number composer', () => {
    // The sequence buffer is digits only; it has no operation and never adds.
    const composer = new NumberSequenceComposer()
    composer.push(commit(5, 0))
    composer.push(commit(2, 10))
    const final = composer.confirm(20)
    expect(final?.text).toBe('52')
    expect(final?.text).not.toBe('7')
  })
})
