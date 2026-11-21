import { useEffect, useRef, useState } from 'react'
import { Crosshair, RotateCcw, ScanLine } from 'lucide-react'
import { PageHeader, pageStyles } from '@/components/layout/PageHeader'
import { Workspace } from '@/components/layout/Workspace'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/localization/i18n'
import { useInteractionStatus } from '@/interaction/interactionStatus'
import type { BlockReason } from '@/interaction/drawingController'
import type { MessageKey } from '@/localization/locales/en'
import { useSettings } from '@/settings/settingsStore'
import {
  directMapping,
  fitAffine,
  mapPenToStage,
  type MappingPair,
} from '@/pen/mapping'
import { usePenMapping } from '@/pen/mappingStore'
import type { PenReading } from '@/pen/types'
import { getVisionEngine } from '@/vision/VisionEngine'
import type { FrameReading } from '@/vision/types'
import { useVisionStatus } from '@/vision/visionStatus'
import { useWhiteboard } from '@/whiteboard/store'
import styles from './penDebug.module.css'

/** Targets in normalised stage space for the five-point mapping check. */
const TARGETS = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.1 },
  { x: 0.5, y: 0.5 },
  { x: 0.1, y: 0.9 },
  { x: 0.9, y: 0.9 },
]

function formatPoint(point: { x: number; y: number } | null | undefined): string {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return '—'
  return `${point.x.toFixed(3)}, ${point.y.toFixed(3)}`
}

/**
 * Every internal authorization reason has a stable, translated explanation.
 * The raw reason code is shown next to it so a rejected write is never silent.
 */
