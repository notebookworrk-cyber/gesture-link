import { create } from 'zustand'
import { loadCanvasMapping, saveCanvasMapping, type CanvasMapping } from './mapping'

/** A calibrated mapping is global to the whiteboard and the debugger. */
export const usePenMapping = create<{
  calibrated: CanvasMapping | null
  setCalibrated: (mapping: CanvasMapping | null) => void
}>((set) => ({
  calibrated: loadCanvasMapping(),
  setCalibrated: (mapping) => {
    saveCanvasMapping(mapping)
    set({ calibrated: mapping })
  },
}))
