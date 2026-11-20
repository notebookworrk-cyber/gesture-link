import { create } from 'zustand'
import type { ControllerSnapshot, PointerSource } from './drawingController'

/**
 * Read-only mirror of the drawing controller for the tracking debugger.
 * The controller remains the authority; this store never grants permission.
 */
export const useInteractionStatus = create<{
  snapshot: ControllerSnapshot
  set: (snapshot: ControllerSnapshot) => void
}>((set) => ({
  snapshot: {
    mode: 'idle',
    intent: null,
    active: false,
    activeSource: 'none' as PointerSource,
    mousePosture: false,
    strokeStarts: 0,
    lastReasons: [],
  },
  set: (snapshot) => set({ snapshot }),
}))
