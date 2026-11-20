import { baseModeForTool, type InteractionMode } from './stateMachine'
import type { ToolId } from '@/whiteboard/types'

/** Where a coordinate came from. Only `pen` is the physical writing tip. */
export type PointerSource = 'pen' | 'gesture' | 'pointer' | 'thumb' | 'none'

/**
 * Explicit status of the writing tip. `estimated` is shown to the user but is
 * never treated as accurate enough to put ink on the page.
 */
export type TipStatus = 'detected' | 'estimated' | 'uncertain' | 'lost'

export type DrawIntent = 'draw' | 'erase' | null
export type ClickContext = 'canvas' | 'ui' | 'mouse'

export interface StrokePoint {
  x: number
  y: number
}

/** Everything the single authorization decision is allowed to consider. */
export interface StrokeValidity {
  source: PointerSource
  trackingValid: boolean
  tipStatus: TipStatus
  confidence: number
  minConfidence: number
  mappingValid: boolean
  trackingLost: boolean
  uiConflict: boolean
  mousePosture: boolean
  overCanvas: boolean
  presentation: boolean
}

export type BlockReason =
  | 'no-explicit-intent'
  | 'presentation'
  | 'mouse-posture'
  | 'ui-conflict'
  | 'outside-canvas'
  | 'no-canvas-mapping'
  | 'tracking-lost'
  | 'source-not-tracked'
  | 'tip-uncertain'
  | 'low-confidence'
  | 'wrong-mode'
  | 'no-source'

export interface Authorization {
  allowed: boolean
  reasons: BlockReason[]
}

export type StrokeCommand =
  | { type: 'begin'; intent: Exclude<DrawIntent, null>; source: PointerSource; point: StrokePoint; at: number }
  | { type: 'continue'; point: StrokePoint; at: number }
  | { type: 'end'; reason: 'invalid' | 'finish' | 'loss' | 'source-change' }
  | { type: 'none'; reasons: BlockReason[] }

export interface ControllerSnapshot {
  mode: InteractionMode
  intent: DrawIntent
  active: boolean
  activeSource: PointerSource
  mousePosture: boolean
  strokeStarts: number
  lastReasons: BlockReason[]
}

/**
 * The only place in the application that may authorize a stroke.
 *
 * Every source — physical pen, legacy gesture fallback and real mouse/tablet —
 * calls `sample()` with its own validity. Nothing else may call
 * `addStroke`/`eraseAt` for an interactive stroke. This makes the idle
 * invariant testable: without an explicit intent the predicate always returns
 * `allowed: false`.
 */
export class DrawingController {
  private mode: InteractionMode = 'idle'
  private intent: DrawIntent = null
  private active = false
  private activeSource: PointerSource = 'none'
  private mousePosture = false
  private strokeStarts = 0
  private lastReasons: BlockReason[] = []

  /** Startup state: no mode, no intent, no stroke. */
  reset(): void {
    this.mode = 'idle'
    this.intent = null
    this.active = false
    this.activeSource = 'none'
    this.mousePosture = false
    this.strokeStarts = 0
    this.lastReasons = []
  }

  snapshot(): ControllerSnapshot {
    return {
      mode: this.mode,
      intent: this.intent,
      active: this.active,
      activeSource: this.activeSource,
      mousePosture: this.mousePosture,
      strokeStarts: this.strokeStarts,
      lastReasons: [...this.lastReasons],
    }
  }

  /** The toolbar owns tool selection. It never arms ink by itself. */
  setTool(tool: ToolId): void {
    if (this.active) this.end('source-change')
    this.intent = null
    this.mode = baseModeForTool(tool)
    this.lastReasons = []
  }

  /**
   * A confirmed click. Only a click explicitly targeted at the canvas
   * interaction context may arm or disarm ink. Toolbar and mouse-posture
   * clicks are returned untouched.
   */
  handleClick(count: 1 | 2, context: ClickContext): InteractionMode {
    if (context !== 'canvas' || this.mousePosture) return this.mode
    if (count === 2) {
      this.intent = this.intent === 'erase' ? null : 'erase'
    } else {
      this.intent = this.intent === 'draw' ? null : 'draw'
    }
    this.mode = modeForIntent(this.intent, this.mode)
    if (this.intent === null && this.active) this.end('finish')
    this.lastReasons = []
    return this.mode
  }

  /** Right click is an explicit return to pen mode, never a stroke. */
  handleRightClick(context: ClickContext): void {
    if (context !== 'canvas' || this.mousePosture) return
    this.intent = null
    this.mode = modeForIntent(null, this.mode)
    if (this.active) this.end('finish')
  }

