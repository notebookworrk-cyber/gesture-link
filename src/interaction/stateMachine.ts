import type { ToolId } from '@/whiteboard/types'

/**
 * Explicit interaction states for the whiteboard.
 *
 * Keeping drawing, erasing and object selection in one typed machine is what
 * prevents impossible combinations: the canvas never has to guess whether a
 * movement is ink, an eraser or a drag.
 */
export type InteractionMode =
  | 'idle'
  | 'pen-ready'
  | 'drawing'
  | 'erasing'
  | 'selecting'
  | 'shape'
  | 'tracking-lost'

export type InteractionEvent =
  | { type: 'click'; count: 1 | 2 }
  | { type: 'tool'; tool: ToolId }
  | { type: 'pen'; tracking: boolean }
  | { type: 'cancel' }

export const INK_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'pen',
  'pencil',
  'marker',
  'highlighter',
])

export const SHAPE_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'line',
  'arrow',
  'double-arrow',
  'rect',
  'round-rect',
  'circle',
  'ellipse',
  'triangle',
  'polygon',
])

export function baseModeForTool(tool: ToolId): InteractionMode {
  if (INK_TOOLS.has(tool)) return 'pen-ready'
  if (tool === 'eraser') return 'erasing'
  if (tool === 'laser') return 'pen-ready'
  if (SHAPE_TOOLS.has(tool)) return 'shape'
  if (tool === 'select' || tool === 'lasso' || tool === 'pan') return 'selecting'
  return 'pen-ready'
}

/** True when the machine may create ink or erase strokes. */
export function canInk(mode: InteractionMode): boolean {
  return mode === 'drawing'
}

export function canErase(mode: InteractionMode): boolean {
  return mode === 'erasing'
}

/**
 * Pure transition function. `tracking` is whether the pen is currently locked,
 * so callers do not need to replay every frame.
 */
export function reduceInteraction(
  mode: InteractionMode,
  event: InteractionEvent,
  tracking: boolean,
): InteractionMode {
  if (mode === 'tracking-lost') {
    if (event.type === 'pen') return event.tracking ? 'pen-ready' : 'tracking-lost'
    if (event.type === 'tool') return baseModeForTool(event.tool)
    return 'tracking-lost'
  }

  switch (event.type) {
    case 'pen':
      if (!event.tracking) return 'tracking-lost'
      return mode === 'idle' ? 'pen-ready' : mode

    case 'tool':
      return baseModeForTool(event.tool)

    case 'cancel':
      return 'pen-ready'

    case 'click': {
      if (!tracking) return mode
      if (event.count === 2) {
        return mode === 'erasing' ? 'pen-ready' : 'erasing'
      }
      if (mode === 'erasing') return 'pen-ready'
      if (mode === 'drawing') return 'pen-ready'
      if (mode === 'pen-ready') return 'drawing'
      return mode
    }

    default:
      return mode
  }
}
