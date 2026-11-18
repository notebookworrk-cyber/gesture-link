export interface WaveOptions {
  /** Smallest horizontal excursion, in shoulder-width units, that can count. */
  minAmplitude: number
  /** Direction changes needed for one wave. Two means left-right-left. */
  minReversals: number
  /** Only movement inside this window is considered. */
  windowMs: number
  /** Minimum gap between two committed waves. */
  cooldownMs: number
  /** Frame-to-frame noise floor; smaller deltas are ignored. */
  noise: number
}

export const defaultWaveOptions: WaveOptions = {
  minAmplitude: 0.06,
  minReversals: 2,
  windowMs: 1400,
  cooldownMs: 1500,
  noise: 0.004,
}

export interface WaveInput {
  at: number
  /** True only while the hand is actually showing an open palm. */
  open: boolean
  /** Horizontal position in shoulder-width units, null without a hand. */
  x: number | null
  /** MediaPipe handedness score for the hand, 0..1. */
  score: number
}

export interface WaveFire {
  at: number
  reversals: number
  span: number
  /** Derived from landmark confidence and measured amplitude, not a model. */
  confidence: number
}

export interface WaveState {
  open: boolean
  reversals: number
  span: number
  /** 0..1 progress toward a complete wave. */
  progress: number
  coolingDown: boolean
  lastFiredAt: number | null
}

/**
 * Detects a real wave: an open palm sweeping horizontally at least twice.
 *
 * A stationary open palm never fires, vertical movement never fires, and a
 * single sweep is not enough. The detector only reports one completion per
 * movement and then enforces the gesture cooldown.
 */
export class WaveDetector {
  private options: WaveOptions
  private samples: Array<{ at: number; x: number }> = []
  private direction = 0
  private reversals = 0
  private lastFiredAt: number | null = null
  private open = false

  constructor(options: WaveOptions = defaultWaveOptions) {
    this.options = { ...options }
  }

  configure(options: Partial<WaveOptions>): void {
    this.options = { ...this.options, ...options }
  }

  update(input: WaveInput): { fired: WaveFire | null; state: WaveState } {
    this.open = input.open && input.x !== null

    if (!this.open) {
      this.clearMovement()
      return { fired: null, state: this.state(input.at) }
    }

    const x = input.x as number
    const previous = this.samples[this.samples.length - 1]
    if (previous && Math.abs(x - previous.x) >= this.options.noise) {
      const direction = x > previous.x ? 1 : -1
      if (this.direction !== 0 && direction !== this.direction) this.reversals += 1
      this.direction = direction
    }

    this.samples.push({ at: input.at, x })
    this.samples = this.samples.filter(
      (sample) => input.at - sample.at <= this.options.windowMs,
    )

    const xs = this.samples.map((sample) => sample.x)
    const span = xs.length === 0 ? 0 : Math.max(...xs) - Math.min(...xs)
    const coolingDown =
      this.lastFiredAt !== null && input.at - this.lastFiredAt < this.options.cooldownMs

    if (
      !coolingDown &&
      this.reversals >= this.options.minReversals &&
      span >= this.options.minAmplitude
    ) {
      const quality = Math.min(
        1,
        span / Math.max(this.options.minAmplitude * 1.6, 0.0001),
      )
      const confidence = Math.max(
        0,
        Math.min(1, input.score) * (0.55 + 0.45 * quality),
      )
      const fired: WaveFire = {
        at: input.at,
        reversals: this.reversals,
        span,
        confidence,
      }
      this.lastFiredAt = input.at
      this.clearMovement()
      return { fired, state: this.state(input.at) }
    }

    return { fired: null, state: this.state(input.at) }
  }

  reset(): void {
    this.clearMovement()
    this.lastFiredAt = null
    this.open = false
  }

  get stateValue(): WaveState {
    return this.state(0)
  }

  private state(at: number): WaveState {
    const xs = this.samples.map((sample) => sample.x)
    const span = xs.length === 0 ? 0 : Math.max(...xs) - Math.min(...xs)
    const reversalProgress = Math.min(
      1,
      this.reversals / Math.max(1, this.options.minReversals),
    )
    const spanProgress = Math.min(
      1,
      span / Math.max(this.options.minAmplitude, 0.0001),
    )
    const coolingDown =
      this.lastFiredAt !== null && at > 0 && at - this.lastFiredAt < this.options.cooldownMs
    return {
      open: this.open,
      reversals: this.reversals,
      span,
      progress: this.open ? reversalProgress * spanProgress : 0,
      coolingDown,
      lastFiredAt: this.lastFiredAt,
    }
  }

  private clearMovement(): void {
    this.samples = []
    this.direction = 0
    this.reversals = 0
  }
}
