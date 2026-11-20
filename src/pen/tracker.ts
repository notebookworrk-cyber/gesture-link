import { OneEuroFilter } from '@/vision/oneEuro'
import type { FrameCandidate } from './detect'
import { distance, lineDistance } from './geometry'
import type { Grip } from './grip'
import type { PenCandidate, PenPhase, PenPoint, PenReading } from './types'

export interface PenTrackerOptions {
  /** Score a candidate must reach to be accepted. */
  minConfidence?: number
  /** How long the last accepted position stays current without new pixels. */
  holdMs?: number
  /** How long after the last accepted frame tracking is declared lost. */
  lossMs?: number
  /** Consecutive accepted frames before a lost pen counts as re-acquired. */
  reacquireFrames?: number
  /** Largest centroid jump considered plausible between frames. */
  maxJump?: number
  /** 0 = raw, 1 = heavy smoothing. Maps to a One Euro cutoff. */
  smoothing?: number
}

const DEFAULTS = {
  minConfidence: 0.52,
  holdMs: 140,
  lossMs: 380,
  reacquireFrames: 3,
  maxJump: 0.45,
  smoothing: 0.5,
}

/**
 * Turns per-frame candidates into a stable pen reading.
 *
 * The rules that matter for drawing safety:
 * - a candidate must pass the hand-association gate, so a blue desk cannot
 *   become a cursor;
 * - losing the pen never produces a guessed position: the tip goes null;
 * - after a loss, three consecutive accepted frames are required before ink is
 *   allowed again, so a stroke cannot start on one noisy frame.
 */
export class PenTracker {
  private readonly options: Required<PenTrackerOptions>
  private readonly x: OneEuroFilter
  private readonly y: OneEuroFilter
  private phase: PenPhase = 'searching'
  private lastTip: PenPoint | null = null
  private lastAcceptedAt = 0
  private lastConfidence = 0
  private stableFrames = 0
  private assigned = false
  private lastAngle = 0
  private lastLength = 0

  constructor(options: PenTrackerOptions = {}) {
    this.options = { ...DEFAULTS, ...options }
    const { minCutoff, beta } = cutoffs(this.options.smoothing)
    this.x = new OneEuroFilter({ minCutoff, beta, dCutoff: 1 })
    this.y = new OneEuroFilter({ minCutoff, beta, dCutoff: 1 })
  }

  reset(): void {
    this.x.reset()
    this.y.reset()
    this.phase = 'searching'
    this.lastTip = null
    this.lastAcceptedAt = 0
    this.lastConfidence = 0
    this.stableFrames = 0
    this.assigned = false
    this.lastAngle = 0
    this.lastLength = 0
  }

  /** Re-tunes smoothing without dropping the current lock. */
  setSmoothing(smoothing: number): void {
    const { minCutoff, beta } = cutoffs(smoothing)
    this.options.smoothing = smoothing
    this.x.configure({ minCutoff, beta })
    this.y.configure({ minCutoff, beta })
  }

  /** Adjusts the acceptance threshold from settings. */
  setMinConfidence(value: number): void {
    if (!Number.isFinite(value)) return
    this.options.minConfidence = Math.max(0.2, Math.min(0.95, value))
  }

  update(candidates: FrameCandidate[], grip: Grip | null, now: number): PenReading {
    const best = this.pick(candidates, grip, now)
    const gap = this.lastAcceptedAt > 0 ? now - this.lastAcceptedAt : Number.POSITIVE_INFINITY

    if (best) {
      if (this.phase === 'lost') {
        // A fresh lock must not interpolate from a stale position.
        this.x.reset()
        this.y.reset()
      }
      this.stableFrames += 1
      const reacquiring =
        this.phase === 'lost' ||
        this.phase === 'searching' ||
        this.phase === 'reacquiring' ||
        gap > this.options.holdMs

      if (reacquiring && this.stableFrames < this.options.reacquireFrames) {
        this.phase = 'reacquiring'
      } else {
        this.phase = 'tracking'
      }

      this.lastAcceptedAt = now
      this.lastConfidence = best.confidence
      const tip = this.resolveTip(best, grip)
      const smoothed = {
        x: this.x.filter(tip.x, now),
        y: this.y.filter(tip.y, now),
      }
      this.lastTip = smoothed
      this.lastAngle = best.angle
      this.lastLength = best.length
      this.assigned = true
      return this.reading(best, smoothed, grip, now, false)
    }

    // No candidate this frame: hold the last position briefly, then decay
    // through low-confidence to lost. A lost pen never reports a tip.
    this.stableFrames = 0
    if (this.lastAcceptedAt === 0) {
      this.phase = 'searching'
      return this.lostReading(now, grip)
    }
    if (gap <= this.options.holdMs) {
      this.phase = 'tracking'
      return this.reading(null, this.lastTip, grip, now, true)
    }
    if (gap <= this.options.lossMs) {
      this.phase = 'low-confidence'
      return this.reading(null, this.lastTip, grip, now, true)
    }

    this.phase = 'lost'
    this.x.reset()
    this.y.reset()
    return this.lostReading(now, grip)
  }

