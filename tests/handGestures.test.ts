import { describe, expect, it } from 'vitest'
import {
  HandGestureRecognizer,
  EMPTY_GESTURE_STATE,
  type GestureCompletion,
} from '@/gestures/HandGestureRecognizer'
import { builtinGestures, type GestureDefinition } from '@/gestures/definitions'
import type { HandSlot, RecognitionCandidate } from '@/recognition/types'
import { makeReading } from './helpers/recognition'

const OPEN: Parameters<typeof makeReading>[2] = [
  'thumb',
  'index',
  'middle',
  'ring',
  'pinky',
]

/** One open palm at a given horizontal position. */
const openPalm = (x: number, y = 0.5) => makeReading('hand-1', 'Right', OPEN, { x, y })

const HELLO = builtinGestures.find((gesture) => gesture.id === 'hello')!
const HELP = builtinGestures.find((gesture) => gesture.id === 'help')!

const help = (patch: Partial<GestureDefinition> = {}): GestureDefinition => ({
  ...HELP,
  labelId: 'lbl-help',
  ...patch,
})

interface Result {
  completions: GestureCompletion[]
  candidates: RecognitionCandidate[]
  firedStates: boolean[]
}

/**
 * Feeds a fixed horizontal path at 40 ms per frame, the same cadence the
 * reader uses. A wave is open palm â†’ right â†’ left â†’ right.
 */
function drive(
  recognizer: HandGestureRecognizer,
  xs: number[],
  options: {
    startAt?: number
    stepMs?: number
    slot?: HandSlot | null
    prediction?: { labelId: string; name: string; confidence: number } | null
    vertical?: number[]
    handsVisible?: number
  } = {},
): Result {
  const {
    startAt = 0,
    stepMs = 40,
    slot = 'right',
    prediction = null,
    handsVisible = 1,
  } = options
  const completions: GestureCompletion[] = []
  const candidates: RecognitionCandidate[] = []
  const firedStates: boolean[] = []

  xs.forEach((x, index) => {
    const y = options.vertical ? (options.vertical[index] ?? 0.5) : 0.5
    const result = recognizer.update({
      at: startAt + index * stepMs,
      hand: openPalm(x, y),
      slot,
      handsVisible,
      prediction,
    })
    if (result.completed) completions.push(result.completed)
    if (result.candidate) candidates.push(result.candidate)
    if (result.state.coolingDown) firedStates.push(true)
  })

  return { completions, candidates, firedStates }
}

/** Right, left, right: two direction changes and a wide span. */
const WAVE_X = [0.4, 0.45, 0.5, 0.55, 0.6, 0.55, 0.5, 0.45, 0.4, 0.45, 0.5, 0.55]

