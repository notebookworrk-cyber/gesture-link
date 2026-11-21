import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DrawingController, type StrokeValidity } from '@/interaction/drawingController'
import { activePageOf, resetWhiteboardForTests, useWhiteboard } from '@/whiteboard/store'
import type { Point } from '@/whiteboard/types'

/**
 * TEST A — drawing engine with known coordinates.
 *
 * No camera, no MediaPipe, no pen detector. Coordinates are generated here and
 * pushed through the same DrawingController the canvas uses. If this test
 * fails, the whiteboard itself is broken and pen tracking is irrelevant.
 */

const state = () => useWhiteboard.getState()
const objects = () => activePageOf(useWhiteboard.getState())?.objects ?? []

const validity: StrokeValidity = {
  source: 'pen',
  trackingValid: true,
  tipStatus: 'detected',
  confidence: 0.95,
  minConfidence: 0.52,
  mappingValid: true,
  trackingLost: false,
  uiConflict: false,
  mousePosture: false,
  overCanvas: true,
  presentation: false,
}

function square(size = 200, step = 8): Point[] {
  const points: Point[] = []
  for (let i = 0; i <= size; i += step) points.push({ x: 100 + i, y: 100 })
  for (let i = 0; i <= size; i += step) points.push({ x: 100 + size, y: 100 + i })
  for (let i = 0; i <= size; i += step) points.push({ x: 100 + size - i, y: 100 + size })
  for (let i = 0; i <= size; i += step) points.push({ x: 100, y: 100 + size - i })
  return points
}

function circle(radius = 100, step = 6, center = { x: 420, y: 220 }): Point[] {
  const points: Point[] = []
  for (let angle = 0; angle <= Math.PI * 2 + 0.001; angle += step / radius) {
    points.push({
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius,
    })
  }
  return points
}

/** Drives a path through the controller exactly as the canvas frame loop does. */
function drawPath(path: Point[]): { id: string; appended: number } {
  const controller = drawingRef()
  // A pen lift between shapes: the previous stroke ends, the intent remains.
  controller.finish()
  state().beginHistory()
  let id: string | null = null
  let appended = 0
  let last: Point | null = null
  path.forEach((point, index) => {
    const command = controller.sample(validity, point, index * 16)
    if (command.type === 'begin') {
      id = state().addStroke('pen', [command.point])
      last = point
      return
    }
    if (command.type === 'continue') {
      // Same distance throttle as CanvasStage.continueDrawAt.
      if (last && Math.hypot(point.x - last.x, point.y - last.y) < 0.7) return
      state().appendStrokePoints(id!, [command.point])
      last = point
      appended += 1
    }
  })
  if (!id) throw new Error('drawing was not authorized')
  return { id, appended }
}

let controller = new DrawingController()

function drawingRef(): DrawingController {
  return controller
}

beforeEach(async () => {
  resetWhiteboardForTests()
  await state().init()
  controller = new DrawingController()
})

afterEach(() => {
  resetWhiteboardForTests()
})

describe('synthetic drawing (no camera)', () => {
  it('writes nothing until drawing is explicitly activated', () => {
    for (let index = 0; index < 500; index += 1) {
      const command = controller.sample(validity, { x: index % 200, y: index % 120 }, index * 16)
      expect(command.type).toBe('none')
    }
    expect(objects()).toHaveLength(0)
  })

  it('draws a blue square and a blue circle', () => {
    controller.handleClick(1, 'canvas')
    const first = drawPath(square())
    const second = drawPath(circle())

    expect(objects()).toHaveLength(2)
    for (const id of [first.id, second.id]) {
      const stroke = objects().find((object) => object.id === id)
      expect(stroke?.type).toBe('stroke')
      if (stroke?.type !== 'stroke') return
      expect(stroke.color).toBe('#3f6df0')
      expect(stroke.width).toBeGreaterThan(0)
      expect(stroke.points.length).toBeGreaterThan(20)
    }
    expect(first.appended).toBeGreaterThan(50)
  })

  it('stops adding points after the second click', () => {
    controller.handleClick(1, 'canvas')
    const { id } = drawPath(square())
    controller.handleClick(1, 'canvas')
    expect(controller.snapshot().mode).toBe('pen-ready')

    const before = objects().find((object) => object.id === id)
    const count = before?.type === 'stroke' ? before.points.length : 0
    for (let index = 0; index < 100; index += 1) {
      const command = controller.sample(validity, { x: 400 + index, y: 400 }, 5000 + index * 16)
      if (command.type === 'continue') state().appendStrokePoints(id, [command.point])
    }
    const after = objects().find((object) => object.id === id)
    expect(after?.type === 'stroke' ? after.points.length : 0).toBe(count)
  })

  it('erases both shapes, and undo/redo restore and remove them', () => {
    controller.handleClick(1, 'canvas')
    const first = drawPath(square())
    const second = drawPath(circle())
    controller.handleClick(1, 'canvas')
    expect(objects()).toHaveLength(2)

    state().setEraser({ mode: 'stroke', size: 18 })
    state().beginHistory('erase')
    for (const point of [...square(200, 6), ...circle(100, 5)]) {
      state().eraseAt(point, 'stroke')
    }
    expect(objects()).toHaveLength(0)

    state().undo()
    expect(objects().some((object) => object.id === first.id)).toBe(true)
    expect(objects().some((object) => object.id === second.id)).toBe(true)

    state().redo()
    expect(objects()).toHaveLength(0)
  })

  it('activates the eraser from a double click only, not two toggles', () => {
    controller.handleClick(1, 'canvas')
    expect(controller.snapshot().intent).toBe('draw')
    controller.handleClick(2, 'canvas')
    expect(controller.snapshot().intent).toBe('erase')
    expect(controller.snapshot().mode).toBe('erasing')
    controller.handleClick(1, 'canvas')
    expect(controller.snapshot().intent).toBeNull()
    expect(controller.snapshot().mode).toBe('pen-ready')
  })
})
