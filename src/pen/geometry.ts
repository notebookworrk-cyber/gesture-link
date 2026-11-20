import type { ComponentStats } from './components'

export interface Point {
  x: number
  y: number
}

export interface FittedBar {
  /** Centroid in pixel coordinates. */
  cx: number
  cy: number
  /** Principal axis in radians. */
  angle: number
  /** Long edge in pixels. */
  length: number
  /** Short edge in pixels. */
  width: number
  aspect: number
  ends: [Point, Point]
}

/**
 * Fits an oriented bar to a component's second moments.
 *
 * For a uniformly filled rectangle the variance along an edge is L^2/12, so the
 * length and width follow directly from the eigenvalues. Anti-aliasing adds
 * roughly one pixel to the short edge, which is removed.
 */
export function fitBar(component: ComponentStats): FittedBar | null {
  const { mxx, myy, mxy } = component
  const trace = mxx + myy
  const determinant = Math.max(0, mxx * myy - mxy * mxy)
  const discriminant = Math.sqrt(Math.max(0, (trace * trace) / 4 - determinant))
  const major = trace / 2 + discriminant
  const minor = Math.max(0, trace / 2 - discriminant)

  const length = Math.sqrt(Math.max(0, major * 12))
  const width = Math.max(1, Math.sqrt(Math.max(0, minor * 12)) - 1)
  if (!Number.isFinite(length) || length < 3) return null

  // The principal direction is the eigenvector of the larger eigenvalue.
  const angle = 0.5 * Math.atan2(2 * mxy, mxx - myy)
  const dx = Math.cos(angle) * (length / 2)
  const dy = Math.sin(angle) * (length / 2)

  return {
    cx: component.cx,
    cy: component.cy,
    angle,
    length,
    width,
    aspect: length / Math.max(width, 0.5),
    ends: [
      { x: component.cx - dx, y: component.cy - dy },
      { x: component.cx + dx, y: component.cy + dy },
    ],
  }
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** Perpendicular distance from a point to the infinite line through a segment. */
export function lineDistance(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  if (length < 1e-6) return distance(point, a)
  return Math.abs(dy * point.x - dx * point.y + b.x * a.y - b.y * a.x) / length
}

/** Distance from a point to the segment, not its infinite extension. */
export function segmentDistance(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  if (lengthSq < 1e-9) return distance(point, a)
  const t = Math.max(
    0,
    Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq),
  )
  return distance(point, { x: a.x + t * dx, y: a.y + t * dy })
}

/** True when the bar's fitted extent runs into the frame border. */
export function touchesEdge(
  bar: FittedBar,
  width: number,
  height: number,
  margin = 1.5,
): boolean {
  const scale = Math.max(width, height)
  return bar.ends.some(
    (end) =>
      end.x <= margin ||
      end.y <= margin ||
      end.x >= width - 1 - margin ||
      end.y >= height - 1 - margin ||
      !Number.isFinite(end.x) ||
      !Number.isFinite(end.y) ||
      Math.abs(end.x) > scale ||
      Math.abs(end.y) > scale,
  )
}
