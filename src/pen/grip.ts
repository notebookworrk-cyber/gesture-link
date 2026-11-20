import { INDEX_MCP, INDEX_PIP, INDEX_TIP, THUMB_IP, THUMB_TIP } from '@/vision/geometry'
import type { HandReading, Landmark } from '@/vision/types'

export interface Grip {
  /** Normalised image coordinates of the pinch point. */
  point: { x: number; y: number }
  /** Accepted distance from the shaft line, normalised to frame width. */
  radius: number
  /**
   * Palm span, normalised. Used to scale tolerances: a hand held close to the
   * camera produces a larger pen image as well as larger landmarks.
   */
  span: number
}

/**
 * The grip is the pinch between thumb and index, which is where a pen barrel
 * passes when it is held for writing. It is not the index fingertip: pointing
 * gestures put the fingertip far from the barrel.
 */
export function gripOf(hand: HandReading): Grip | null {
  const thumbTip = hand.landmarks[THUMB_TIP]
  const thumbIp = hand.landmarks[THUMB_IP]
  const indexTip = hand.landmarks[INDEX_TIP]
  const indexPip = hand.landmarks[INDEX_PIP]
  const indexMcp = hand.landmarks[INDEX_MCP]
  if (!thumbTip || !indexTip || !indexPip || !indexMcp) return null

  // Midpoint of the two contact points; the IP/PIP joints pull it toward the
  // web of the hand, which is where the barrel actually rests.
  const x =
    (thumbTip.x + indexTip.x + (thumbIp?.x ?? thumbTip.x) + indexPip.x) / 4
  const y =
    (thumbTip.y + indexTip.y + (thumbIp?.y ?? thumbTip.y) + indexPip.y) / 4

  const span = hand.palmSpan || distance2d(indexMcp, hand.landmarks[0] ?? indexMcp)
  return {
    point: { x, y },
    radius: Math.max(0.06, Math.min(0.16, span * 0.9)),
    span,
  }
}

/** True when thumb and index are pinched around a pen barrel. */
export function isPenGrip(hand: HandReading): boolean {
  const thumbTip = hand.landmarks[THUMB_TIP]
  const indexTip = hand.landmarks[INDEX_TIP]
  if (!thumbTip || !indexTip) return false
  const span = hand.palmSpan || distance2d(indexTip, hand.landmarks[0] ?? indexTip)
  if (span < 1e-6) return false
  return Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y) < span * 0.62
}

function distance2d(a: Landmark, b: Landmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}
