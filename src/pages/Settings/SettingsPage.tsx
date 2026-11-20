import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Accessibility,
  Camera,
  Database,
  Gauge,
  Hand,
  Info,
  Languages,
  MousePointer2,
  Palette,
  PenLine,
  PenTool,
  ScanLine,
  Settings2,
  ShieldCheck,
} from 'lucide-react'
import { PageHeader, pageStyles } from '@/components/layout/PageHeader'
import { engineBuild } from '@/app/moduleStatus'
import { Workspace } from '@/components/layout/Workspace'
import { Button } from '@/components/ui/Button'
import { PenCalibrationDialog } from '@/components/pen/PenCalibrationDialog'
import {
  ColorSwatch,
  Field,
  Segmented,
  SelectControl,
  Slider,
  Toggle,
} from '@/components/ui/Controls'
import { LanguagePicker } from '@/components/ui/LanguagePicker'
import { Panel } from '@/components/ui/Panel'
import { CameraPreview } from '@/components/vision/CameraPreview'
import { LOCALES, localeMeta, useI18n, type Locale } from '@/localization/i18n'
import type { MessageKey } from '@/localization/locales/en'
import { clearPenProfile } from '@/pen/profile'
import { getVisionEngine } from '@/vision/VisionEngine'
import {
  CAMERA_GESTURE_ACTIONS,
  conflictingBindings,
  trackingPresets,
  useSettings,
  type AccentId,
  type CameraGestureAction,
  type DelegatePreference,
  type Density,
  type GestureBinding,
  type Handedness,
  type ProcessingQuality,
  type ThemeMode,
  type TrackingPreset,
} from '@/settings/settingsStore'
import { useVisionStatus } from '@/vision/visionStatus'
import type { StaticGestureId } from '@/vision/types'
import { INK_COLORS } from '@/whiteboard/defaults'
import { useWhiteboard } from '@/whiteboard/store'
import { formatBytes } from '@/utils/format'
import styles from './settings.module.css'

const ACCENT_HEX: Record<Exclude<AccentId, 'custom'>, string> = {
  mint: '#3edc9b',
  blue: '#4e9df5',
  violet: '#a58bfa',
  orange: '#f59a4b',
  rose: '#f2698f',
}

const ACCENT_KEY: Record<AccentId, MessageKey> = {
  mint: 'settings.accentMint',
  blue: 'settings.accentBlue',
  violet: 'settings.accentViolet',
  orange: 'settings.accentOrange',
  rose: 'settings.accentRose',
  custom: 'settings.accentCustom',
}

type SectionId =
  | 'pen'
  | 'handMouse'
  | 'whiteboard'
  | 'privacy'
  | 'appearance'
  | 'camera'
  | 'tracking'
  | 'recognition'
  | 'performance'
  | 'language'
  | 'accessibility'
  | 'data'
  | 'about'

interface Section {
  id: SectionId
  labelKey: MessageKey
  icon: typeof Palette
  group: 'primary' | 'other'
}

const SECTIONS: Section[] = [
  { id: 'pen', labelKey: 'settings.navPen', icon: PenLine, group: 'primary' },
  { id: 'handMouse', labelKey: 'settings.navHandMouse', icon: MousePointer2, group: 'primary' },
  { id: 'whiteboard', labelKey: 'settings.navWhiteboard', icon: PenTool, group: 'primary' },
  { id: 'privacy', labelKey: 'settings.navPrivacy', icon: ShieldCheck, group: 'primary' },
  { id: 'appearance', labelKey: 'settings.navAppearance', icon: Palette, group: 'other' },
  { id: 'camera', labelKey: 'settings.navCamera', icon: Camera, group: 'other' },
  { id: 'tracking', labelKey: 'settings.navTracking', icon: Hand, group: 'other' },
  { id: 'recognition', labelKey: 'settings.navRecognition', icon: ScanLine, group: 'other' },
  { id: 'performance', labelKey: 'settings.navPerformance', icon: Gauge, group: 'other' },
  { id: 'language', labelKey: 'settings.navLanguage', icon: Languages, group: 'other' },
  { id: 'accessibility', labelKey: 'settings.navAccessibility', icon: Accessibility, group: 'other' },
  { id: 'data', labelKey: 'settings.navData', icon: Database, group: 'other' },
  { id: 'about', labelKey: 'settings.navAbout', icon: Info, group: 'other' },
]

function isSection(value: string | null): value is SectionId {
  return SECTIONS.some((section) => section.id === value)
}

