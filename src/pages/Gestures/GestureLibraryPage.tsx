import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { GraduationCap, Hand, Plus, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { SelectControl, Toggle } from '@/components/ui/Controls'
import { Badge, Panel } from '@/components/ui/Panel'
import { Workspace } from '@/components/layout/Workspace'
import { useI18n } from '@/localization/i18n'
import { gestureLabel, type GestureDefinition, type GestureKind } from '@/gestures/definitions'
import { useGestures } from '@/gestures/store'
import { useSigns } from '@/signs/store'
import styles from './gestures.module.css'

const THRESHOLDS = [0.4, 0.5, 0.55, 0.6, 0.7]
const COOLDOWNS = [500, 1000, 1500, 3000]

interface Draft {
  name: string
  description: string
  kind: GestureKind
  hands: '1' | '2'
}

const EMPTY_DRAFT: Draft = { name: '', description: '', kind: 'static', hands: '1' }

/**
 * Gesture library: built-ins and user gestures, with real bindings.
 *
 * A gesture without a trained label is listed honestly and cannot fire in the
 * reader. The page never claims that creating a gesture trained a model.
 */
export function GestureLibraryPage() {
  const { t, formatNumber } = useI18n()

  const gestures = useGestures((state) => state.gestures)
  const addGesture = useGestures((state) => state.add)
  const updateGesture = useGestures((state) => state.update)
  const removeGesture = useGestures((state) => state.remove)
  const labels = useSigns((state) => state.labels)
  const model = useSigns((state) => state.model)

  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [notice, setNotice] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)

  useEffect(() => {
    void useSigns.getState().init()
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  // A destructive confirmation must not stay armed forever.
  useEffect(() => {
    if (!pendingDelete) return
    const timer = window.setTimeout(() => setPendingDelete(null), 5000)
    return () => window.clearTimeout(timer)
  }, [pendingDelete])

  const labelOptions = useMemo(
    () => [
      { value: '', label: t('gestures.noLabel') },
      ...labels.map((label) => ({ value: label.id, label: label.name })),
    ],
    [labels, t],
  )

  const create = () => {
    const name = draft.name.trim()
    if (!name) {
      setNotice(t('gestures.nameRequired'))
      return
    }
    addGesture({
      id: `gesture_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      description: draft.description.trim(),
      kind: draft.kind,
      hands: draft.hands === '2' ? 2 : 1,
      enabled: true,
      builtin: false,
      labelId: null,
      text: name.toUpperCase(),
      speech: true,
      minConfidence: 0.55,
      cooldownMs: 1200,
      createdAt: Date.now(),
    })
    setDraft(EMPTY_DRAFT)
    setAdding(false)
    setNotice(t('gestures.added'))
  }

  const requestDelete = (gesture: GestureDefinition) => {
    if (pendingDelete !== gesture.id) {
      setPendingDelete(gesture.id)
      return
    }
    removeGesture(gesture.id)
    setPendingDelete(null)
    setNotice(t('gestures.removed'))
  }

  return (
    <Workspace>
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.headerText}>
            <span className={styles.eyebrow}>{t('nav.workspaceGroup')}</span>
            <h1>{t('page.gestures.title')}</h1>
            <p>{t('page.gestures.lead')}</p>
          </div>
          <div className={styles.headerTools}>
            <Button
              variant={adding ? 'secondary' : 'primary'}
              size="sm"
              icon={adding ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}
              onClick={() => setAdding((current) => !current)}
            >
              {adding ? t('gestures.cancel') : t('gestures.add')}
            </Button>
          </div>
        </header>

        <div className={styles.body}>
          <p className={styles.note}>{t('gestures.labelHint')}</p>

          {adding ? (
            <Panel title={t('gestures.add')}>
              <div className={styles.form}>
                <label className={styles.field}>
                  <span>{t('gestures.name')}</span>
                  <input
                    className={styles.input}
                    value={draft.name}
                    onChange={(event) =>
                      setDraft({ ...draft, name: event.target.value })
                    }
                  />
                </label>
                <label className={styles.field}>
                  <span>{t('gestures.description')}</span>
                  <input
                    className={styles.input}
                    value={draft.description}
                    onChange={(event) =>
                      setDraft({ ...draft, description: event.target.value })
                    }
                  />
                </label>
                <label className={styles.field}>
                  <span>{t('gestures.kind')}</span>
                  <SelectControl
                    ariaLabel={t('gestures.kind')}
                    value={draft.kind}
                    onChange={(value) =>
                      setDraft({ ...draft, kind: value as GestureKind })
                    }
                    options={[
                      { value: 'static', label: t('gestures.static') },
                      { value: 'dynamic', label: t('gestures.dynamic') },
                    ]}
                  />
                </label>
                <label className={styles.field}>
                  <span>{t('gestures.hands')}</span>
                  <SelectControl
                    ariaLabel={t('gestures.hands')}
                    value={draft.hands}
                    onChange={(value) =>
                      setDraft({ ...draft, hands: value === '2' ? '2' : '1' })
                    }
                    options={[
                      { value: '1', label: t('gestures.oneHand') },
                      { value: '2', label: t('gestures.twoHands') },
                    ]}
                  />
                </label>
                <div className={styles.formActions}>
                  <Button size="sm" onClick={create}>
                    {t('gestures.create')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAdding(false)
                      setDraft(EMPTY_DRAFT)
                    }}
                  >
                    {t('gestures.cancel')}
                  </Button>
                </div>
              </div>
            </Panel>
          ) : null}

          <ul className={styles.list}>
            {gestures.map((gesture) => {
              const bound = gesture.labelId
                ? labels.find((label) => label.id === gesture.labelId)
                : null
              const inModel = bound ? Boolean(model?.prototypes[bound.id]?.length) : false
              const description = gestureLabel(gesture, t)
              return (
                <li key={gesture.id} className={styles.card}>
                  <div className={styles.cardHead}>
                    <div className={styles.cardTitle}>
                      <h2>{gesture.name}</h2>
                      <Badge tone={gesture.builtin ? 'neutral' : 'accent'}>
                        {gesture.builtin
                          ? t('gestures.builtin')
                          : t('gestures.custom')}
                      </Badge>
                      <Badge>
                        {gesture.kind === 'static'
                          ? t('gestures.static')
                          : t('gestures.dynamic')}
                      </Badge>
                      <Badge>
                        {gesture.hands === 1
                          ? t('gestures.oneHand')
                          : t('gestures.twoHands')}
                      </Badge>
                      {gesture.id === 'hello' ? null : (
                        <Badge
                          tone={inModel ? 'accent' : 'warning'}
                          dot
                        >
                          {inModel
                            ? bound!.name
                            : bound
                              ? t('gestures.record')
                              : t('gestures.requiresLabel')}
                        </Badge>
                      )}
                    </div>
                    <div className={styles.cardToggle}>
                      <Toggle
                        checked={gesture.enabled}
                        onChange={(enabled) => updateGesture(gesture.id, { enabled })}
                        label={`${gesture.name}: ${t('gestures.enabled')}`}
                      />
                      <span aria-hidden="true">{t('gestures.enabled')}</span>
                    </div>
                  </div>

                  {description ? <p className={styles.description}>{description}</p> : null}

                  <div className={styles.controls}>
                    {gesture.id === 'hello' ? (
                      <>
                        {/* HELLO is wave-detected, so it has no label or
                            confidence control. Output, cooldown and speech are
                            real: the detector reads the cooldown from here. */}
                        <label className={styles.field}>
                          <span>{t('gestures.output')}</span>
                          <input
                            className={styles.input}
                            value={gesture.text}
                            onChange={(event) =>
                              updateGesture(gesture.id, { text: event.target.value })
                            }
                          />
                        </label>
                        <label className={styles.field}>
                          <span>{t('gestures.cooldown')}</span>
                          <SelectControl
                            ariaLabel={`${gesture.name}: ${t('gestures.cooldown')}`}
                            value={String(gesture.cooldownMs)}
                            onChange={(value) =>
                              updateGesture(gesture.id, {
                                cooldownMs: Number(value),
                              })
                            }
                            options={COOLDOWNS.map((value) => ({
                              value: String(value),
                              label: t('gestures.seconds', {
                                value: formatNumber(value / 1000),
                              }),
                            }))}
                          />
                        </label>
                        <div className={styles.inlineToggle}>
                          <Toggle
                            checked={gesture.speech}
                            onChange={(speech) => updateGesture(gesture.id, { speech })}
                            label={`${gesture.name}: ${t('gestures.speech')}`}
                          />
                          <span>{t('gestures.speech')}</span>
                        </div>
                        <p className={styles.boundNote}>{t('gestures.helloDesc')}</p>
                      </>
                    ) : (
                      <>
                        <label className={styles.field}>
                          <span>{t('gestures.label')}</span>
                          <SelectControl
                            ariaLabel={`${gesture.name}: ${t('gestures.label')}`}
                            value={
                              gesture.labelId &&
                              labels.some((label) => label.id === gesture.labelId)
                                ? gesture.labelId
                                : ''
                            }
                            onChange={(value) =>
                              updateGesture(gesture.id, { labelId: value || null })
                            }
                            options={labelOptions}
                          />
                        </label>
                        <label className={styles.field}>
                          <span>{t('gestures.output')}</span>
                          <input
                            className={styles.input}
                            value={gesture.text}
                            onChange={(event) =>
                              updateGesture(gesture.id, { text: event.target.value })
                            }
                          />
                        </label>
                        <label className={styles.field}>
                          <span>{t('gestures.confidence')}</span>
                          <SelectControl
                            ariaLabel={`${gesture.name}: ${t('gestures.confidence')}`}
                            value={String(gesture.minConfidence)}
                            onChange={(value) =>
                              updateGesture(gesture.id, {
                                minConfidence: Number(value),
                              })
                            }
                            options={THRESHOLDS.map((value) => ({
                              value: String(value),
                              label: `${formatNumber(Math.round(value * 100))}%`,
                            }))}
                          />
                        </label>
                        <label className={styles.field}>
                          <span>{t('gestures.cooldown')}</span>
                          <SelectControl
                            ariaLabel={`${gesture.name}: ${t('gestures.cooldown')}`}
                            value={String(gesture.cooldownMs)}
                            onChange={(value) =>
                              updateGesture(gesture.id, {
                                cooldownMs: Number(value),
                              })
                            }
                            options={COOLDOWNS.map((value) => ({
                              value: String(value),
                              label: t('gestures.seconds', {
                                value: formatNumber(value / 1000),
                              }),
                            }))}
                          />
                        </label>
                        <div className={styles.inlineToggle}>
                          <Toggle
                            checked={gesture.speech}
                            onChange={(speech) => updateGesture(gesture.id, { speech })}
                            label={`${gesture.name}: ${t('gestures.speech')}`}
                          />
                          <span>{t('gestures.speech')}</span>
                        </div>
                      </>
                    )}
                  </div>

                  <div className={styles.cardActions}>
                    <Link className={styles.action} to="/training">
                      <GraduationCap aria-hidden="true" />
                      {t('gestures.record')}
                    </Link>
                    <Link className={styles.action} to="/sign-reader">
                      <Hand aria-hidden="true" />
                      {t('gestures.openReader')}
                    </Link>
                    {gesture.builtin ? null : (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Trash2 aria-hidden="true" />}
                        onClick={() => requestDelete(gesture)}
                      >
                        {pendingDelete === gesture.id
                          ? t('gestures.confirmDelete')
                          : t('gestures.delete')}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>

        {notice ? (
          <div className={styles.toast} role="status">
            {notice}
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label={t('common.close')}
            >
              {t('common.close')}
            </button>
          </div>
        ) : null}
      </div>
    </Workspace>
  )
}

