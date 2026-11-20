/**
 * Connected-component analysis for the pen mask.
 *
 * A single pass over a 160x120 mask is cheap enough to run at camera rate. Each
 * component carries exactly the moments needed to fit an elongated barrel, so
 * no per-pixel lists are allocated.
 */
export interface ComponentStats {
  area: number
  minX: number
  minY: number
  maxX: number
  maxY: number
  /** Centroid in pixel coordinates. */
  cx: number
  cy: number
  /** Central second moments, in squared pixels. */
  mxx: number
  myy: number
  mxy: number
  /** Sum of the mask strengths, for the colour score. */
  strength: number
}

export interface ComponentOptions {
  /** Components smaller than this are ignored outright. */
  minArea?: number
  /** Hard cap on returned components, largest first. */
  maxComponents?: number
}

/**
 * Labels 8-connected components. The `strength` buffer is not modified.
 */
export function labelComponents(
  strength: Uint8Array,
  width: number,
  height: number,
  options: ComponentOptions = {},
): ComponentStats[] {
  const minArea = options.minArea ?? 12
  const maxComponents = options.maxComponents ?? 8
  const total = width * height
  const visited = new Uint8Array(total)
  const stack = new Int32Array(total)
  const components: ComponentStats[] = []

  for (let start = 0; start < total; start += 1) {
    if (visited[start] || strength[start] === 0) continue

    let top = 0
    stack[top++] = start
    visited[start] = 1

    let area = 0
    let sumX = 0
    let sumY = 0
    let sumStrength = 0
    let minX = width
    let minY = height
    let maxX = 0
    let maxY = 0
    let sumXX = 0
    let sumYY = 0
    let sumXY = 0

    while (top > 0) {
      const index = stack[--top]!
      const x = index % width
      const y = (index - x) / width

      area += 1
      sumX += x
      sumY += y
      sumXX += x * x
      sumYY += y * y
      sumXY += x * y
      sumStrength += strength[index]!
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y

      // Eight-connectivity keeps a diagonal barrel in one component.
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          const neighbour = ny * width + nx
          if (visited[neighbour] || strength[neighbour] === 0) continue
          visited[neighbour] = 1
          stack[top++] = neighbour
        }
      }
    }

    if (area < minArea) continue
    const cx = sumX / area
    const cy = sumY / area
    components.push({
      area,
      minX,
      minY,
      maxX,
      maxY,
      cx,
      cy,
      mxx: Math.max(0, sumXX / area - cx * cx),
      myy: Math.max(0, sumYY / area - cy * cy),
      mxy: sumXY / area - cx * cy,
      strength: sumStrength,
    })
  }

  components.sort((a, b) => b.area - a.area)
  return components.slice(0, maxComponents)
}