  private pick(candidates: FrameCandidate[], grip: Grip | null, now: number): FrameCandidate | null {
    let best: FrameCandidate | null = null
    let bestScore = -Infinity
    const gap = this.lastAcceptedAt > 0 ? now - this.lastAcceptedAt : Number.POSITIVE_INFINITY

    for (const candidate of candidates) {
      let score = candidate.confidence
      if (grip) {
        const distanceToShaft = lineDistance(grip.point, candidate.ends[0], candidate.ends[1])
        const limit = grip.radius * 1.7
        // A blue object that is not held cannot pass this gate.
        if (distanceToShaft > limit) continue
        score += 0.2 * (1 - distanceToShaft / limit)
      } else {
        // Without a hand the pen is only plausible while it was just tracked.
        if (gap > this.options.lossMs) score -= 0.2
      }

      if (this.lastTip) {
        const jump = distance(candidate.center, this.lastTip)
        if (jump > this.options.maxJump) score -= 0.25
        else score += 0.12 * (1 - jump / this.options.maxJump)
      }

      if (score > bestScore) {
        bestScore = score
        best = candidate
      }
    }

    if (!best || bestScore < this.options.minConfidence) return null
    return best
  }

  /**
   * Chooses which end of the fitted barrel is the writing tip. With a hand, it
   * is the end farther from the grip. Without one, the end that continues the
   * previous assignment is used so the tip does not swap ends mid-stroke.
   */
  private resolveTip(candidate: FrameCandidate, grip: Grip | null): PenPoint {
    const [a, b] = candidate.ends
    if (grip) {
      return distance(a, grip.point) >= distance(b, grip.point) ? a : b
    }
    if (!this.assigned || !this.lastTip) return b
    return distance(a, this.lastTip) <= distance(b, this.lastTip) ? a : b
  }

  private reading(
    candidate: FrameCandidate | null,
    tip: PenPoint | null,
    grip: Grip | null,
    now: number,
    stale: boolean,
  ): PenReading {
    const base = candidate ? (tip ? otherEnd(candidate, tip) : null) : null
    return {
      phase: this.phase,
      confidence: this.lastConfidence,
      tip,
      base,
      estimated: candidate ? candidate.touchesEdge : false,
      angle: candidate?.angle ?? this.lastAngle,
      length: candidate?.length ?? this.lastLength,
      lostForMs: this.lastAcceptedAt > 0 ? Math.max(0, now - this.lastAcceptedAt) : 0,
      hasHand: grip !== null,
      canDraw: this.phase === 'tracking' && tip !== null,
      stale,
    }
  }

  private lostReading(now: number, grip: Grip | null): PenReading {
    return {
      phase: this.phase,
      confidence: 0,
      tip: null,
      base: null,
      estimated: false,
      angle: 0,
      length: 0,
      lostForMs: this.lastAcceptedAt > 0 ? Math.max(0, now - this.lastAcceptedAt) : 0,
      hasHand: grip !== null,
      canDraw: false,
      stale: true,
    }
  }
}

function otherEnd(candidate: PenCandidate, tip: PenPoint): PenPoint {
  const [a, b] = candidate.ends
  return distance(a, tip) > distance(b, tip) ? a : b
}

function cutoffs(smoothing: number): { minCutoff: number; beta: number } {
  const clamped = Math.max(0, Math.min(1, smoothing))
  return {
    minCutoff: 2.6 - 1.7 * clamped,
    beta: 1.1 - 0.8 * clamped,
  }
}
