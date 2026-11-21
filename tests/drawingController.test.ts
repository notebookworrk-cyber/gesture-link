import { describe, expect, it } from 'vitest'
import {
  DrawingController,
  type StrokeCommand,
  type StrokeValidity,
  type TipStatus,
} from '@/interaction/drawingController'
import { ClickSequencer } from '@/interaction/clickSequencer'

const penValid: StrokeValidity = {
  source: 'pen',
  trackingValid: true,
  tipStatus: 'detected',
  confidence: 0.9,
  minConfidence: 0.52,
  mappingValid: true,
  trackingLost: false,
  uiConflict: false,
  mousePosture: false,
  overCanvas: true,
  presentation: false,
}

function patch(overrides: Partial<StrokeValidity>): StrokeValidity {
  return { ...penValid, ...overrides }
}

function armDrawing(controller: DrawingController): void {
  controller.handleClick(1, 'canvas')
  expect(controller.snapshot().mode).toBe('drawing')
}

describe('drawing controller — idle invariant', () => {
  it('creates zero strokes while the pen moves and no click was made', () => {
    const controller = new DrawingController()
    for (let frame = 0; frame < 300; frame += 1) {
      const point = { x: (frame % 100) / 100, y: ((frame * 7) % 100) / 100 }
      const command = controller.sample(penValid, point, frame * 16)
      expect(command.type).toBe('none')
      expect(controller.snapshot().active).toBe(false)
    }
    expect(controller.snapshot().strokeStarts).toBe(0)
  })

  it('starts in idle with no intent on every fresh controller', () => {
    const controller = new DrawingController()
    expect(controller.snapshot()).toMatchObject({
      mode: 'idle',
      intent: null,
      active: false,
      strokeStarts: 0,
    })
  })

  it('never lets camera noise, tracking reacquisition or cursor movement arm ink', () => {
    const controller = new DrawingController()
    const frames: StrokeValidity[] = [
      patch({ trackingValid: false, tipStatus: 'lost' }),
      patch({ trackingLost: true, tipStatus: 'lost' }),
      patch({ confidence: 0.1 }),
      patch({ uiConflict: true }),
      patch({ overCanvas: false }),
      patch({ tipStatus: 'estimated' }),
    ]
    for (const [index, validity] of frames.entries()) {
      expect(controller.sample(validity, { x: index / 10, y: 0.5 }, index * 20).type).toBe('none')
    }
    expect(controller.snapshot().strokeStarts).toBe(0)
  })
})

describe('drawing controller — explicit drawing', () => {
  it('arms on a canvas click, appends only while valid, and stops on the next click', () => {
    const controller = new DrawingController()
    armDrawing(controller)

    const begin = controller.sample(penValid, { x: 0.2, y: 0.3 }, 100)
    expect(begin).toMatchObject({ type: 'begin', intent: 'draw', source: 'pen' })
    expect(controller.sample(penValid, { x: 0.21, y: 0.31 }, 116).type).toBe('continue')

    controller.handleClick(1, 'canvas')
    expect(controller.snapshot().intent).toBeNull()
    expect(controller.snapshot().mode).toBe('pen-ready')
    expect(controller.sample(penValid, { x: 0.22, y: 0.32 }, 132).type).toBe('none')
    expect(controller.snapshot().strokeStarts).toBe(1)
  })

  it('routes a confirmed double click to eraser exactly once', () => {
    const sequencer = new ClickSequencer()
    const controller = new DrawingController()
    const posture = { indexDown: false, middleDown: false }
    const down = { indexDown: true, middleDown: false }

    sequencer.step(posture, 0)
    sequencer.step(posture, 100)
    for (const event of sequencer.step(down, 120)) {
      controller.handleClick(event.count, 'canvas')
    }
    for (const event of sequencer.step(down, 180)) {
      controller.handleClick(event.count, 'canvas')
    }
    sequencer.step(posture, 220)
    sequencer.step(down, 260)
    for (const event of sequencer.step(down, 330)) {
      controller.handleClick(event.count, 'canvas')
    }
    expect(controller.snapshot().mode).toBe('erasing')

    // No stale single click may be delivered later.
    for (const event of sequencer.step(posture, 900)) {
      controller.handleClick(event.count, 'canvas')
    }
    expect(controller.snapshot().mode).toBe('erasing')
    expect(controller.snapshot().strokeStarts).toBe(0)
  })

  it('emits exactly one click when the finger is held, not a repeat storm', () => {
    const sequencer = new ClickSequencer()
    const controller = new DrawingController()
    sequencer.step({ indexDown: false, middleDown: false }, 0)
    sequencer.step({ indexDown: false, middleDown: false }, 100)
    const events: unknown[] = []
    for (let t = 120; t < 2000; t += 33) {
      const step = sequencer.step({ indexDown: true, middleDown: false }, t)
      for (const event of step) controller.handleClick(event.count, 'canvas')
      events.push(...step)
    }
    // The press is latched once; the click fires immediately and never repeats
    // while the finger stays down.
    expect(events).toHaveLength(1)
    expect(controller.snapshot().intent).toBe('draw')
  })
})

