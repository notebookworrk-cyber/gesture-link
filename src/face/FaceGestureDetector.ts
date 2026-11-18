import { faceMetrics, type FaceMetrics } from './faceMetrics'
import { Oscillator } from './oscillator'
import type { FaceCalibration, FaceCompletion, FaceGestureBasis, FaceGestureId } from './types'
import type { FaceReading } from '@/vision/types'

export interface FaceDetectorOptions {
  /** Master switch for every face gesture. */
  enabled: boolean
  nod: boolean
  shake: boolean
  smile: boolean
  eyes: boolean
  /** How long the eyes must stay closed before it counts as deliberate. */
  deliberateClosureMs: number
  /** Minimum gap between two commits of the same face gesture. */
  cooldownMs: number
  calibration: FaceCalibration | null
}

export const defaultFaceDetectorOptions: FaceDetectorOptions = {
  enabled: true,
  nod: true,
  shake: true,
  smile: true,
  eyes: true,
  deliberateClosureMs: 700,
  cooldownMs: 1200,
  calibration: null,
}

export interface FaceGestureState {
  present: boolean
  /** True when the landmarker returned smile/blink blendshapes. */
  blendshapes: boolean
  yaw: number
  pitch: number
  smile: number | null
  blink: number | null
  eyesClosed: boolean
  closureMs: number
  nodProgress: number
  shakeProgress: number
  smileProgress: number
  coolingDown: boolean
  last: FaceGestureId | null
  lastConfidence: number
  lastBasis: FaceGestureBasis | null
  calibration: FaceCalibration | null
}

export const EMPTY_FACE_STATE: FaceGestureState = {
  present: false,
  blendshapes: false,
  yaw: 0,
  pitch: 0,
  smile: null,
  blink: null,
  eyesClosed: false,
  closureMs: 0,
  nodProgress: 0,
  shakeProgress: 0,
  smileProgress: 0,
  coolingDown: false,
  last: null,
  lastConfidence: 0,
  lastBasis: null,
  calibration: null,
}

/** Smile must be held this long, so a passing grin does not commit. */
const SMILE_HOLD_MS = 500
/** Smile must drop this far below the threshold before it can fire again. */
const SMILE_RELEASE = 0.12
const SMILE_RELEASE_MS = 250
/** Eye reopening must be stable for this long, so blink noise cannot split it. */
const EYE_OPEN_MS = 150

const NOD_AMPLITUDE = 0.055
const SHAKE_AMPLITUDE = 0.075

/**
 * Turns face readings into YES/NO/SMILE/EYES events.
 *
 * Head nods and shakes are geometric: the nose offset from the eye line is
 * measured in eye-distance units, and a gesture needs two real direction
 * changes. Smile and eye closure use MediaPipe blendshapes, so they are only
 * available when the landmarker returns them. A blink is never a deliberate
 * eye closure; the eyes must stay shut for the configured duration first.
 */
export class FaceGestureDetector {
  private options: FaceDetectorOptions = { ...defaultFaceDetectorOptions }
  private readonly nodOscillator = new Oscillator({
    minAmplitude: NOD_AMPLITUDE,
    minReversals: 2,
    windowMs: 1600,
    noise: 0.003,
  })
  private readonly shakeOscillator = new Oscillator({
    minAmplitude: SHAKE_AMPLITUDE,
    minReversals: 2,
    windowMs: 1600,
    noise: 0.003,
  })
  private readonly committed = new Map<FaceGestureId, number>()

  private smileSince: number | null = null
  private smileArmed = true
  private smileLowSince: number | null = null

  private closedSince: number | null = null
  private openSince: number | null = null
  private closedPeak = 0
  private closedCommitted = false

  private last: FaceGestureId | null = null
  private lastConfidence = 0
  private lastBasis: FaceGestureBasis | null = null
  private lastAt = 0

  private state: FaceGestureState = EMPTY_FACE_STATE

  constructor(options: Partial<FaceDetectorOptions> = {}) {
    this.options = { ...defaultFaceDetectorOptions, ...options }
  }

  configure(patch: Partial<FaceDetectorOptions>): void {
    this.options = { ...this.options, ...patch }
  }

  get optionsValue(): FaceDetectorOptions {
    return this.options
  }

  update(face: FaceReading | null, at: number): {
    completed: FaceCompletion[]
    state: FaceGestureState
  } {
    if (!this.options.enabled || !face) {
      this.clearMotion()
      this.state = {
        ...EMPTY_FACE_STATE,
        calibration: this.options.calibration,
        last: this.last,
        lastConfidence: this.lastConfidence,
        lastBasis: this.lastBasis,
      }
      return { completed: [], state: this.state }
    }

    const metrics = faceMetrics(face)
    if (!metrics.valid) {
      this.clearMotion()
      this.state = { ...EMPTY_FACE_STATE, calibration: this.options.calibration }
      return { completed: [], state: this.state }
    }

    const calibration = this.options.calibration
    const yaw = metrics.yaw - (calibration?.yaw ?? 0)
    const pitch = metrics.pitch - (calibration?.pitch ?? 0)

    const completed: FaceCompletion[] = []
    const nod = this.nodOscillator.push(pitch, at)
    const shake = this.shakeOscillator.push(yaw, at)

    if (
      nod.fired &&
      this.options.nod &&
      !this.inCooldown('yes', at)
    ) {
      completed.push(this.commit('yes', motionConfidence(nod.span, NOD_AMPLITUDE), 'motion', at))
    }
    if (
      shake.fired &&
      this.options.shake &&
      !this.inCooldown('no', at)
    ) {
      completed.push(this.commit('no', motionConfidence(shake.span, SHAKE_AMPLITUDE), 'motion', at))
    }

    const smile = this.updateSmile(metrics, at, completed)
    const eyes = this.updateEyes(metrics, at, completed)

    // The panel keeps the last face gesture visible until the face leaves, so
    // a nod does not flash for a single frame.
    if (at - this.lastAt > 60_000) {
      this.last = null
      this.lastConfidence = 0
      this.lastBasis = null
    }

    this.state = {
      present: true,
      blendshapes: metrics.smile !== null && metrics.blink !== null,
      yaw,
      pitch,
      smile: metrics.smile,
      blink: metrics.blink,
      eyesClosed: eyes.closed,
      closureMs: eyes.closureMs,
      nodProgress: nod.progress,
      shakeProgress: shake.progress,
      smileProgress: smile,
      coolingDown: [...this.committed.values()].some(
        (committedAt) => at - committedAt < this.options.cooldownMs,
      ),
      last: this.last,
      lastConfidence: this.lastConfidence,
      lastBasis: this.lastBasis,
      calibration,
    }

    return { completed, state: this.state }
  }