export function SettingsPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const [penDialog, setPenDialog] = useState(false)
  const raw = params.get('section')
  const section: SectionId = isSection(raw) ? raw : 'pen'

  return (
    <Workspace>
      <div className={pageStyles.page} style={{ maxWidth: 1080 }}>
        <PageHeader
          eyebrow={t('nav.systemGroup')}
          title={t('settings.title')}
          lead={t('settings.lead')}
        />
        <div className={styles.layout}>
          <nav className={styles.nav} aria-label={t('settings.title')}>
            {(['primary', 'other'] as const).map((group) => (
              <div key={group} className={styles.navGroup}>
                {group === 'other' ? (
                  <div className={styles.navLabel}>
                    <Settings2 aria-hidden="true" />
                    {t('settings.navOther')}
                  </div>
                ) : null}
                {SECTIONS.filter((item) => item.group === group).map((item) => {
                  const Icon = item.icon
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={styles.navItem}
                      data-active={section === item.id}
                      aria-current={section === item.id ? 'true' : undefined}
                      onClick={() => setParams({ section: item.id }, { replace: false })}
                    >
                      <Icon aria-hidden="true" />
                      {t(item.labelKey)}
                    </button>
                  )
                })}
              </div>
            ))}
          </nav>
          <div className={styles.panels}>
            {section === 'pen' ? <PenSection onCalibrate={() => setPenDialog(true)} /> : null}
            {section === 'handMouse' ? <HandMouseSection /> : null}
            {section === 'whiteboard' ? <WhiteboardSection /> : null}
            {section === 'privacy' ? <PrivacySection /> : null}
            {section === 'appearance' ? <AppearanceSection /> : null}
            {section === 'camera' ? <CameraSection /> : null}
            {section === 'tracking' ? <TrackingSection /> : null}
            {section === 'recognition' ? <RecognitionSection /> : null}
            {section === 'performance' ? <PerformanceSection /> : null}
            {section === 'language' ? <LanguageSection /> : null}
            {section === 'accessibility' ? <AccessibilitySection /> : null}
            {section === 'data' ? <DataSection /> : null}
            {section === 'about' ? <AboutSection /> : null}
          </div>
        </div>
      </div>
      <PenCalibrationDialog open={penDialog} onClose={() => setPenDialog(false)} />
    </Workspace>
  )
}

function PenSection({ onCalibrate }: { onCalibrate: () => void }) {
  const { t, formatNumber } = useI18n()
  const pen = useSettings((state) => state.pen)
  const setPen = useSettings((state) => state.setPen)
  const calibrated = useVisionStatus((state) => state.penCalibrated)
  const phase = useVisionStatus((state) => state.penPhase)
  const confidence = useVisionStatus((state) => state.penConfidence)
  const penMs = useVisionStatus((state) => state.penMs)
  const penFps = useVisionStatus((state) => state.penFps)

  const phaseKey: Record<typeof phase, MessageKey> = {
    off: 'wb.penOff',
    searching: 'wb.penSearching',
    tracking: 'wb.penTracking',
    'low-confidence': 'wb.penLow',
    lost: 'wb.penLost',
    reacquiring: 'wb.penSearching',
  }

  return (
    <Panel
      title={t('settings.navPen')}
      action={
        <Button size="sm" variant="primary" icon={<PenLine aria-hidden="true" />} onClick={onCalibrate}>
          {calibrated ? t('settings.penCalibrated') : t('settings.penCalibrate')}
        </Button>
      }
      flush
    >
      <div className={styles.rows}>
        <div className={styles.penStatus} data-phase={phase}>
          <span className={styles.penStatusDot} aria-hidden="true" />
          <span>{t(phaseKey[phase])}</span>
          <span className={styles.penStatusMeta}>
            {calibrated
              ? `${formatNumber(Math.round(confidence * 100))}% · ${formatNumber(penFps)}/s · ${formatNumber(penMs)} ms`
              : t('settings.penNotCalibrated')}
          </span>
        </div>
        <Field
          label={t('settings.penEnabled')}
          hint={t('settings.penEnabledHint')}
          control={
            <Toggle
              label={t('settings.penEnabled')}
              checked={pen.enabled}
              onChange={(enabled) => setPen({ enabled })}
            />
          }
        />
        <Field
          label={t('settings.penSmoothing')}
          hint={t('settings.penSmoothingHint')}
          stacked
          control={
            <Slider
              label={t('settings.penSmoothing')}
              value={pen.smoothing}
              min={0}
              max={1}
              step={0.05}
              onChange={(smoothing) => setPen({ smoothing })}
              format={(value) => `${formatNumber(Math.round(value * 100))}%`}
            />
          }
        />
        <Field
          label={t('settings.penConfidence')}
          hint={t('settings.penConfidenceHint')}
          stacked
          control={
            <Slider
              label={t('settings.penConfidence')}
              value={pen.minConfidence}
              min={0.2}
              max={0.9}
              step={0.01}
              onChange={(minConfidence) => setPen({ minConfidence })}
              format={(value) => `${formatNumber(Math.round(value * 100))}%`}
            />
          }
        />
        <Field
          label={t('settings.penShowCursor')}
          hint={t('settings.penShowCursorHint')}
          control={
            <Toggle
              label={t('settings.penShowCursor')}
              checked={pen.showCursor}
              onChange={(showCursor) => setPen({ showCursor })}
            />
          }
        />
        <div className={styles.rowActions}>
          <Button
            size="sm"
            variant="ghost"
            icon={<PenLine aria-hidden="true" />}
            onClick={onCalibrate}
          >
            {t('settings.penCalibrateHint')}
          </Button>
          {calibrated ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<ShieldCheck aria-hidden="true" />}
              onClick={() => {
                clearPenProfile()
                getVisionEngine().setPenProfile(null)
              }}
            >
              {t('settings.penRemove')}
            </Button>
          ) : null}
        </div>
        <p className={styles.note}>{t('settings.whiteboardPenHint')}</p>
      </div>
    </Panel>
  )
}

