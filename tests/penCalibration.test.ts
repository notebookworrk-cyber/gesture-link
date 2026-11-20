import { describe, expect, it } from 'vitest'
import { buildColorMask } from '@/pen/color'
import { findCandidates } from '@/pen/detect'
import {
  PEN_PROFILE_KEY,
  PenCalibrator,
  clearPenProfile,
  loadPenProfile,
  savePenProfile,
} from '@/pen/profile'
import type { PenProfile } from '@/pen/types'

const WALL: [number, number, number] = [30, 140, 220]
const PEN: [number, number, number] = [0, 0, 255]

function frame(background: [number, number, number]) {
  const width = 160
  const height = 120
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

function drawBar(
  image: ImageData,
  bar: { cx: number; cy: number; length: number; width: number; angle?: number },
  color: [number, number, number],
) {
  const angle = bar.angle ?? 0
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const dx = x - bar.cx
      const dy = y - bar.cy
      const along = dx * cos + dy * sin
      const across = -dx * sin + dy * cos
      if (Math.abs(along) > bar.length / 2 || Math.abs(across) > bar.width / 2) continue
      const pixel = (y * image.width + x) * 4
      image.data[pixel] = color[0]
      image.data[pixel + 1] = color[1]
      image.data[pixel + 2] = color[2]
      image.data[pixel + 3] = 255
    }
  }
}

function backgroundFrames(count = 4): ImageData[] {
  return Array.from({ length: count }, () => frame(WALL))
}

function penFrames(count = 4): ImageData[] {
  return Array.from({ length: count }, () => {
    const image = frame(WALL)
    drawBar(image, { cx: 80, cy: 60, length: 80, width: 6, angle: 0.2 }, PEN)
    return image
  })
}

describe('calibration quality and background rejection', () => {
  it('records a measured quality report and the empty-scene histogram', () => {
    const calibrator = new PenCalibrator()
    for (const sample of backgroundFrames()) calibrator.addBackground(sample)
    for (const sample of penFrames()) calibrator.addPen(sample)
    const profile = calibrator.build(1)!

    expect(profile.backgroundHistogram).toHaveLength(36)
    expect(profile.tipEnd).toBe('far')
    expect(profile.quality).toBeDefined()
    expect(profile.quality!.score).toBeGreaterThan(0)
    expect(profile.quality!.score).toBeLessThanOrEqual(1)
  })

  it('rejects near-hue pixels dominated by the recorded background', () => {
    const background = Array.from({ length: 36 }, (_, index) => (index === 24 ? 100 : 0))
    const profile: PenProfile = {
      version: 1,
      createdAt: 1,
      hue: 240,
      hueTolerance: 20,
      minSaturation: 0.1,
      minValue: 0.05,
      aspect: 8,
      lengthRatio: 0.5,
      samples: 4,
      backgroundHistogram: background,
    }
    const data = new Uint8ClampedArray([
      30, 0, 255, 255, // hue ~247, background-dominated bin
      0, 0, 255, 255, // hue 240, exact pen hue
    ])
    const mask = buildColorMask(data, 2, 1, profile)
    expect(mask.strength[0]).toBe(0)
    expect(mask.strength[1]!).toBeGreaterThan(0)
  })
})

describe('pen calibration', () => {
  it('learns the pen hue and ignores a blue background', () => {
    const calibrator = new PenCalibrator()
    for (const sample of backgroundFrames()) calibrator.addBackground(sample)
    for (const sample of penFrames()) calibrator.addPen(sample)

    const profile = calibrator.build(1)
    expect(profile).not.toBeNull()
    // The pen reads 240 degrees; the wall reads about 205.
    expect(Math.abs(profile!.hue - 240)).toBeLessThan(9)
    expect(Math.abs(profile!.hue - 205)).toBeGreaterThan(20)
    expect(profile!.aspect).toBeGreaterThan(2.5)
    expect(profile!.lengthRatio).toBeGreaterThan(0.3)
    expect(profile!.samples).toBe(4)
  })

  it('returns null when the pen was never shown', () => {
    const calibrator = new PenCalibrator()
    for (const sample of backgroundFrames()) {
      calibrator.addBackground(sample)
      calibrator.addPen(sample)
    }
    expect(calibrator.build()).toBeNull()
  })

  it('returns null when there are too few samples', () => {
    const calibrator = new PenCalibrator()
    calibrator.addBackground(frame(WALL))
    calibrator.addPen(frame(WALL))
    expect(calibrator.build()).toBeNull()
  })

  it('produces a profile that detects the calibrated pen', () => {
    const calibrator = new PenCalibrator()
    for (const sample of backgroundFrames()) calibrator.addBackground(sample)
    for (const sample of penFrames()) calibrator.addPen(sample)
    const profile = calibrator.build(1)!

    const candidates = findCandidates(penFrames(1)[0]!, profile)
    expect(candidates.length).toBeGreaterThan(0)
    expect(candidates[0]!.confidence).toBeGreaterThan(0.5)

    // A frame that only contains the wall must not yield a barrel.
    expect(findCandidates(frame(WALL), profile)).toHaveLength(0)
  })

  it('round-trips through storage', () => {
    const profile: PenProfile = {
      version: 1,
      createdAt: 1,
      hue: 238,
      hueTolerance: 18,
      minSaturation: 0.3,
      minValue: 0.08,
      aspect: 7,
      lengthRatio: 0.44,
      samples: 5,
    }
    savePenProfile(profile)
    expect(localStorage.getItem(PEN_PROFILE_KEY)).not.toBeNull()
    expect(loadPenProfile()).toEqual(profile)
    clearPenProfile()
    expect(loadPenProfile()).toBeNull()
  })

  it('rejects a corrupted stored profile', () => {
    localStorage.setItem(PEN_PROFILE_KEY, '{"version":1,"hue":"blue"}')
    expect(loadPenProfile()).toBeNull()
  })
})
