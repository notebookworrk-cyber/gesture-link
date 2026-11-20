/** Shared types for physical pen tracking. */

export type PenPhase =
  | 'searching'
  | 'tracking'
  | 'low-confidence'
  | 'lost'
  | 'reacquiring'

/** Certainty of the writing-tip estimate, reported to the UI and debugger. */
export type TipStatus = 'detected' | 'estimated' | 'uncertain' | 'lost'

/** How the writing end is chosen relative to the hand grip. */
export type TipEnd = 'far' | 'near'

/**
 * A calibration profile is learned from the user's own pen under the lighting
 * they actually work in. Nothing here is hardcoded to a specific blue: the hue
 * window, saturation floor and expected geometry all come from samples.
 */
export interface PenProfile {
  version: 1
  createdAt: number
  /** Target hue in degrees (0-360) for the pen barrel. */
  hue: number
  /** Half-width of the accepted hue window, in degrees. */
  hueTolerance: number
  /** Minimum saturation (0-1) before a pixel is considered. */
  minSaturation: number
  /** Minimum value/brightness (0-1) before a pixel is considered. */
  minValue: number
  /** Long edge over short edge of the barrel, from calibration. */
  aspect: number
  /** Barrel length as a fraction of the frame's width, from calibration. */
  lengthRatio: number
  /** Samples the profile was built from. */
  samples: number
  /** Hue histogram of the empty scene, used to reject background pixels. */
  backgroundHistogram?: number[]
  /** Which barrel end is the writing tip, relative to the hand grip. */
  tipEnd?: TipEnd
  /** Measured calibration quality, 0..1. Not a detection confidence. */
  quality?: PenQuality
}

/** Calibration quality report derived from the recorded samples. */
export interface PenQuality {
  /** Separation of pen hue from recorded background, 0..1. */
  contrast: number
  /** Consistency of the fitted barrel proportions, 0..1. */
  shape: number
  /** Orientation coverage across samples, 0..1. */
  orientations: number
  /** Combined quality, 0..1. */
  score: number
}

export interface PenPoint {
  x: number
  y: number
}

export interface PenCandidate {
  /** Centroid of the barrel, normalised. */
  center: PenPoint
  /** Barrel endpoints, normalised. */
  ends: [PenPoint, PenPoint]
  /** Long edge of the fitted barrel, normalised to frame width. */
  length: number
  /** Short edge of the fitted barrel, normalised to frame width. */
  width: number
  /** Long/short ratio. */
  aspect: number
  /** Principal-axis angle in radians. */
  angle: number
  area: number
  /** 0..1 match against the calibrated hue and saturation. */
  colorScore: number
  /** 0..1 combined colour, shape and size score. */
  confidence: number
}

export interface PenReading {
  phase: PenPhase
  /** 0..1; combines colour match, geometry and temporal continuity. */
  confidence: number
  /** Smoothed tip position in normalised image coordinates. */
  tip: PenPoint | null
  /** Unfiltered tip from this frame, before One Euro smoothing. */
  rawTip: PenPoint | null
  /** Certainty of this tip estimate. Never inferred from UI state. */
  tipStatus: TipStatus
  /** Opposite end of the barrel, normalised. */
  base: PenPoint | null
  /** True when the tip was extrapolated past an occluded end. */
  estimated: boolean
  /** Axis angle in radians. */
  angle: number
  /** Measured barrel length, normalised to frame width. */
  length: number
  /** Milliseconds since the last accepted candidate. */
  lostForMs: number
  /** Whether a hand was available to associate the pen with. */
  hasHand: boolean
  /** True when no fresh pixels were accepted for this frame. */
  stale: boolean
  /** True only when ink may start or continue. */
  canDraw: boolean
}