function HandMouseSection() {
  const { t, formatNumber } = useI18n()
  const handMouse = useSettings((state) => state.handMouse)
  const setHandMouse = useSettings((state) => state.setHandMouse)

  return (
    <Panel title={t('settings.navHandMouse')} flush>
      <div className={styles.rows}>
        <Field
          label={t('settings.handMouseEnabled')}
          hint={t('settings.handMouseEnabledHint')}
          control={
            <Toggle
              label={t('settings.handMouseEnabled')}
              checked={handMouse.enabled}
              onChange={(enabled) => setHandMouse({ enabled })}
            />
          }
        />
        <Field
          label={t('settings.handMouseReach')}
          hint={t('settings.handMouseReachHint')}
          stacked
          control={
            <Slider
              label={t('settings.handMouseReach')}
              value={handMouse.reach}
              min={0.5}
              max={1}
              step={0.02}
              onChange={(reach) => setHandMouse({ reach })}
              format={(value) => `${formatNumber(Math.round(value * 100))}%`}
            />
          }
        />
        <Field
          label={t('settings.handMouseDouble')}
          hint={t('settings.handMouseDoubleHint')}
          stacked
          control={
            <Slider
              label={t('settings.handMouseDouble')}
              value={handMouse.doubleClickMs}
              min={150}
              max={600}
              step={10}
              onChange={(doubleClickMs) => setHandMouse({ doubleClickMs })}
              format={(value) => `${formatNumber(value)} ms`}
            />
          }
        />
        <Field
          label={t('settings.handMousePointer')}
          hint={t('settings.handMousePointerHint')}
          control={
            <Toggle
              label={t('settings.handMousePointer')}
              checked={handMouse.showPointer}
              onChange={(showPointer) => setHandMouse({ showPointer })}
            />
          }
        />
      </div>
    </Panel>
  )
}

function WhiteboardSection() {
  const { t } = useI18n()
  const brush = useWhiteboard((state) => state.brush)
  const setBrush = useWhiteboard((state) => state.setBrush)

  return (
    <Panel title={t('settings.whiteboardTitle')} flush>
      <div className={styles.rows}>
        <Field
          label={t('settings.whiteboardInk')}
          hint={t('settings.whiteboardInkHint')}
          control={
            <div className={styles.inlineSwatches}>
              {INK_COLORS.map((color) => (
                <ColorSwatch
                  key={color}
                  color={color}
                  label={color}
                  active={brush.color === color}
                  onSelect={() => setBrush({ color })}
                />
              ))}
            </div>
          }
        />
      </div>
    </Panel>
  )
}

function PrivacySection() {
  const { t } = useI18n()
  return (
    <Panel title={t('settings.privacyTitle')} flush>
      <div className={styles.rows}>
        <p className={styles.note}>{t('settings.privacyLead')}</p>
        <div className={styles.privacyRow}>
          <Camera aria-hidden="true" />
          <span>{t('settings.privacyCamera')}</span>
        </div>
        <div className={styles.privacyRow}>
          <Database aria-hidden="true" />
          <span>{t('settings.privacyStorage')}</span>
        </div>
        <div className={styles.privacyRow}>
          <ShieldCheck aria-hidden="true" />
          <span>{t('settings.privacyNoAccount')}</span>
        </div>
      </div>
    </Panel>
  )
}

function AppearanceSection() {
  const { t } = useI18n()
  const appearance = useSettings((state) => state.appearance)
  const setAppearance = useSettings((state) => state.setAppearance)
  const resetAppearance = useSettings((state) => state.resetAppearance)

  return (
    <Panel
      title={t('settings.navAppearance')}
      action={
        <Button size="sm" variant="ghost" onClick={resetAppearance}>
          {t('settings.resetAppearance')}
        </Button>
      }
      flush
    >
      <div className={styles.rows}>
        <Field
          label={t('settings.theme')}
          hint={t('settings.themeHint')}
          control={
            <Segmented<ThemeMode>
              ariaLabel={t('settings.theme')}
              value={appearance.theme}
              onChange={(theme) => setAppearance({ theme })}
              options={[
                { value: 'dark', label: t('settings.themeDark') },
                { value: 'light', label: t('settings.themeLight') },
                { value: 'system', label: t('settings.themeSystem') },
              ]}
            />
          }
        />
        <Field
          label={t('settings.accent')}
          hint={t('settings.accentHint')}
          control={
            <div className={styles.inlineSwatches}>
              {(Object.keys(ACCENT_HEX) as Array<keyof typeof ACCENT_HEX>).map((id) => (
                <ColorSwatch
                  key={id}
                  color={ACCENT_HEX[id]}
                  label={t(ACCENT_KEY[id])}
                  active={appearance.accent === id}
                  onSelect={() => setAppearance({ accent: id })}
                />
              ))}
              <input
                type="color"
                aria-label={t('settings.accentCustomLabel')}
                title={t('settings.accentCustomLabel')}
                value={appearance.accentCustom}
                onChange={(event) =>
                  setAppearance({ accent: 'custom', accentCustom: event.target.value })
                }
                className={styles.colorInput}
                style={
                  appearance.accent === 'custom'
                    ? {
                        boxShadow: '0 0 0 2px var(--canvas), 0 0 0 3px var(--text-2)',
                      }
                    : undefined
                }
              />
            </div>
          }
        />
        <Field
          label={t('settings.density')}
          hint={t('settings.densityHint')}
          control={
            <Segmented<Density>
              ariaLabel={t('settings.density')}
              value={appearance.density}
              onChange={(density) => setAppearance({ density })}
              options={[
                { value: 'compact', label: t('settings.densityCompact') },
                { value: 'comfortable', label: t('settings.densityComfortable') },
                { value: 'spacious', label: t('settings.densitySpacious') },
              ]}
            />
          }
        />
        <Field
          label={t('settings.sidebarCollapsed')}
          hint={t('settings.sidebarCollapsedHint')}
          control={
            <Toggle
              label={t('settings.sidebarCollapsed')}
              checked={appearance.sidebarCollapsed}
              onChange={(sidebarCollapsed) => setAppearance({ sidebarCollapsed })}
            />
          }
        />
        <Field
          label={t('settings.transitions')}
          hint={t('settings.transitionsHint')}
          control={
            <Toggle
              label={t('settings.transitions')}
              checked={appearance.transitions}
              onChange={(transitions) => setAppearance({ transitions })}
            />
          }
        />
      </div>
    </Panel>
  )
}

