/** Shared types for physical pen tracking. */

export type PenPhase =
  | 'searching'
  | 'tracking'
  | 'low-confidence'
  | 'lost'
  | 'reacquiring'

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
