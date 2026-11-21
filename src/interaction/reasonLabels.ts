import type { BlockReason } from './drawingController'
import type { MessageKey } from '@/localization/locales/en'

/** Stable translation key for every internal drawing rejection reason. */
export const REASON_KEYS: Record<BlockReason, MessageKey> = {
  'no-explicit-intent': 'debug.reason.no-explicit-intent',
  presentation: 'debug.reason.presentation',
  'mouse-posture': 'debug.reason.mouse-posture',
  'ui-conflict': 'debug.reason.ui-conflict',
  'outside-canvas': 'debug.reason.outside-canvas',
  'no-canvas-mapping': 'debug.reason.no-canvas-mapping',
  'tracking-lost': 'debug.reason.tracking-lost',
  'source-not-tracked': 'debug.reason.source-not-tracked',
  'tip-uncertain': 'debug.reason.tip-uncertain',
  'low-confidence': 'debug.reason.low-confidence',
  'wrong-mode': 'debug.reason.wrong-mode',
  'no-source': 'debug.reason.no-source',
}
