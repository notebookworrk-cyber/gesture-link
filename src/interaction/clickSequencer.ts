/**
 * Temporal click detection for the hand mouse.
 *
 * A single MediaPipe frame is far too noisy to call a click. This sequencer
 * requires the mouse posture (index and middle extended) to be held briefly,
 * then a deliberate single-finger flex, then a release.
 *
 * The click is emitted as soon as the press is confirmed. It is NOT held back
 * for a double-click window: deferring every interaction made the product feel
 * laggy on a slow laptop. A second press inside the window is emitted as one
 * double click, and the consumer replaces the first action instead of applying
 * two toggles. Cursor movement never waits for click classification.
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
  /** Window in which a second press becomes a double click. */
  doubleMs?: number
  /** No new click is accepted for this long after a double click. */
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
  private lastLeftAt = 0
  private cooldownUntil = 0

  constructor(options: ClickSequencerOptions = {}) {
    this.options = { ...DEFAULTS, ...options }
  }

  /** Re-reads the double-click window when the user changes it. */
  setStrokeWindow(value: number): void {
    if (!Number.isFinite(value)) return
    this.options.doubleMs = Math.max(80, Math.min(1200, value))
  }

  /** True while the mouse posture is latched, which gates canvas ink. */
  get armed(): boolean {
    return this.active
  }

  /**
   * No click is ever deferred, so there is never a pending click. Kept for
   * callers and diagnostics that display sequencing state.
   */
  get pendingClick(): boolean {
    return false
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
    this.lastLeftAt = 0
    this.cooldownUntil = 0
  }

  /**
   * Consumes one frame and returns the clicks it completed.
   *
   * `allowArm` is false while the hand is holding the physical pen or the
   * camera has lost the hand. The finger latches are still updated so a finger
   * that is already flexed cannot produce a click the moment arming returns.
   */
  step(input: ClickInput, now: number, allowArm = true): ClickEvent[] {
    const events: ClickEvent[] = []
    const posture = !input.indexDown && !input.middleDown
    // A finger must be seen extended again before it can produce another click.
    if (!input.indexDown) this.indexReleased = true
    if (!input.middleDown) this.middleReleased = true

    if (!allowArm) {
      this.active = false
      this.wasPosture = posture
      this.postureSince = 0
      this.indexFlexAt = null
      this.middleFlexAt = null
      this.indexFired = false
      this.middleFired = false
      return events
    }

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
          events.push(this.registerLeft(now))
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

    return events
  }

  /**
   * A confirmed left press is reported immediately. A second press inside the
   * double-click window is reported as one double click, so the consumer can
   * replace the first action rather than applying two toggles.
   */
  private registerLeft(now: number): ClickEvent {
    const double = this.lastLeftAt > 0 && now - this.lastLeftAt <= this.options.doubleMs
    if (double) {
      this.lastLeftAt = 0
      this.cooldownUntil = now + this.options.cooldownMs
      return { button: 'left', count: 2, at: now }
    }
    this.lastLeftAt = now
    return { button: 'left', count: 1, at: now }
  }
}
