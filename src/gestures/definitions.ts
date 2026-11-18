import type { MessageKey } from '@/localization/locales/en'

export type GestureKind = 'static' | 'dynamic'

/**
 * A user-facing gesture. `labelId` links the gesture to a trained SignLabel;
 * without a label a static gesture cannot fire, and the UI says so.
 */
export interface GestureDefinition {
  id: string
  name: string
  description: string
  /** Localised description for built-in gestures. Custom ones use `description`. */
  descriptionKey?: MessageKey
  kind: GestureKind
  hands: 1 | 2
  enabled: boolean
  builtin: boolean
  /** Trained label that proves this gesture, null until the user binds one. */
  labelId: string | null
  /** Committed text appended to the sentence. */
  text: string
  speech: boolean
  minConfidence: number
  cooldownMs: number
  createdAt: number
}

export const HELLO_ID = 'hello'
export const HELP_ID = 'help'

/** Built-ins are seeded on load and cannot be deleted, only disabled. */
export const builtinGestures: GestureDefinition[] = [
  {
    id: HELLO_ID,
    name: 'HELLO',
    description: '',
    descriptionKey: 'gestures.helloDesc',
    kind: 'dynamic',
    hands: 1,
    enabled: true,
    builtin: true,
    labelId: null,
    text: 'HELLO',
    speech: true,
    minConfidence: 0.55,
    cooldownMs: 1500,
    createdAt: 0,
  },
  {
    id: HELP_ID,
    name: 'HELP',
    description: '',
    descriptionKey: 'gestures.helpDesc',
    kind: 'static',
    hands: 1,
    enabled: true,
    builtin: true,
    labelId: null,
    text: 'HELP',
    speech: true,
    minConfidence: 0.55,
    cooldownMs: 1200,
    createdAt: 0,
  },
]

export function gestureLabel(definition: GestureDefinition, t: (key: MessageKey) => string): string {
  if (definition.descriptionKey) return t(definition.descriptionKey)
  return definition.description
}