  get current(): FaceGestureState {
    return this.state
  }

  reset(): void {
    this.clearMotion()
    this.committed.clear()
    this.smileArmed = true
    this.smileLowSince = null
    this.closedSince = null
    this.openSince = null
    this.closedPeak = 0
    this.closedCommitted = false
    this.last = null
    this.lastConfidence = 0
    this.lastBasis = null
    this.lastAt = 0
    this.state = { ...EMPTY_FACE_STATE, calibration: this.options.calibration }
  }

  /** Smile threshold for the current calibration; exposed for the panel. */
  get smileThreshold(): number {
    const baseline = this.options.calibration?.smile ?? 0.05
    return clamp(baseline + 0.22, 0.25, 0.75)
  }

  get blinkThreshold(): number {
    const baseline = this.options.calibration?.blink ?? 0.05
    return clamp(baseline + 0.35, 0.45, 0.9)
  }

  private updateSmile(
    metrics: FaceMetrics,
    at: number,
    completed: FaceCompletion[],
  ): number {
    const value = metrics.smile
    if (value === null || !this.options.smile) {
      this.smileSince = null
      this.smileLowSince = null
      return 0
    }

    const threshold = this.smileThreshold
    if (value >= threshold) {
      this.smileLowSince = null
      this.smileSince ??= at
      const held = at - this.smileSince
      if (this.smileArmed && held >= SMILE_HOLD_MS && !this.inCooldown('smile', at)) {
        completed.push(this.commit('smile', value, 'blendshape', at))
        this.smileArmed = false
      }
      return Math.min(1, held / SMILE_HOLD_MS)
    }

    this.smileSince = null
    if (value <= threshold - SMILE_RELEASE) {
      this.smileLowSince ??= at
      if (at - this.smileLowSince >= SMILE_RELEASE_MS) this.smileArmed = true
    } else {
      this.smileLowSince = null
    }
    return 0
  }

  private updateEyes(
    metrics: FaceMetrics,
    at: number,
    completed: FaceCompletion[],
  ): { closed: boolean; closureMs: number } {
    const value = metrics.blink
    if (value === null || !this.options.eyes) {
      this.closedSince = null
      this.openSince = null
      this.closedCommitted = false
      return { closed: false, closureMs: 0 }
    }

    const threshold = this.blinkThreshold
    if (value >= threshold) {
      this.openSince = null
      this.closedSince ??= at
      this.closedPeak = Math.max(this.closedPeak, value)
      const held = at - this.closedSince
      if (
        !this.closedCommitted &&
        held >= this.options.deliberateClosureMs &&
        !this.inCooldown('eyes-closed', at)
      ) {
        completed.push(this.commit('eyes-closed', this.closedPeak, 'blendshape', at))
        this.closedCommitted = true
      }
      return { closed: true, closureMs: held }
    }

    // The eyes are open. A short dip between two closed frames is noise, not a
    // completed blink, so reopening needs a stable open period.
    if (this.closedSince !== null) {
      this.openSince ??= at
      if (at - this.openSince >= EYE_OPEN_MS) {
        if (this.closedCommitted && !this.inCooldown('eyes-open', at)) {
          completed.push(this.commit('eyes-open', this.closedPeak, 'blendshape', at))
        }
        this.closedSince = null
        this.openSince = null
        this.closedPeak = 0
        this.closedCommitted = false
      } else {
        return { closed: false, closureMs: at - this.closedSince }
      }
    }
    return { closed: false, closureMs: 0 }
  }

  private commit(
    id: FaceGestureId,
    confidence: number,
    basis: FaceGestureBasis,
    at: number,
  ): FaceCompletion {
    const bounded = clamp(confidence, 0.05, 1)
    this.committed.set(id, at)
    this.last = id
    this.lastConfidence = bounded
    this.lastBasis = basis
    this.lastAt = at
    return { id, confidence: bounded, basis }
  }

  private inCooldown(id: FaceGestureId, at: number): boolean {
    const last = this.committed.get(id)
    return last !== undefined && at - last < this.options.cooldownMs
  }

  private clearMotion(): void {
    this.nodOscillator.reset()
    this.shakeOscillator.reset()
    this.smileSince = null
    this.smileLowSince = null
    this.closedSince = null
    this.openSince = null
    this.closedCommitted = false
    this.closedPeak = 0
  }
}

/**
 * Motion confidence, not a trained probability: it only says how far the
 * movement went past the amplitude a complete gesture requires.
 */
function motionConfidence(span: number, required: number): number {
  return clamp(0.4 + 0.4 * Math.min(1, span / Math.max(0.0001, required * 1.6)), 0, 0.85)
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}
