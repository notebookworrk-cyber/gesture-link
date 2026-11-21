import { describe, expect, it } from 'vitest'
import { buildColorMask } from '@/pen/color'
import { labelComponents } from '@/pen/components'
import { findCandidates } from '@/pen/detect'
import { fitBar } from '@/pen/geometry'
import { PenTracker } from '@/pen/tracker'
import type { PenProfile } from '@/pen/types'
import { resetWhiteboardForTests, useWhiteboard } from '@/whiteboard/store'

/**
 * Real measurements of the physical-pen pipeline. Deliberately gated: the
 * default test run must stay fast and deterministic. Run with `PERF=1`.
 *
 * These are CPU timings for the pure-JS stages only. They are NOT a claim about
 * end-to-end camera latency, FPS or behaviour on the target laptop; see
 * PERFORMANCE_BASELINE.md for what was and was not measured.
 */

const WIDTH = 640
const HEIGHT = 480

const profile: PenProfile = {
  version: 1,
  createdAt: 0,
  hue: 240,
  hueTolerance: 20,
  minSaturation: 0.3,
  minValue: 0.08,
  aspect: 9,
  lengthRatio: WIDTH > 0 ? 220 / WIDTH : 0.4,
  samples: 8,
}

const grip = { point: { x: 0.52, y: 0.5 }, radius: 0.1, span: 0.2 }

function syntheticFrame(): ImageData {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4)
  for (let index = 0; index < WIDTH * HEIGHT; index += 1) {
    const pixel = index * 4
    data[pixel] = 120
    data[pixel + 1] = 124
    data[pixel + 2] = 132
    data[pixel + 3] = 255
  }
  const cx = WIDTH * 0.52
  const cy = HEIGHT * 0.5
  const angle = -0.5
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const halfLength = 110
  const halfWidth = 11
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const dx = x - cx
      const dy = y - cy
      const along = dx * cos + dy * sin
      const across = -dx * sin + dy * cos
      if (Math.abs(along) > halfLength || Math.abs(across) > halfWidth) continue
      const pixel = (y * WIDTH + x) * 4
      data[pixel] = 20
      data[pixel + 1] = 40
      data[pixel + 2] = 235
    }
  }
  return { width: WIDTH, height: HEIGHT, data } as unknown as ImageData
}

type Sample = { label: string; iterations: number; mean: number; p50: number; p95: number }

function measure(label: string, iterations: number, action: (index: number) => void): Sample {
  for (let i = 0; i < 5; i += 1) action(i)
  const samples: number[] = []
  for (let i = 0; i < iterations; i += 1) {
    const start = performance.now()
    action(i)
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length
  const p50 = samples[Math.floor(samples.length * 0.5)]!
  const p95 = samples[Math.floor(samples.length * 0.95)]!
  const result = {
    label,
    iterations,
    mean: round(mean),
    p50: round(p50),
    p95: round(p95),
  }
  // Machine-readable line for the performance report.
  console.log(`PERF ${JSON.stringify(result)}`)
  return result
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

// Vitest runs in Node, but the project tsconfig does not include @types/node.
// Read the flag through globalThis so typecheck stays clean.
const PERF_ENABLED = Boolean(
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PERF === '1',
)
const runIfPerf = describe.runIf(PERF_ENABLED)

runIfPerf('pen pipeline measurements (PERF=1)', () => {
  it('measures a complete synthetic frame with fps and dropped frames', () => {
    const image = syntheticFrame()
    const tracker = new PenTracker()
    const durations: number[] = []
    for (let index = 0; index < 300; index += 1) {
      const start = performance.now()
      // findCandidates is the real penPass call: mask + components + bar fit.
      const candidates = findCandidates(image, profile)
      tracker.update(candidates, grip, 1000 + index * 33)
      durations.push(performance.now() - start)
    }
    durations.sort((a, b) => a - b)
    const mean = durations.reduce((sum, value) => sum + value, 0) / durations.length
    const stats = {
      label: 'synthetic pen frame (findCandidates + tracker)',
      frames: durations.length,
      mean: round(mean),
      p50: round(durations[Math.floor(durations.length * 0.5)]!),
      p95: round(durations[Math.floor(durations.length * 0.95)]!),
      effectiveFps: round(1000 / mean),
      over16ms: durations.filter((value) => value > 16.67).length,
      over33ms: durations.filter((value) => value > 33.33).length,
    }
    console.log(`PERF ${JSON.stringify(stats)}`)
    expect(stats.frames).toBe(300)
  })

  it('measures mask, components, bar fit, tracker and store append', async () => {
    const image = syntheticFrame()
    const mask = buildColorMask(image.data, image.width, image.height, profile)
    const components = labelComponents(mask.strength, mask.width, mask.height, {
      minArea: Math.max(16, Math.round((mask.width * mask.height) * 0.0004)),
      maxComponents: 8,
    })
    expect(components.length).toBeGreaterThan(0)
    expect(components[0]).toBeDefined()

    const results: Sample[] = []
    results.push(measure('buildColorMask', 120, () => {
      buildColorMask(image.data, image.width, image.height, profile)
    }))
    results.push(measure('labelComponents', 120, () => {
      labelComponents(mask.strength, mask.width, mask.height, {
        minArea: Math.max(16, Math.round((mask.width * mask.height) * 0.0004)),
        maxComponents: 8,
      })
    }))
    results.push(measure('fitBar', 120, () => {
      fitBar(components[0]!)
    }))
    results.push(measure('findCandidates (full detect)', 120, () => {
      findCandidates(image, profile)
    }))

    const candidates = findCandidates(image, profile)
    expect(candidates.length).toBeGreaterThan(0)
    const tracker = new PenTracker()
    results.push(measure('PenTracker.update', 240, (index) => {
      tracker.update(candidates, grip, 1000 + index * 16)
    }))

    resetWhiteboardForTests()
    const state = useWhiteboard.getState()
    await state.init()
    state.setTool('pen')
    state.beginHistory()
    const strokeId = state.addStroke('pen', [{ x: 10, y: 10 }])
    expect(strokeId).toBeTruthy()
    results.push(measure('store.appendStrokePoints (1 point)', 600, (index) => {
      useWhiteboard.getState().appendStrokePoints(strokeId!, [{ x: 10 + index * 0.1, y: 20 }])
    }))
    resetWhiteboardForTests()

    for (const result of results) expect(result.iterations).toBeGreaterThan(0)
  })
})
