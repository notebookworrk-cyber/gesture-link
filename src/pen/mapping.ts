/** Explicit camera-to-canvas coordinate mapping. */

export interface MapPoint {
  x: number
  y: number
}

/** One five-point calibration sample: pen tip in camera space → stage space. */
export interface MappingPair {
  source: MapPoint
  target: MapPoint
}

/** Six coefficients for x' = ax + cy + e, y' = bx + dy + f. */
export type AffineMatrix = [number, number, number, number, number, number]

export interface CanvasMapping {
  mode: 'direct' | 'affine'
  mirror: boolean
  matrix?: AffineMatrix
}

export const CANVAS_MAPPING_KEY = 'gesturelink.mapping.v1'

/** Direct mapping flips x only when the preview is mirrored. */
export function directMapping(mirror: boolean): CanvasMapping {
  return { mode: 'direct', mirror }
}

/** Maps a normalised camera point into normalised stage coordinates. */
export function mapNormalized(point: MapPoint, mapping: CanvasMapping): MapPoint {
  if (mapping.mode === 'affine' && mapping.matrix) {
    const [a, b, c, d, e, f] = mapping.matrix
    return { x: a * point.x + c * point.y + e, y: b * point.x + d * point.y + f }
  }
  return { x: mapping.mirror ? 1 - point.x : point.x, y: point.y }
}

/** Maps a normalised camera point into stage pixels. */
export function mapPenToStage(
  point: MapPoint,
  mapping: CanvasMapping,
  stage: { width: number; height: number },
): MapPoint {
  const mapped = mapNormalized(point, mapping)
  return { x: mapped.x * stage.width, y: mapped.y * stage.height }
}

/**
 * Least-squares affine fit. At least three non-collinear pairs are required;
 * the five-point UI supplies a redundant, more stable sample set.
 */
export function fitAffine(pairs: MappingPair[]): CanvasMapping | null {
  if (pairs.length < 3) return null
  const n = pairs.length
  let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0
  for (const pair of pairs) {
    sx += pair.source.x
    sy += pair.source.y
    sxx += pair.source.x * pair.source.x
    sxy += pair.source.x * pair.source.y
    syy += pair.source.y * pair.source.y
  }
  const normal: number[][] = [
    [sxx, sxy, sx],
    [sxy, syy, sy],
    [sx, sy, n],
  ]
  const determinant = determinant3(normal)
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-9) return null

  const solve = (target: number[]): number[] | null => {
    const matrix = [normal[0]!.slice(), normal[1]!.slice(), normal[2]!.slice()]
    for (let row = 0; row < 3; row += 1) matrix[row]!.push(target[row]!)
    for (let column = 0; column < 3; column += 1) {
      let pivot = column
      for (let row = column + 1; row < 3; row += 1) {
        if (Math.abs(matrix[row]![column]!) > Math.abs(matrix[pivot]![column]!)) pivot = row
      }
      if (Math.abs(matrix[pivot]![column]!) < 1e-9) return null
      const swap = matrix[column]!
      matrix[column] = matrix[pivot]!
      matrix[pivot] = swap
      const divisor = matrix[column]![column]!
      for (let index = column; index < 4; index += 1) matrix[column]![index]! /= divisor
      for (let row = 0; row < 3; row += 1) {
        if (row === column) continue
        const factor = matrix[row]![column]!
        for (let index = column; index < 4; index += 1) {
          matrix[row]![index] = matrix[row]![index]! - factor * matrix[column]![index]!
        }
      }
    }
    return [matrix[0]![3]!, matrix[1]![3]!, matrix[2]![3]!]
  }

  const weighted = (coordinate: 'x' | 'y') => {
    let sx = 0
    let sy = 0
    let st = 0
    for (const pair of pairs) {
      const target = pair.target[coordinate]
      sx += pair.source.x * target
      sy += pair.source.y * target
      st += target
    }
    return [sx, sy, st]
  }
  const a = solve(weighted('x'))
  const b = solve(weighted('y'))
  if (!a || !b) return null
  const matrix: AffineMatrix = [a[0]!, b[0]!, a[1]!, b[1]!, a[2]!, b[2]!]
  if (!matrix.every(Number.isFinite)) return null
  return { mode: 'affine', mirror: false, matrix }
}

function determinant3(matrix: number[][]): number {
  const a = matrix[0]![0]!
  const b = matrix[0]![1]!
  const c = matrix[0]![2]!
  const d = matrix[1]![0]!
  const e = matrix[1]![1]!
  const f = matrix[1]![2]!
  const g = matrix[2]![0]!
  const h = matrix[2]![1]!
  const i = matrix[2]![2]!
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function saveCanvasMapping(mapping: CanvasMapping | null): void {
  const store = storage()
  if (!store) return
  try {
    if (mapping) store.setItem(CANVAS_MAPPING_KEY, JSON.stringify(mapping))
    else store.removeItem(CANVAS_MAPPING_KEY)
  } catch {
    // Blocked storage must never break drawing.
  }
}

export function loadCanvasMapping(): CanvasMapping | null {
  const store = storage()
  if (!store) return null
  try {
    const raw = store.getItem(CANVAS_MAPPING_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CanvasMapping
    if (parsed.mode === 'affine' && parsed.matrix?.length === 6 && parsed.matrix.every(Number.isFinite)) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}
