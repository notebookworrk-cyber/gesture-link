import { useEffect } from 'react'
import { useSettings } from '@/settings/settingsStore'
import { getVisionEngine } from './VisionEngine'
import { visionConfigFromSettings } from './config'
import { useVisionStatus } from './visionStatus'

/**
 * Keeps the single engine aligned with persisted settings. Mounted once, at the
 * application root, so a settings change applies no matter which route is open.
 */
export function useVisionSettingsSync(): void {
  useEffect(() => {
    const engine = getVisionEngine()
    const apply = () => {
      const state = useSettings.getState()
      engine.configure(visionConfigFromSettings(state))
      // Pen tuning is not part of the vision config: it belongs to the pen
      // subsystem, but it must follow the same single source of settings.
      engine.setPenTuning({
        smoothing: state.pen.smoothing,
        minConfidence: state.pen.minConfidence,
      })
      engine.setPenEnabled(state.pen.enabled)
    }
    apply()
    return useSettings.subscribe((state, previous) => {
      if (
        state.camera !== previous.camera ||
        state.tracking !== previous.tracking ||
        state.performance !== previous.performance ||
        state.pen !== previous.pen
      ) {
        apply()
      }
    })
  }, [])
}

export function useVisionEngine() {
  return getVisionEngine()
}

/** Convenience selector for surfaces that need the whole live status. */
export function useLiveStatus() {
  return useVisionStatus((state) => state)
}
