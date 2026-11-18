import { describe, expect, it } from 'vitest'
import { nextAdaptiveState, type AdaptiveInput } from '@/vision/adaptiveQuality'

const WIDTHS = [640, 480, 320] as const

const input = (patch: Partial<AdaptiveInput> = {}): AdaptiveInput => ({
  width: 640,
  maxWidth: 640,
  widths: WIDTHS,
  inferenceMs: 20,
  now: 1000,
  budgetMs: 42,
  urgentBudgetMs: 70,
  urgentFrames: 3,
  cooldownMs: 3000,
  slowFrames: 0,
  cooldownUntil: 0,
  ...patch,
})

describe('adaptive inference width', () => {
  it('keeps the width while inference is under budget', () => {
    expect(nextAdaptiveState(input())).toBeNull()
  })

  it('steps down once the cooldown has elapsed', () => {
    const next = nextAdaptiveState(
      input({ inferenceMs: 50, now: 4000, cooldownUntil: 2000 }),
    )
    expect(next?.width).toBe(480)
    expect(next?.cooldownUntil).toBe(7000)
    expect(next?.slowFrames).toBe(0)
  })

  it('does not step down during the cooldown', () => {
    expect(
      nextAdaptiveState(input({ inferenceMs: 50, now: 1000, cooldownUntil: 4000 })),
    ).toBeNull()
  })

  it('steps down early after several very slow frames', () => {
    const next = nextAdaptiveState(
      input({ inferenceMs: 90, now: 1000, cooldownUntil: 9000, slowFrames: 2 }),
    )
    expect(next?.width).toBe(480)
    expect(next?.cooldownUntil).toBe(4000)
  })

  it('counts consecutive slow frames and forgets them after a fast one', () => {
    const first = nextAdaptiveState(input({ inferenceMs: 90, urgentFrames: 4 }))
    expect(first?.slowFrames).toBe(1)
    const second = nextAdaptiveState(
      input({ inferenceMs: 90, urgentFrames: 4, slowFrames: 1 }),
    )
    expect(second?.slowFrames).toBe(2)
    expect(nextAdaptiveState(input({ inferenceMs: 20, slowFrames: 2 }))?.slowFrames).toBe(0)
  })

  it('never steps below the smallest processing width', () => {
    const next = nextAdaptiveState(input({ width: 320, inferenceMs: 90, slowFrames: 10 }))
    expect(next?.width).toBe(320)
  })

  it('never steps above the selected quality preset', () => {
    expect(
      nextAdaptiveState(
        input({ maxWidth: 480, inferenceMs: 90, slowFrames: 10 }),
      )?.width,
    ).toBe(320)
  })
})
