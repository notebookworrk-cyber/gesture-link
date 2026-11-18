import type { NumberReading, TwoHandNumbers } from './NumberRecognizer'
import type { HandSlot } from './types'

export interface DigitTrackerOptions {
  /** How long one digit pose must be held before it becomes a digit event. */
  stabilityMs: number
  /** How long the hand must be absent before the same digit can repeat. */
  releaseMs: number
  /** Digits below this confidence are treated as unread. */
  minConfidence: number
  /** When off, a held digit may repeat. It should normally stay on. */
  duplicateSuppression: boolean
}

export const defaultDigitTrackerOptions: DigitTrackerOptions = {
  stabilityMs: 260,
  releaseMs: 220,
  minConfidence: 0.45,
  duplicateSuppression: true,
}

/** A digit that survived the hold rule. It is not a recognition event yet. */
export interface DigitCommit {
  id: string
  digit: number
  slot: HandSlot
  at: number
  confidence: number
  heldMs: number
}

export interface DigitTrackerState {
  /** Hand currently owning the sequence, null while none is latched. */
  slot: HandSlot | null
  /** Digit being held, whether or not it has committed. */
  digit: number | null
  /** 0..1 progress toward the stability threshold. */
  progress: number
  /** True once a real release re-armed the current hand. */
  released: boolean
  lastCommitted: number | null
}

/**
 * Converts stabilised per-hand number readings into discrete digit events.
 *
 * This is deliberately stricter than the per-frame number panel:
 * - one held digit commits exactly once;
 * - repeating the same digit requires the hand to be released first;
 * - a different digit is accepted as a transition without a long pause;
 * - a hand that disappears is never read as zero;
 * - a second hand cannot inject digits while one hand owns the sequence.
 */
export class DigitEventTracker {
  private options: DigitTrackerOptions
  private activeSlot: HandSlot | null = null
  private pendingSlot: HandSlot | null = null
  private pendingDigit: number | null = null
  private pendingSince = 0
  private missingSince: number | null = null
  private lastCommitted: number | null = null
  private released = true
  private progress = 0
  private counter = 0

  constructor(options: DigitTrackerOptions = defaultDigitTrackerOptions) {
    this.options = { ...options }
  }

  configure(options: Partial<DigitTrackerOptions>): void {
    this.options = { ...this.options, ...options }
  }

  update(numbers: TwoHandNumbers, now: number): DigitCommit[] {
    const choice = this.choose(numbers)

    if (!choice) {
      // Hold the latched hand through a short dropout. Only a real absence
      // longer than releaseMs re-arms the same digit.
      if (this.activeSlot !== null) {
        this.missingSince ??= now
        if (now - this.missingSince >= this.options.releaseMs) {
          this.activeSlot = null
          this.pendingSlot = null
          this.pendingDigit = null
          this.pendingSince = 0
          this.missingSince = null
          this.released = true
        }
      }
      this.progress = 0
      return []
    }

    this.missingSince = null
    const digit = choice.reading.value
    if (digit === null) {
      this.progress = 0
      return []
    }

    if (this.pendingSlot !== choice.slot || this.pendingDigit !== digit) {
      this.pendingSlot = choice.slot
      this.pendingDigit = digit
      this.pendingSince = now
    }

    const heldMs = now - this.pendingSince
    this.progress =
      this.options.stabilityMs <= 0
        ? 1
        : Math.min(1, Math.max(0, heldMs / this.options.stabilityMs))

    const changed = digit !== this.lastCommitted
    const mayRepeat = !this.options.duplicateSuppression || this.released

    if (heldMs < this.options.stabilityMs || (!changed && !mayRepeat)) {
      return []
    }

    const commit: DigitCommit = {
      id: `dg_${now.toString(36)}_${(this.counter += 1).toString(36)}`,
      digit,
      slot: choice.slot,
      at: now,
      confidence: Math.max(0, Math.min(1, choice.reading.confidence)),
      heldMs,
    }

    this.activeSlot = choice.slot
    this.lastCommitted = digit
    this.released = false
    // Restart the progress meter; the committed digit itself will not repeat
    // until either the pose changes or the hand is released.
    this.pendingSince = now
    this.progress = 0
    return [commit]
  }

  reset(): void {
    this.activeSlot = null
    this.pendingSlot = null
    this.pendingDigit = null
    this.pendingSince = 0
    this.missingSince = null
    this.lastCommitted = null
    this.released = true
    this.progress = 0
  }

  get state(): DigitTrackerState {
    return {
      slot: this.activeSlot ?? this.pendingSlot,
      digit: this.pendingDigit,
      progress: this.progress,
      released: this.released,
      lastCommitted: this.lastCommitted,
    }
  }

  private choose(
    numbers: TwoHandNumbers,
  ): { slot: HandSlot; reading: NumberReading } | null {
    const left = usable(numbers.left, this.options.minConfidence)
    const right = usable(numbers.right, this.options.minConfidence)

    // One latched hand owns the sequence until it is released. This stops a
    // second hand from interleaving digits into the same number.
    if (this.activeSlot !== null) {
      const active = this.activeSlot === 'left' ? left : right
      return active ? { slot: this.activeSlot, reading: active } : null
    }

    if (left && right) {
      // Deterministic tie-break: prefer the hand the reader already preferred
      // in single-hand modes, never the detection order from the model.
      return { slot: 'right', reading: right }
    }
    if (right) return { slot: 'right', reading: right }
    if (left) return { slot: 'left', reading: left }
    return null
  }
}

function usable(reading: NumberReading, minConfidence: number): NumberReading | null {
  if (!reading.known || reading.value === null) return null
  if (reading.confidence < minConfidence) return null
  return reading
}
