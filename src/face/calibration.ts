import type { FaceMetrics } from './faceMetrics'
import type { FaceCalibration } from './types'

interface NeutralSample {
  yaw: number
  pitch: number
  smile: number | null
  blink: number | null
}

/** Fallback baselines when the landmarker returned no blendshapes. */
const DEFAULT_SMILE = 0.05
const DEFAULT_BLINK = 0.05

/**
 * Collects a few seconds of a relaxed face and turns it into baselines.
 *
 * The median is used instead of the mean so a single blink or a swallowed
 * expression during calibration cannot shift every later threshold.
 */
export class FaceCalibrator {
  private samples: NeutralSample[] = []

  add(metrics: FaceMetrics): void {
    if (!metrics.valid) return
    this.samples.push({
      yaw: metrics.yaw,
      pitch: metrics.pitch,
      smile: metrics.smile,
      blink: metrics.blink,
    })
  }

  get count(): number {
    return this.samples.length
  }

  finish(at: number): FaceCalibration | null {
    if (this.samples.length === 0) return null
    const calibration: FaceCalibration = {
      yaw: median(this.samples.map((sample) => sample.yaw)) ?? 0,
      pitch: median(this.samples.map((sample) => sample.pitch)) ?? 0,
      smile:
        median(
          this.samples
            .map((sample) => sample.smile)
            .filter((value): value is number => value !== null),
        ) ?? DEFAULT_SMILE,
      blink:
        median(
          this.samples
            .map((sample) => sample.blink)
            .filter((value): value is number => value !== null),
        ) ?? DEFAULT_BLINK,
      capturedAt: at,
    }
    this.samples = []
    return calibration
  }

  reset(): void {
    this.samples = []
  }
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 0) {
    return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
  }
  return sorted[middle] ?? null
}
