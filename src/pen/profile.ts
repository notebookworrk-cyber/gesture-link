import { buildColorMask } from './color'
import { labelComponents } from './components'
import { fitBar } from './geometry'
import type { PenProfile, PenQuality } from './types'

export const PEN_PROFILE_KEY = 'gesturelink.pen.v1'

const HUE_BINS = 36
const BIN_DEGREES = 360 / HUE_BINS

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    return null
  }
}

export function loadPenProfile(): PenProfile | null {
  const store = storage()
  if (!store) return null
  try {
    const raw = store.getItem(PEN_PROFILE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PenProfile
    if (parsed?.version !== 1) return null
    const numbers = [
      parsed.hue,
      parsed.hueTolerance,
      parsed.minSaturation,
      parsed.minValue,
      parsed.aspect,
      parsed.lengthRatio,
    ]
    if (!numbers.every((value) => Number.isFinite(value))) return null
    return parsed
  } catch {
    return null
  }
}

export function savePenProfile(profile: PenProfile): void {
  const store = storage()
  if (!store) return
  try {
    store.setItem(PEN_PROFILE_KEY, JSON.stringify(profile))
  } catch {
    // A blocked store must not break a running session.
  }
}

export function clearPenProfile(): void {
  const store = storage()
  if (!store) return
  try {
    store.removeItem(PEN_PROFILE_KEY)
  } catch {
    // Ignored for the same reason as savePenProfile.
  }
}

/** Central guide box where calibration expects the pen to be held. */
export function guideRect(width: number, height: number) {
  return {
    x: Math.round(width * 0.18),
    y: Math.round(height * 0.12),
    width: Math.round(width * 0.64),
    height: Math.round(height * 0.76),
  }
}

/** Hue histogram of saturated pixels inside the guide box. */
export function hueHistogram(frame: ImageData): Float64Array {
  const histogram = new Float64Array(HUE_BINS)
  const rect = guideRect(frame.width, frame.height)
  const data = frame.data
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      const pixel = (y * frame.width + x) * 4
      const r = data[pixel]!
      const g = data[pixel + 1]!
      const b = data[pixel + 2]!
      const max = Math.max(r, g, b)
      if (max === 0) continue
      const min = Math.min(r, g, b)
      const delta = max - min
      const v = max / 255
      if (v < 0.1) continue
      const s = delta / max
      if (s < 0.22) continue
      let h = 0
      if (delta !== 0) {
        if (max === r) h = ((g - b) / delta) % 6
        else if (max === g) h = (b - r) / delta + 2
        else h = (r - g) / delta + 4
        h *= 60
        if (h < 0) h += 360
      }
      const bin = Math.min(HUE_BINS - 1, Math.floor(h / BIN_DEGREES))
      histogram[bin] = histogram[bin]! + s * v
    }
  }
  return histogram
}

interface Sample {
  frame: ImageData
  histogram: Float64Array
}

/**
 * Two-step calibration.
 *
 * Step one records the empty scene, step two records the pen in the same box.
 * Subtracting the two histograms means a blue desk, a blue wall or a blue shirt
 * contributes to both and cancels out, which a single-frame "find the blue"
 * approach cannot do.
 */
export class PenCalibrator {
  private readonly background: Sample[] = []
  private readonly pen: Sample[] = []

  addBackground(frame: ImageData): number {
    this.background.push({ frame, histogram: hueHistogram(frame) })
    return this.background.length
  }

  addPen(frame: ImageData): number {
    this.pen.push({ frame, histogram: hueHistogram(frame) })
    return this.pen.length
  }

  get backgroundSamples(): number {
    return this.background.length
  }

  get penSamples(): number {
    return this.pen.length
  }

  reset(): void {
    this.background.length = 0
    this.pen.length = 0
  }