function CameraSection() {
  const { t } = useI18n()
  const camera = useSettings((state) => state.camera)
  const setCamera = useSettings((state) => state.setCamera)
  const phase = useVisionStatus((state) => state.camera)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])

  useEffect(() => {
    let alive = true
    const load = () => {
      const media = navigator.mediaDevices
      if (!media?.enumerateDevices) return
      media
        .enumerateDevices()
        .then((list) => {
          if (!alive) return
          const inputs = list
            .filter((device) => device.kind === 'videoinput')
            .filter((device) => device.deviceId)
          setDevices(inputs)
          const selected = camera.deviceId
          if (
            selected &&
            inputs.length > 0 &&
            !inputs.some((device) => device.deviceId === selected)
          ) {
            setCamera({ deviceId: null })
          }
        })
        .catch(() => undefined)
    }
    load()
    navigator.mediaDevices?.addEventListener?.('devicechange', load)
    return () => {
      alive = false
      navigator.mediaDevices?.removeEventListener?.('devicechange', load)
    }
  }, [camera.deviceId, phase, setCamera])

  const deviceOptions = [
    { value: '', label: t('settings.cameraDefault') },
    ...devices.map((device, index) => ({
      value: device.deviceId,
      label: device.label
        ? device.label
        : t('settings.cameraNumber', { number: index + 1 }),
    })),
  ]

  return (
    <Panel title={t('settings.navCamera')} flush>
      <div className={styles.rows}>
        <Field
          label={t('settings.cameraDevice')}
          hint={t('settings.cameraDeviceHint')}
          control={
            <SelectControl
              ariaLabel={t('settings.cameraDevice')}
              value={camera.deviceId ?? ''}
              onChange={(value) => setCamera({ deviceId: value || null })}
              options={deviceOptions}
            />
          }
        />
        <Field
          label={t('settings.cameraResolution')}
          hint={t('settings.cameraResolutionHint')}
          control={
            <SelectControl
              ariaLabel={t('settings.cameraResolution')}
              value={camera.resolution}
              onChange={(value) =>
                setCamera({ resolution: value as '480p' | '720p' | '1080p' })
              }
              options={[
                { value: '480p', label: t('settings.resolution480') },
                { value: '720p', label: t('settings.resolution720') },
                { value: '1080p', label: t('settings.resolution1080') },
              ]}
            />
          }
        />
        <Field
          label={t('settings.cameraFrameRate')}
          hint={t('settings.cameraFrameRateHint')}
          control={
            <SelectControl
              ariaLabel={t('settings.cameraFrameRate')}
              value={String(camera.frameRate)}
              onChange={(value) =>
                setCamera({ frameRate: Number(value) as 15 | 24 | 30 | 60 })
              }
              options={[
                { value: '15', label: '15 fps' },
                { value: '24', label: '24 fps' },
                { value: '30', label: '30 fps' },
                { value: '60', label: '60 fps' },
              ]}
            />
          }
        />
        <Field
          label={t('settings.cameraMirror')}
          hint={t('settings.cameraMirrorHint')}
          control={
            <Toggle
              label={t('settings.cameraMirror')}
              checked={camera.mirror}
              onChange={(mirror) => setCamera({ mirror })}
            />
          }
        />
        <Field
          label={t('settings.cameraAutoRelease')}
          hint={t('settings.cameraAutoReleaseHint')}
          control={
            <Toggle
              label={t('settings.cameraAutoRelease')}
              checked={camera.autoRelease}
              onChange={(autoRelease) => setCamera({ autoRelease })}
            />
          }
        />
      </div>
      <div className={styles.previewBlock}>
        <p className={styles.previewHint}>{t('settings.cameraTestHint')}</p>
        <CameraPreview compact />
      </div>
    </Panel>
  )
}

