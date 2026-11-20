import { describe, expect, it } from 'vitest'
import {
  CANVAS_MAPPING_KEY,
  directMapping,
  fitAffine,
  loadCanvasMapping,
  mapPenToStage,
  mapNormalized,
  saveCanvasMapping,
  type MappingPair,
} from '@/pen/mapping'

describe('camera-to-canvas mapping', () => {
  it('maps directly without mirroring', () => {
    const point = mapNormalized({ x: 0.25, y: 0.75 }, directMapping(false))
    expect(point).toEqual({ x: 0.25, y: 0.75 })
  })

  it('flips only x for a mirrored preview', () => {
    const point = mapNormalized({ x: 0.25, y: 0.75 }, directMapping(true))
    expect(point.x).toBeCloseTo(0.75)
    expect(point.y).toBeCloseTo(0.75)
  })

  it('converts normalised points to stage pixels', () => {
    const stage = mapPenToStage({ x: 0.5, y: 0.5 }, directMapping(false), {
      width: 800,
      height: 600,
    })
    expect(stage).toEqual({ x: 400, y: 300 })
  })

  it('fits a five-point affine calibration', () => {
    // Target = 0.9 * source + 0.05, i.e. a zoomed and offset workspace.
    const pairs: MappingPair[] = [
      { source: { x: 0.1, y: 0.1 }, target: { x: 0.14, y: 0.14 } },
      { source: { x: 0.9, y: 0.1 }, target: { x: 0.86, y: 0.14 } },
      { source: { x: 0.5, y: 0.5 }, target: { x: 0.5, y: 0.5 } },
      { source: { x: 0.1, y: 0.9 }, target: { x: 0.14, y: 0.86 } },
      { source: { x: 0.9, y: 0.9 }, target: { x: 0.86, y: 0.86 } },
    ]
    const mapping = fitAffine(pairs)
    expect(mapping).not.toBeNull()
    for (const pair of pairs) {
      const mapped = mapNormalized(pair.source, mapping!)
      expect(mapped.x).toBeCloseTo(pair.target.x, 3)
      expect(mapped.y).toBeCloseTo(pair.target.y, 3)
    }
  })

  it('rejects fewer than three points and collinear points', () => {
    expect(fitAffine([])).toBeNull()
    expect(
      fitAffine([
        { source: { x: 0, y: 0 }, target: { x: 0, y: 0 } },
        { source: { x: 0.5, y: 0.5 }, target: { x: 0.5, y: 0.5 } },
        { source: { x: 1, y: 1 }, target: { x: 1, y: 1 } },
      ]),
    ).toBeNull()
  })

  it('round-trips a calibrated mapping through storage', () => {
    const mapping = fitAffine([
      { source: { x: 0.1, y: 0.1 }, target: { x: 0, y: 0 } },
      { source: { x: 0.9, y: 0.1 }, target: { x: 1, y: 0 } },
      { source: { x: 0.5, y: 0.9 }, target: { x: 0.5, y: 1 } },
    ])!
    saveCanvasMapping(mapping)
    expect(localStorage.getItem(CANVAS_MAPPING_KEY)).not.toBeNull()
    expect(loadCanvasMapping()).toEqual(mapping)
    saveCanvasMapping(null)
    expect(loadCanvasMapping()).toBeNull()
  })
})
