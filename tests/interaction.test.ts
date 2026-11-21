import { describe, expect, it } from 'vitest'
import { ClickSequencer, type ClickInput } from '@/interaction/clickSequencer'
import { reduceInteraction, type InteractionMode } from '@/interaction/stateMachine'
import { thumbToScreen } from '@/interaction/handMouse'
import type { HandReading } from '@/vision/types'

const posture: ClickInput = { indexDown: false, middleDown: false }
const index: ClickInput = { indexDown: true, middleDown: false }
const middle: ClickInput = { indexDown: false, middleDown: true }
const fist: ClickInput = { indexDown: true, middleDown: true }

describe('click sequencer', () => {
  it('emits a single click immediately on a confirmed press', () => {
    const sequencer = new ClickSequencer()
    const events = []
    events.push(...sequencer.step(posture, 0))
    events.push(...sequencer.step(posture, 100))
    expect(sequencer.armed).toBe(true)
    events.push(...sequencer.step(index, 120))
    events.push(...sequencer.step(index, 180))
    // No double-click wait: the confirmed press is the click.
    expect(events).toEqual([{ button: 'left', count: 1, at: 180 }])
    events.push(...sequencer.step(posture, 700))
    expect(events).toHaveLength(1)
  })

  it('reports a second press inside the window as one double click', () => {
    const sequencer = new ClickSequencer()
    const events = []
    sequencer.step(posture, 0)
    sequencer.step(posture, 100)
    sequencer.step(index, 120)
    events.push(...sequencer.step(index, 180))
    sequencer.step(posture, 220)
    sequencer.step(index, 260)
    events.push(...sequencer.step(index, 330))
    expect(events).toEqual([
      { button: 'left', count: 1, at: 180 },
      { button: 'left', count: 2, at: 330 },
    ])
    // Nothing may be emitted later for the upgraded click.
    events.push(...sequencer.step(posture, 900))
    expect(events).toHaveLength(2)
  })

  it('never repeats while a finger is held down', () => {
    const sequencer = new ClickSequencer()
    const events = []
    sequencer.step(posture, 0)
    sequencer.step(posture, 100)
    for (let t = 120; t < 2000; t += 33) {
      events.push(...sequencer.step(index, t))
    }
    expect(events).toEqual([{ button: 'left', count: 1, at: 186 }])
  })

  it('ignores a fist', () => {
    const sequencer = new ClickSequencer()
    sequencer.step(posture, 0)
    sequencer.step(posture, 100)
    const events = []
    for (let t = 120; t < 600; t += 33) {
      events.push(...sequencer.step(fist, t))
    }
    expect(events).toHaveLength(0)
    expect(sequencer.armed).toBe(false)
  })

  it('emits a right click for the middle finger', () => {
    const sequencer = new ClickSequencer()
    const events = []
    sequencer.step(posture, 0)
    sequencer.step(posture, 100)
    sequencer.step(middle, 120)
    events.push(...sequencer.step(middle, 190))
    expect(events).toEqual([{ button: 'right', count: 1, at: 190 }])
  })

  it('applies a cooldown after a double click', () => {
    const sequencer = new ClickSequencer()
    const events = []
    sequencer.step(posture, 0)
    sequencer.step(posture, 100)
    sequencer.step(index, 120)
    sequencer.step(index, 180)
    sequencer.step(posture, 220)
    sequencer.step(index, 260)
    events.push(...sequencer.step(index, 330))
    // 330 was the double click and started the cooldown.
    sequencer.step(posture, 360)
    sequencer.step(index, 380)
    events.push(...sequencer.step(index, 450))
    expect(events).toEqual([{ button: 'left', count: 2, at: 330 }])
  })

  it('cannot produce a click while arming is denied (pen held)', () => {
    const sequencer = new ClickSequencer()
    sequencer.step(posture, 0)
    sequencer.step(posture, 100)
    const events = []
    for (let t = 120; t < 800; t += 33) {
      events.push(...sequencer.step(index, t, false))
    }
    expect(events).toHaveLength(0)
    expect(sequencer.armed).toBe(false)
  })
})

describe('interaction state machine', () => {
  const run = (mode: InteractionMode, event: Parameters<typeof reduceInteraction>[1], tracking = true) =>
    reduceInteraction(mode, event, tracking)

  it('toggles drawing with single clicks', () => {
    let mode: InteractionMode = 'pen-ready'
    mode = run(mode, { type: 'click', count: 1 })
    expect(mode).toBe('drawing')
    mode = run(mode, { type: 'click', count: 1 })
    expect(mode).toBe('pen-ready')
  })

  it('activates the eraser on a double click and leaves on a single', () => {
    let mode: InteractionMode = 'pen-ready'
    mode = run(mode, { type: 'click', count: 2 })
    expect(mode).toBe('erasing')
    mode = run(mode, { type: 'click', count: 1 })
    expect(mode).toBe('pen-ready')
  })

  it('suspends drawing when the pen is lost and never resumes the stroke', () => {
    let mode: InteractionMode = 'drawing'
    mode = run(mode, { type: 'pen', tracking: false })
    expect(mode).toBe('tracking-lost')
    mode = run(mode, { type: 'pen', tracking: true })
    expect(mode).toBe('pen-ready')
  })

  it('ignores clicks while the pen is not tracked', () => {
    const mode = run('pen-ready', { type: 'click', count: 1 }, false)
    expect(mode).toBe('pen-ready')
  })

  it('derives the base mode from the selected tool', () => {
    expect(run('drawing', { type: 'tool', tool: 'select' })).toBe('selecting')
    expect(run('drawing', { type: 'tool', tool: 'rect' })).toBe('shape')
    expect(run('shape', { type: 'tool', tool: 'pen' })).toBe('pen-ready')
    expect(run('selecting', { type: 'tool', tool: 'eraser' })).toBe('erasing')
  })

  it('cannot represent drawing and erasing at the same time', () => {
    expect(run('erasing', { type: 'click', count: 2 })).toBe('pen-ready')
    expect(run('drawing', { type: 'click', count: 2 })).toBe('erasing')
  })
})

describe('thumb mapping', () => {
  const hand = {
    landmarks: Array.from({ length: 21 }, () => ({ x: 0.25, y: 0.75, z: 0 })),
  } as unknown as HandReading

  it('maps the thumb tip into screen coordinates without mirroring', () => {
    const point = thumbToScreen(hand, 1, false, { width: 1000, height: 500 })
    expect(point.x).toBeCloseTo(250)
    expect(point.y).toBeCloseTo(375)
  })

  it('mirrors horizontally for a selfie view', () => {
    const point = thumbToScreen(hand, 1, true, { width: 1000, height: 500 })
    expect(point.x).toBeCloseTo(750)
  })

  it('amplifies movement with reach and clamps to the stage', () => {
    const near = {
      landmarks: Array.from({ length: 21 }, () => ({ x: 0.05, y: 0.5, z: 0 })),
    } as unknown as HandReading
    const point = thumbToScreen(near, 0.6, false, { width: 1000, height: 500 })
    expect(point.x).toBe(0)
  })
})