function TrackingSection() {
  const { t } = useI18n()
  const tracking = useSettings((state) => state.tracking)
  const setTracking = useSettings((state) => state.setTracking)

  const percent = (value: number) => t('settings.percent', { value: Math.round(value * 100) })
  const milliseconds = (value: number) => t('settings.milliseconds', { value })

  return (
    <Panel title={t('settings.navTracking')} flush>
      <div className={styles.rows}>
        <Field
          label={t('settings.trackingPreset')}
          hint={t('settings.trackingPresetHint')}
          control={
            <Segmented<TrackingPreset>
              ariaLabel={t('settings.trackingPreset')}
              value={tracking.preset}
              onChange={(preset) => setTracking({ preset, ...trackingPresets[preset] })}
              options={[
                { value: 'stable', label: t('settings.presetStable') },
                { value: 'balanced', label: t('settings.presetBalanced') },
                { value: 'responsive', label: t('settings.presetResponsive') },
              ]}
            />
          }
        />
        <Field
          label={t('settings.maxHands')}
          hint={t('settings.maxHandsHint')}
          control={
            <Segmented
              ariaLabel={t('settings.maxHands')}
              value={String(tracking.maxHands)}
              onChange={(value) => setTracking({ maxHands: value === '2' ? 2 : 1 })}
              options={[
                { value: '1', label: t('settings.maxHandsOne') },
                { value: '2', label: t('settings.maxHandsTwo') },
              ]}
            />
          }
        />
        <Field
          label={t('settings.detectionConfidence')}
          hint={t('settings.detectionConfidenceHint')}
          stacked
          control={
            <Slider
              hideLabel
              label={t('settings.detectionConfidence')}
              value={tracking.detectionConfidence}
              min={0.1}
              max={0.95}
              step={0.05}
              format={percent}
              onChange={(detectionConfidence) => setTracking({ detectionConfidence })}
            />
          }
        />
        <Field
          label={t('settings.trackingConfidence')}
          hint={t('settings.trackingConfidenceHint')}
          stacked
          control={
            <Slider
              hideLabel
              label={t('settings.trackingConfidence')}
              value={tracking.trackingConfidence}
              min={0.1}
              max={0.95}
              step={0.05}
              format={percent}
              onChange={(trackingConfidence) => setTracking({ trackingConfidence })}
            />
          }
        />
        <Field
          label={t('settings.smoothing')}
          hint={t('settings.smoothingHint')}
          stacked
          control={
            <Slider
              hideLabel
              label={t('settings.smoothing')}
              value={tracking.smoothing}
              min={0}
              max={1}
              step={0.01}
              format={percent}
              onChange={(smoothing) => setTracking({ smoothing })}
            />
          }
        />
        <Field
          label={t('settings.sensitivity')}
          hint={t('settings.sensitivityHint')}
          stacked
          control={
            <Slider
              hideLabel
              label={t('settings.sensitivity')}
              value={tracking.sensitivity}
              min={0}
              max={1}
              step={0.01}
              format={percent}
              onChange={(sensitivity) => setTracking({ sensitivity })}
            />
          }
        />
        <Field
          label={t('settings.pinchSensitivity')}
          hint={t('settings.pinchSensitivityHint')}
          stacked
          control={
            <Slider
              hideLabel
              label={t('settings.pinchSensitivity')}
              value={tracking.pinchSensitivity}
              min={0}
              max={1}
              step={0.01}
              format={percent}
              onChange={(pinchSensitivity) => setTracking({ pinchSensitivity })}
            />
          }
        />
        <Field
          label={t('settings.holdTime')}
          hint={t('settings.holdTimeHint')}
          stacked
          control={
            <Slider
              hideLabel
              label={t('settings.holdTime')}
              value={tracking.holdMs}
              min={80}
              max={800}
              step={10}
              format={milliseconds}
              onChange={(holdMs) => setTracking({ holdMs })}
            />
          }
        />
        <Field
          label={t('settings.cooldown')}
          hint={t('settings.cooldownHint')}
          stacked
          control={
            <Slider
              hideLabel
              label={t('settings.cooldown')}
              value={tracking.cooldownMs}
              min={0}
              max={1500}
              step={10}
              format={milliseconds}
              onChange={(cooldownMs) => setTracking({ cooldownMs })}
            />
          }
        />
        <Field
          label={t('settings.lossTolerance')}
          hint={t('settings.lossToleranceHint')}
          stacked
          control={
            <Slider
              hideLabel
              label={t('settings.lossTolerance')}
              value={tracking.lossToleranceMs}
              min={0}
              max={500}
              step={10}
              format={milliseconds}
              onChange={(lossToleranceMs) => setTracking({ lossToleranceMs })}
            />
          }
        />
        <Field
          label={t('settings.dominantHand')}
          hint={t('settings.dominantHandHint')}
          control={
            <Segmented<Handedness>
              ariaLabel={t('settings.dominantHand')}
              value={tracking.dominantHand}
              onChange={(dominantHand) => setTracking({ dominantHand })}
              options={[
                { value: 'any', label: t('settings.handAny') },
                { value: 'left', label: t('settings.handLeft') },
                { value: 'right', label: t('settings.handRight') },
              ]}
            />
          }
        />
        <Field
          label={t('settings.showLandmarks')}
          hint={t('settings.showLandmarksHint')}
          control={
            <Toggle
              label={t('settings.showLandmarks')}
              checked={tracking.showLandmarks}
              onChange={(showLandmarks) => setTracking({ showLandmarks })}
            />
          }
        />
      </div>
      <GestureBindingSection />
    </Panel>
  )
}

const GESTURE_CHOICES: StaticGestureId[] = [
  'none',
  'open-palm',
  'fist',
  'point',
  'peace',
  'thumbs-up',
  'pinch',
  'three',
]

