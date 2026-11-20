import { useEffect, useRef, useState } from 'react'
import { TwoHandTracker } from '@/recognition/TwoHandTracker'
import type { HandSlot } from '@/recognition/types'
import { Camera, CameraOff, LoaderCircle, RefreshCw, ScanLine, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/localization/i18n'
import type { MessageKey } from '@/localization/locales/en'
import { useSettings } from '@/settings/settingsStore'
import { visionErrorKey } from '@/vision/labels'
import { drawHandOverlay } from '@/vision/overlay'
import { getVisionEngine } from '@/vision/VisionEngine'
import { useVisionStatus } from '@/vision/visionStatus'
import styles from './cameraPreview.module.css'

interface CameraPreviewProps {
  /** Overrides the tracking setting; used by workspaces with their own toggle. */
  showLandmarks?: boolean
  compact?: boolean
  className?: string
}

interface HandIndicator {
  status: 'tracking' | 'lost' | 'absent'
  confidence: number
}

type IndicatorState = Record<'left' | 'right', HandIndicator> & {
  face: 'tracking' | 'absent'
  body: 'tracking' | 'absent'
  bodyConfidence: number
}

const absentHand: HandIndicator = { status: 'absent', confidence: 0 }
const emptyIndicators: IndicatorState = {
  left: absentHand,
  right: absentHand,
  face: 'absent',
  body: 'absent',
  bodyConfidence: 0,
}

type Tone = 'neutral' | 'ok' | 'warn' | 'danger'

export function CameraPreview({ showLandmarks, compact = false, className }: CameraPreviewProps) {
  const { t, formatNumber } = useI18n()
  const engine = getVisionEngine()
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const camera = useVisionStatus((state) => state.camera)
  const tracking = useVisionStatus((state) => state.tracking)
  const hands = useVisionStatus((state) => state.hands)
  const fps = useVisionStatus((state) => state.fps)
  const inferenceFps = useVisionStatus((state) => state.inferenceFps)
  const inferenceMs = useVisionStatus((state) => state.inferenceMs)
  const delegate = useVisionStatus((state) => state.delegate)
  const inferenceMode = useVisionStatus((state) => state.inferenceMode)
  const captureWidth = useVisionStatus((state) => state.captureWidth)
  const captureHeight = useVisionStatus((state) => state.captureHeight)
  const processingWidth = useVisionStatus((state) => state.processingWidth)
  const error = useVisionStatus((state) => state.error)

  const mirror = useSettings((state) => state.camera.mirror)
  const landmarkSetting = useSettings((state) => state.tracking.showLandmarks)
  const setFastMode = useSettings((state) => state.setFastMode)
  const delegateSetting = useSettings((state) => state.performance.delegate)
  const setPerformance = useSettings((state) => state.setPerformance)
  const fastActive = useSettings(
    (state) =>
      state.performance.quality === 'low' &&
      state.tracking.pose === 'off' &&
      state.tracking.maxHands === 1 &&
      state.camera.resolution === '480p',
  )
  const show = showLandmarks ?? landmarkSetting

  const [indicators, setIndicators] = useState<IndicatorState>(emptyIndicators)
  const slotsRef = useRef<Map<string, HandSlot>>(new Map())
  const trackerRef = useRef<TwoHandTracker | null>(null)
  const boundsRef = useRef<{ width: number; height: number } | null>(null)
  const indicatorSignatureRef = useRef('')

  const mirrorRef = useRef(mirror)
  const showRef = useRef(show)
  useEffect(() => {
    mirrorRef.current = mirror
    showRef.current = show
  }, [mirror, show])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    return engine.bindPreview(video)
  }, [engine])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const rect = canvas.getBoundingClientRect()
      boundsRef.current = { width: rect.width, height: rect.height }
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])

  // Turning landmarks off clears the canvas once; the frame loop then skips
  // all overlay work instead of clearing it 30 times a second.
  useEffect(() => {
    if (show) return
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height)
  }, [show])

  // Mounting the preview is a lease on the shared session. With auto-release
  // enabled, leaving the route stops the camera instead of leaving it on.
  useEffect(() => engine.acquire(), [engine])

  useEffect(
    () =>
      engine.subscribeFrames((frame) => {
        const canvas = canvasRef.current
        const video = videoRef.current
        if (!canvas || !video) return
        if (!trackerRef.current) {
          trackerRef.current = new TwoHandTracker({
            mirrorLabels: mirrorRef.current,
            handLossMs: 260,
          })
        }
        const update = trackerRef.current.update(frame)
        const slots = slotsRef.current
        slots.clear()
        for (const slot of ['left', 'right'] as HandSlot[]) {
          const state = slot === 'left' ? update.left : update.right
          if (state) slots.set(state.id, slot)
        }
        for (const hand of frame.hands) {
          if (!slots.has(hand.id)) {
            slots.set(hand.id, hand.handedness === 'Left' ? 'left' : 'right')
          }
        }
        const next: IndicatorState = {
          left: indicator(update.left),
          right: indicator(update.right),
          face: frame.faces.length > 0 ? 'tracking' : 'absent',
          body: frame.pose ? 'tracking' : 'absent',
          bodyConfidence: Math.round((frame.pose?.confidence ?? 0) * 100) / 100,
        }
        // The camera delivers 15-30 frames a second. React only needs to know
        // when an indicator actually changes, not on every frame.
        const signature = [
          next.left.status,
          next.left.confidence,
          next.right.status,
          next.right.confidence,
          next.face,
          next.body,
          next.bodyConfidence,
        ].join('|')
        if (signature !== indicatorSignatureRef.current) {
          indicatorSignatureRef.current = signature
          setIndicators(next)
        }
        if (showRef.current) {
          drawHandOverlay(canvas, frame, {
            mirror: mirrorRef.current,
            showLandmarks: true,
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
            slots,
            showHandDetails: true,
            bounds: boundsRef.current ?? undefined,
          })
        }
      }),
    [engine],
  )

  useEffect(() => {
    if (camera === 'live') return
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height)
    setIndicators(emptyIndicators)
    indicatorSignatureRef.current = ''
    trackerRef.current?.reset()
    slotsRef.current.clear()
  }, [camera])

  const isLive = camera === 'live'
  const state = describeState(camera, tracking)
  const errorText = error ? t(visionErrorKey(error.code)) : null

  return (
    <section
      className={[styles.preview, className].filter(Boolean).join(' ')}
      data-compact={compact}
      data-camera={camera}
      data-tracking={tracking}
      data-hands={hands}
      data-fps={fps}
      data-inference-fps={inferenceFps}
      data-inference-ms={inferenceMs}
      data-processing-width={processingWidth}
      data-capture-width={captureWidth}
      data-capture-height={captureHeight}
      data-delegate={delegate ?? 'none'}
    >
      <div className={styles.head}>
        <span className={styles.title}>
          <ScanLine aria-hidden="true" />
          {t('vision.previewTitle')}
        </span>
        <span className={styles.state} data-tone={state.tone} role="status">
          <i aria-hidden="true" />
          {t(state.key)}
        </span>
        {isLive ? (
          <div className={styles.perf} data-slow={inferenceMs > 40}>
            <span className={styles.perfNumbers}>
              {formatNumber(fps)} fps · {formatNumber(inferenceFps)} infer/s ·{' '}
              {formatNumber(inferenceMs)} ms
              {processingWidth > 0 ? ` · ${formatNumber(processingWidth)}px` : ''}
              {delegate ? ` · ${delegate === 'gpu' ? 'GPU' : 'CPU'}` : ''}
              {inferenceMode ? ` · ${inferenceMode === 'worker' ? 'worker' : 'main'}` : ''}
            </span>
            {inferenceMs > 45 && !fastActive ? (
              <Button size="sm" variant="ghost" onClick={setFastMode}>
                {t('vision.fastModeHint')}
              </Button>
            ) : null}
            {tracking !== 'loading' && inferenceMs > 25 ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setPerformance({
                    delegate: delegateSetting === 'cpu' ? 'gpu' : 'cpu',
                  })
                }
              >
                {t(delegateSetting === 'cpu' ? 'settings.delegateGpu' : 'settings.delegateCpu')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className={styles.trackingStrip} aria-label={t('vision.trackingIndicators')}>
        <HandIndicatorView label={t('vision.leftHand')} value={indicators.left} />
        <HandIndicatorView label={t('vision.rightHand')} value={indicators.right} />
        <span className={styles.indicator} data-tone={indicators.face === 'tracking' ? 'ok' : 'neutral'}>
          {t('vision.face')} · {t(indicators.face === 'tracking' ? 'vision.tracking' : 'vision.absent')}
        </span>
        <span className={styles.indicator} data-tone={indicators.body === 'tracking' ? 'ok' : 'neutral'}>
          {t('vision.body')} ·{' '}
          {indicators.body === 'tracking'
            ? `${t('vision.tracking')} · ${formatNumber(Math.round(indicators.bodyConfidence * 100))}%`
            : t('vision.optional')}
        </span>
      </div>

      <div className={styles.stage}>
        <video
          ref={videoRef}
          className={styles.video}
          data-mirror={mirror}
          muted
          playsInline
          autoPlay
          aria-label={t('vision.previewLabel')}
        />
        <canvas ref={canvasRef} className={styles.overlay} aria-hidden="true" />
        {camera !== 'live' ? (
          <div className={styles.placeholder}>
            {camera === 'starting' ? (
              <>
                <LoaderCircle aria-hidden="true" className={styles.spinner} />
                <strong>{t('vision.starting')}</strong>
                <span>{t('vision.startingBody')}</span>
              </>
            ) : camera === 'error' ? (
              <>
                <TriangleAlert aria-hidden="true" className={styles.alertIcon} />
                <strong>{errorText ?? t('vision.errorUnknown')}</strong>
                <span>{t('vision.errorBody')}</span>
              </>
            ) : camera === 'paused' ? (
              <>
                <CameraOff aria-hidden="true" />
                <strong>{t('vision.pausedTitle')}</strong>
                <span>{t('vision.pausedBody')}</span>
              </>
            ) : (
              <>
                <Camera aria-hidden="true" />
                <strong>{t('vision.offTitle')}</strong>
                <span>{t('vision.offBody')}</span>
                <span className={styles.hint}>{t('vision.permissionHint')}</span>
              </>
            )}
          </div>
        ) : null}
      </div>

      <div className={styles.bar}>
        <div className={styles.stats}>
          {isLive && captureWidth > 0 ? (
            <span className="mono">
              {captureWidth}×{captureHeight}
            </span>
          ) : null}
          {isLive && tracking !== 'loading' ? (
            <>
              <span className="mono">{t('vision.fps', { value: formatNumber(fps) })}</span>
              <span className="mono">{t('vision.frameTime', { value: inferenceMs })}</span>
              <span>
                {hands > 0
                  ? t(hands === 1 ? 'vision.handCountOne' : 'vision.handCountOther', {
                      count: formatNumber(hands),
                    })
                  : t('vision.noHand')}
              </span>
              {processingWidth > 0 ? (
                <span>
                  {t('vision.processing', { width: formatNumber(processingWidth) })}
                </span>
              ) : null}
              {delegate ? (
                <span className={styles.delegate} data-delegate={delegate}>
                  {delegate === 'gpu' ? 'GPU' : 'CPU'}
                </span>
              ) : null}
            </>
          ) : null}
        </div>

        <div className={styles.actions}>
          {camera === 'idle' ? (
            <Button
              size="sm"
              variant="primary"
              icon={<Camera aria-hidden="true" />}
              onClick={() => void engine.start()}
            >
              {t('vision.start')}
            </Button>
          ) : null}
          {camera === 'error' ? (
            <Button
              size="sm"
              variant="primary"
              icon={<RefreshCw aria-hidden="true" />}
              onClick={() => void engine.retry()}
            >
              {t('vision.retry')}
            </Button>
          ) : null}
          {camera === 'starting' ? (
            <Button size="sm" variant="secondary" onClick={() => engine.stop()}>
              {t('vision.cancel')}
            </Button>
          ) : null}
          {isLive || camera === 'paused' ? (
            <>
              {tracking === 'error' ? (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<RefreshCw aria-hidden="true" />}
                  onClick={() => void engine.retry()}
                >
                  {t('vision.retry')}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant={tracking === 'error' ? 'ghost' : 'secondary'}
                icon={<CameraOff aria-hidden="true" />}
                onClick={() => engine.stop()}
              >
                {t('vision.stop')}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {error && camera === 'live' ? (
        <p className={styles.error} role="alert">
          <TriangleAlert aria-hidden="true" />
          <span>{errorText}</span>
        </p>
      ) : null}
    </section>
  )
}

function indicator(state: ReturnType<TwoHandTracker['getState']>): HandIndicator {
  if (!state) return absentHand
  return {
    status: state.status === 'lost' ? 'lost' : 'tracking',
    confidence: Math.round(state.reading.score * 100) / 100,
  }
}

function HandIndicatorView({ label, value }: { label: string; value: HandIndicator }) {
  const { t, formatNumber } = useI18n()
  const key =
    value.status === 'tracking'
      ? 'vision.tracking'
      : value.status === 'lost'
        ? 'vision.temporarilyLost'
        : 'vision.absent'
  return (
    <span className={styles.indicator} data-tone={value.status === 'tracking' ? 'ok' : value.status === 'lost' ? 'warn' : 'neutral'}>
      {label} · {t(key)}
      {value.status === 'tracking' ? ` · ${formatNumber(Math.round(value.confidence * 100))}%` : ''}
    </span>
  )
}

function describeState(
  camera: ReturnType<typeof useVisionStatus.getState>['camera'],
  tracking: ReturnType<typeof useVisionStatus.getState>['tracking'],
): { key: MessageKey; tone: Tone } {
  if (camera === 'starting') return { key: 'vision.starting', tone: 'warn' }
  if (camera === 'error' || tracking === 'error') return { key: 'vision.error', tone: 'danger' }
  if (camera === 'paused') return { key: 'vision.paused', tone: 'neutral' }
  if (camera !== 'live') return { key: 'vision.off', tone: 'neutral' }
  if (tracking === 'loading') return { key: 'vision.loadingModel', tone: 'warn' }
  return { key: 'vision.live', tone: 'ok' }
}
