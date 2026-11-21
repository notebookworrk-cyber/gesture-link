import { describe, expect, it } from 'vitest'
import { PenCalibrator } from '@/pen/profile'

const WALL: [number, number, number] = [150, 150, 150]

function frame(
  background: [number, number, number],
  pen?: { color: [number, number, number]; length: number; width: number },
): ImageData {
  const width = 160
  const height = 120
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i += 1) {
    const p = i * 4
    data[p] = background[0]
    data[p + 1] = background[1]
    data[p + 2] = background[2]
    data[p + 3] = 255
  }
  if (pen) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (Math.abs(y - 60) > pen.width / 2 || Math.abs(x - 80) > pen.length / 2) continue
        const p = (y * width + x) * 4
        data[p] = pen.color[0]
        data[p + 1] = pen.color[1]
        data[p + 2] = pen.color[2]
      }
    }
  }
  return { width, height, data } as unknown as ImageData
}

describe('6.1.1 pen calibration recovery', () => {
  it('builds a profile for a short, dim pen on a neutral wall', () => {
    // Regression: the old absolute peak floor of 150 rejected this real-world
    // pen, so no profile was saved, penPhase stayed "off" and writing failed.
    const calibrator = new PenCalibrator()
    for (let i = 0; i < 6; i += 1) calibrator.addBackground(frame(WALL))
    for (let i = 0; i < 10; i += 1) {
      calibrator.addPen(frame(WALL, { color: [60, 80, 200], length: 45, width: 5 }))
    }
    const profile = calibrator.build(1)
    expect(profile).not.toBeNull()
    expect(profile!.samples).toBe(10)
  })

  it('still refuses to build when the pen was never shown', () => {
    const calibrator = new PenCalibrator()
    for (let i = 0; i < 6; i += 1) calibrator.addBackground(frame(WALL))
    for (let i = 0; i < 10; i += 1) calibrator.addPen(frame(WALL))
    expect(calibrator.build(1)).toBeNull()
  })
})