describe('drawing controller — tracking failure', () => {
  it('ends the stroke on loss, keeps the intent, and restarts a new stroke', () => {
    const controller = new DrawingController()
    armDrawing(controller)
    expect(controller.sample(penValid, { x: 0.1, y: 0.1 }, 0).type).toBe('begin')
    expect(controller.sample(penValid, { x: 0.15, y: 0.12 }, 16).type).toBe('continue')

    const lost = patch({ trackingLost: true, trackingValid: false, tipStatus: 'lost', confidence: 0 })
    expect(controller.sample(lost, { x: 0.9, y: 0.9 }, 32)).toMatchObject({ type: 'end', reason: 'loss' })
    // Explicit intent survives a tracking gap; switching writing off on a
    // single dropped frame made the whiteboard unusable.
    expect(controller.snapshot().intent).toBe('draw')
    expect(controller.snapshot().mode).toBe('tracking-lost')

    const resumed = controller.sample(penValid, { x: 0.8, y: 0.8 }, 500)
    expect(resumed).toMatchObject({ type: 'begin', intent: 'draw' })
    expect(controller.snapshot().strokeStarts).toBe(2)
  })

  it.each<TipStatus>(['estimated', 'uncertain', 'lost'])(
    'refuses to begin with a %s tip',
    (tipStatus) => {
      const controller = new DrawingController()
      armDrawing(controller)
      const command = controller.sample(patch({ tipStatus }), { x: 0.5, y: 0.5 }, 0)
      expect(command.type).toBe('none')
      expect(controller.snapshot().strokeStarts).toBe(0)
    },
  )

  it('ends an active stroke when the tip becomes uncertain', () => {
    const controller = new DrawingController()
    armDrawing(controller)
    controller.sample(penValid, { x: 0.2, y: 0.2 }, 0)
    const command = controller.sample(patch({ tipStatus: 'uncertain' }), { x: 0.9, y: 0.9 }, 16)
    expect(command).toMatchObject({ type: 'end', reason: 'invalid' })
    expect(controller.snapshot().strokeStarts).toBe(1)
  })

  it('blocks low confidence, invalid mapping and out-of-canvas coordinates', () => {
    const controller = new DrawingController()
    armDrawing(controller)
    for (const validity of [
      patch({ confidence: 0.3 }),
      patch({ mappingValid: false }),
      patch({ overCanvas: false }),
      patch({ presentation: true }),
    ]) {
      expect(controller.sample(validity, { x: 0.3, y: 0.3 }, 0).type).toBe('none')
    }
    expect(controller.snapshot().strokeStarts).toBe(0)
  })
})

