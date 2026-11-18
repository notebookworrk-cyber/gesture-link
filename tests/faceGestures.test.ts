import { describe, expect, it } from 'vitest'
import {
  FaceGestureDetector,
  defaultFaceDetectorOptions,
} from '@/face/FaceGestureDetector'
import { FaceCalibrator } from '@/face/calibration'
import { faceMetrics } from '@/face/faceMetrics'
import type { FaceReading, Landmark } from '@/vision/types'

const STEP = 66

interface FaceOptions {
  /** Head turn in eye-distance units. */
  yaw?: number
  /** Head tilt in eye-distance units. */
  pitch?: number
  smile?: number | null
  blink?: number | null
}

/**
 * Builds a face whose eye line is 0.2 wide, so a yaw of 0.1 moves the nose by
 * 0.02 in image space. Blendshapes are omitted entirely when both scores are
 * null, which is what the engine does without blendshape output.
 */
function makeFace(options: FaceOptions = {}): FaceReading {
  const yaw = options.yaw ?? 0
  const pitch = options.pitch ?? 0
  const landmarks: Landmark[] = Array.from({ length: 478 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
  }))
  landmarks[33] = { x: 0.4, y: 0.5, z: 0 }
  landmarks[263] = { x: 0.6, y: 0.5, z: 0 }
  landmarks[1] = { x: 0.5 + yaw * 0.2, y: 0.5 + pitch * 0.2, z: 0 }

  const smile = options.smile ?? null
  const blink = options.blink ?? null
  const blendshapes =
    smile === null && blink === null
      ? undefined
      : {
          mouthSmileLeft: smile ?? 0,
          mouthSmileRight: smile ?? 0,
          eyeBlinkLeft: blink ?? 0,
          eyeBlinkRight: blink ?? 0,
        }

  return {
    landmarks,
    box: { x: 0.4, y: 0.42, width: 0.2, height: 0.28 },
    roll: 0,
    blendshapes,
  }
}

interface Frame {
  at: number
  face: FaceReading | null
}

function frames(count: number, build: (index: number) => FaceOptions, from = 0): Frame[] {
  return Array.from({ length: count }, (_, index) => ({
    at: from + index * STEP,
    face: makeFace(build(index)),
  }))
}

function run(
  detector: FaceGestureDetector,
  input: Frame[],
): Array<{ id: string; confidence: number; at: number }> {
  const completed: Array<{ id: string; confidence: number; at: number }> = []
  for (const frame of input) {
    const result = detector.update(frame.face, frame.at)
    for (const entry of result.completed) {
      completed.push({ id: entry.id, confidence: entry.confidence, at: frame.at })
    }
  }
  return completed
}

const detector = (patch: Partial<typeof defaultFaceDetectorOptions> = {}) =>
  new FaceGestureDetector({ ...defaultFaceDetectorOptions, ...patch })

describe('face metrics', () => {
  it('measures head turn and tilt in eye-distance units', () => {
    const metrics = faceMetrics(makeFace({ yaw: 0.1, pitch: -0.05 }))
    expect(metrics.valid).toBe(true)
    expect(metrics.yaw).toBeCloseTo(0.1, 5)
    expect(metrics.pitch).toBeCloseTo(-0.05, 5)
  })

  it('reports missing blendshapes as null instead of zero', () => {
    const metrics = faceMetrics(makeFace())
    expect(metrics.smile).toBeNull()
    expect(metrics.blink).toBeNull()
    expect(faceMetrics(makeFace({ smile: 0.4, blink: 0.2 })).smile).toBeCloseTo(0.4)
  })
})