  /**
   * Builds a profile, or null when the difference between the two steps is too
   * small to trust. The caller shows that failure instead of saving nonsense.
   */
  build(now = Date.now()): PenProfile | null {
    if (this.background.length < 3 || this.pen.length < 3) return null

    const background = averageHistogram(this.background)
    const pen = averageHistogram(this.pen)
    const difference = new Float64Array(HUE_BINS)
    let peak = 0
    let peakBin = -1
    for (let bin = 0; bin < HUE_BINS; bin += 1) {
      const value = Math.max(0, pen[bin]! - background[bin]!)
      difference[bin] = value
      if (value > peak) {
        peak = value
        peakBin = bin
      }
    }
    // A short, dim pen can produce a peak around 120 in a 160 px frame, which
    // the old absolute floor of 150 rejected — so no profile was ever saved and
    // writing was impossible. Use a small noise floor plus a relative check:
    // with no pen shown the difference histogram is essentially zero.
    const totalDifference = difference.reduce((sum, value) => sum + value, 0)
    if (peakBin < 0 || peak < 40 || totalDifference < 50 || peak / totalDifference < 0.12) return null

    // The accepted window is the contiguous run around the peak that is at
    // least a third of it. This adapts to how wide the pen's shade really is.
    const threshold = peak * 0.34
    let low = peakBin
    let high = peakBin
    while (low > 0 && difference[low - 1]! >= threshold) low -= 1
    while (high < HUE_BINS - 1 && difference[high + 1]! >= threshold) high += 1
    const hue = peakBin * BIN_DEGREES + BIN_DEGREES / 2
    const tolerance = Math.max(13, Math.min(46, ((high - low + 1) * BIN_DEGREES) / 2))

    const provisional: PenProfile = {
      version: 1,
      createdAt: now,
      hue,
      hueTolerance: tolerance,
      minSaturation: 0.28,
      minValue: 0.06,
      aspect: 5,
      lengthRatio: 0.42,
      samples: this.pen.length,
    }

    // Refine the saturation floor and geometry from the pen frames themselves.
    const saturations: number[] = []
    const aspects: number[] = []
    const lengths: number[] = []
    const angles: number[] = []
    for (const sample of this.pen) {
      const mask = buildColorMask(sample.frame.data, sample.frame.width, sample.frame.height, provisional)
      collectSaturation(sample.frame, mask.strength, saturations)
      const components = labelComponents(mask.strength, sample.frame.width, sample.frame.height, {
        minArea: 20,
        maxComponents: 6,
      })
      for (const component of components) {
        const bar = fitBar(component)
        if (!bar || bar.aspect < 2.4) continue
        aspects.push(bar.aspect)
        lengths.push(bar.length / sample.frame.width)
        angles.push(bar.angle)
      }
    }

    const minSaturation = Math.max(0.12, Math.min(0.6, percentile(saturations, 0.15) || 0.3))
    const aspect = median(aspects) || 5
    const lengthRatio = median(lengths) || 0.42
    const quality = measureQuality(peak, pen, aspects, angles)

    return {
      ...provisional,
      minSaturation,
      aspect: Math.max(2.6, Math.min(14, aspect)),
      lengthRatio: Math.max(0.12, Math.min(0.9, lengthRatio)),
      samples: this.pen.length,
      backgroundHistogram: Array.from(background),
      tipEnd: 'far',
      quality,
    }
  }
}

/** Derived from the recorded samples only; never a fabricated accuracy. */
function measureQuality(
  peak: number,
  pen: Float64Array,
  aspects: number[],
  angles: number[],
): PenQuality {
  const total = pen.reduce((sum, value) => sum + value, 0)
  const contrast = total > 0 ? Math.min(1, peak / total) : 0
  const meanAspect = aspects.length ? aspects.reduce((a, b) => a + b, 0) / aspects.length : 0
  const aspectVariance = aspects.length
    ? aspects.reduce((sum, value) => sum + (value - meanAspect) ** 2, 0) / aspects.length
    : 0
  const shape = meanAspect > 0
    ? Math.max(0, 1 - Math.sqrt(aspectVariance) / (meanAspect * 0.5))
    : 0
  // Bar orientation is symmetric over PI; double the angle before averaging.
  const cos = angles.length
    ? angles.reduce((sum, angle) => sum + Math.cos(angle * 2), 0) / angles.length
    : 1
  const sin = angles.length
    ? angles.reduce((sum, angle) => sum + Math.sin(angle * 2), 0) / angles.length
    : 0
  const orientations = angles.length > 1 ? Math.min(1, (1 - Math.hypot(cos, sin)) * 1.5) : 0
  return {
    contrast,
    shape,
    orientations,
    score: 0.45 * contrast + 0.3 * shape + 0.25 * orientations,
  }
}

function averageHistogram(samples: Sample[]): Float64Array {
  const total = new Float64Array(HUE_BINS)
  for (const sample of samples) {
    for (let bin = 0; bin < HUE_BINS; bin += 1) {
      total[bin] = total[bin]! + sample.histogram[bin]! / samples.length
    }
  }
  return total
}

function collectSaturation(frame: ImageData, mask: Uint8Array, out: number[]): void {
  const data = frame.data
  for (let index = 0; index < mask.length; index += 1) {
    if (mask[index] === 0) continue
    const pixel = index * 4
    const r = data[pixel]!
    const g = data[pixel + 1]!
    const b = data[pixel + 2]!
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    if (max === 0) continue
    out.push((max - min) / max)
  }
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))
  return sorted[index]!
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  return percentile(values, 0.5)
}
