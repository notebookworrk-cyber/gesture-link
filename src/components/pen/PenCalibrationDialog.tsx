import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Check, LoaderCircle, PenLine, RefreshCw, Trash2, TriangleAlert, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/localization/i18n'
import { useSettings } from '@/settings/settingsStore'
import { PenCalibrator, clearPenProfile, guideRect, savePenProfile } from '@/pen/profile'
import type { PenProfile } from '@/pen/types'
import { getVisionEngine } from '@/vision/VisionEngine'
import { useVisionStatus } from '@/vision/visionStatus'
import styles from './penCalibration.module.css'

interface PenCalibrationDialogProps {
  open: boolean
  onClose: () => void
}

type Step = 'intro' | 'background' | 'pen' | 'failed' | 'done'

const BACKGROUND_TARGET = 6
const PEN_TARGET = 10
const SAMPLE_INTERVAL_MS = 150

/**
 * Two-step calibration against the user's own pen and lighting.
 *
 * Step one records the empty scene, step two records the pen in the same box.
 * The difference between the two histograms is what identifies the pen, so a
 * blue desk or blue wall cannot be mistaken for it.
 */
export function PenCalibrationDialog({ open, onClose }: PenCalibrationDialogProps) {
  const { t, formatNumber } = useI18n()
  const engine = getVisionEngine()
  const videoRef = useRef<HTMLVideoElement>(null)
  const calibratorRef = useRef<PenCalibrator | null>(null)
  const lastSampleRef = useRef<ImageData | null>(null)
  const [step, setStep] = useState<Step>('intro')
  const [backgroundCount, setBackgroundCount] = useState(0)
  const [penCount, setPenCount] = useState(0)
  const [profile, setProfile] = useState<PenProfile | null>(null)
  const [busy, setBusy] = useState(false)

  const camera = useVisionStatus((state) => state.camera)
  const error = useVisionStatus((state) => state.error)
  const captureWidth = useVisionStatus((state) => state.captureWidth)
  const captureHeight = useVisionStatus((state) => state.captureHeight)
  const mirror = useSettings((state) => state.camera.mirror)

  const reset = useCallback(() => {
    calibratorRef.current = new PenCalibrator()
    lastSampleRef.current = null
    setBackgroundCount(0)
    setPenCount(0)
    setProfile(null)
    setBusy(false)
  }, [])

  // Session lifecycle: the dialog borrows the shared camera rather than opening
  // a second stream, and turns on raw sampling so pixels exist before a profile
  // does.
  useEffect(() => {
    if (!open) return
    reset()
    setStep('intro')
    const release = engine.acquire()
    engine.setPenSampling(true)
    void engine.start()
    return () => {
      engine.setPenSampling(false)
      release()
    }
  }, [open, engine, reset])

  useEffect(() => {
    if (!open) return
    const video = videoRef.current
    if (!video) return
    return engine.bindPreview(video)
  }, [open, engine, camera])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  // Frame sampling runs only while a capture step is open.
  useEffect(() => {
    if (!open) return
    if (step !== 'background' && step !== 'pen') return
    const calibrator = calibratorRef.current
    if (!calibrator) return

    const timer = window.setInterval(() => {
      const frame = engine.penPixels
      if (!frame || frame === lastSampleRef.current) return
      lastSampleRef.current = frame
      if (step === 'background') {
        const count = calibrator.addBackground(frame)
        setBackgroundCount(count)
        if (count >= BACKGROUND_TARGET) {
          setStep('pen')
          lastSampleRef.current = null
        }
        return
      }
      const count = calibrator.addPen(frame)
      setPenCount(count)
      if (count < PEN_TARGET) return
      setStep('failed')
      setBusy(true)
      // Let the progress paint before the (synchronous) analysis runs.
      window.setTimeout(() => {
        const built = calibrator.build()
        setBusy(false)
        if (!built) {
          setStep('failed')
          return
        }
        setProfile(built)
        savePenProfile(built)
        engine.setPenProfile(built)
        setStep('done')
      }, 40)
    }, SAMPLE_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [open, step, engine])

  if (!open) return null

  const start = () => {
    reset()
    setStep('background')
  }

  const remove = () => {
    clearPenProfile()
    engine.setPenProfile(null)
    reset()
    setStep('intro')
  }

  const chooseTipEnd = (end: 'far' | 'near') => {
    if (!profile) return
    const next = { ...profile, tipEnd: end }
    setProfile(next)
    savePenProfile(next)
    engine.setPenProfile(next)
  }

  const aspect = captureWidth > 0 && captureHeight > 0 ? `${captureWidth} / ${captureHeight}` : '4 / 3'
  const guide = guideRect(100, 100)
  const cameraReady = camera === 'live'

  return (
    <div
      className={styles.backdrop}
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={t('pen.title')}>
        <header className={styles.head}>
          <div className={styles.title}>
            <PenLine aria-hidden="true" />
            <h2>{t('pen.title')}</h2>
          </div>
          <Button size="icon" variant="ghost" onClick={onClose} aria-label={t('common.close')}>
            <X aria-hidden="true" />
          </Button>
        </header>

        <div className={styles.body}>
          <div className={styles.preview} style={{ aspectRatio: aspect }}>
            <video
              ref={videoRef}
              className={styles.video}
              data-mirror={mirror ? 'true' : 'false'}
              muted
              playsInline
            />
            {step === 'background' || step === 'pen' ? (
              <div
                className={styles.guide}
                data-step={step}
                style={{
                  left: `${guide.x}%`,
                  top: `${guide.y}%`,
                  width: `${guide.width}%`,
                  height: `${guide.height}%`,
                }}
              />
            ) : null}
            {step === 'intro' && !cameraReady ? (
              <div className={styles.previewNote}>
                <Camera aria-hidden="true" />
                {error ? t('pen.cameraBlocked') : t('pen.cameraStarting')}
              </div>
            ) : null}
          </div>

          {step === 'intro' ? (
            <div className={styles.copy}>
              <p>{t('pen.lead')}</p>
              <p className={styles.muted}>{t('pen.introHint')}</p>
              <div className={styles.actions}>
                {engine.penProfileSnapshot ? (
                  <Button
                    variant="ghost"
                    icon={<Trash2 aria-hidden="true" />}
                    onClick={remove}
                  >
                    {t('pen.remove')}
                  </Button>
                ) : null}
                <Button
                  variant="primary"
                  icon={<PenLine aria-hidden="true" />}
                  onClick={start}
                  disabled={!cameraReady}
                >
                  {engine.penProfileSnapshot ? t('pen.recalibrate') : t('pen.start')}
                </Button>
              </div>
            </div>
          ) : null}

          {step === 'background' ? (
            <div className={styles.copy}>
              <h3>{t('pen.backgroundTitle')}</h3>
              <p>{t('pen.backgroundHint')}</p>
              <Progress value={backgroundCount} total={BACKGROUND_TARGET} label={t('pen.samples', {
                count: formatNumber(backgroundCount),
                total: formatNumber(BACKGROUND_TARGET),
              })} />
              <div className={styles.actions}>
                <Button variant="ghost" onClick={onClose}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          ) : null}

          {step === 'pen' ? (
            <div className={styles.copy}>
              <h3>{t('pen.penTitle')}</h3>
              <p>{t('pen.penHint')}</p>
              <Progress value={penCount} total={PEN_TARGET} label={t('pen.samples', {
                count: formatNumber(penCount),
                total: formatNumber(PEN_TARGET),
              })} />
              <div className={styles.actions}>
                <Button
                  variant="ghost"
                  onClick={() => {
                    reset()
                    setStep('background')
                  }}
                >
                  {t('pen.back')}
                </Button>
              </div>
            </div>
          ) : null}

          {step === 'failed' ? (
            <div className={styles.copy} role="alert">
              <h3 className={styles.warnTitle}>
                {busy ? (
                  <LoaderCircle aria-hidden="true" className={styles.spin} />
                ) : (
                  <TriangleAlert aria-hidden="true" />
                )}
                {busy ? t('pen.analysing') : t('pen.failedTitle')}
              </h3>
              {busy ? null : (
                <>
                  <p>{t('pen.failedLead')}</p>
                  <ul className={styles.list}>
                    <li>{t('pen.failedLighting')}</li>
                    <li>{t('pen.failedBackground')}</li>
                    <li>{t('pen.failedGrip')}</li>
                  </ul>
                </>
              )}
              <div className={styles.actions}>
                <Button variant="ghost" onClick={onClose}>
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="primary"
                  icon={<RefreshCw aria-hidden="true" />}
                  onClick={start}
                  disabled={busy}
                >
                  {t('pen.retry')}
                </Button>
              </div>
            </div>
          ) : null}

          {step === 'done' && profile ? (
            <div className={styles.copy}>
              <h3 className={styles.okTitle}>
                <Check aria-hidden="true" />
                {t('pen.savedTitle')}
              </h3>
              <p>{t('pen.savedHint')}</p>
              <dl className={styles.facts}>
                <div>
                  <dt>{t('pen.hue')}</dt>
                  <dd>
                    <span
                      className={styles.swatch}
                      style={{ background: `hsl(${profile.hue} 85% 52%)` }}
                      aria-hidden="true"
                    />
                    {formatNumber(Math.round(profile.hue))}°
                  </dd>
                </div>
                <div>
                  <dt>{t('pen.saturation')}</dt>
                  <dd>{formatNumber(Math.round(profile.minSaturation * 100))}%</dd>
                </div>
                <div>
                  <dt>{t('pen.aspect')}</dt>
                  <dd>{formatNumber(Math.round(profile.aspect * 10) / 10)}:1</dd>
                </div>
                <div>
                  <dt>{t('pen.samplesLabel')}</dt>
                  <dd>{formatNumber(profile.samples)}</dd>
                </div>
              </dl>
              {profile.quality ? (
                <p className={styles.muted}>
                  {t('pen.quality')}: {formatNumber(Math.round(profile.quality.score * 100))}%
                </p>
              ) : null}
              <div className={styles.tipChoice} role="group" aria-label={t('pen.tipEnd')}>
                <span>{t('pen.tipEnd')}</span>
                <Button
                  size="sm"
                  variant={profile.tipEnd !== 'near' ? 'primary' : 'ghost'}
                  onClick={() => chooseTipEnd('far')}
                >
                  {t('pen.tipFar')}
                </Button>
                <Button
                  size="sm"
                  variant={profile.tipEnd === 'near' ? 'primary' : 'ghost'}
                  onClick={() => chooseTipEnd('near')}
                >
                  {t('pen.tipNear')}
                </Button>
              </div>
              <div className={styles.actions}>
                <Button variant="ghost" onClick={start}>
                  {t('pen.recalibrate')}
                </Button>
                <Button variant="primary" onClick={onClose}>
                  {t('pen.done')}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function Progress({ value, total, label }: { value: number; total: number; label: string }) {
  const clamped = Math.max(0, Math.min(total, value))
  return (
    <div className={styles.progress} role="group" aria-label={label}>
      <div className={styles.dots} aria-hidden="true">
        {Array.from({ length: total }, (_, index) => (
          <span key={index} data-done={index < clamped} />
        ))}
      </div>
      <span className={styles.progressLabel}>{label}</span>
    </div>
  )
}