describe('face gestures', () => {
  it('produces no event for a still face', () => {
    const result = run(detector(), frames(90, () => ({ pitch: 0.25 })))
    expect(result).toEqual([])
  })

  it('fires one YES for a full nod and nothing for a single dip', () => {
    const nod = [0, 0.04, 0.08, 0.12, 0.08, 0.04, 0, 0.04, 0.08]
    const result = run(
      detector(),
      frames(nod.length, (index) => ({ pitch: 0.25 + (nod[index] ?? 0) })),
    )
    expect(result.map((entry) => entry.id)).toEqual(['yes'])

    const dip = [0, 0.04, 0.08, 0.12, 0.08, 0.04, 0]
    const single = run(
      detector(),
      frames(dip.length, (index) => ({ pitch: 0.25 + (dip[index] ?? 0) })),
    )
    expect(single).toEqual([])
  })

  it('fires NO for a head shake and not YES', () => {
    // Right, left, right: two direction changes and a real span.
    const shake = [0, 0.05, 0.1, 0.15, 0.1, 0.05, 0, 0.05, 0.1]
    const result = run(
      detector(),
      frames(shake.length, (index) => ({ yaw: shake[index] ?? 0 })),
    )
    expect(result.map((entry) => entry.id)).toEqual(['no'])
  })

  it('never fires NO for a single sideways movement', () => {
    const swipe = [0, 0.05, 0.1, 0.15, 0.1, 0.05, 0, -0.05, -0.1]
    const result = run(
      detector(),
      frames(swipe.length, (index) => ({ yaw: swipe[index] ?? 0 })),
    )
    expect(result).toEqual([])
  })

  it('respects the per-gesture switches', () => {
    const nod = [0, 0.04, 0.08, 0.12, 0.08, 0.04, 0, 0.04, 0.08]
    const result = run(
      detector({ nod: false }),
      frames(nod.length, (index) => ({ pitch: 0.25 + (nod[index] ?? 0) })),
    )
    expect(result).toEqual([])
  })

  it('never fires while face gestures are disabled', () => {
    const nod = [0, 0.04, 0.08, 0.12, 0.08, 0.04, 0, 0.04, 0.08]
    const result = run(
      detector({ enabled: false }),
      frames(nod.length, (index) => ({ pitch: 0.25 + (nod[index] ?? 0) })),
    )
    expect(result).toEqual([])
  })

  it('fires SMILE only after the hold time', () => {
    // 300 ms of smiling is not enough.
    const short = run(detector(), frames(6, () => ({ smile: 0.7 })))
    expect(short).toEqual([])

    // 600 ms is enough, and a held smile commits once.
    const held = run(detector(), frames(25, () => ({ smile: 0.7 })))
    expect(held.map((entry) => entry.id)).toEqual(['smile'])
    expect(held[0]!.confidence).toBeCloseTo(0.7)
  })

  it('does not fire SMILE without blendshapes', () => {
    const result = run(detector(), frames(30, () => ({ smile: null })))
    expect(result).toEqual([])
  })

  it('never treats a blink as a deliberate eye closure', () => {
    // Closed for roughly 200 ms, then open again.
    const input = frames(30, (index) => ({
      blink: index >= 6 && index <= 8 ? 0.9 : 0.05,
    }))
    expect(run(detector(), input)).toEqual([])
  })

  it('fires EYES CLOSED and then EYES OPEN for a deliberate closure', () => {
    const input = frames(30, (index) => ({
      blink: index >= 5 && index <= 19 ? 0.9 : 0.05,
    }))
    const result = run(detector(), input)
    expect(result.map((entry) => entry.id)).toEqual(['eyes-closed', 'eyes-open'])
    expect(result[0]!.confidence).toBeCloseTo(0.9)
  })

  it('publishes closure time only while the eyes are shut', () => {
    const subject = detector()
    subject.update(makeFace({ blink: 0.05 }), 0)
    const closed = subject.update(makeFace({ blink: 0.9 }), 300)
    expect(closed.state.eyesClosed).toBe(true)
    expect(closed.state.closureMs).toBe(0)
    const later = subject.update(makeFace({ blink: 0.9 }), 700)
    expect(later.state.closureMs).toBe(400)
  })

  it('uses calibration to move the smile threshold', () => {
    const calibrated = detector({
      calibration: { yaw: 0, pitch: 0, smile: 0.4, blink: 0.05, capturedAt: 1 },
    })
    expect(calibrated.smileThreshold).toBeCloseTo(0.62)
    // A 0.5 smile is below the calibrated threshold.
    expect(run(calibrated, frames(30, () => ({ smile: 0.5 })))).toEqual([])
    // A 0.8 smile is above it.
    expect(
      run(calibrated, frames(30, () => ({ smile: 0.8 }))).map((entry) => entry.id),
    ).toEqual(['smile'])
  })

  it('clears hold state when the face leaves but keeps useful state', () => {
    const subject = detector()
    const smile = frames(6, () => ({ smile: 0.7 }))
    run(subject, smile)
    const lost = subject.update(null, 400)
    expect(lost.state.present).toBe(false)
    expect(lost.state.smile).toBeNull()

    // After the face returns, the short smile does not count as held.
    expect(run(subject, frames(4, () => ({ smile: 0.7 }), 500))).toEqual([])
  })

  it('is fully reset', () => {
    const subject = detector()
    const nod = [0, 0.04, 0.08, 0.12, 0.08, 0.04, 0, 0.04, 0.08]
    run(subject, frames(nod.length, (index) => ({ pitch: 0.25 + (nod[index] ?? 0) })))
    expect(subject.current.last).toBe('yes')

    subject.reset()
    expect(subject.current.last).toBeNull()
    expect(subject.current.present).toBe(false)

    // The old cooldown is gone after a reset, so the same nod fires again.
    const again = run(subject, frames(nod.length, (index) => ({ pitch: 0.25 + (nod[index] ?? 0) })))
    expect(again.map((entry) => entry.id)).toEqual(['yes'])
  })
})

describe('face calibration', () => {
  it('stores the median of the collected neutral face', () => {
    const calibrator = new FaceCalibrator()
    for (const yaw of [0.02, 0.04, 0.03, 0.01, 0.05]) {
      calibrator.add(faceMetrics(makeFace({ yaw, smile: 0.1, blink: 0.2 })))
    }
    const calibration = calibrator.finish(1234)
    expect(calibration).not.toBeNull()
    expect(calibration!.yaw).toBeCloseTo(0.03)
    expect(calibration!.smile).toBeCloseTo(0.1)
    expect(calibration!.blink).toBeCloseTo(0.2)
    expect(calibration!.capturedAt).toBe(1234)
    expect(calibrator.count).toBe(0)
  })

  it('ignores invalid faces and refuses an empty calibration', () => {
    const calibrator = new FaceCalibrator()
    calibrator.add({ valid: false, yaw: 0, pitch: 0, smile: null, blink: null })
    expect(calibrator.count).toBe(0)
    expect(calibrator.finish(1)).toBeNull()
  })
})