describe('hand gestures', () => {
  it('never fires HELLO from a still open palm', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure(builtinGestures)
    const result = drive(recognizer, new Array(40).fill(0.5))
    expect(result.completions).toHaveLength(0)
    expect(result.candidates).toHaveLength(0)
    expect(recognizer.current.openPalm).toBe(true)
    expect(recognizer.current.waveProgress).toBe(0)
  })

  it('never fires HELLO from vertical movement alone', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure(builtinGestures)
    const vertical = Array.from({ length: 30 }, (_, index) => 0.3 + (index % 10) * 0.04)
    const result = drive(recognizer, new Array(30).fill(0.5), { vertical })
    expect(result.completions).toHaveLength(0)
    expect(result.candidates).toHaveLength(0)
  })

  it('fires exactly one HELLO for a complete horizontal wave', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure(builtinGestures)
    const result = drive(recognizer, WAVE_X)
    expect(result.completions).toHaveLength(1)
    expect(result.completions[0]!.definition.id).toBe('hello')
    expect(result.completions[0]!.confidence).toBeGreaterThan(0)
    expect(result.candidates).toHaveLength(0)
  })

  it('enforces the HELLO cooldown before a second wave can fire', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure(builtinGestures)
    const first = drive(recognizer, WAVE_X)
    expect(first.completions).toHaveLength(1)

    // A second complete wave inside the 1.5 s cooldown is ignored.
    const inside = drive(recognizer, WAVE_X, { startAt: 500 })
    expect(inside.completions).toHaveLength(0)
    expect(inside.firedStates).toContain(true)

    // Lowering the hand clears the movement, and after the cooldown the same
    // wave is accepted again.
    recognizer.update({ at: 2000, hand: null, slot: null, handsVisible: 0, prediction: null })
    const after = drive(recognizer, WAVE_X, { startAt: 3000 })
    expect(after.completions).toHaveLength(1)
  })

  it('does not fire a disabled HELLO', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure([{ ...HELLO, enabled: false }, help()])
    const result = drive(recognizer, WAVE_X)
    expect(result.completions).toHaveLength(0)
    expect(recognizer.current.matched).toBeNull()
  })

  it('emits a bound static gesture above its threshold', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure([HELLO, help({ minConfidence: 0.55 })])
    const result = drive(recognizer, [0.5, 0.5, 0.5, 0.5], {
      prediction: { labelId: 'lbl-help', name: 'HELP', confidence: 0.72 },
    })
    expect(result.completions).toHaveLength(0)
    expect(result.candidates.length).toBeGreaterThan(0)
    expect(result.candidates[0]!.key).toBe('gesture:help:lbl-help')
    expect(result.candidates[0]!.text).toBe('HELP')
    expect(result.candidates[0]!.hands).toEqual(['right'])
  })

  it('rejects a prediction below the gesture threshold', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure([HELLO, help({ minConfidence: 0.55 })])
    const result = drive(recognizer, [0.5, 0.5, 0.5], {
      prediction: { labelId: 'lbl-help', name: 'HELP', confidence: 0.4 },
    })
    expect(result.candidates).toHaveLength(0)
  })

  it('never fires a gesture without a bound label', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure([HELLO, help({ labelId: null })])
    const result = drive(recognizer, [0.5, 0.5, 0.5], {
      prediction: { labelId: 'lbl-help', name: 'HELP', confidence: 0.99 },
    })
    expect(result.candidates).toHaveLength(0)
    expect(recognizer.current.matched).toBeNull()
  })

  it('ignores a label bound to HELLO so a wave cannot double-fire', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure([{ ...HELLO, labelId: 'lbl-hello' }, help()])
    const result = drive(recognizer, [0.5, 0.5, 0.5], {
      prediction: { labelId: 'lbl-hello', name: 'HELLO', confidence: 0.99 },
    })
    expect(result.candidates).toHaveLength(0)

    // The geometric wave still owns HELLO.
    const wave = drive(recognizer, WAVE_X)
    expect(wave.completions).toHaveLength(1)
    expect(wave.completions[0]!.definition.id).toBe('hello')
  })

  it('honours a committed cooldown for a custom gesture', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure([HELLO, help({ minConfidence: 0.5, cooldownMs: 1000 })])
    const prediction = { labelId: 'lbl-help', name: 'HELP', confidence: 0.9 }

    const first = recognizer.update({
      at: 0,
      hand: openPalm(0.5),
      slot: 'right',
      handsVisible: 1,
      prediction,
    })
    expect(first.candidate).not.toBeNull()
    recognizer.noteCommitted('help', 0)

    const blocked = recognizer.update({
      at: 400,
      hand: openPalm(0.5),
      slot: 'right',
      handsVisible: 1,
      prediction,
    })
    expect(blocked.candidate).toBeNull()
    expect(blocked.state.coolingDown).toBe(true)

    const allowed = recognizer.update({
      at: 1200,
      hand: openPalm(0.5),
      slot: 'right',
      handsVisible: 1,
      prediction,
    })
    expect(allowed.candidate).not.toBeNull()
  })

  it('does not fire a two-hand gesture when only one hand is visible', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure([HELLO, help({ hands: 2, minConfidence: 0.5 })])
    const prediction = { labelId: 'lbl-help', name: 'HELP', confidence: 0.9 }

    const oneHand = drive(recognizer, [0.5, 0.5, 0.5], { prediction, handsVisible: 1 })
    expect(oneHand.candidates).toHaveLength(0)

    const twoHands = drive(recognizer, [0.5, 0.5, 0.5], { prediction, handsVisible: 2 })
    expect(twoHands.candidates.length).toBeGreaterThan(0)
  })

  it('drops its state on reset', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure(builtinGestures)
    drive(recognizer, WAVE_X)
    expect(recognizer.current.matched).not.toBeNull()
    recognizer.reset()
    expect(recognizer.current).toEqual(EMPTY_GESTURE_STATE)

    // A wave right after a reset is not blocked by the old cooldown.
    const result = drive(recognizer, WAVE_X)
    expect(result.completions).toHaveLength(1)
  })
})

describe('gesture motion input', () => {
  it('reports no palm and no gesture without a hand', () => {
    const recognizer = new HandGestureRecognizer()
    recognizer.configure(builtinGestures)
    const result = recognizer.update({ at: 0, hand: null, slot: null, handsVisible: 0, prediction: null })
    expect(result.completed).toBeNull()
    expect(result.candidate).toBeNull()
    expect(result.state.openPalm).toBe(false)
  })
})
