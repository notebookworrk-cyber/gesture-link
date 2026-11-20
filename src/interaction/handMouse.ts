import { THUMB_TIP } from '@/vision/geometry'
import type { HandReading } from '@/vision/types'

export interface StageSize {
  width: number
  height: number
}

export interface HandPoint {
  x: number
  y: number
}

/**
 * Maps the thumb tip into screen pixels. The thumb is the pointer because it is
 * the digit that stays free while the index and middle fingers click, and it
 * does not travel with the pen while writing.
 */
export function thumbToScreen(
  hand: HandReading,
  reach: number,
  mirror: boolean,
  stage: StageSize,
): HandPoint {
  const point = hand.landmarks[THUMB_TIP]
  if (!point) return { x: stage.width / 2, y: stage.height / 2 }
  const rawX = mirror ? 1 - point.x : point.x
  const safeReach = Math.min(1, Math.max(0.5, reach))
  const x = 0.5 + (rawX - 0.5) / safeReach
  const y = 0.5 + (point.y - 0.5) / safeReach
  return {
    x: Math.min(1, Math.max(0, x)) * stage.width,
    y: Math.min(1, Math.max(0, y)) * stage.height,
  }
}

const INTERACTIVE_SELECTOR =
  'button, a[href], input, select, textarea, summary, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], [data-hand-target]'

export const HOVER_ATTRIBUTE = 'data-hand-hover'

/** The nearest interactive ancestor under a screen point, if any. */
export function interactiveAt(x: number, y: number, root: Document = document): Element | null {
  const element = root.elementFromPoint(x, y)
  if (!element) return null
  return element.closest(INTERACTIVE_SELECTOR)
}

/** Moves the hover marker; returns the element now marked. */
export function updateHover(
  next: Element | null,
  previous: Element | null,
): Element | null {
  if (previous && previous !== next) previous.removeAttribute(HOVER_ATTRIBUTE)
  if (next && next !== previous) next.setAttribute(HOVER_ATTRIBUTE, 'true')
  return next
}

/**
 * Dispatches a real DOM click so React handlers, routers and native controls
 * behave exactly as they do for a mouse. The synthetic event is not a pointer
 * event, so it can never start a canvas stroke.
 */
export function activateElement(
  target: Element,
  button: 'left' | 'right',
  x: number,
  y: number,
): boolean {
  if (button === 'right') {
    return target.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        button: 2,
      }),
    )
  }
  return target.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
    }),
  )
}