function GestureBindingSection() {
  const { t } = useI18n()
  const gestures = useSettings((state) => state.gestures)
  const setGestures = useSettings((state) => state.setGestures)
  const setGestureBinding = useSettings((state) => state.setGestureBinding)
  const conflicts = conflictingBindings(gestures.bindings)

  return (
    <div className={styles.bindingBlock}>
      <h3>{t('settings.gestureBindings')}</h3>
      <p className={styles.previewHint}>{t('settings.gestureBindingsHint')}</p>
      <div className={styles.rows}>
        <Field
          label={t('settings.gesturesEnabled')}
          hint={t('settings.gesturesEnabledHint')}
          control={
            <Toggle
              label={t('settings.gesturesEnabled')}
              checked={gestures.enabled}
              onChange={(enabled) => setGestures({ enabled })}
            />
          }
        />
        {CAMERA_GESTURE_ACTIONS.map((action) => (
          <Field
            key={action}
            label={t(bindingLabelKey(action))}
            control={
              <SelectControl
                ariaLabel={t(bindingLabelKey(action))}
                value={gestures.bindings[action]}
                disabled={!gestures.enabled}
                onChange={(value) => setGestureBinding(action, value as GestureBinding)}
                options={GESTURE_CHOICES.map((choice) => ({
                  value: choice,
                  label:
                    choice === 'none'
                      ? t('settings.gestureNone')
                      : t(gestureLabelKey(choice)),
                }))}
              />
            }
          />
        ))}
      </div>
      {conflicts.length > 0 ? (
        <p className={styles.conflict} role="alert">
          {t('settings.gestureConflict')}
        </p>
      ) : null}
    </div>
  )
}

function bindingLabelKey(action: CameraGestureAction): MessageKey {
  switch (action) {
    case 'capture':
      return 'cam.actionCapture'
    case 'nextFilter':
      return 'cam.actionNextFilter'
    case 'previousFilter':
      return 'cam.actionPreviousFilter'
    case 'toggleControls':
      return 'cam.actionToggleControls'
    case 'toggleEffect':
      return 'cam.actionToggleEffect'
  }
}

