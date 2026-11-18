import type { RecognitionSettingsState } from '@/settings/settingsStore'
import {
  defaultFaceDetectorOptions,
  type FaceDetectorOptions,
} from './FaceGestureDetector'

/** Face gestures read the same persisted settings block the panel edits. */
export function faceOptionsFrom(settings: RecognitionSettingsState): FaceDetectorOptions {
  return {
    ...defaultFaceDetectorOptions,
    ...settings.faceGestures,
    calibration: settings.faceCalibration,
  }
}
