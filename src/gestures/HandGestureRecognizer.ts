import type { HandSlot, RecognitionCandidate } from '@/recognition/types'
import { countFingers } from '@/signs/reader'
import type { HandReading } from '@/vision/types'
import { HELLO_ID, type GestureDefinition } from './definitions'
import { WaveDetector, defaultWaveOptions, type WaveFire } from './WaveDetector'

export interface GesturePrediction {
  labelId: string
  name: string
  confidence: number
}

export interface GestureInput {
  at: number
  hand: HandReading | null
  slot: HandSlot | null
  /** Hands currently visible. A gesture that needs two hands cannot fire with one. */
  handsVisible: number
  /** Window-model prediction for this frame, null until the buffer is full. */
  prediction: GesturePrediction | null
}

export interface GestureCompletion {
  definition: GestureDefinition
  confidence: number
  wave: WaveFire | null
}

export interface GestureRecognitionState {
  openPalm: boolean
  waveProgress: number
  waveReversals: number
  coolingDown: boolean
  matched: GestureDefinition | null
  matchedConfidence: number
}

const EMPTY_GESTURE_STATE: GestureRecognitionState = {
  openPalm: false,
  waveProgress: 0,
  waveReversals: 0,
  coolingDown: false,
  matched: null,
  matchedConfidence: 0,
}
export { EMPTY_GESTURE_STATE }

/**
 * Turns a hand plus a trained window prediction into gesture candidates.
 *
 * HELLO is dynamic and geometric: the hand must stay open while it sweeps
 * horizontally, and the completion is a single discrete event. Every other
 * gesture must be bound to a trained label; an unbound definition never
 * fires. A per-gesture cooldown is applied after a commit, on top of the
 * event pipeline's release rule.
 */
export class HandGestureRecognizer {
  private definitions: GestureDefinition[] = []
  private readonly wave = new WaveDetector()
  private readonly lastCommitted = new Map<string, number>()
  private lastMatch: { definition: GestureDefinition; confidence: number } | null = null
  private state: GestureRecognitionState = EMPTY_GESTURE_STATE

  configure(definitions: GestureDefinition[]): void {
    this.definitions = definitions
    const hello = definitions.find((definition) => definition.id === HELLO_ID)
    this.wave.configure({
      ...defaultWaveOptions,
      cooldownMs: hello?.cooldownMs ?? defaultWaveOptions.cooldownMs,
    })
  }

  /** Called by the reader when a gesture event actually commits. */
  noteCommitted(gestureId: string, at: number): void {
    this.lastCommitted.set(gestureId, at)
  }

  update(input: GestureInput): {
    candidate: RecognitionCandidate | null
    completed: GestureCompletion | null
    state: GestureRecognitionState
  } {
    const hand = input.hand
    const openPalm = hand !== null && isOpenPalm(hand)
    const wave = this.wave.update({
      at: input.at,
      open: openPalm,
      x: hand ? palmX(hand) : null,
      score: hand?.score ?? 0,
    })

    let completed: GestureCompletion | null = null
    const hello = this.definitions.find(
      (definition) => definition.id === HELLO_ID && definition.enabled,
    )
    if (wave.fired && hello && !this.inCooldown(hello, input.at)) {
      completed = { definition: hello, confidence: wave.fired.confidence, wave: wave.fired }
      this.noteCommitted(hello.id, input.at)
    }

    let candidate: RecognitionCandidate | null = null
    let matched: GestureDefinition | null = null
    if (input.prediction && input.slot) {
      const definition = this.definitions.find(
        (entry) => entry.enabled && entry.labelId === input.prediction!.labelId,
      )
      // HELLO is wave-only even if a label was bound, so it cannot fire twice.
      if (
        definition &&
        definition.id !== HELLO_ID &&
        input.handsVisible >= definition.hands &&
        input.prediction.confidence >= definition.minConfidence &&
        !this.inCooldown(definition, input.at)
      ) {
        matched = definition
        candidate = {
          key: `gesture:${definition.id}:${input.prediction.labelId}`,
          text: definition.text || definition.name,
          confidence: input.prediction.confidence,
          source: 'gesture',
          hands: [input.slot],
        }
      }
    }

    // The panel keeps showing the gesture that just fired instead of flashing
    // it for a single frame. It clears when the hand leaves the frame.
    if (!hand) {
      this.lastMatch = null
    } else if (candidate && matched) {
      this.lastMatch = { definition: matched, confidence: candidate.confidence }
    } else if (completed) {
      this.lastMatch = {
        definition: completed.definition,
        confidence: completed.confidence,
      }
    }

    this.state = {
      openPalm,
      waveProgress: wave.state.progress,
      waveReversals: wave.state.reversals,
      coolingDown: this.definitions.some((definition) =>
        this.inCooldown(definition, input.at),
      ),
      matched: this.lastMatch?.definition ?? null,
      matchedConfidence: this.lastMatch?.confidence ?? 0,
    }

    return { candidate, completed, state: this.state }
  }

  get current(): GestureRecognitionState {
    return this.state
  }

  reset(): void {
    this.lastCommitted.clear()
    this.wave.reset()
    this.lastMatch = null
    this.state = EMPTY_GESTURE_STATE
  }

  private inCooldown(definition: GestureDefinition, at: number): boolean {
    const last = this.lastCommitted.get(definition.id)
    return last !== undefined && at - last < definition.cooldownMs
  }
}

/** A wave needs an open palm, not just any hand shape. */
function isOpenPalm(hand: HandReading): boolean {
  return hand.gesture === 'open-palm' || countFingers(hand) >= 4
}

/** Horizontal position in shoulder-width units, with an image-space fallback. */
function palmX(hand: HandReading): number {
  const wrist = hand.canonical?.points[0]
  return wrist ? wrist.x : hand.palmCenter.x
}