function gestureLabelKey(gesture: StaticGestureId): MessageKey {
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

function RecognitionSection() {
  const { t, formatNumber } = useI18n()
  const recognition = useSettings((state) => state.recognition)
  const speech = useSettings((state) => state.speech)
  const setRecognition = useSettings((state) => state.setRecognition)
  const setRecognitionPreset = useSettings((state) => state.setRecognitionPreset)
  const setSpeech = useSettings((state) => state.setSpeech)

  return (
    <>
      <Panel title={t('settings.recognitionTitle')}>
        <p className={styles.note}>{t('settings.recognitionLead')}</p>
        <Field
          label={t('settings.recPreset')}
          control={
            <Segmented
              ariaLabel={t('settings.recPreset')}
              value={recognition.preset}
              onChange={(value) => setRecognitionPreset(value as typeof recognition.preset)}
              options={[
                { value: 'beginner', label: t('settings.presetBeginner') },
                { value: 'balanced', label: t('settings.presetBalanced') },
                { value: 'responsive', label: t('settings.presetResponsive') },
              ]}
            />
          }
        />
        <Slider
          label={t('settings.recMinConfidence')}
          value={recognition.minConfidence}
          min={0.2}
          max={0.9}
          step={0.05}
          format={(value) => formatNumber(Math.round(value * 100)) + '%'}
          onChange={(minConfidence) => setRecognition({ minConfidence })}
        />
        <Slider
          label={t('settings.recStability')}
          value={recognition.stabilityMs}
          min={100}
          max={700}
          step={20}
          format={(value) => `${formatNumber(value)} ms`}
          onChange={(stabilityMs) => setRecognition({ stabilityMs })}
        />
        <Slider
          label={t('settings.recMinDuration')}
          value={recognition.minDurationMs}
          min={120}
          max={900}
          step={20}
          format={(value) => `${formatNumber(value)} ms`}
          onChange={(minDurationMs) => setRecognition({ minDurationMs })}
        />
        <Slider
          label={t('settings.recRelease')}
          value={recognition.releaseMs}
          min={80}
          max={700}
          step={20}
          format={(value) => `${formatNumber(value)} ms`}
          onChange={(releaseMs) => setRecognition({ releaseMs })}
        />
        <Slider
          label={t('settings.recHandLoss')}
          value={recognition.handLossMs}
          min={80}
          max={800}
          step={20}
          format={(value) => `${formatNumber(value)} ms`}
          onChange={(handLossMs) => setRecognition({ handLossMs })}
        />
        <Slider
          label={t('settings.recJitter')}
          value={recognition.jitterDistance}
          min={0.01}
          max={0.12}
          step={0.005}
          format={(value) => value.toFixed(3)}
          onChange={(jitterDistance) => setRecognition({ jitterDistance })}
        />
        <Field
          label={t('settings.recDuplicate')}
          control={
            <Toggle
              checked={recognition.duplicateSuppression}
              onChange={(duplicateSuppression) => setRecognition({ duplicateSuppression })}
              label={t('settings.recDuplicate')}
            />
          }
        />
        <Field
          label={t('settings.recTwoHand')}
          control={
            <Toggle
              checked={recognition.twoHandMode}
              onChange={(twoHandMode) => setRecognition({ twoHandMode })}
              label={t('settings.recTwoHand')}
            />
          }
        />
        <Field
          label={t('settings.recNumberMode')}
          control={
            <SelectControl
              ariaLabel={t('settings.recNumberMode')}
              value={recognition.numberOperation}
              onChange={(value) =>
                setRecognition({ numberOperation: value as typeof recognition.numberOperation })
              }
              options={[
                { value: 'independent', label: t('reader.opIndependent') },
                { value: 'addition', label: t('reader.opAddition') },
                { value: 'subtraction', label: t('reader.opSubtraction') },
                { value: 'concatenation', label: t('reader.opConcatenation') },
              ]}
            />
          }
        />
        <p className={styles.note}>{t('settings.recNote')}</p>
      </Panel>
      <Panel title={t('speech.title')}>
        <Field
          label={t('speech.mode')}
          control={
            <SelectControl
              ariaLabel={t('speech.mode')}
              value={speech.mode}
              onChange={(value) => setSpeech({ mode: value as typeof speech.mode })}
              options={[
                { value: 'manual', label: t('speech.modeManual') },
                { value: 'word', label: t('speech.modeWord') },
                { value: 'sentence', label: t('speech.modeSentence') },
                { value: 'auto', label: t('speech.modeAuto') },
              ]}
            />
          }
        />
        <Field
          label={t('speech.preview')}
          control={
            <Toggle
              checked={speech.preview}
              onChange={(preview) => setSpeech({ preview })}
              label={t('speech.preview')}
            />
          }
        />
        <Field
          label={t('speech.auto')}
          control={
            <Toggle
              checked={speech.autoEnabled && speech.preview}
              disabled={!speech.preview}
              onChange={(autoEnabled) => setSpeech({ autoEnabled })}
              label={t('speech.auto')}
            />
          }
        />
        <p className={styles.note}>{t('speech.autoNote')}</p>
      </Panel>
    </>
  )
}

function PerformanceSection() {
  const { t } = useI18n()
  const performance = useSettings((state) => state.performance)
  const tracking = useSettings((state) => state.tracking)
  const camera = useSettings((state) => state.camera)
  const setPerformance = useSettings((state) => state.setPerformance)
  const setFastMode = useSettings((state) => state.setFastMode)

  const fastActive =
    performance.quality === 'low' &&
    tracking.pose === 'off' &&
    tracking.maxHands === 1 &&
    camera.resolution === '480p'

  return (
    <Panel title={t('settings.navPerformance')} flush>
      <div className={styles.rows}>
        <Field
          label={t('settings.fastMode')}
          hint={t('settings.fastModeHint')}
          control={
            <Button size="sm" disabled={fastActive} onClick={setFastMode}>
              {fastActive ? t('settings.fastModeActive') : t('settings.fastModeApply')}
            </Button>
          }
        />
        <Field
          label={t('settings.quality')}
          hint={t('settings.qualityHint')}
          control={
            <Segmented<ProcessingQuality>
              ariaLabel={t('settings.quality')}
              value={performance.quality}
              onChange={(quality) => setPerformance({ quality })}
              options={[
                { value: 'low', label: t('settings.qualityLow') },
                { value: 'balanced', label: t('settings.qualityBalanced') },
                { value: 'high', label: t('settings.qualityHigh') },
              ]}
            />
          }
        />
        <Field
          label={t('settings.adaptiveQuality')}
          hint={t('settings.adaptiveQualityHint')}
          control={
            <Toggle
              label={t('settings.adaptiveQuality')}
              checked={performance.adaptive}
              onChange={(adaptive) => setPerformance({ adaptive })}
            />
          }
        />
        <Field
          label={t('settings.delegate')}
          hint={t('settings.delegateHint')}
          control={
            <Segmented<DelegatePreference>
              ariaLabel={t('settings.delegate')}
              value={performance.delegate}
              onChange={(delegate) => setPerformance({ delegate })}
              options={[
                { value: 'auto', label: t('settings.delegateAuto') },
                { value: 'gpu', label: t('settings.delegateGpu') },
                { value: 'cpu', label: t('settings.delegateCpu') },
              ]}
            />
          }
        />
        <Field
          label={t('settings.lowPower')}
          hint={t('settings.lowPowerHint')}
          control={
            <Toggle
              label={t('settings.lowPower')}
              checked={performance.lowPower}
              onChange={(lowPower) => setPerformance({ lowPower })}
            />
          }
        />
      </div>
    </Panel>
  )
}

function LanguageSection() {
  const { t } = useI18n()
  const language = useSettings((state) => state.language)
  const setLanguage = useSettings((state) => state.setLanguage)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    const synth = window.speechSynthesis
    const load = () => setVoices(synth.getVoices())
    load()
    synth.addEventListener('voiceschanged', load)
    return () => synth.removeEventListener('voiceschanged', load)
  }, [])

  return (
    <>
      <Panel title={t('settings.navLanguage')} flush>
        <div className={styles.rows}>
          <Field
            label={t('settings.interfaceLanguage')}
            hint={t('settings.interfaceLanguageHint')}
            control={
              <LanguagePicker
                value={language.interface}
                onChange={(locale) => setLanguage({ interface: locale })}
              />
            }
          />
          <Field
            label={t('settings.recognitionLanguage')}
            hint={t('settings.recognitionLanguageHint')}
            control={
              <SelectControl
                ariaLabel={t('settings.recognitionLanguage')}
                value={language.recognition}
                onChange={() => undefined}
                options={[{ value: 'isl', label: t('settings.isl') }]}
              />
            }
          />
          <Field
            label={t('settings.captionLanguage')}
            hint={t('settings.captionLanguageHint')}
            control={
              <LanguagePicker
                value={language.captions}
                onChange={(locale) => setLanguage({ captions: locale })}
              />
            }
          />
          <Field
            label={t('settings.translationLanguage')}
            hint={t('settings.translationLanguageHint')}
            control={
              <SelectControl
                ariaLabel={t('settings.translationLanguage')}
                value={language.translation}
                onChange={(value) =>
                  setLanguage({ translation: value === 'none' ? 'none' : (value as Locale) })
                }
                options={[
                  { value: 'none', label: t('settings.noTranslation') },
                  ...LOCALES.map((locale) => ({
                    value: locale,
                    label: localeMeta[locale].nativeName,
                  })),
                ]}
              />
            }
          />
          <Field
            label={t('settings.voiceLanguage')}
            hint={t('settings.voiceLanguageHint')}
            control={
              <SelectControl
                ariaLabel={t('settings.voiceLanguage')}
                value={language.voice}
                onChange={(voice) => setLanguage({ voice })}
                options={[
                  { value: 'browser-default', label: t('settings.voiceDefault') },
                  ...voices.map((voice) => ({
                    value: voice.voiceURI,
                    label: `${voice.name} (${voice.lang})`,
                  })),
                ]}
              />
            }
          />
        </div>
      </Panel>
      <div className={styles.notes}>
        <div className={styles.note}>
          <Info aria-hidden="true" />
          <span>{t('settings.languageNote')}</span>
        </div>
        <div className={styles.note}>
          <ShieldCheck aria-hidden="true" />
          <span>{t('settings.recognitionNote')}</span>
        </div>
      </div>
    </>
  )
}

