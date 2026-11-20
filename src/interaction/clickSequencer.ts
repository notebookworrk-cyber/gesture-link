/**
 * Temporal click detection for the hand mouse.
 *
 * A single MediaPipe frame is far too noisy to call a click. This sequencer
 * requires a posture (index and middle extended) to be held briefly, then a
 * deliberate single-finger flex, then a release. It also owns the double-click
 * window, so a double click can never arrive as two independent toggles.
 */

export interface ClickInput {
  /** True while the index finger is curled. */
  indexDown: boolean
  /** True while the middle finger is curled. */
  middleDown: boolean
}

export interface ClickEvent {
  button: 'left' | 'right'
  count: 1 | 2
  /** Timestamp of the click that completed the gesture. */
  at: number
}

export interface ClickSequencerOptions {
  /** Posture must be held this long before a click can register. */
  armMs?: number
  /** A flex must persist this long to count. */
  pressMs?: number
  /** Window in which a second left click becomes a double click. */
  doubleMs?: number
  /** No new click is accepted for this long after one is emitted. */
  cooldownMs?: number
}

const DEFAULTS: Required<ClickSequencerOptions> = {
  armMs: 90,
  pressMs: 55,
  doubleMs: 260,
  cooldownMs: 380,
}

export class ClickSequencer {
  private readonly options: Required<ClickSequencerOptions>
  private active = false
  private wasPosture = false
  private postureSince = 0
  private indexFlexAt: number | null = null
  private middleFlexAt: number | null = null
  private indexFired = false
  private middleFired = false
  private indexReleased = true
  private middleReleased = true
  private pending: { at: number } | null = null
  private cooldownUntil = 0

  constructor(options: ClickSequencerOptions = {}) {
    this.options = { ...DEFAULTS, ...options }
  }

  /** Re-reads the double-click window when the user changes it. */
  setStrokeWindow(value: number): void {
    if (!Number.isFinite(value)) return
    this.options.doubleMs = Math.max(80, Math.min(1200, value))
  }

  /** True while the mouse posture is latched, which gates drawing. */
  get armed(): boolean {
    return this.active
  }

  /** True while a single click is waiting to become a double click. */
  get pendingClick(): boolean {
    return this.pending !== null
  }

  reset(): void {
    this.active = false
    this.wasPosture = false
    this.postureSince = 0
    this.indexFlexAt = null
    this.middleFlexAt = null
    this.indexFired = false
    this.middleFired = false
    this.indexReleased = true
    this.middleReleased = true
    this.pending = null
    this.cooldownUntil = 0
  }

  /**
   * Consumes one frame and returns the clicks it completed. The pending single
   * click is released once the double-click window has elapsed, so callers must
   * keep calling `step` even when the hand is still.
   */
  step(input: ClickInput, now: number): ClickEvent[] {
    const events: ClickEvent[] = []
    const posture = !input.indexDown && !input.middleDown
    // A finger must be seen extended again before it can produce another click.
    if (!input.indexDown) this.indexReleased = true
    if (!input.middleDown) this.middleReleased = true

    if (posture) {
      if (!this.wasPosture) this.postureSince = now
      if (!this.active && now - this.postureSince >= this.options.armMs) this.active = true
    } else {
      this.postureSince = 0
      // A fist is not a click, and it disarms until the posture returns.
      if (input.indexDown && input.middleDown) this.active = false
    }
    this.wasPosture = posture

    if (this.active && now >= this.cooldownUntil) {
      if (input.indexDown && !input.middleDown) {
        if (this.indexFlexAt === null && this.indexReleased) this.indexFlexAt = now
        if (
          !this.indexFired &&
          this.indexFlexAt !== null &&
          now - this.indexFlexAt >= this.options.pressMs
        ) {
          this.indexFired = true
          this.indexReleased = false
          events.push(...this.registerLeft(now))
        }
      } else {
        this.indexFlexAt = null
        this.indexFired = false
      }

      if (input.middleDown && !input.indexDown) {
        if (this.middleFlexAt === null && this.middleReleased) this.middleFlexAt = now
        if (
          !this.middleFired &&
          this.middleFlexAt !== null &&
          now - this.middleFlexAt >= this.options.pressMs
        ) {
          this.middleFired = true
          this.middleReleased = false
          this.cooldownUntil = now + this.options.cooldownMs
          events.push({ button: 'right', count: 1, at: now })
        }
      } else {
        this.middleFlexAt = null
        this.middleFired = false
      }
    } else {
      this.indexFlexAt = null
      this.middleFlexAt = null
      this.indexFired = false
      this.middleFired = false
    }

    // A pending single may only resolve once the finger has actually been seen
    // released; resolving during a long hold would duplicate the press.
    if (this.pending && this.indexReleased && now - this.pending.at >= this.options.doubleMs) {
      events.push({ button: 'left', count: 1, at: this.pending.at })
      this.pending = null
      this.cooldownUntil = now + this.options.cooldownMs
    }

    return events
  }

  /**
   * A completed left press is recorded, not emitted immediately. The single
   * click is released when the double-click window expires; a second press
   * inside that window becomes one double click. This prevents a held finger
   * from producing both an immediate click and a late duplicate.
   */
  private registerLeft(now: number): ClickEvent[] {
    const events: ClickEvent[] = []
    if (this.pending) {
      if (now - this.pending.at < this.options.doubleMs) {
        this.pending = null
        this.cooldownUntil = now + this.options.cooldownMs
        events.push({ button: 'left', count: 2, at: now })
        return events
      }
      events.push({ button: 'left', count: 1, at: this.pending.at })
    }
    this.pending = { at: now }
    return events
  }
}
