import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  ClipboardCopy,
  Download,
  Eraser,
  GraduationCap,
  Save,
  Space,
  Trash2,
  Volume2,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Segmented, SelectControl, Toggle } from '@/components/ui/Controls'
import { Workspace } from '@/components/layout/Workspace'
import { CameraPreview } from '@/components/vision/CameraPreview'
import { CaptionView } from '@/captions/CaptionView'
import { CaptionEngine } from '@/captions/engine'
import { getSpeechEngine } from '@/speech/browser'
import { SpeechEventManager } from '@/speech/SpeechEventManager'
import type { SpeechState } from '@/speech/types'
import type { CaptionLine } from '@/captions/types'
import { localeMeta, useI18n } from '@/localization/i18n'
import type { MessageKey } from '@/localization/locales/en'
import { palmMotion, palmPoints, digitOptionsFrom, recognitionSettingsFrom, sequenceOptionsFrom, trackerOptionsFrom } from '@/recognition/config'
import { SignEventManager } from '@/recognition/SignEventManager'
import { DigitEventTracker } from '@/recognition/DigitEventTracker'
import { NumberSequenceComposer, type SequenceFinal, type SequenceState } from '@/recognition/NumberSequenceComposer'
import { HandGestureRecognizer, EMPTY_GESTURE_STATE, type GestureRecognitionState } from '@/gestures/HandGestureRecognizer'
import { useGestures } from '@/gestures/store'
import {
  FaceGestureDetector,
  EMPTY_FACE_STATE,
  type FaceGestureState,
} from '@/face/FaceGestureDetector'
import { faceOptionsFrom } from '@/face/config'
import { FaceCalibrator } from '@/face/calibration'
import { faceMetrics } from '@/face/faceMetrics'
import type { FaceCompletion, FaceGestureId } from '@/face/types'
import { composeNumbers, type Composition } from '@/recognition/NumberComposer'
import { NumberRecognizer, type TwoHandNumbers } from '@/recognition/NumberRecognizer'
import { classifyTwoHand } from '@/recognition/TwoHandSignClassifier'
import { twoHandFrameFromUpdate } from '@/recognition/TemporalFeatureExtractor'
import { TwoHandTracker } from '@/recognition/TwoHandTracker'
import type { RecognitionCandidate, RecognitionEvent, RecognitionPhase } from '@/recognition/types'
import { useSettings, type NumberOperation } from '@/settings/settingsStore'
import { classify } from '@/signs/classifier'
import { featuresFromReading, windowFrameFromReading } from '@/signs/features'
import { SignWindowBuffer } from '@/signs/windowBuffer'
import {
  appendWord,
  addSpace,
  deleteLast,
  readFrame,
  sentenceText,
  type ReaderMode,
  type ReaderReading,
  type SentenceToken,
} from '@/signs/reader'
import { serializeHistory, type HistoryEntry } from '@/signs/history'
import { useSigns } from '@/signs/store'
import type { Transcript, TranscriptEntry } from '@/signs/types'
import { getVisionEngine } from '@/vision/VisionEngine'
import { useVisionStatus } from '@/vision/visionStatus'
import type { FaceReading, StaticGestureId } from '@/vision/types'
import { ReaderInspector } from './ReaderInspector'
import styles from './signreader.module.css'

const EMPTY_SEQUENCE: SequenceState = {
  digits: [],
  text: '',
  slot: null,
  finalised: false,
  lastDigitAt: null,
  progress: 0,
  confidence: 0,
  sequenceId: '',
  length: 0,
}

/** Face gestures are fixed concepts, so their committed text is localised. */
const FACE_TEXT_KEY: Record<FaceGestureId, MessageKey> = {
  yes: 'face.yes',
  no: 'face.no',
  smile: 'face.smile',
  'eyes-closed': 'face.eyesClosed',
  'eyes-open': 'face.eyesOpen',
}

/** Neutral samples a calibration pass needs before it can be stored. */
const FACE_CALIBRATION_SAMPLES = 24

/** Compact identities so a 30 Hz frame loop only publishes real changes. */
function readingSignature(value: ReaderReading): string {
  return `${value.key}|${value.text}|${Math.round(value.confidence * 100)}|${value.unknown ? 1 : 0}`
}

function compositionSignature(value: Composition | null): string {
  return value ? `${value.text}|${value.operation}|${value.incomplete ? 1 : 0}` : ''
}

function numberSignature(value: TwoHandNumbers): string {
  const hand = (reading: TwoHandNumbers['left']) =>
    `${reading.known ? reading.value : 'x'}:${Math.round(reading.confidence * 20)}`
  return `${hand(value.left)}|${hand(value.right)}|${value.bothKnown ? 1 : 0}`
}

