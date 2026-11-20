import { buildColorMask, type ColorMask } from './color'
import { labelComponents } from './components'
import { fitBar, touchesEdge, type FittedBar } from './geometry'
import type { PenCandidate, PenProfile } from './types'

export interface FrameCandidate extends PenCandidate {
  /** Fitted bar in pixel coordinates, for the diagnostics overlay. */
  bar: FittedBar
  touchesEdge: boolean
  /** Yellow flag from geometry alone, before hand association. */
  /** Frame height / width, used to measure distances in frame-width units. */
  pixelAspect: number
  shapeScore: number
}

export interface DetectOptions {
  /** Minimum accepted aspect ratio. Below this it is a blob, not a barrel. */
  minAspect?: number
  /** Fraction of the frame a single component may cover. */
  maxAreaFraction?: number
}

/**
 * Finds pen-shaped components in one frame.
 *
 * This stage is deliberately blind to the hand: it only rejects shapes that
 * cannot be a barrel. Hand association and temporal continuity are applied by
 * `PenTracker`, because those need state across frames.
 */
export function findCandidates(
  image: ImageData,
  profile: PenProfile,
  options: DetectOptions = {},
): FrameCandidate[] {
  const mask = buildColorMask(image.data, image.width, image.height, profile)
  return candidatesFromMask(mask, profile, options)
}

export function candidatesFromMask(
  mask: ColorMask,
  profile: PenProfile,
  options: DetectOptions = {},
): FrameCandidate[] {
  const { width, height, strength } = mask
  const minAspect = options.minAspect ?? 2.2
  const maxAreaFraction = options.maxAreaFraction ?? 0.5
  const total = width * height
  const components = labelComponents(strength, width, height, {
    minArea: Math.max(16, Math.round(total * 0.0004)),
    maxComponents: 8,
  })

  const expectedLength = Math.max(6, profile.lengthRatio * width)
  const expectedAspect = Math.max(2.5, profile.aspect)
  const candidates: FrameCandidate[] = []

  for (const component of components) {
    if (component.area > total * maxAreaFraction) continue
    const bar = fitBar(component)
    if (!bar) continue
    if (bar.aspect < minAspect) continue
    if (bar.length < 7) continue

    const colorScore = Math.min(1, component.strength / (component.area * 255))

    // How close the fitted barrel is to the calibrated proportions, on a log
    // scale so "twice as long" and "half as long" are penalised equally.
    const aspectError = Math.abs(Math.log(bar.aspect / expectedAspect)) / Math.log(3)
    const lengthError = Math.abs(Math.log(bar.length / expectedLength)) / Math.log(3)
    const shapeScore = Math.max(0, 1 - aspectError)
    const sizeScore = Math.max(0, 1 - lengthError)

    const confidence = 0.5 * colorScore + 0.3 * shapeScore + 0.2 * sizeScore

    candidates.push({
      center: { x: bar.cx / width, y: bar.cy / height },
      ends: [
        { x: bar.ends[0]!.x / width, y: bar.ends[0]!.y / height },
        { x: bar.ends[1]!.x / width, y: bar.ends[1]!.y / height },
      ],
      length: bar.length / width,
      width: bar.width / width,
      aspect: bar.aspect,
      angle: bar.angle,
      area: component.area,
      colorScore,
      shapeScore: Math.max(0, 1 - aspectError * 0.7 - lengthError * 0.3),
      bar,
      touchesEdge: touchesEdge(bar, width, height),
      pixelAspect: height / width,
      confidence: Math.max(0, Math.min(1, confidence)),
    })
  }

  candidates.sort((a, b) => b.confidence - a.confidence)
  return candidates.slice(0, 6)
}
