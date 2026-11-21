import { OneEuroFilter } from '@/vision/oneEuro'
import type { FrameCandidate } from './detect'
import { distance, lineDistance } from './geometry'
import type { Grip } from './grip'
import type {
  PenPhase,
  PenPoint,
  PenReading,
  TipEnd,
  TipStatus,
} from './types'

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
 * How long a tracked pen keeps a `detected` tip after the hand landmarks stop
 * updating. MediaPipe hand inference is slower than the pen pass, so requiring
 * a hand frame on every pen frame made writing stop on a slow laptop.
 */
const HAND_GRACE_MS = 900

/**
 * Temporal association and tip estimation for the physical pen.
 *
 * The safety rules are explicit: a candidate must be compatible with the hand
 * grip and with the previous motion, a tip is only "detected" when the geometry
 * supports it, and losing the pen never produces a guessed coordinate.
 */
export class PenTracker {
  private readonly options: Required<PenTrackerOptions>
  private readonly x: OneEuroFilter
  private readonly y: OneEuroFilter
  private phase: PenPhase = 'searching'
  private tipEnd: TipEnd = 'far'
  private lastTip: PenPoint | null = null
  private lastRawTip: PenPoint | null = null
  private lastCenter: PenPoint | null = null
  private lastCenterAt = 0
  private velocity: PenPoint = { x: 0, y: 0 }
  private lastAcceptedAt = 0
  private lastConfidence = 0
  private lastGripAt = 0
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
    this.lastRawTip = null
    this.lastCenter = null
    this.lastCenterAt = 0
    this.velocity = { x: 0, y: 0 }
    this.lastAcceptedAt = 0
    this.lastConfidence = 0
    this.lastGripAt = 0
    this.stableFrames = 0
    this.assigned = false
    this.lastAngle = 0
    this.lastLength = 0
  }

  /** The writing end chosen during calibration, relative to the hand grip. */
  setTipEnd(end: TipEnd): void {
    this.tipEnd = end === 'near' ? 'near' : 'far'
    // Changing the tip end invalidates the current endpoint assignment.
    this.assigned = false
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
        this.x.reset()
        this.y.reset()
      }
      this.stableFrames += 1
      const reacquiring =
        this.phase === 'lost' ||
        this.phase === 'searching' ||
        this.phase === 'reacquiring' ||
        gap > this.options.holdMs

      this.phase =
        reacquiring && this.stableFrames < this.options.reacquireFrames
          ? 'reacquiring'
          : 'tracking'

      if (this.lastCenter && Number.isFinite(gap) && gap > 0) {
        const blend = 0.6
        this.velocity = {
          x: this.velocity.x * (1 - blend) + ((best.center.x - this.lastCenter.x) / gap) * blend,
          y: this.velocity.y * (1 - blend) + ((best.center.y - this.lastCenter.y) / gap) * blend,
        }
      }
      this.lastCenter = best.center
      this.lastCenterAt = now
      this.lastAcceptedAt = now
      this.lastConfidence = best.confidence
      if (grip) this.lastGripAt = now

      const rawTip = this.resolveTip(best, grip)
      const tipStatus = this.tipStatusOf(best, grip, now)
      const smoothed = {
        x: this.x.filter(rawTip.x, now),
        y: this.y.filter(rawTip.y, now),
      }
      this.lastTip = smoothed
      this.lastRawTip = rawTip
      this.lastAngle = best.angle
      this.lastLength = best.length
      this.assigned = true
      return this.reading(best, rawTip, smoothed, tipStatus, grip, now, false)
    }

    // No accepted candidate: hold briefly, decay to low confidence, then lose.
    this.stableFrames = 0
    if (this.lastAcceptedAt === 0) {
      this.phase = 'searching'
      return this.lostReading(grip)
    }
    if (gap <= this.options.holdMs) {
      this.phase = 'tracking'
      return this.reading(null, this.lastRawTip, this.lastTip, 'uncertain', grip, now, true)
    }
    if (gap <= this.options.lossMs) {
      this.phase = 'low-confidence'
      return this.reading(null, this.lastRawTip, this.lastTip, 'uncertain', grip, now, true)
    }

    this.phase = 'lost'
    this.x.reset()
    this.y.reset()
    // A stale motion model must not reject the pen when it returns elsewhere.
    this.lastCenter = null
    this.lastCenterAt = 0
    this.velocity = { x: 0, y: 0 }
    return this.lostReading(grip)
  }

  /**
   * Associates a candidate with the tracked pen. Colour/shape confidence alone
   * is never enough: the candidate must also fit the grip and the recent
   * motion, otherwise it is rejected as an outlier.
   */
  private pick(candidates: FrameCandidate[], grip: Grip | null, now: number): FrameCandidate | null {
    let best: FrameCandidate | null = null
    let bestScore = -Infinity
    const gap = this.lastCenterAt > 0 ? now - this.lastCenterAt : Number.POSITIVE_INFINITY
    const predicted = this.lastCenter && Number.isFinite(gap) && gap >= 0
      ? {
          x: this.lastCenter.x + this.velocity.x * gap,
          y: this.lastCenter.y + this.velocity.y * gap,
        }
      : null
    const speed = Math.hypot(this.velocity.x, this.velocity.y)

    for (const candidate of candidates) {
      let score = candidate.confidence

      if (grip) {
        // Normalised y is scaled by the frame aspect so the distance is
        // measured in frame-width units, like the candidate length.
        const aspect = candidate.pixelAspect
        const gripPoint = { x: grip.point.x, y: grip.point.y * aspect }
        const ends: [PenPoint, PenPoint] = [
          { x: candidate.ends[0]!.x, y: candidate.ends[0]!.y * aspect },
          { x: candidate.ends[1]!.x, y: candidate.ends[1]!.y * aspect },
        ]
        const distanceToShaft = lineDistance(gripPoint, ends[0], ends[1])
        const limit = grip.radius * 1.7
        if (distanceToShaft > limit) continue
        score += 0.2 * (1 - distanceToShaft / limit)
      } else if (gap > this.options.lossMs) {
        score -= 0.2
      }

      if (predicted) {
        const error = distance(candidate.center, predicted)
        const limit = Math.max(this.options.maxJump, this.options.maxJump * 0.5 + speed * gap * 2)
        // A jump far beyond the motion model is a different object.
        if (error > limit) continue
        score += 0.12 * (1 - error / limit)
      } else if (this.lastTip) {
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
   * Chooses the calibrated writing end. Without a hand, the end nearest the
   * previous tip is kept so the tip cannot swap mid-stroke.
   */
  private resolveTip(candidate: FrameCandidate, grip: Grip | null): PenPoint {
    const [a, b] = candidate.ends
    if (grip) {
      const aDistance = distance(a, grip.point)
      const bDistance = distance(b, grip.point)
      if (this.tipEnd === 'near') return aDistance <= bDistance ? a : b
      return aDistance >= bDistance ? a : b
    }
    if (!this.assigned || !this.lastTip) return b
    return distance(a, this.lastTip) <= distance(b, this.lastTip) ? a : b
  }

  private tipStatusOf(candidate: FrameCandidate, grip: Grip | null, now: number): TipStatus {
    if (candidate.touchesEdge) return 'estimated'
    if (candidate.confidence < this.options.minConfidence + 0.02) return 'uncertain'
    if (grip) return 'detected'
    // Hand inference runs at its own, lower rate. A brief gap in hand
    // landmarks must not switch writing off, but once the grace window has
    // passed the tip is honestly reported as uncertain.
    if (this.assigned && this.lastGripAt > 0 && now - this.lastGripAt <= HAND_GRACE_MS) {
      return 'detected'
    }
    return 'uncertain'
  }

  private reading(
    candidate: FrameCandidate | null,
    rawTip: PenPoint | null,
    tip: PenPoint | null,
    tipStatus: TipStatus,
    grip: Grip | null,
    now: number,
    stale: boolean,
  ): PenReading {
    const base = candidate && tip ? otherEnd(candidate, tip) : null
    return {
      phase: this.phase,
      confidence: this.lastConfidence,
      tip,
      rawTip,
      tipStatus,
      base,
      estimated: candidate ? candidate.touchesEdge : false,
      angle: candidate?.angle ?? this.lastAngle,
      length: candidate?.length ?? this.lastLength,
      lostForMs: this.lastAcceptedAt > 0 ? Math.max(0, now - this.lastAcceptedAt) : 0,
      hasHand: grip !== null,
      canDraw: this.phase === 'tracking' && tip !== null && tipStatus === 'detected' && !stale,
      stale,
    }
  }

  private lostReading(grip: Grip | null): PenReading {
    return {
      phase: this.phase,
      confidence: 0,
      tip: null,
      rawTip: null,
      tipStatus: 'lost',
      base: null,
      estimated: false,
      angle: 0,
      length: 0,
      lostForMs: this.lastAcceptedAt > 0 ? Math.max(0, performance.now() - this.lastAcceptedAt) : 0,
      hasHand: grip !== null,
      canDraw: false,
      stale: true,
    }
  }
}

function otherEnd(candidate: FrameCandidate, tip: PenPoint): PenPoint {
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
