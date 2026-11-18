import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { builtinGestures, type GestureDefinition } from './definitions'

interface GestureStoreState {
  gestures: GestureDefinition[]
  add: (gesture: GestureDefinition) => void
  update: (id: string, patch: Partial<GestureDefinition>) => void
  remove: (id: string) => void
  reset: () => void
}

/** Built-ins survive storage migrations and are never duplicated. */
export function mergeDefinitions(saved: GestureDefinition[] | undefined): GestureDefinition[] {
  const stored = Array.isArray(saved) ? saved : []
  const builtins = builtinGestures.map((builtin) => {
    const match = stored.find((gesture) => gesture.id === builtin.id)
    return match ? { ...builtin, ...match, builtin: true } : { ...builtin }
  })
  const custom = stored.filter(
    (gesture) => !gesture.builtin && !builtinGestures.some((builtin) => builtin.id === gesture.id),
  )
  return [...builtins, ...custom]
}

export const useGestures = create<GestureStoreState>()(
  persist(
    (set, get) => ({
      gestures: mergeDefinitions(undefined),
      add: (gesture) => set({ gestures: [...get().gestures, gesture] }),
      update: (id, patch) =>
        set({
          gestures: get().gestures.map((gesture) =>
            gesture.id === id ? { ...gesture, ...patch, id } : gesture,
          ),
        }),
      remove: (id) =>
        set({
          gestures: get().gestures.filter(
            (gesture) => gesture.id !== id || gesture.builtin,
          ),
        }),
      reset: () => set({ gestures: mergeDefinitions(undefined) }),
    }),
    {
      name: 'gesturelink.gestures.v1',
      version: 1,
      partialize: (state) => ({ gestures: state.gestures }),
      merge: (persisted, current) => {
        const saved = (persisted as Partial<GestureStoreState> | undefined)?.gestures
        return { ...current, gestures: mergeDefinitions(saved) }
      },
    },
  ),
)