  /**
   * Entering mouse posture closes any stroke and clears the intent. Leaving it
   * does NOT resume drawing from a stale coordinate.
   */
  setMousePosture(active: boolean): void {
    if (active === this.mousePosture) return
    this.mousePosture = active
    if (!active) return
    if (this.active) this.end('source-change')
    this.intent = null
    this.mode = modeForIntent(null, this.mode)
  }

  /**
   * Loss of the camera source ends an active stroke and removes the intent, so
   * reacquisition can never continue or rejoin it.
   */
  setTrackingLoss(lost: boolean): void {
    if (!lost) {
      if (this.mode === 'tracking-lost') this.mode = 'pen-ready'
      return
    }
    if (this.active) this.end('loss')
    this.intent = null
    this.mode = 'tracking-lost'
  }

  /** Used only by a real mouse/tablet press, which is itself explicit. */
  setPointerIntent(intent: Exclude<DrawIntent, null>): void {
    this.intent = intent
    this.mode = modeForIntent(intent, this.mode)
  }

  /**
   * Legacy pinch/fist fallback. It is enabled only when physical pen tracking
   * is off, so fingertips never substitute for the pen in the primary product.
   */
  setGestureIntent(intent: Exclude<DrawIntent, null>): void {
    if (this.mousePosture) return
    this.intent = intent
    this.mode = modeForIntent(intent, this.mode)
  }

  /**
   * Consumes one candidate coordinate. The returned command is the only thing
   * the canvas may act on.
   */
  sample(validity: StrokeValidity, point: StrokePoint, at: number): StrokeCommand {
    if (validity.mousePosture && !this.mousePosture) this.setMousePosture(true)
    const lossEndedStroke = validity.trackingLost && this.active
    if (validity.trackingLost && this.mode !== 'tracking-lost') this.setTrackingLoss(true)
    if (lossEndedStroke) return { type: 'end', reason: 'loss' }

    if (this.active && validity.source !== this.activeSource) {
      this.end('source-change')
      return { type: 'end', reason: 'source-change' }
    }

    const authorization = canCreateStroke(this.intent, this.mode, validity)
    this.lastReasons = authorization.reasons

    if (!authorization.allowed) {
      if (this.active) {
        // A camera source that becomes invalid must not resume by itself.
        if (validity.source === 'pen' || validity.source === 'gesture') this.intent = null
        this.end('invalid')
        return { type: 'end', reason: 'invalid' }
      }
      return { type: 'none', reasons: authorization.reasons }
    }

    if (!this.active) {
      this.active = true
      this.activeSource = validity.source
      this.strokeStarts += 1
      return {
        type: 'begin',
        intent: this.intent as Exclude<DrawIntent, null>,
        source: validity.source,
        point,
        at,
      }
    }

    return { type: 'continue', point, at }
  }

  /** Ends an active stroke without changing the user's explicit intent. */
  finish(): void {
    if (this.active) this.end('finish')
  }

  private end(reason: Extract<StrokeCommand, { type: 'end' }>['reason']): void {
    this.active = false
    this.activeSource = 'none'
    void reason
  }
}

/** Pure authorization predicate. Exported for direct testing and the debugger. */
export function canCreateStroke(
  intent: DrawIntent,
  mode: InteractionMode,
  validity: StrokeValidity,
): Authorization {
  const reasons: BlockReason[] = []

  if (intent === null) reasons.push('no-explicit-intent')
  if (validity.presentation) reasons.push('presentation')
  if (validity.mousePosture || validity.source === 'thumb') reasons.push('mouse-posture')
  if (validity.uiConflict) reasons.push('ui-conflict')
  if (!validity.overCanvas) reasons.push('outside-canvas')
  if (!validity.mappingValid) reasons.push('no-canvas-mapping')
  if (validity.source === 'none') reasons.push('no-source')

  const cameraDriven = validity.source === 'pen' || validity.source === 'gesture'
  if (cameraDriven) {
    if (validity.trackingLost) reasons.push('tracking-lost')
    if (!validity.trackingValid) reasons.push('source-not-tracked')
    if (validity.source === 'pen') {
      if (validity.tipStatus !== 'detected') reasons.push('tip-uncertain')
      if (validity.confidence < validity.minConfidence) reasons.push('low-confidence')
    }
  }

  if (intent !== null && mode !== modeForIntent(intent, mode)) reasons.push('wrong-mode')

  return { allowed: reasons.length === 0, reasons }
}

function modeForIntent(intent: DrawIntent, current: InteractionMode): InteractionMode {
  if (intent === 'draw') return 'drawing'
  if (intent === 'erase') return 'erasing'
  if (current === 'drawing' || current === 'erasing' || current === 'tracking-lost') return 'pen-ready'
  return current
}
