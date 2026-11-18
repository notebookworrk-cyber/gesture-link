export type FaceGestureId = 'yes' | 'no' | 'smile' | 'eyes-closed' | 'eyes-open'

/**
 * Neutral face captured by the user. Head values are stored in eye-distance
 * units; smile and blink are the blendshape scores of a relaxed face.
 */
export interface FaceCalibration {
  yaw: number
  pitch: number
  smile: number
  blink: number
  capturedAt: number
}

/** Which signal produced a face gesture. Never presented as one probability. */
export type FaceGestureBasis = 'motion' | 'blendshape'

export interface FaceCompletion {
  id: FaceGestureId
  confidence: number
  basis: FaceGestureBasis
}