function AccessibilitySection() {
  const { t } = useI18n()
  const appearance = useSettings((state) => state.appearance)
  const setAppearance = useSettings((state) => state.setAppearance)

  return (
    <Panel title={t('settings.navAccessibility')} flush>
      <div className={styles.rows}>
        <Field
          label={t('settings.largeText')}
          hint={t('settings.largeTextHint')}
          control={
            <Toggle
              label={t('settings.largeText')}
              checked={appearance.largeText}
              onChange={(largeText) => setAppearance({ largeText })}
            />
          }
        />
        <Field
          label={t('settings.contrast')}
          hint={t('settings.contrastHint')}
          control={
            <Toggle
              label={t('settings.contrast')}
              checked={appearance.highContrast}
              onChange={(highContrast) => setAppearance({ highContrast })}
            />
          }
        />
        <Field
          label={t('settings.reduceMotion')}
          hint={t('settings.reduceMotionHint')}
          control={
            <Toggle
              label={t('settings.reduceMotion')}
              checked={appearance.reduceMotion}
              onChange={(reduceMotion) => setAppearance({ reduceMotion })}
            />
          }
        />
      </div>
    </Panel>
  )
}

function DataSection() {
  const { t, tag } = useI18n()
  const [estimate, setEstimate] = useState<{ usage: number; quota: number } | null>(null)

  useEffect(() => {
    let alive = true
    navigator.storage
      ?.estimate?.()
      .then((value) => {
        if (alive) setEstimate({ usage: value.usage ?? 0, quota: value.quota ?? 0 })
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const ratio = estimate && estimate.quota > 0 ? Math.min(1, estimate.usage / estimate.quota) : 0

  return (
    <>
      <Panel title={t('settings.navData')}>
        <div className={styles.storageHead}>
          <span style={{ color: 'var(--text-2)' }}>{t('settings.dataUsage')}</span>
          <span className={styles.storageValue}>
            {estimate
              ? t('home.systemUsedOf', {
                  used: formatBytes(estimate.usage, tag),
                  total: formatBytes(estimate.quota, tag),
                })
              : t('home.systemChecking')}
          </span>
        </div>
        <div
          className={styles.meter}
          role="progressbar"
          aria-label={t('settings.dataUsage')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(ratio * 100)}
        >
          <div
            className={styles.meterFill}
            style={{ width: `${Math.max(ratio * 100, ratio > 0 ? 1.5 : 0)}%` }}
          />
        </div>
        <p style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-3)', lineHeight: 1.5 }}>
          {t('settings.dataEmpty')} {t('settings.dataNote')}
        </p>
      </Panel>
    </>
  )
}

function AboutSection() {
  const { t } = useI18n()
  const runtime = describeRuntime()

  return (
    <Panel title={t('settings.navAbout')} flush>
      <div className={styles.rows}>
        <Field label={t('settings.aboutVersion')} control={<span className="mono">{engineBuild}</span>} />
        <Field label={t('settings.aboutRuntime')} control={<span>{runtime}</span>} />
        <Field
          label={t('settings.aboutEngine')}
          control={<span className="mono">MediaPipe Tasks 0.10.35</span>}
        />
        <Field
          label={t('settings.aboutBuild')}
          control={<span className="mono">dev</span>}
        />
      </div>
    </Panel>
  )
}

function describeRuntime(): string {
  if (typeof navigator === 'undefined') return '—'
  const ua = navigator.userAgent
  const browser = ua.includes('Edg/')
    ? 'Edge'
    : ua.includes('Firefox/')
      ? 'Firefox'
      : ua.includes('Chrome/')
        ? 'Chrome'
        : ua.includes('Safari/')
          ? 'Safari'
          : 'Browser'
  const platform = navigator.platform || 'Unknown'
  return `${browser} · ${platform}`
}
