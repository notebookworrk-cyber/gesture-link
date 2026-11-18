import { FACE_POINTS } from '@/vision/faceTracker'
import type { FaceReading } from '@/vision/types'

const MOUTH_SMILE = ['mouthSmileLeft', 'mouthSmileRight'] as const
const EYE_BLINK = ['eyeBlinkLeft', 'eyeBlinkRight'] as const

export interface FaceMetrics {
  /** Landmarks were present and eye distances were usable. */
  valid: boolean
  /** Horizontal nose offset from the eye midpoint, in eye-distance units. */
  yaw: number
  /** Vertical nose offset from the eye line, in eye-distance units. */
  pitch: number
  /**
   * Mean mouth-smile blendshape score, null when the landmarker did not return
   * blendshapes. A missing score is never reported as "not smiling".
   */
  smile: number | null
  /** Mean eye-blink blendshape score, null when blendshapes are missing. */
  blink: number | null
}

export const INVALID_FACE: FaceMetrics = {
  valid: false,
  yaw: 0,
  pitch: 0,
  smile: null,
  blink: null,
}

/**
 * Derives head orientation and facial expression signals from one face.
 *
 * Head turn and tilt are geometric ratios in eye-distance units, so they do
 * not change when the signer moves closer to the camera. The nose offset is
 * rotated by the measured roll first, so a tilted head does not read as a turn.
 * Smile and eye closure come from MediaPipe blendshapes and stay null when the
 * engine did not produce them.
 */
export function faceMetrics(face: FaceReading): FaceMetrics {
  const nose = face.landmarks[FACE_POINTS.noseTip]
  const leftEye = face.landmarks[FACE_POINTS.leftEyeOuter]
  const rightEye = face.landmarks[FACE_POINTS.rightEyeOuter]
  if (!nose || !leftEye || !rightEye) return INVALID_FACE

  const eyeMid = {
    x: (leftEye.x + rightEye.x) / 2,
    y: (leftEye.y + rightEye.y) / 2,
  }
  const eyeDistance = Math.hypot(leftEye.x - rightEye.x, leftEye.y - rightEye.y)
  if (!Number.isFinite(eyeDistance) || eyeDistance < 0.0001) return INVALID_FACE

  // Undo the roll so a level head is required for a pure nod, and vice versa.
  const cos = Math.cos(-face.roll)
  const sin = Math.sin(-face.roll)
  const dx = nose.x - eyeMid.x
  const dy = nose.y - eyeMid.y

  return {
    valid: true,
    yaw: (dx * cos - dy * sin) / eyeDistance,
    pitch: (dx * sin + dy * cos) / eyeDistance,
    smile: meanCategory(face.blendshapes, MOUTH_SMILE),
    blink: meanCategory(face.blendshapes, EYE_BLINK),
  }
}

function meanCategory(
  blendshapes: Record<string, number> | undefined,
  names: readonly string[],
): number | null {
  if (!blendshapes) return null
  let total = 0
  let found = 0
  for (const name of names) {
    const value = blendshapes[name]
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    total += value
    found += 1
  }
  if (found === 0) return null
  return Math.max(0, Math.min(1, total / found))
}