export function SignReaderPage() {
  const { t, formatNumber, formatDate } = useI18n()
  const engine = getVisionEngine()

  const camera = useVisionStatus((state) => state.camera)
  const tracking = useVisionStatus((state) => state.tracking)

  const captions = useSettings((state) => state.captions)
  const captionSize = useSettings((state) => state.accessibility.captionSize)
  const captionsVisible = useSettings((state) => state.accessibility.captionsVisible)
  const setAccessibility = useSettings((state) => state.setAccessibility)
  const recognition = useSettings((state) => state.recognition)
  const cameraMirror = useSettings((state) => state.camera.mirror)
  const speech = useSettings((state) => state.speech)
  const captionLanguage = useSettings((state) => state.language.captions)
  const voiceName = useSettings((state) => state.language.voice)

  const labels = useSigns((state) => state.labels)
  const model = useSigns((state) => state.model)
  const gestureDefinitions = useGestures((state) => state.gestures)
  const transcripts = useSigns((state) => state.transcripts)
  const saveTranscriptEntry = useSigns((state) => state.saveTranscriptEntry)
  const removeTranscript = useSigns((state) => state.removeTranscript)

  const [mode, setMode] = useState<ReaderMode>('count')
  const [autoAdd, setAutoAdd] = useState(true)
  const [reading, setReading] = useState<ReaderReading>({
    key: 'none',
    text: '',
    confidence: 0,
    unknown: true,
  })
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [tokens, setTokens] = useState<SentenceToken[]>([])
  const [captionLines, setCaptionLines] = useState<CaptionLine[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [phase, setPhase] = useState<RecognitionPhase>('idle')
  const [stabilization, setStabilization] = useState(0)
  const [lastEvent, setLastEvent] = useState('')
  const [numbers, setNumbers] = useState<TwoHandNumbers>(() => ({
    left: { slot: 'left', value: null, confidence: 0, known: false },
    right: { slot: 'right', value: null, confidence: 0, known: false },
    bothKnown: false,
  }))
  const [composition, setComposition] = useState<Composition | null>(null)
  const [sequence, setSequence] = useState<SequenceState>(EMPTY_SEQUENCE)
  const [gestureState, setGestureState] = useState<GestureRecognitionState>(EMPTY_GESTURE_STATE)
  const [faceState, setFaceState] = useState<FaceGestureState>(EMPTY_FACE_STATE)
  const [calibrating, setCalibrating] = useState(false)
  const [calibrationSamples, setCalibrationSamples] = useState(0)
  const [speechState, setSpeechState] = useState<SpeechState>({
    speaking: false,
    paused: false,
    pending: 0,
    lastText: '',
  })
  const announceAlternateRef = useRef(false)

  const modeRef = useRef(mode)
  modeRef.current = mode
  const modelRef = useRef(model)
  modelRef.current = model
  const autoAddRef = useRef(autoAdd)
  autoAddRef.current = autoAdd

  const eventsRef = useRef<SignEventManager | null>(null)
  if (!eventsRef.current) {
    eventsRef.current = new SignEventManager(recognitionSettingsFrom(recognition))
  }
  const trackerRef = useRef<TwoHandTracker | null>(null)
  if (!trackerRef.current) {
    trackerRef.current = new TwoHandTracker(trackerOptionsFrom(recognition, cameraMirror))
  }
  const palmRef = useRef<ReturnType<typeof palmPoints>>({})
  const windowRef = useRef(new SignWindowBuffer())
  const twoHandBufferRef = useRef(new SignWindowBuffer())
  const numbersRef = useRef(new NumberRecognizer())
  const digitsRef = useRef<DigitEventTracker | null>(null)
  if (!digitsRef.current) {
    digitsRef.current = new DigitEventTracker(digitOptionsFrom(recognition))
  }
  const sequenceRef = useRef<NumberSequenceComposer | null>(null)
  if (!sequenceRef.current) {
    sequenceRef.current = new NumberSequenceComposer(sequenceOptionsFrom(recognition))
  }
  const sequenceSignatureRef = useRef('')
  const gestureRef = useRef<HandGestureRecognizer | null>(null)
  if (!gestureRef.current) gestureRef.current = new HandGestureRecognizer()
  const gestureSignatureRef = useRef('')
  const gesturesRef = useRef(gestureDefinitions)
  gesturesRef.current = gestureDefinitions
  const faceRef = useRef<FaceGestureDetector | null>(null)
  if (!faceRef.current) faceRef.current = new FaceGestureDetector(faceOptionsFrom(recognition))
  const faceSignatureRef = useRef('')
  /** Face readings are reused on non-face frames; only a new object is processed. */
  const faceSeenRef = useRef<FaceReading | null>(null)
  const calibratorRef = useRef<FaceCalibrator | null>(null)
  const tRef = useRef(t)
  tRef.current = t
  const readingSignatureRef = useRef('')
  const numbersSignatureRef = useRef('')
  const compositionSignatureRef = useRef('')
  const debugSignatureRef = useRef('')

  const publishReading = useCallback((value: ReaderReading) => {
    const signature = readingSignature(value)
    if (signature === readingSignatureRef.current) return
    readingSignatureRef.current = signature
    setReading(value)
  }, [])

  const publishDebug = useCallback((nextPhase: RecognitionPhase, value: number) => {
    const signature = `${nextPhase}|${Math.round(value * 100)}`
    if (signature === debugSignatureRef.current) return
    debugSignatureRef.current = signature
    setPhase(nextPhase)
    setStabilization(value)
  }, [])
  const operationRef = useRef<NumberOperation>(recognition.numberOperation)
  operationRef.current = recognition.numberOperation
  const speechEngineRef = useRef<ReturnType<typeof getSpeechEngine>>(null)
  if (speechEngineRef.current === null) speechEngineRef.current = getSpeechEngine()
  const speechEventsRef = useRef<SpeechEventManager | null>(null)
  if (!speechEventsRef.current) {
    speechEventsRef.current = new SpeechEventManager({
      lang: localeMeta[captionLanguage].tag,
      voiceName,
      rate: 1,
      pitch: 1,
      volume: 1,
    })
  }
  const speechRef = useRef(speech)
  speechRef.current = speech
  const speechLangRef = useRef(localeMeta[captionLanguage].tag)
  speechLangRef.current = localeMeta[captionLanguage].tag
  const voiceRef = useRef(voiceName)
  voiceRef.current = voiceName

  const captionEngineRef = useRef<CaptionEngine | null>(null)
  if (!captionEngineRef.current) captionEngineRef.current = new CaptionEngine(captions)

  useEffect(() => {
    void useSigns.getState().init()
  }, [])

  useEffect(() => {
    captionEngineRef.current?.configure(captions)
  }, [captions])

  // The caption engine advances on a timer: finished sentences close after a
  // pause and expired lines leave the screen.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const instance = captionEngineRef.current
      if (!instance) return
      setCaptionLines(instance.tick(Date.now()))
    }, 200)
    return () => window.clearInterval(timer)
  }, [])

  const commit = useCallback(
    (event: RecognitionEvent) => {
      const entry: HistoryEntry = {
        id: event.id,
        text: event.text,
        labelId: event.key,
        confidence: event.confidence,
        mode:
          event.source === 'number-sequence'
            ? 'number'
            : event.source === 'two-hand' || event.source === 'number'
              ? 'model'
              : event.source,
        at: event.committedAt,
      }
      setHistory((current) => [entry, ...current].slice(0, 40))
      setLastEvent(event.text)
      // Screen readers announce committed signs regardless of the caption
      // preset. The alternating space lets the same sign be announced twice.
      setAnnouncement(
        announceAlternateRef.current ? `${event.text}\u00a0` : event.text,
      )
      announceAlternateRef.current = !announceAlternateRef.current

      const instance = captionEngineRef.current
      if (instance) {
        instance.push({ text: event.text, labelId: event.key, at: event.committedAt })
        setCaptionLines([...instance.snapshot.lines])
      }
      if (autoAddRef.current) setTokens((current) => appendWord(current, event.text))

      if (event.source === 'gesture') {
        const gestureId = event.key.split(':')[1]
        if (gestureId) gestureRef.current?.noteCommitted(gestureId, event.committedAt)
      }

      // Automatic speech is fed only by committed recognition events. A
      // gesture whose definition has speech off stays silent.
      const speechEngine = speechEngineRef.current
      const settings = speechRef.current
      const gestureId = event.source === 'gesture' ? event.key.split(':')[1] : null
      const gestureSpeaks =
        gestureId === null ||
        (gesturesRef.current.find((gesture) => gesture.id === gestureId)?.speech ?? true)
      if (speechEngine && settings.mode !== 'manual' && gestureSpeaks) {
        const speechEvent = speechEventsRef.current?.consume(
          event,
          settings.mode,
          settings.preview && settings.autoEnabled,
        )
        if (speechEvent) speechEngine.enqueue(speechEvent)
      }
    },
    [],
  )

  // Only the event manager can produce a sentence entry or a speech event.
  useEffect(() => {
    const manager = eventsRef.current
    if (!manager) return
    return manager.subscribe((event) => commit(event))
  }, [commit])

  /** A finalised number sequence is committed as one recognition event. */
  const commitSequence = useCallback((final: SequenceFinal, at: number) => {
    const manager = eventsRef.current
    if (!manager) return
    manager.commitManual(
      {
        key: `sequence:${final.sequenceId}:${final.text}`,
        text: final.text,
        speechText: final.speechText,
        confidence: final.confidence,
        source: 'number-sequence',
        hands: [final.slot],
      },
      at,
    )
  }, [])

  /** A completed face gesture is committed as its own localised event. */
  const commitFace = useCallback((completion: FaceCompletion, at: number) => {
    eventsRef.current?.commitManual(
      {
        key: `face:${completion.id}`,
        text: tRef.current(FACE_TEXT_KEY[completion.id]),
        confidence: completion.confidence,
        source: 'face',
        hands: [],
      },
      at,
    )
  }, [])

  const startFaceCalibration = useCallback(() => {
    calibratorRef.current = new FaceCalibrator()
    setCalibrationSamples(0)
    setCalibrating(true)
  }, [])

  const resetFaceCalibration = useCallback(() => {
    calibratorRef.current = null
    setCalibrating(false)
    setCalibrationSamples(0)
    useSettings.getState().setRecognition({ faceCalibration: null })
    setNotice(t('reader.faceCalibrationReset'))
  }, [t])

  useEffect(() => {
    const engine = speechEngineRef.current
    if (!engine) return
    return engine.subscribe(setSpeechState)
  }, [])

  useEffect(() => {
    speechEventsRef.current?.configure({
      lang: speechLangRef.current,
      voiceName: voiceRef.current,
      rate: speech.rate,
      pitch: speech.pitch,
      volume: speech.volume,
    })
  }, [speech, captionLanguage, voiceName])

  // Recognition runs on the shared engine's frames, but commits are owned by
  // the event manager rather than by this component.
  useEffect(
    () =>
      engine.subscribeFrames((frame) => {
        const tracker = trackerRef.current
        const manager = eventsRef.current
        if (!tracker || !manager) return
        const update = tracker.update(frame)
        const motion = palmMotion(update, palmRef.current)
        palmRef.current = palmPoints(update)

        // Both hands are always read, so count/shape modes can also show an
        // independent per-hand value instead of silently picking one hand.
        const numberState = numbersRef.current.update(update, frame.timestamp)
        const composed = composeNumbers(numberState, operationRef.current)
        const numbersKey = numberSignature(numberState)
        if (numbersKey !== numbersSignatureRef.current) {
          numbersSignatureRef.current = numbersKey
          setNumbers(numberState)
        }
        const compositionKey = compositionSignature(composed)
        if (compositionKey !== compositionSignatureRef.current) {
          compositionSignatureRef.current = compositionKey
          setComposition(composed)
        }

        const hand = update.right?.reading ?? update.left?.reading ?? null
        const currentMode = modeRef.current
        const currentModel = modelRef.current
        const buffer = windowRef.current
        let readingResult: ReaderReading
        let candidate: RecognitionCandidate | null = null

        if (currentMode === 'sequence') {
          const commits = digitsRef.current?.update(numberState, frame.timestamp) ?? []
          for (const commit of commits) sequenceRef.current?.push(commit)
          const final = sequenceRef.current?.tick(frame.timestamp) ?? null
          if (final) commitSequence(final, frame.timestamp)
          const state = sequenceRef.current?.snapshot(frame.timestamp) ?? EMPTY_SEQUENCE
          // The panel updates on meaningful change only; the camera loop runs
          // at 15-30 fps and must not re-render on every identical frame.
          const signature = `${state.text}|${state.slot ?? ''}|${state.finalised}|${state.length}|${Math.round(
            state.progress * 10,
          )}`
          if (signature !== sequenceSignatureRef.current) {
            sequenceSignatureRef.current = signature
            setSequence(state)
          }
          readingResult =
            state.length === 0
              ? { key: 'none', text: '', confidence: 0, unknown: true }
              : {
                  key: `sequence:${state.sequenceId}:${state.text}`,
                  text: state.text,
                  confidence: state.confidence,
                  unknown: false,
                }
        } else if (currentMode === 'gesture') {
          const slot = update.right ? ('right' as const) : update.left ? ('left' as const) : null
          let prediction: ReturnType<typeof classify> | null = null
          if (hand && currentModel) {
            if (currentModel.featureKind === 'window') {
              const window = buffer.push(
                frame.timestamp,
                windowFrameFromReading(hand, frame.hands[1] ?? null),
              )
              if (window) prediction = classify(currentModel, window)
            } else if (currentModel.featureKind === 'frame') {
              // A static gesture model classifies one frame, so the rolling
              // window must not carry motion from the previous pose.
              buffer.reset()
              prediction = classify(currentModel, featuresFromReading(hand))
            }
          }
          const result = gestureRef.current?.update({
            at: frame.timestamp,
            hand,
            slot,
            handsVisible: update.visible.length,
            prediction:
              prediction && !prediction.unknown
                ? {
                    labelId: prediction.labelId,
                    name: prediction.name,
                    confidence: prediction.confidence,
                  }
                : null,
          })
          if (result?.completed) {
            const { definition, confidence } = result.completed
            // A stable key lets the event manager reject a repeat, on top of
            // the recogniser's own per-gesture cooldown.
            manager.commitManual(
              {
                key: `gesture:${definition.id}`,
                text: definition.text || definition.name,
                confidence,
                source: 'gesture',
                hands: slot ? [slot] : [],
              },
              frame.timestamp,
            )
          }
          candidate = result?.candidate ?? null
          const matched = result?.state.matched ?? null
          readingResult = matched
            ? {
                key: `gesture:${matched.id}`,
                text: matched.text || matched.name,
                confidence: result?.state.matchedConfidence ?? 0,
                unknown: false,
              }
            : { key: 'none', text: '', confidence: 0, unknown: true }
          const current = result?.state ?? EMPTY_GESTURE_STATE
          const signature = `${current.matched?.id ?? ''}|${Math.round(
            current.waveProgress * 10,
          )}|${current.openPalm ? 1 : 0}|${current.coolingDown ? 1 : 0}|${Math.round(
            current.matchedConfidence * 100,
          )}`
          if (signature !== gestureSignatureRef.current) {
            gestureSignatureRef.current = signature
            setGestureState(current)
          }
        } else if (currentMode === 'face') {
          const face = frame.faces[0] ?? null
          // The engine reuses its last face reading between face passes; a
          // repeated object must not be counted as new evidence.
          if (face !== faceSeenRef.current) {
            faceSeenRef.current = face
            const result = faceRef.current?.update(face, frame.timestamp)
            for (const completion of result?.completed ?? []) {
              commitFace(completion, frame.timestamp)
            }

            const calibrator = calibratorRef.current
            if (calibrator && face && modeRef.current === 'face') {
              calibrator.add(faceMetrics(face))
              const count = calibrator.count
              setCalibrationSamples(count)
              if (count >= FACE_CALIBRATION_SAMPLES) {
                const calibration = calibrator.finish(frame.timestamp)
                calibratorRef.current = null
                setCalibrating(false)
                setCalibrationSamples(0)
                if (calibration) {
                  useSettings.getState().setRecognition({ faceCalibration: calibration })
                  setNotice(tRef.current('reader.faceCalibrated'))
                }
              }
            }
          }

          const current = faceRef.current?.current ?? EMPTY_FACE_STATE
          readingResult = current.last
            ? {
                key: `face:${current.last}`,
                text: tRef.current(FACE_TEXT_KEY[current.last]),
                confidence: current.lastConfidence,
                unknown: false,
              }
            : { key: 'none', text: '', confidence: 0, unknown: true }
          const round = (value: number | null) =>
            value === null ? 'x' : Math.round(value * 100)
          const signature = `${current.present ? 1 : 0}|${current.last ?? ''}|${round(
            current.yaw,
          )}|${round(current.pitch)}|${round(current.smile)}|${round(
            current.blink,
          )}|${current.eyesClosed ? 1 : 0}|${Math.round(
            current.closureMs / 100,
          )}|${Math.round(current.nodProgress * 10)}|${Math.round(
            current.shakeProgress * 10,
          )}|${Math.round(current.smileProgress * 10)}`
          if (signature !== faceSignatureRef.current) {
            faceSignatureRef.current = signature
            setFaceState(current)
          }
        } else if (currentMode === 'number') {
          readingResult = composed.incomplete
            ? { key: 'none', text: '', confidence: 0, unknown: true }
            : {
                key: `number:${operationRef.current}:${composed.text}`,
                text: composed.text,
                confidence: 0.9,
                unknown: false,
              }
          candidate = readingResult.unknown
            ? null
            : {
                key: readingResult.key,
                text: readingResult.text,
                confidence: readingResult.confidence,
                source: 'number',
                hands: ['left', 'right'],
              }
          publishReading(readingResult)
        } else if (currentMode === 'two-hand') {
          const vector = twoHandFrameFromUpdate(update)
          const window = twoHandBufferRef.current.push(frame.timestamp, vector)
          if (!window) {
            readingResult = { key: 'none', text: '', confidence: 0, unknown: true }
            publishReading(readingResult)
            publishDebug('idle', 0)
            return
          }
          const prediction =
            currentModel?.featureKind === 'two-hand'
              ? classifyTwoHand(currentModel, window)
              : null
          readingResult =
            !prediction || prediction.unknown
              ? { key: 'none', text: '', confidence: 0, unknown: true }
              : {
                  key: `two-hand:${prediction.labelId}`,
                  text: prediction.name,
                  confidence: prediction.confidence,
                  unknown: false,
                }
          publishReading(readingResult)
          candidate = readingResult.unknown
            ? null
            : {
                key: readingResult.key,
                text: readingResult.text,
                confidence: readingResult.confidence,
                source: 'two-hand',
                hands: ['left', 'right'],
              }
        } else if (currentMode === 'model' && currentModel?.featureKind === 'window') {
          const vector = hand
            ? windowFrameFromReading(hand, frame.hands[1] ?? null)
            : null
          const window = buffer.push(frame.timestamp, vector)
          if (!window) {
            if (!hand) {
              publishReading({ key: 'none', text: '', confidence: 0, unknown: true })
            }
            return
          }
          const prediction = classify(currentModel, window)
          readingResult = readFrame('model', hand, prediction)
        } else {
          buffer.reset()
          const modelResult =
            currentMode === 'model' && currentModel && hand
              ? classify(currentModel, featuresFromReading(hand))
              : null
          readingResult = readFrame(currentMode, hand, modelResult)
        }

        publishReading(readingResult)
        if (currentMode === 'sequence' || currentMode === 'face') {
          // Digits and face gestures are committed through their own tracker.
          // The neutral update re-arms duplicate suppression after release.
          manager.update(null, motion, frame.timestamp, {
            lost: update.lost,
            latencyMs: frame.inferenceMs,
          })
        } else {
          if (!candidate && currentMode !== 'gesture') {
            candidate = readingResult.unknown
              ? null
              : {
                  key: readingResult.key,
                  text: readingResult.text,
                  confidence: readingResult.confidence,
                  source: currentMode === 'model' ? 'model' : currentMode,
                  hands: update.visible,
                }
          }
          manager.update(candidate, motion, frame.timestamp, {
            lost: update.lost,
            latencyMs: frame.inferenceMs,
          })
        }
        const debug = manager.debug
        publishDebug(debug.phase, debug.stabilization)
      }),
    [engine, publishDebug, publishReading],
  )

  // Two-hand modes cannot work if the engine is capped at one hand. Enable the
  // second hand explicitly when the user switches into one of those modes, and
  // when a gesture in the library genuinely needs both hands.
  useEffect(() => {
    const needsTwoHands =
      mode === 'number' ||
      mode === 'two-hand' ||
      (mode === 'gesture' &&
        gestureDefinitions.some((gesture) => gesture.enabled && gesture.hands === 2))
    if (needsTwoHands && useSettings.getState().tracking.maxHands !== 2) {
      useSettings.getState().setTracking({ maxHands: 2 })
      setNotice(t('reader.twoHandEnabled'))
    }
  }, [mode, gestureDefinitions, t])

  // Switching the mode starts a fresh recognition session, so a reading from
  // the old mode can never leak into the new one.
  useEffect(() => {
    eventsRef.current?.reset()
    trackerRef.current?.reset()
    numbersRef.current.reset()
    digitsRef.current?.reset()
    sequenceRef.current?.reset()
    sequenceSignatureRef.current = ''
    setSequence(EMPTY_SEQUENCE)
    gestureRef.current?.reset()
    gestureSignatureRef.current = ''
    setGestureState(EMPTY_GESTURE_STATE)
    faceRef.current?.reset()
    faceSeenRef.current = null
    faceSignatureRef.current = ''
    calibratorRef.current = null
    setCalibrating(false)
    setCalibrationSamples(0)
    setFaceState(EMPTY_FACE_STATE)
    windowRef.current.reset()
    twoHandBufferRef.current.reset()
    palmRef.current = {}
    readingSignatureRef.current = ''
    numbersSignatureRef.current = ''
    compositionSignatureRef.current = ''
    debugSignatureRef.current = ''
    setPhase('idle')
  }, [mode])

  // A newly trained model may use a different feature layout, so the window
  // buffer must not carry frames recorded for the previous model.
  useEffect(() => {
    windowRef.current.reset()
    twoHandBufferRef.current.reset()
    eventsRef.current?.reset()
  }, [model])

  // Reconfigure the pipeline when the advanced recognition settings change.
  useEffect(() => {
    eventsRef.current?.configure(recognitionSettingsFrom(recognition))
    trackerRef.current?.configure(trackerOptionsFrom(recognition, cameraMirror))
    digitsRef.current?.configure(digitOptionsFrom(recognition))
    sequenceRef.current?.configure(sequenceOptionsFrom(recognition))
    faceRef.current?.configure(faceOptionsFrom(recognition))
    windowRef.current.reset()
    palmRef.current = {}
  }, [recognition, cameraMirror])

  // The face landmarker is not part of the default hand pipeline: only the face
  // mode asks for it, and releases it when the mode or the page goes away.
  useEffect(() => {
    if (mode !== 'face') return
    void engine.setFaceTracking(true)
    return () => {
      void engine.setFaceTracking(false)
    }
  }, [mode, engine])

  // Gesture definitions are persisted user data; rebinding a label or changing
  // a threshold takes effect without recreating the recogniser.
  useEffect(() => {
    gestureRef.current?.configure(gestureDefinitions)
  }, [gestureDefinitions])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const text = useMemo(() => sentenceText(tokens), [tokens])

  const addCurrentToSentence = useCallback(() => {
    if (!reading.text) return
    setTokens((current) => appendWord(current, reading.text))
  }, [reading.text])

  const copySentence = useCallback(async () => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setNotice(t('reader.copied'))
    } catch {
      setNotice(t('reader.copyFailed'))
    }
  }, [t, text])

  const saveSentence = useCallback(async () => {
    if (!text) return
    const entries: TranscriptEntry[] = history.slice(0, 30).map((entry) => ({
      id: entry.id,
      text: entry.text,
      at: entry.at,
      labelIds: [entry.labelId],
    }))
    const transcript: Transcript = {
      id: `tr_${Date.now().toString(36)}`,
      title: text.slice(0, 60),
      text,
      createdAt: Date.now(),
      entries,
    }
    await saveTranscriptEntry(transcript)
    setNotice(t('reader.saved'))
  }, [history, saveTranscriptEntry, t, text])

  const readAloud = useCallback(() => {
    if (!text) return
    const engine = speechEngineRef.current
    const manager = speechEventsRef.current
    if (!engine || !manager) {
      setNotice(t('reader.speechUnavailable'))
      return
    }
    const manual: RecognitionEvent = {
      id: `manual_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      key: 'manual',
      text,
      confidence: 1,
      source: 'model',
      hands: [],
      startedAt: Date.now(),
      committedAt: Date.now(),
      durationMs: 0,
    }
    const speechEvent = manager.manual(manual)
    setNotice(speechEvent && engine.enqueue(speechEvent) ? t('reader.spoken') : t('reader.speechUnavailable'))
  }, [t, text])

  const exportSentence = useCallback(() => {
    if (!text) return
    const blob = new Blob([`${text}\n`], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `gesturelink-sentence-${new Date().toISOString().slice(0, 10)}.txt`
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
  }, [text])

  const exportHistory = useCallback(() => {
    if (history.length === 0) return
    const blob = new Blob([serializeHistory(history, Date.now())], {
      type: 'application/json;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `gesturelink-history-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
  }, [history])

  const loadTranscript = useCallback((transcript: Transcript) => {
    const loaded: SentenceToken[] = []
    for (const word of transcript.text.split(/\s+/)) {
      if (!word) continue
      loaded.push({ kind: 'word', text: word })
      loaded.push({ kind: 'space', text: ' ' })
    }
    setTokens(loaded.slice(0, -1))
  }, [])

  const modeOptions = [
    { value: 'count' as const, label: t('reader.modeCount') },
    { value: 'shape' as const, label: t('reader.modeShape') },
    { value: 'model' as const, label: t('reader.modeModel') },
    { value: 'number' as const, label: t('reader.modeNumber') },
    { value: 'two-hand' as const, label: t('reader.modeTwoHand') },
    { value: 'sequence' as const, label: t('reader.modeSequence') },
    { value: 'gesture' as const, label: t('reader.modeGesture') },
    { value: 'face' as const, label: t('reader.modeFace') },
  ]

  const confirmNumber = useCallback(() => {
    if (!composition || composition.incomplete || composition.result === null) return
    eventsRef.current?.commitManual(
      {
        key: `number:${operationRef.current}:${composition.text}`,
        text: composition.text,
        confidence: 0.9,
        source: 'number',
        hands: ['left', 'right'],
      },
      Date.now(),
    )
  }, [composition])

  const sequenceBackspace = useCallback(() => {
    const composer = sequenceRef.current
    if (!composer) return
    const now = Date.now()
    composer.backspace(now)
    sequenceSignatureRef.current = ''
    setSequence(composer.snapshot(now))
  }, [])

  const sequenceClear = useCallback(() => {
    sequenceRef.current?.reset()
    digitsRef.current?.reset()
    sequenceSignatureRef.current = ''
    setSequence(EMPTY_SEQUENCE)
  }, [])

  const sequenceConfirm = useCallback(() => {
    const composer = sequenceRef.current
    if (!composer) return
    const now = Date.now()
    const final = composer.confirm(now)
    if (!final) return
    commitSequence(final, now)
    sequenceSignatureRef.current = ''
    setSequence(composer.snapshot(now))
  }, [commitSequence])

  const sequenceSpeak = useCallback(() => {
    const state = sequenceRef.current?.snapshot(Date.now())
    const engine = speechEngineRef.current
    const manager = speechEventsRef.current
    if (!state?.text || !engine || !manager) return
    const at = Date.now()
    const speechEvent = manager.manual({
      id: `seq_${at.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      key: 'number-sequence',
      text: state.text,
      speechText:
        recognition.sequenceSpeechFormat === 'digits'
          ? state.digits.join(' ')
          : state.text,
      confidence: 1,
      source: 'number-sequence',
      hands: [],
      startedAt: at,
      committedAt: at,
      durationMs: 0,
    })
    setNotice(
      speechEvent && engine.enqueue(speechEvent)
        ? t('reader.spoken')
        : t('reader.speechUnavailable'),
    )
  }, [recognition.sequenceSpeechFormat, t])

  const inspector = (
    <ReaderInspector
      mode={mode}
      reading={reading}
      history={history}
      transcripts={transcripts}
      captionMode={captions.mode}
      captionsVisible={captionsVisible}
      labelCount={labels.length}
      hasModel={Boolean(model)}
      debug={{ phase, stabilization, lastEvent }}
      speech={{
        mode: speech.mode,
        preview: speech.preview,
        autoEnabled: speech.autoEnabled,
        state: speechState,
        queued: (speechEngineRef.current?.pendingEvents ?? []).map((entry) => ({
          id: entry.id,
          text: entry.text,
        })),
      }}
      onCaptionMode={(captionMode) => useSettings.getState().setCaptions({ mode: captionMode })}
      onCaptionsVisible={(value) => setAccessibility({ captionsVisible: value })}
      onLoadTranscript={loadTranscript}
      onDeleteTranscript={(id) => void removeTranscript(id)}
      onSpeechMode={(mode) => useSettings.getState().setSpeech({ mode })}
      onSpeechPreview={(preview) => useSettings.getState().setSpeech({ preview })}
      onSpeechAuto={(autoEnabled) => useSettings.getState().setSpeech({ autoEnabled })}
      onSpeechStop={() => speechEngineRef.current?.stop()}
      onSpeechReplay={() => speechEngineRef.current?.replay()}
      onSpeechCancel={(id) => speechEngineRef.current?.cancel(id)}
    />
  )

  const readingLabel = reading.unknown
    ? t('reader.unknown')
    : mode === 'shape'
      ? t(gestureLabelKey(reading.text as StaticGestureId))
      : reading.text

  return (
    <Workspace inspector={inspector}>
      <div className={styles.page}>
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>
        <header className={styles.header}>
          <div className={styles.headerText}>
            <span className={styles.eyebrow}>{t('nav.workspaceGroup')}</span>
            <h1>{t('page.signReader.title')}</h1>
            <p>{t('page.signReader.lead')}</p>
          </div>

          <div className={styles.headerTools}>
            <Segmented
              ariaLabel={t('reader.mode')}
              value={mode}
              onChange={(next) => setMode(next as ReaderMode)}
              options={modeOptions}
            />
            <Toggle
              checked={autoAdd}
              onChange={setAutoAdd}
              label={t('reader.autoAdd')}
            />
          </div>
        </header>

        <div className={styles.body}>
          <div className={styles.layout}>
            <section className={styles.previewColumn}>
              <CameraPreview />
              <p className={styles.note}>
                {t(
                  mode === 'model' && model?.featureKind === 'window'
                    ? 'reader.motionNote'
                    : modeNoteKey(mode),
                )}
              </p>
              <p className={styles.note}>{t('reader.stabilityHint')}</p>
              {mode === 'two-hand' && model?.featureKind !== 'two-hand' ? (
                <p className={styles.note}>{t('reader.twoHandMissingModel')}</p>
              ) : null}
            </section>

            <div className={styles.mainColumn}>
              <section className={styles.card} aria-label={t('reader.currentSign')}>
                <div className={styles.cardHead}>
                  <h2>{t('reader.currentSign')}</h2>
                  <span className={styles.state} data-live={camera === 'live' && tracking !== 'loading'}>
                    {camera === 'live'
                      ? tracking === 'loading'
                        ? t('vision.loadingModel')
                        : t('reader.recognised')
                      : t('reader.waitingHand')}
                  </span>
                </div>

                <div className={styles.signArea}>
                  <span className={styles.signValue} data-unknown={reading.unknown}>
                    {reading.unknown ? '—' : readingLabel}
                  </span>
                  {mode === 'count' && !reading.unknown ? (
                    <span className={styles.signHint}>{t('reader.fingers')}</span>
                  ) : null}
                  {mode === 'shape' && !reading.unknown ? (
                    <span className={styles.signHint}>{t('reader.shape')}</span>
                  ) : null}
                </div>

                <div className={styles.confidence}>
                  <div className={styles.confidenceHead}>
                    <span>{t('reader.confidence')}</span>
                    <span className="mono">
                      {formatNumber(Math.round(reading.confidence * 100))}%
                    </span>
                  </div>
                  <div className={styles.meter} role="presentation">
                    <span style={{ width: `${Math.round(reading.confidence * 100)}%` }} />
                  </div>
                </div>

                <div className={styles.cardActions}>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Check aria-hidden="true" />}
                    disabled={reading.unknown}
                    onClick={addCurrentToSentence}
                  >
                    {t('reader.addToSentence')}
                  </Button>
                  {mode === 'model' && !model ? (
                    <Link className={styles.linkButton} to="/training">
                      <GraduationCap aria-hidden="true" />
                      {t('reader.openTraining')}
                    </Link>
                  ) : null}
                </div>
              </section>

              {mode === 'number' ? (
                <section className={styles.card} aria-label={t('reader.numberPanel')}>
                  <div className={styles.cardHead}>
                    <h2>{t('reader.numberPanel')}</h2>
                    <span className={styles.charCount}>
                      {numbers.bothKnown ? t('reader.numberReady') : t('reader.incomplete')}
                    </span>
                  </div>
                  <dl className={styles.detailList}>
                    <div>
                      <dt>{t('reader.leftHand')}</dt>
                      <dd className="mono">{numbers.left.known ? numbers.left.value : '—'}</dd>
                    </div>
                    <div>
                      <dt>{t('reader.rightHand')}</dt>
                      <dd className="mono">{numbers.right.known ? numbers.right.value : '—'}</dd>
                    </div>
                    <div>
                      <dt>{t('reader.operation')}</dt>
                      <dd>
                        <SelectControl
                          ariaLabel={t('reader.operation')}
                          value={recognition.numberOperation}
                          onChange={(value) =>
                            useSettings.getState().setRecognition({
                              numberOperation: value as NumberOperation,
                            })
                          }
                          options={[
                            { value: 'independent', label: t('reader.opIndependent') },
                            { value: 'addition', label: t('reader.opAddition') },
                            { value: 'subtraction', label: t('reader.opSubtraction') },
                            { value: 'concatenation', label: t('reader.opConcatenation') },
                          ]}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.result')}</dt>
                      <dd className="mono">{composition?.text ?? '—'}</dd>
                    </div>
                  </dl>
                  <div className={styles.cardActions}>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!composition || composition.incomplete || composition.result === null}
                      onClick={confirmNumber}
                    >
                      {t('reader.confirmNumber')}
                    </Button>
                  </div>
                </section>
              ) : null}

              {mode === 'sequence' ? (
                <section className={styles.card} aria-label={t('reader.sequencePanel')}>
                  <div className={styles.cardHead}>
                    <h2>{t('reader.sequencePanel')}</h2>
                    <span className={styles.state} data-live={sequence.finalised}>
                      {sequence.length === 0
                        ? t('reader.sequenceWaiting')
                        : sequence.finalised
                          ? t('reader.sequenceComplete')
                          : t('reader.sequenceBuilding')}
                    </span>
                  </div>

                  <p
                    className={styles.sequenceValue}
                    data-empty={sequence.length === 0}
                    aria-live="polite"
                  >
                    {sequence.length === 0 ? '—' : sequence.text}
                  </p>

                  <div className={styles.confidence}>
                    <div className={styles.confidenceHead}>
                      <span>{t('reader.sequenceTimer')}</span>
                      <span className="mono">
                        {formatNumber(Math.round(sequence.progress * 100))}%
                      </span>
                    </div>
                    <div className={styles.meter} role="presentation">
                      <span style={{ width: `${Math.round(sequence.progress * 100)}%` }} />
                    </div>
                  </div>

                  <dl className={styles.detailList}>
                    <div>
                      <dt>{t('reader.leftHand')}</dt>
                      <dd className="mono">
                        {numbers.left.known ? numbers.left.value : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.rightHand')}</dt>
                      <dd className="mono">
                        {numbers.right.known ? numbers.right.value : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.sequenceSource')}</dt>
                      <dd>
                        {sequence.slot
                          ? t(
                              sequence.slot === 'left'
                                ? 'reader.leftHand'
                                : 'reader.rightHand',
                            )
                          : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.sequenceTimeout')}</dt>
                      <dd>
                        <SelectControl
                          ariaLabel={t('reader.sequenceTimeout')}
                          value={String(recognition.sequenceTimeoutMs)}
                          onChange={(value) =>
                            useSettings
                              .getState()
                              .setRecognition({ sequenceTimeoutMs: Number(value) })
                          }
                          options={[1000, 1500, 2500, 4000].map((ms) => ({
                            value: String(ms),
                            label: t('reader.sequenceSeconds', {
                              value: formatNumber(ms / 1000),
                            }),
                          }))}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.sequenceSpeechFormat')}</dt>
                      <dd>
                        <SelectControl
                          ariaLabel={t('reader.sequenceSpeechFormat')}
                          value={recognition.sequenceSpeechFormat}
                          onChange={(value) =>
                            useSettings.getState().setRecognition({
                              sequenceSpeechFormat: value as 'whole' | 'digits',
                            })
                          }
                          options={[
                            { value: 'whole', label: t('reader.sequenceSpeechWhole') },
                            { value: 'digits', label: t('reader.sequenceSpeechDigits') },
                          ]}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.sequenceManual')}</dt>
                      <dd>
                        <Toggle
                          checked={recognition.sequenceManualConfirm}
                          onChange={(value) =>
                            useSettings
                              .getState()
                              .setRecognition({ sequenceManualConfirm: value })
                          }
                          label={t('reader.sequenceManual')}
                        />
                      </dd>
                    </div>
                  </dl>

                  <div className={styles.cardActions}>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={sequence.length === 0}
                      onClick={sequenceBackspace}
                    >
                      {t('reader.sequenceRemove')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={sequence.length === 0}
                      onClick={sequenceClear}
                    >
                      {t('reader.sequenceClear')}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={sequence.length === 0 || sequence.finalised}
                      onClick={sequenceConfirm}
                    >
                      {t('reader.sequenceConfirm')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Volume2 aria-hidden="true" />}
                      disabled={sequence.length === 0}
                      onClick={sequenceSpeak}
                    >
                      {t('reader.sequenceSpeak')}
                    </Button>
                  </div>

                  <p className={styles.note}>{t('reader.sequenceHint')}</p>
                </section>
              ) : null}

              {mode === 'gesture' ? (
                <section className={styles.card} aria-label={t('reader.gesturePanel')}>
                  <div className={styles.cardHead}>
                    <h2>{t('reader.gesturePanel')}</h2>
                    <span className={styles.state} data-live={gestureState.matched !== null}>
                      {gestureState.matched
                        ? t('reader.recognised')
                        : t('reader.gestureWaiting')}
                    </span>
                  </div>

                  <div className={styles.signArea}>
                    <span className={styles.signValue} data-unknown={!gestureState.matched}>
                      {gestureState.matched
                        ? gestureState.matched.text || gestureState.matched.name
                        : '—'}
                    </span>
                  </div>

                  <div className={styles.confidence}>
                    <div className={styles.confidenceHead}>
                      <span>{t('reader.gestureWave')}</span>
                      <span className="mono">
                        {formatNumber(Math.round(gestureState.waveProgress * 100))}%
                      </span>
                    </div>
                    <div className={styles.meter} role="presentation">
                      <span
                        style={{ width: `${Math.round(gestureState.waveProgress * 100)}%` }}
                      />
                    </div>
                  </div>

                  <dl className={styles.detailList}>
                    <div>
                      <dt>{t('reader.gestureOpenPalm')}</dt>
                      <dd>{gestureState.openPalm ? t('common.on') : t('common.off')}</dd>
                    </div>
                    <div>
                      <dt>{t('reader.gestureReversals')}</dt>
                      <dd className="mono">{formatNumber(gestureState.waveReversals)}</dd>
                    </div>
                    <div>
                      <dt>{t('reader.gestureCooldown')}</dt>
                      <dd>{gestureState.coolingDown ? t('common.on') : t('common.off')}</dd>
                    </div>
                    <div>
                      <dt>{t('reader.gestureModel')}</dt>
                      <dd>
                        {model?.featureKind === 'window' || model?.featureKind === 'frame'
                          ? t('reader.gestureModelReady')
                          : t('reader.gestureNoModel')}
                      </dd>
                    </div>
                  </dl>

                  <p className={styles.note}>{t('reader.gestureHint')}</p>

                  <div className={styles.cardActions}>
                    <Link className={styles.linkButton} to="/gestures">
                      {t('reader.openGestures')}
                    </Link>
                    <Link className={styles.linkButton} to="/training">
                      <GraduationCap aria-hidden="true" />
                      {t('reader.openTraining')}
                    </Link>
                  </div>
                </section>
              ) : null}

              {mode === 'face' ? (
                <section className={styles.card} aria-label={t('reader.facePanel')}>
                  <div className={styles.cardHead}>
                    <h2>{t('reader.facePanel')}</h2>
                    <span className={styles.state} data-live={faceState.present}>
                      {faceState.present
                        ? t('reader.facePresent')
                        : t('reader.faceWaiting')}
                    </span>
                  </div>

                  <div className={styles.signArea}>
                    <span className={styles.signValue} data-unknown={!faceState.last}>
                      {faceState.last ? t(FACE_TEXT_KEY[faceState.last]) : '—'}
                    </span>
                  </div>

                  <div className={styles.confidence}>
                    <div className={styles.confidenceHead}>
                      <span>{t('reader.faceSmile')}</span>
                      <span className="mono">
                        {faceState.smile === null
                          ? '—'
                          : `${formatNumber(Math.round(faceState.smile * 100))}%`}
                      </span>
                    </div>
                    <div className={styles.meter} role="presentation">
                      <span
                        style={{
                          width: `${Math.round(Math.min(1, faceState.smile ?? 0) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  {faceState.present && !faceState.blendshapes ? (
                    <p className={styles.note}>{t('reader.faceBlendshapesMissing')}</p>
                  ) : null}

                  <dl className={styles.detailList}>
                    <div>
                      <dt>{t('reader.faceEnabled')}</dt>
                      <dd>
                        <Toggle
                          checked={recognition.faceGestures.enabled}
                          onChange={(value) =>
                            useSettings.getState().setRecognition({
                              faceGestures: { ...recognition.faceGestures, enabled: value },
                            })
                          }
                          label={t('reader.faceEnabled')}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceNod')}</dt>
                      <dd>
                        <Toggle
                          checked={recognition.faceGestures.nod}
                          onChange={(value) =>
                            useSettings.getState().setRecognition({
                              faceGestures: { ...recognition.faceGestures, nod: value },
                            })
                          }
                          label={t('reader.faceNod')}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceShake')}</dt>
                      <dd>
                        <Toggle
                          checked={recognition.faceGestures.shake}
                          onChange={(value) =>
                            useSettings.getState().setRecognition({
                              faceGestures: { ...recognition.faceGestures, shake: value },
                            })
                          }
                          label={t('reader.faceShake')}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceSmileGesture')}</dt>
                      <dd>
                        <Toggle
                          checked={recognition.faceGestures.smile}
                          onChange={(value) =>
                            useSettings.getState().setRecognition({
                              faceGestures: { ...recognition.faceGestures, smile: value },
                            })
                          }
                          label={t('reader.faceSmileGesture')}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceEyesGesture')}</dt>
                      <dd>
                        <Toggle
                          checked={recognition.faceGestures.eyes}
                          onChange={(value) =>
                            useSettings.getState().setRecognition({
                              faceGestures: { ...recognition.faceGestures, eyes: value },
                            })
                          }
                          label={t('reader.faceEyesGesture')}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceYaw')}</dt>
                      <dd className="mono">
                        {formatNumber(faceState.yaw, { maximumFractionDigits: 2 })}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.facePitch')}</dt>
                      <dd className="mono">
                        {formatNumber(faceState.pitch, { maximumFractionDigits: 2 })}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceBlink')}</dt>
                      <dd className="mono">
                        {faceState.blink === null
                          ? '—'
                          : `${formatNumber(Math.round(faceState.blink * 100))}%`}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceClosure')}</dt>
                      <dd className="mono">
                        {t('reader.faceSeconds', {
                          value: formatNumber(faceState.closureMs / 1000, {
                            maximumFractionDigits: 1,
                          }),
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceDeliberate')}</dt>
                      <dd>
                        <SelectControl
                          ariaLabel={t('reader.faceDeliberate')}
                          value={String(recognition.faceGestures.deliberateClosureMs)}
                          onChange={(value) =>
                            useSettings.getState().setRecognition({
                              faceGestures: {
                                ...recognition.faceGestures,
                                deliberateClosureMs: Number(value),
                              },
                            })
                          }
                          options={[500, 700, 1000, 1500].map((ms) => ({
                            value: String(ms),
                            label: t('reader.faceSeconds', {
                              value: formatNumber(ms / 1000),
                            }),
                          }))}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceCooling')}</dt>
                      <dd>{faceState.coolingDown ? t('common.on') : t('common.off')}</dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceCooldown')}</dt>
                      <dd>
                        <SelectControl
                          ariaLabel={t('reader.faceCooldown')}
                          value={String(recognition.faceGestures.cooldownMs)}
                          onChange={(value) =>
                            useSettings.getState().setRecognition({
                              faceGestures: {
                                ...recognition.faceGestures,
                                cooldownMs: Number(value),
                              },
                            })
                          }
                          options={[800, 1200, 2000, 3000].map((ms) => ({
                            value: String(ms),
                            label: t('reader.faceSeconds', {
                              value: formatNumber(ms / 1000),
                            }),
                          }))}
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('reader.faceCalibration')}</dt>
                      <dd>
                        {recognition.faceCalibration
                          ? formatDate(recognition.faceCalibration.capturedAt, {
                              timeStyle: 'medium',
                            })
                          : t('reader.faceNoCalibration')}
                      </dd>
                    </div>
                  </dl>

                  <div className={styles.cardActions}>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={calibrating}
                      onClick={startFaceCalibration}
                    >
                      {calibrating
                        ? t('reader.faceCalibrating', {
                            value: formatNumber(calibrationSamples),
                            total: formatNumber(FACE_CALIBRATION_SAMPLES),
                          })
                        : t('reader.faceCalibrate')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!recognition.faceCalibration || calibrating}
                      onClick={resetFaceCalibration}
                    >
                      {t('reader.faceResetCalibration')}
                    </Button>
                  </div>

                  <p className={styles.note}>{t('reader.faceHint')}</p>
                </section>
              ) : null}

              <CaptionView
                lines={captionLines}
                settings={captions}
                size={captionSize}
                placeholder={t('caption.placeholder')}
              />

              <section className={styles.card} aria-label={t('reader.sentence')}>
                <div className={styles.cardHead}>
                  <h2>{t('reader.sentence')}</h2>
                  <span className={styles.charCount}>{formatNumber(text.length)}</span>
                </div>

                <p className={styles.sentence} data-empty={tokens.length === 0}>
                  {tokens.length === 0 ? t('reader.sentenceEmpty') : text}
                </p>

                <div className={styles.actions}>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Space aria-hidden="true" />}
                    disabled={tokens.length === 0}
                    onClick={() => setTokens((current) => addSpace(current))}
                  >
                    {t('reader.addSpace')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Eraser aria-hidden="true" />}
                    disabled={tokens.length === 0}
                    onClick={() => setTokens((current) => deleteLast(current))}
                  >
                    {t('reader.deleteLast')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 aria-hidden="true" />}
                    disabled={tokens.length === 0}
                    onClick={() => setTokens([])}
                  >
                    {t('reader.clear')}
                  </Button>
                  <span className={styles.spacer} />
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<ClipboardCopy aria-hidden="true" />}
                    disabled={!text}
                    onClick={() => void copySentence()}
                  >
                    {t('reader.copy')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Save aria-hidden="true" />}
                    disabled={!text}
                    onClick={() => void saveSentence()}
                  >
                    {t('reader.save')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Volume2 aria-hidden="true" />}
                    disabled={!text}
                    onClick={readAloud}
                  >
                    {t('reader.readAloud')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Download aria-hidden="true" />}
                    disabled={!text}
                    onClick={exportSentence}
                  >
                    {t('reader.export')}
                  </Button>
                </div>
              </section>

              <section className={styles.card} aria-label={t('reader.history')}>
                <div className={styles.cardHead}>
                  <h2>{t('reader.history')}</h2>
                  <div className={styles.historyActions}>
                    {history.length > 0 ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Download aria-hidden="true" />}
                        onClick={exportHistory}
                      >
                        {t('reader.exportHistory')}
                      </Button>
                    ) : null}
                    {history.length > 0 ? (
                      <Button size="sm" variant="ghost" onClick={() => setHistory([])}>
                        {t('reader.clearHistory')}
                      </Button>
                    ) : null}
                  </div>
                </div>
                {history.length === 0 ? (
                  <p className={styles.note}>{t('reader.historyEmpty')}</p>
                ) : (
                  <ul className={styles.historyList}>
                    {history.slice(0, 12).map((entry) => (
                      <li key={entry.id}>
                        <span className={styles.historyText}>{entry.text}</span>
                        <span className={styles.historyMeta}>
                          {formatNumber(Math.round(entry.confidence * 100))}% ·{' '}
                          {formatDate(entry.at, { timeStyle: 'medium' })}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>

      {notice ? (
        <div className={styles.toast} role="status">
          {notice}
          <button type="button" onClick={() => setNotice(null)} aria-label={t('common.close')}>
            {t('common.close')}
          </button>
        </div>
      ) : null}
    </Workspace>
  )
}

function modeNoteKey(mode: ReaderMode): MessageKey {
  switch (mode) {
    case 'count':
      return 'reader.countNote'
    case 'shape':
      return 'reader.controlNote'
    case 'model':
      return 'reader.modelNote'
    case 'number':
      return 'reader.numberNote'
    case 'two-hand':
      return 'reader.twoHandNote'
    case 'sequence':
      return 'reader.sequenceNote'
    case 'gesture':
      return 'reader.gestureNote'
    case 'face':
      return 'reader.faceNote'
  }
}

export function gestureLabelKey(gesture: StaticGestureId): MessageKey {
  switch (gesture) {
    case 'open-palm':
      return 'gesture.openPalm'
    case 'fist':
      return 'gesture.fist'
    case 'point':
      return 'gesture.point'
    case 'peace':
      return 'gesture.peace'
    case 'thumbs-up':
      return 'gesture.thumbsUp'
    case 'pinch':
      return 'gesture.pinch'
    case 'three':
      return 'gesture.three'
    default:
      return 'gesture.none'
  }
}
