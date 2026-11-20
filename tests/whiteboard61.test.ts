import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DrawingController } from '@/interaction/drawingController'
import { defaultBrush } from '@/whiteboard/defaults'
import {
  activePageOf,
  resetWhiteboardForTests,
  useWhiteboard,
} from '@/whiteboard/store'

const state = () => useWhiteboard.getState()
const objects = () => activePageOf(useWhiteboard.getState())?.objects ?? []

beforeEach(async () => {
  resetWhiteboardForTests()
  await state().init()
})

afterEach(() => resetWhiteboardForTests())

describe('6.1 drawing engine', () => {
  it('creates blue strokes with the default brush', () => {
    state().beginHistory()
    const id = state().addStroke('pen', [{ x: 1, y: 1 }])
    const stroke = objects().find((object) => object.id === id)
    expect(stroke?.type === 'stroke' ? stroke.color : null).toBe('#3f6df0')
    expect(defaultBrush.color).toBe('#3f6df0')
  })

  it('splits only the erased stroke and leaves unrelated drawings intact', () => {
    state().beginHistory()
    const near = state().addStroke('pen', [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 20 },
      { x: 100, y: 100 },
    ])!
    const far = state().addStroke('pen', [
      { x: 200, y: 200 },
      { x: 210, y: 210 },
    ])!

    state().setEraser({ mode: 'stroke', size: 12 })
    state().beginHistory('pen-erase')
    state().eraseAt({ x: 10, y: 10 }, 'stroke')

    expect(objects().some((object) => object.id === far)).toBe(true)
    const parts = objects().filter((object) => object.type === 'stroke' && object.id !== far)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((object) => object.id !== near)).toBe(true)

    state().undo()
    expect(objects().some((object) => object.id === near)).toBe(true)
    expect(objects().filter((object) => object.type === 'stroke')).toHaveLength(2)
  })

  it('drives a real stroke through the authorization controller', () => {
    const controller = new DrawingController()
    const validity = {
      source: 'pen' as const,
      trackingValid: true,
      tipStatus: 'detected' as const,
      confidence: 0.94,
      minConfidence: 0.52,
      mappingValid: true,
      trackingLost: false,
      uiConflict: false,
      mousePosture: false,
      overCanvas: true,
      presentation: false,
    }

    // No explicit activation: the store must stay empty.
    expect(controller.sample(validity, { x: 10, y: 10 }, 0).type).toBe('none')
    expect(objects()).toHaveLength(0)

    controller.handleClick(1, 'canvas')
    const begin = controller.sample(validity, { x: 10, y: 10 }, 16)
    if (begin.type !== 'begin') throw new Error('expected an authorized begin command')
    state().beginHistory()
    const id = state().addStroke('pen', [begin.point])

    const more = controller.sample(validity, { x: 20, y: 20 }, 32)
    if (more.type === 'continue') state().appendStrokePoints(id!, [more.point])

    controller.handleClick(1, 'canvas')
    expect(controller.sample(validity, { x: 30, y: 30 }, 48).type).toBe('none')

    const stroke = objects().find((object) => object.id === id)
    expect(stroke?.type === 'stroke' ? stroke.points : []).toHaveLength(2)
  })
})
