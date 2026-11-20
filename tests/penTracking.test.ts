import { describe, expect, it } from 'vitest'
import { hueDistance, rgbToHsv } from '@/pen/color'
import { labelComponents } from '@/pen/components'
import { findCandidates } from '@/pen/detect'
import { fitBar, lineDistance } from '@/pen/geometry'
import { PenTracker } from '@/pen/tracker'
import type { PenProfile } from '@/pen/types'

const profile: PenProfile = {
  version: 1,
  createdAt: 0,
  hue: 240,
  hueTolerance: 20,
  minSaturation: 0.3,
  minValue: 0.08,
  aspect: 9,
  lengthRatio: 0.5,
  samples: 8,
}

interface Rect {
  cx: number
  cy: number
  length: number
  width: number
  angle?: number
}

function frame(width = 160, height = 120, background: [number, number, number] = [120, 120, 120]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let index = 0; index < width * height; index += 1) {
    const pixel = index * 4
    data[pixel] = background[0]
    data[pixel + 1] = background[1]
    data[pixel + 2] = background[2]
    data[pixel + 3] = 255
  }
  return { width, height, data } as unknown as ImageData
}

function drawBar(image: ImageData, bar: Rect, color: [number, number, number] = [20, 40, 235]) {
  const angle = bar.angle ?? 0
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const halfLength = bar.length / 2
  const halfWidth = bar.width / 2
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const dx = x - bar.cx
      const dy = y - bar.cy
      const along = dx * cos + dy * sin
      const across = -dx * sin + dy * cos
      if (Math.abs(along) > halfLength || Math.abs(across) > halfWidth) continue
      const pixel = (y * image.width + x) * 4
      image.data[pixel] = color[0]
      image.data[pixel + 1] = color[1]
      image.data[pixel + 2] = color[2]
      image.data[pixel + 3] = 255
    }
  }
}

function candidateFor(bar: Rect) {
  const image = frame()
  drawBar(image, bar)
  const candidates = findCandidates(image, profile)
  expect(candidates.length).toBeGreaterThan(0)
  return candidates[0]!
}

describe('hsv', () => {
  it('converts primary colours to the expected hue', () => {
    expect(rgbToHsv(255, 0, 0).h).toBe(0)
    expect(rgbToHsv(0, 255, 0).h).toBe(120)
    expect(rgbToHsv(0, 0, 255).h).toBe(240)
    expect(rgbToHsv(128, 128, 128).s).toBe(0)
  })

  it('measures hue distance around the wrap point', () => {
    expect(hueDistance(350, 10)).toBe(20)
    expect(hueDistance(10, 350)).toBe(20)
    expect(hueDistance(240, 200)).toBe(40)
  })
})

describe('components', () => {
  it('labels a bar as one connected component', () => {
    const strength = new Uint8Array(40 * 20)
    for (let x = 10; x < 30; x += 1) strength[1 * 40 + x] = 255
    const components = labelComponents(strength!, 40, 20, { minArea: 5 })
    expect(components).toHaveLength(1)
    expect(components[0]!.area).toBe(20)
  })

  it('separates two disjoint blobs', () => {
    const strength = new Uint8Array(40 * 20)
    strength![1 * 40 + 2] = 255
    strength![1 * 40 + 3] = 255
    strength![10 * 40 + 30] = 255
    strength![10 * 40 + 31] = 255
    const components = labelComponents(strength!, 40, 20, { minArea: 2 })
    expect(components).toHaveLength(2)
  })
})

