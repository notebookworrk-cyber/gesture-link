export interface OscillatorOptions {
  /** Smallest excursion that can complete a gesture, in signal units. */
  minAmplitude: number
  /** Direction changes needed; two means left-right-left (or up-down-up). */
  minReversals: number
  /** Movement older than this is discarded. */
  windowMs: number
  /** Deltas below this are treated as sensor noise. */
  noise: number
}

export const defaultOscillatorOptions: OscillatorOptions = {
  minAmplitude: 0.06,
  minReversals: 2,
  windowMs: 1600,
  noise: 0.003,
}

export interface OscillatorUpdate {
  fired: boolean
  reversals: number
  span: number
  /** 0..1 progress toward a complete oscillation. */
  progress: number
}

/**
 * Tracks one axis and reports a completed back-and-forth movement.
 *
 * The detector never fires on a held or one-way movement: it needs real
 * direction changes and a minimum span inside the window. On completion the
 * collected movement is cleared, so one nod cannot produce two events.
 */
export class Oscillator {
  private options: OscillatorOptions
  private samples: Array<{ at: number; value: number }> = []
  private direction = 0
  private reversals = 0

  constructor(options: OscillatorOptions = defaultOscillatorOptions) {
    this.options = { ...options }
  }

  push(value: number, at: number): OscillatorUpdate {
    const previous = this.samples[this.samples.length - 1]
    if (previous && Math.abs(value - previous.value) >= this.options.noise) {
      const direction = value > previous.value ? 1 : -1
      if (this.direction !== 0 && direction !== this.direction) this.reversals += 1
      this.direction = direction
    }

    this.samples.push({ at, value })
    this.samples = this.samples.filter(
      (sample) => at - sample.at <= this.options.windowMs,
    )

    const span = this.span()
    const complete =
      this.reversals >= this.options.minReversals &&
      span >= this.options.minAmplitude

    if (complete) {
      const update = {
        fired: true,
        reversals: this.reversals,
        span,
        progress: 1,
      }
      this.clear()
      return update
    }

    return { fired: false, reversals: this.reversals, span, progress: this.progress(span) }
  }

  reset(): void {
    this.clear()
  }

  private progress(span: number): number {
    const reversalProgress = Math.min(
      1,
      this.reversals / Math.max(1, this.options.minReversals),
    )
    const spanProgress = Math.min(1, span / Math.max(0.0001, this.options.minAmplitude))
    return reversalProgress * spanProgress
  }

  private span(): number {
    if (this.samples.length === 0) return 0
    let min = this.samples[0]!.value
    let max = min
    for (const sample of this.samples) {
      if (sample.value < min) min = sample.value
      if (sample.value > max) max = sample.value
    }
    return max - min
  }

  private clear(): void {
    this.samples = []
    this.direction = 0
    this.reversals = 0
  }
}
