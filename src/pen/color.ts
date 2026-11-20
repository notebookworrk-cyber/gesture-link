import type { PenProfile } from './types'

export interface Hsv {
  h: number
  s: number
  v: number
}

/** Converts 0-255 RGB to hue degrees, saturation and value in 0..1. */
export function rgbToHsv(r: number, g: number, b: number): Hsv {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  const v = max / 255
  const s = max === 0 ? 0 : delta / max
  let h = 0
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6
    else if (max === g) h = (b - r) / delta + 2
    else h = (r - g) / delta + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s, v }
}

/** Shortest angular distance between two hues, in degrees. */
export function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360
  return diff > 180 ? 360 - diff : diff
}

export interface ColorMask {
  width: number
  height: number
  /** Per-pixel match strength 0-255; 0 means rejected. */
  strength: Uint8Array
  /** Number of pixels with a non-zero strength. */
  count: number
}

/**
 * Builds a hue-window mask for one frame.
 *
 * The window comes from calibration rather than a hardcoded blue, because the
 * same physical pen reads differently under daylight, tungsten and monitor
 * light. Geometry is deliberately not applied here: a blue background can match
 * the window, and only the shape/hand association in `detect.ts` can reject it.
 */
export function buildColorMask(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  profile: PenProfile,
): ColorMask {
  const strength = new Uint8Array(width * height)
  const tolerance = Math.max(6, Math.min(60, profile.hueTolerance))
  const minS = Math.max(0.05, Math.min(0.95, profile.minSaturation))
  const minV = Math.max(0.02, Math.min(0.95, profile.minValue))
  const background = profile.backgroundHistogram
  const maxBackground =
    background && background.length === 36 ? Math.max(...background) : 0
  let count = 0

  for (let index = 0, pixel = 0; index < strength.length; index += 1, pixel += 4) {
    const r = data[pixel]!
    const g = data[pixel + 1]!
    const b = data[pixel + 2]!
    const max = Math.max(r, g, b)
    if (max === 0) continue
    const min = Math.min(r, g, b)
    const delta = max - min
    const v = max / 255
    if (v < minV) continue
    const s = delta / max
    if (s < minS) continue

    let h: number
    if (delta === 0) h = 0
    else if (max === r) h = ((g - b) / delta) % 6
    else if (max === g) h = (b - r) / delta + 2
    else h = (r - g) / delta + 4
    h *= 60
    if (h < 0) h += 360

    const distance = hueDistance(h, profile.hue)
    if (distance > tolerance) continue

    // Exact hue matches score highest; the window edge scores lowest. The
    // saturation excess adds a little confidence for vivid pixels.
    const hueScore = 1 - distance / tolerance
    // A hue bin that was dominated by the empty scene is background unless the
    // pixel is almost exactly the calibrated pen hue.
    if (background && background.length === 36 && maxBackground > 0) {
      const bin = Math.min(35, Math.floor(h / 10))
      if (background[bin]! / maxBackground > 0.7 && hueScore < 0.92) continue
    }
    const satScore = Math.min(1, s / Math.max(minS + 0.15, 0.2))
    const value = Math.round(255 * (0.75 * hueScore + 0.25 * satScore) * Math.min(1, (v - minV) / 0.2))
    if (value <= 0) continue
    strength[index] = value
    count += 1
  }

  return { width, height, strength, count }
}