describe('drawing controller — two-pointer separation', () => {
  it('ignores UI clicks entirely', () => {
    const controller = new DrawingController()
    controller.handleClick(1, 'ui')
    controller.handleClick(2, 'ui')
    controller.handleRightClick('ui')
    expect(controller.snapshot().intent).toBeNull()
    expect(controller.snapshot().mode).toBe('idle')
  })

  it('suspends ink in mouse posture and does not resume when it ends', () => {
    const controller = new DrawingController()
    armDrawing(controller)
    controller.sample(penValid, { x: 0.1, y: 0.1 }, 0)
    controller.setMousePosture(true)
    expect(controller.snapshot().active).toBe(false)
    expect(controller.snapshot().intent).toBeNull()

    controller.setMousePosture(false)
    expect(controller.sample(penValid, { x: 0.5, y: 0.5 }, 100).type).toBe('none')
    expect(controller.snapshot().strokeStarts).toBe(1)
  })

  it('accepts the canvas click that arrives while the mouse posture is armed', () => {
    // Regression: the posture that produces a click used to reject the click,
    // so drawing could never be activated from the hand mouse.
    const controller = new DrawingController()
    controller.setMousePosture(true)
    controller.handleClick(1, 'canvas')
    expect(controller.snapshot().intent).toBe('draw')
    // Ink stays suspended until the posture is released.
    expect(controller.sample(patch({ mousePosture: true }), { x: 0.5, y: 0.5 }, 0).type).toBe('none')
    controller.setMousePosture(false)
    expect(controller.sample(penValid, { x: 0.5, y: 0.5 }, 200).type).toBe('begin')
  })

  it('allows a real mouse press without inventing pen tracking', () => {
    const controller = new DrawingController()
    controller.setPointerIntent('draw')
    const pointer = patch({ source: 'pointer', trackingValid: false, tipStatus: 'lost', confidence: 0 })
    expect(controller.sample(pointer, { x: 0.5, y: 0.5 }, 0).type).toBe('begin')
    controller.finish()
    expect(controller.snapshot().active).toBe(false)
  })
})

describe('drawing controller — long run', () => {
  it('creates no strokes in five simulated minutes without explicit activation', () => {
    const controller = new DrawingController()
    const frames = 5 * 60 * 60
    for (let frame = 0; frame < frames; frame += 1) {
      const valid = frame % 97 !== 0
      const command = controller.sample(
        patch({
          trackingValid: valid,
          tipStatus: valid ? 'detected' : 'lost',
          confidence: valid ? 0.91 : 0,
          trackingLost: !valid,
        }),
        { x: (frame % 300) / 300, y: ((frame * 13) % 300) / 300 },
        frame * (1000 / 60),
      )
      expect(command.type).toBe('none')
    }
    expect(controller.snapshot().strokeStarts).toBe(0)
    expect(controller.snapshot().lastReasons).toContain('no-explicit-intent')
  })

  it('restarts a fresh stroke after every occlusion instead of joining one', () => {
    const controller = new DrawingController()
    let starts = 0
    const commands: StrokeCommand[] = []
    for (let session = 0; session < 20; session += 1) {
      armDrawing(controller)
      for (let frame = 0; frame < 120; frame += 1) {
        const lost = frame === 60
        const command = controller.sample(
          patch({ trackingValid: !lost, trackingLost: lost, tipStatus: lost ? 'lost' : 'detected' }),
          { x: frame / 120, y: session / 20 },
          session * 2000 + frame * 16,
        )
        commands.push(command)
        if (command.type === 'begin') starts += 1
      }
      // Stop this session the way a user would: one more confirmed click.
      controller.handleClick(1, 'canvas')
    }
    // One activation plus one new stroke after each occlusion.
    expect(starts).toBe(40)
    expect(controller.snapshot().strokeStarts).toBe(40)
    // Every loss must be followed by an end, never a continue across the gap.
    const lossIndex = commands.findIndex((command) => command.type === 'end' && command.reason === 'loss')
    expect(lossIndex).toBeGreaterThan(-1)
    expect(commands[lossIndex + 1]?.type).toBe('begin')
  })
})