describe('bar fitting', () => {
  it('recovers length and angle of a synthetic barrel', () => {
    const image = frame()
    drawBar(image, { cx: 80, cy: 60, length: 70, width: 5, angle: Math.PI / 6 })
    const mask = findCandidates(image, profile)
    expect(mask).toHaveLength(1)
    const bar = mask[0]!.bar
    expect(bar.length).toBeGreaterThan(64)
    expect(bar.length).toBeLessThan(76)
    expect(Math.abs(bar.angle - Math.PI / 6)).toBeLessThan(0.08)
  })

  it('computes perpendicular distance to a shaft', () => {
    expect(lineDistance({ x: 0, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(5)
    expect(lineDistance({ x: 5, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(0)
  })

  it('returns null for a component that cannot be a barrel', () => {
    const square = {
      area: 400,
      minX: 0,
      minY: 0,
      maxX: 19,
      maxY: 19,
      cx: 10,
      cy: 10,
      mxx: 33,
      myy: 33,
      mxy: 0,
      strength: 400 * 255,
    }
    const bar = fitBar(square)
    expect(bar).not.toBeNull()
    expect(bar!.aspect).toBeLessThan(2)
  })
})

describe('pen detection', () => {
  it('finds a blue barrel and normalises it', () => {
    const candidate = candidateFor({ cx: 80, cy: 60, length: 80, width: 6 })
    expect(candidate.aspect).toBeGreaterThan(3)
    expect(candidate.length).toBeGreaterThan(0.4)
    expect(candidate.length).toBeLessThan(0.6)
    expect(candidate.confidence).toBeGreaterThan(0.5)
  })

  it('rejects a blue field that fills the frame', () => {
    const image = frame(160, 120, [20, 40, 235])
    expect(findCandidates(image, profile)).toHaveLength(0)
  })

  it('rejects a blue square because it has no barrel shape', () => {
    const image = frame()
    drawBar(image, { cx: 80, cy: 60, length: 26, width: 26 })
    expect(findCandidates(image, profile)).toHaveLength(0)
  })

  it('ignores a barrel in the wrong hue', () => {
    const image = frame()
    drawBar(image, { cx: 80, cy: 60, length: 80, width: 6 }, [40, 200, 60])
    expect(findCandidates(image, profile)).toHaveLength(0)
  })
})

describe('tip status and calibrated writing end', () => {
  const gripAt = (x: number, y: number) => ({ point: { x, y }, radius: 0.08, span: 0.12 })

  it('reports a clean held barrel as TIP_DETECTED', () => {
    const tracker = new PenTracker({ reacquireFrames: 1 })
    const candidate = candidateFor({ cx: 80, cy: 60, length: 80, width: 6 })
    const reading = tracker.update([candidate], gripAt(0.25, 0.5), 0)
    expect(reading.tipStatus).toBe('detected')
    expect(reading.rawTip).not.toBeNull()
    expect(reading.canDraw).toBe(true)
  })

  it('reports TIP_ESTIMATED when the barrel runs off frame', () => {
    const tracker = new PenTracker({ reacquireFrames: 1 })
    const candidate = candidateFor({ cx: 20, cy: 60, length: 90, width: 6 })
    const reading = tracker.update([candidate], gripAt(0.9, 0.5), 0)
    expect(reading.tipStatus).toBe('estimated')
    expect(reading.canDraw).toBe(false)
  })

  it('honours the calibrated near writing end', () => {
    const tracker = new PenTracker({ reacquireFrames: 1 })
    tracker.setTipEnd('near')
    const candidate = candidateFor({ cx: 80, cy: 60, length: 80, width: 6 })
    const reading = tracker.update([candidate], gripAt(0.22, 0.5), 0)
    expect(reading.tip!.x).toBeLessThan(reading.base!.x)

    const far = new PenTracker({ reacquireFrames: 1 })
    far.setTipEnd('far')
    const farReading = far.update([candidate], gripAt(0.22, 0.5), 0)
    expect(farReading.tip!.x).toBeGreaterThan(farReading.base!.x)
  })

  it('rejects an unrelated jump using the velocity model', () => {
    const tracker = new PenTracker({ reacquireFrames: 1, maxJump: 0.25 })
    const hand = gripAt(0.25, 0.5)
    let before = tracker.update([candidateFor({ cx: 60, cy: 60, length: 80, width: 6 })], hand, 0)
    for (const [cx, t] of [[62, 33], [64, 66]] as const) {
      before = tracker.update([candidateFor({ cx, cy: 60, length: 80, width: 6 })], hand, t)
    }
    const jump = candidateFor({ cx: 150, cy: 60, length: 80, width: 6 })
    const reading = tracker.update([jump], gripAt(0.95, 0.5), 99)
    expect(reading.canDraw).toBe(false)
    expect(Math.abs(reading.tip!.x - before.tip!.x)).toBeLessThan(0.02)
  })

  it('reports TIP_UNCERTAIN without a hand before the first lock', () => {
    const tracker = new PenTracker({ reacquireFrames: 1 })
    const candidate = candidateFor({ cx: 80, cy: 60, length: 80, width: 6 })
    const reading = tracker.update([candidate], null, 0)
    expect(reading.tipStatus).toBe('uncertain')
    expect(reading.canDraw).toBe(false)
  })
})

describe('pen tracker', () => {
  const grip = (x: number, y: number) => ({ point: { x, y }, radius: 0.08, span: 0.12 })

  it('requires several stable frames before it allows ink', () => {
    const tracker = new PenTracker({ reacquireFrames: 3 })
    const candidate = candidateFor({ cx: 80, cy: 60, length: 80, width: 6 })
    const hand = grip(0.25, 0.5)

    const first = tracker.update([candidate], hand, 0)
    expect(first.phase).toBe('reacquiring')
    expect(first.canDraw).toBe(false)

    const second = tracker.update([candidate], hand, 33)
    expect(second.canDraw).toBe(false)

    const third = tracker.update([candidate], hand, 66)
    expect(third.phase).toBe('tracking')
    expect(third.canDraw).toBe(true)
    expect(third.tip).not.toBeNull()
  })

  it('holds briefly, then drops to low confidence and lost', () => {
    const tracker = new PenTracker({ reacquireFrames: 1, holdMs: 140, lossMs: 380 })
    const candidate = candidateFor({ cx: 80, cy: 60, length: 80, width: 6 })
    const hand = grip(0.25, 0.5)
    tracker.update([candidate], hand, 0)
    expect(tracker.update([candidate], hand, 33).canDraw).toBe(true)

    const held = tracker.update([], hand, 100)
    expect(held.phase).toBe('tracking')
    expect(held.stale).toBe(true)

    const weak = tracker.update([], hand, 260)
    expect(weak.phase).toBe('low-confidence')
    expect(weak.canDraw).toBe(false)
    expect(weak.tip).not.toBeNull()

    const lost = tracker.update([], hand, 500)
    expect(lost.phase).toBe('lost')
    expect(lost.tip).toBeNull()
    expect(lost.canDraw).toBe(false)
  })

  it('rejects a barrel that is not held by the hand', () => {
    const tracker = new PenTracker({ reacquireFrames: 1 })
    const candidate = candidateFor({ cx: 80, cy: 25, length: 80, width: 6 })
    const reading = tracker.update([candidate], grip(0.5, 0.9), 0)
    expect(reading.phase).toBe('searching')
    expect(reading.canDraw).toBe(false)
  })

  it('uses the end farther from the grip as the tip', () => {
    const tracker = new PenTracker({ reacquireFrames: 1 })
    const candidate = candidateFor({ cx: 80, cy: 60, length: 80, width: 6 })
    const reading = tracker.update([candidate], grip(0.22, 0.5), 0)
    expect(reading.tip!.x).toBeGreaterThan(reading.base!.x)
  })

  it('marks an estimated tip when the barrel runs off frame', () => {
    const tracker = new PenTracker({ reacquireFrames: 1 })
    const candidate = candidateFor({ cx: 20, cy: 60, length: 90, width: 6 })
    const reading = tracker.update([candidate], grip(0.9, 0.5), 0)
    expect(reading.estimated).toBe(true)
  })

  it('does not interpolate across a loss', () => {
    const tracker = new PenTracker({ reacquireFrames: 2, lossMs: 200 })
    const left = candidateFor({ cx: 40, cy: 60, length: 80, width: 6 })
    const right = candidateFor({ cx: 130, cy: 60, length: 80, width: 6 })
    const handLeft = grip(0.1, 0.5)
    const handRight = grip(0.95, 0.5)
    tracker.update([left], handLeft, 0)
    tracker.update([left], handLeft, 33)
    expect(tracker.update([], handLeft, 500).phase).toBe('lost')

    const first = tracker.update([right], handRight, 600)
    expect(first.phase).toBe('reacquiring')
    expect(first.canDraw).toBe(false)
    const second = tracker.update([right], handRight, 633)
    expect(second.phase).toBe('tracking')
    expect(second.tip!.x).toBeGreaterThan(0.45)
  })
})