const REASON_KEYS: Record<BlockReason, MessageKey> = {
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

/** A labelled marker drawn from runtime data only. */
function marker(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  radius: number,
  label: string,
): void {
  context.strokeStyle = color
  context.fillStyle = color
  context.lineWidth = 1.5
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
  context.stroke()
  context.font = '10px ui-monospace, monospace'
  context.fillText(label, x + radius + 3, y - radius - 2)
}

export function PenDebugPage() {
  const { t, formatNumber } = useI18n()
  const engine = getVisionEngine()
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<FrameReading | null>(null)
  const scratchRef = useRef<HTMLCanvasElement | null>(null)
  const pixelsRef = useRef<ImageData | null>(null)
  const [textTick, setTextTick] = useState(0)
  const [captures, setCaptures] = useState<Array<MappingPair | null>>([null, null, null, null, null])
  const [captureNote, setCaptureNote] = useState<string | null>(null)

  const camera = useVisionStatus((state) => state.camera)
  const fps = useVisionStatus((state) => state.fps)
  const inferenceFps = useVisionStatus((state) => state.inferenceFps)
  const penMs = useVisionStatus((state) => state.penMs)
  const penFps = useVisionStatus((state) => state.penFps)
  const penPhase = useVisionStatus((state) => state.penPhase)
  const penConfidence = useVisionStatus((state) => state.penConfidence)
  const dropped = useVisionStatus((state) => state.diagnostics.droppedFrames)
  const interaction = useInteractionStatus((state) => state.snapshot)
  const mapping = usePenMapping((state) => state.calibrated)
  const setMapping = usePenMapping((state) => state.setCalibrated)
  const mirror = useSettings((state) => state.camera.mirror)

  useEffect(() => {
    const release = engine.acquire()
    void engine.start()
    return release
  }, [engine])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    return engine.bindPreview(video)
  }, [engine, camera])

  useEffect(() => engine.subscribeFrames((frame) => {
    frameRef.current = frame
  }), [engine])

  // Text values update at a human-readable rate; overlays are painted per frame.
  useEffect(() => {
    const timer = window.setInterval(() => setTextTick((value) => value + 1), 200)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let raf = 0
    const draw = () => {
      const canvas = canvasRef.current
      const context = canvas?.getContext('2d')
      const frame = frameRef.current
      if (canvas && context) {
        const width = 640
        const mask = engine.penPixels
        const aspect = mask && mask.height > 0 ? mask.height / mask.width : 0.75
        const height = Math.round(width * aspect)
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width
          canvas.height = height
        }
        context.clearRect(0, 0, width, height)
        context.fillStyle = '#05070a'
        context.fillRect(0, 0, width, height)

        if (mask) {
          if (!scratchRef.current) scratchRef.current = document.createElement('canvas')
          const scratch = scratchRef.current
          if (scratch.width !== mask.width || scratch.height !== mask.height) {
            scratch.width = mask.width
            scratch.height = mask.height
            pixelsRef.current = null
          }
          if (!pixelsRef.current || pixelsRef.current.width !== mask.width || pixelsRef.current.height !== mask.height) {
            pixelsRef.current = context.createImageData(mask.width, mask.height)
          }
          pixelsRef.current.data.set(mask.data)
          scratch.getContext('2d')?.putImageData(pixelsRef.current, 0, 0)
          context.save()
          if (mirror) {
            context.translate(width, 0)
            context.scale(-1, 1)
          }
          context.globalAlpha = 0.72
          context.drawImage(scratch, 0, 0, width, height)
          context.restore()
        }

        const scaleX = mask ? width / mask.width : width
        const toPixel = (point: { x: number; y: number }) => ({
          x: (mirror ? 1 - point.x : point.x) * width,
          y: point.y * height,
        })

        for (const candidate of engine.penCandidateSnapshot) {
          const ends = candidate.ends.map(toPixel)
          context.strokeStyle = '#f0ad4e'
          context.lineWidth = 2
          context.beginPath()
          context.moveTo(ends[0]!.x, ends[0]!.y)
          context.lineTo(ends[1]!.x, ends[1]!.y)
          context.stroke()
          marker(context, ends[0]!.x, ends[0]!.y, '#f0ad4e', 3, 'A')
          marker(context, ends[1]!.x, ends[1]!.y, '#f0ad4e', 3, 'B')
        }

        const reading: PenReading | null = frame?.pen ?? null
        if (reading?.rawTip) {
          const raw = toPixel(reading.rawTip)
          marker(context, raw.x, raw.y, '#ff5f56', 5, 'RAW')
        }
        if (reading?.tip) {
          const stable = toPixel(reading.tip)
          marker(context, stable.x, stable.y, '#45d7ff', 5, 'STABLE')
        }
        if (reading?.base) {
          const base = toPixel(reading.base)
          marker(context, base.x, base.y, '#b48cff', 4, 'BASE')
        }

        const grip = engine.penGripSnapshot
        if (grip) {
          const point = toPixel(grip.point)
          marker(context, point.x, point.y, '#3edc9b', 6, 'GRIP')
        }
        if (frame?.hands) {
          context.fillStyle = 'rgba(255,255,255,0.45)'
          for (const hand of frame.hands) {
            for (const landmark of hand.landmarks) {
              const point = toPixel(landmark)
              context.beginPath()
              context.arc(point.x, point.y, 1.5, 0, Math.PI * 2)
              context.fill()
            }
          }
        }

        context.strokeStyle = 'rgba(255,255,255,0.18)'
        for (const target of TARGETS) {
          context.beginPath()
          context.arc(target.x * width, target.y * height, 9, 0, Math.PI * 2)
          context.stroke()
        }
        context.fillStyle = 'rgba(255,255,255,0.6)'
        context.font = '11px ui-monospace, monospace'
        context.fillText(`mask ${mask?.width ?? 0}x${mask?.height ?? 0}`, 8, height - 10)
        void scaleX
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [engine, mirror])

  void textTick

  const reading: PenReading | null = frameRef.current?.pen ?? null
  const viewport = useWhiteboard.getState().viewport
  const activeMapping = mapping ?? directMapping(mirror)
  const mapped = reading?.tip
    ? mapPenToStage(reading.tip, activeMapping, viewport)
    : null

  const capturePoint = (index: number) => {
    const source = reading?.rawTip ?? reading?.tip ?? null
    if (!source || reading?.tipStatus !== 'detected') {
      setCaptureNote('Tracking is not confident enough to capture this point.')
      return
    }
    setCaptureNote(null)
    setCaptures((current) => {
      const next = [...current]
      next[index] = { source: { ...source }, target: TARGETS[index]! }
      return next
    })
  }

  const applyCalibration = () => {
    const pairs = captures.filter((item): item is MappingPair => item !== null)
    const fitted = fitAffine(pairs)
    if (!fitted) {
      setCaptureNote('Five valid, non-collinear points are required.')
      return
    }
    setMapping(fitted)
    setCaptureNote(null)
  }

  return (
    <Workspace>
      <div className={pageStyles.page}>
        <PageHeader eyebrow={t('nav.otherGroup')} title={t('debug.title')} lead={t('debug.lead')} />
        <div className={styles.layout}>
          <section className={styles.panel} aria-label={t('debug.rawFrame')}>
            <div className={styles.preview}>
              <video ref={videoRef} muted playsInline data-mirror={mirror} />
              <canvas ref={canvasRef} aria-label={t('debug.mask')} />
            </div>
            <div className={styles.legend}>
              <span data-color="raw">RAW</span>
              <span data-color="stable">STABLE</span>
              <span data-color="base">BASE</span>
              <span data-color="grip">GRIP</span>
            </div>
            {camera !== 'live' ? <p className={styles.note}>{t('wb.gestureCameraOff')}</p> : null}
          </section>

          <section className={styles.panel} aria-label={t('debug.perf')}>
            <h2>{t('debug.perf')}</h2>
            <dl className={styles.values}>
              <Row label={t('debug.fps')} value={formatNumber(fps)} />
              <Row label={t('debug.inferFps')} value={formatNumber(inferenceFps)} />
              <Row label={t('debug.latency')} value={`${formatNumber(penMs)} ms · ${formatNumber(penFps)}/s`} />
              <Row label={t('debug.dropped')} value={formatNumber(dropped)} />
              <Row label={t('debug.state')} value={penPhase} />
              <Row label={t('debug.tipState')} value={reading?.tipStatus ?? 'lost'} />
              <Row label={t('debug.confidence')} value={formatNumber(penConfidence)} />
              <Row label={t('debug.tipRaw')} value={formatPoint(reading?.rawTip)} />
              <Row label={t('debug.tipStable')} value={formatPoint(reading?.tip)} />
              <Row label={t('debug.tipMapped')} value={formatPoint(mapped)} />
              <Row label={t('debug.drawing')} value={`${interaction.mode} · ${interaction.intent ?? 'none'}`} />
              <Row label={t('debug.pointer')} value={interaction.activeSource} />
            </dl>

            <h2>{t('debug.rejections')}</h2>
            {interaction.lastReasons.length === 0 ? (
              <p className={styles.reasonNone}>—</p>
            ) : (
              <div className={styles.reasons} role="status">
                {interaction.lastReasons.map((reason) => (
                  <span key={reason} className={styles.reason}>
                    <code>{reason}</code>
                    {t(REASON_KEYS[reason])}
                  </span>
                ))}
              </div>
            )}

            <h2>{t('debug.captureFive')}</h2>
            <p className={styles.note}>{t('debug.captureHint')}</p>
            <div className={styles.targets}>
              {TARGETS.map((_target, index) => (
                <div key={index} className={styles.targetRow}>
                  <span>{t('debug.point', { number: formatNumber(index + 1) })}</span>
                  <code>{formatPoint(captures[index]?.source)}</code>
                  <Button size="sm" onClick={() => capturePoint(index)}>
                    {t('debug.capture')}
                  </Button>
                </div>
              ))}
            </div>
            <div className={styles.actions}>
              <Button
                size="sm"
                variant="primary"
                icon={<Crosshair aria-hidden="true" />}
                onClick={applyCalibration}
              >
                {t('debug.mappingCalibrated')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<RotateCcw aria-hidden="true" />}
                onClick={() => {
                  setMapping(null)
                  setCaptures([null, null, null, null, null])
                }}
              >
                {t('debug.resetMapping')}
              </Button>
            </div>
            <p className={styles.note}>
              {t('debug.mappingDirect')} → {mapping ? t('debug.mappingCalibrated') : t('debug.mappingDirect')}
            </p>
            {captureNote ? <p className={styles.warn} role="status">{captureNote}</p> : null}
            {!engine.penProfileSnapshot ? (
              <p className={styles.note}>
                <ScanLine aria-hidden="true" />
                {t('debug.noProfile')}
              </p>
            ) : null}
          </section>
        </div>
      </div>
    </Workspace>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.row}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
