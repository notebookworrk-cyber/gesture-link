import type { NumberSpeechFormat } from '@/settings/settingsStore'
import type { DigitCommit } from './DigitEventTracker'
import type { HandSlot } from './types'

export interface SequenceOptions {
  /** Inactivity after the last digit before the number is finalised. */
  timeoutMs: number
  /** Spoken form: "12" as twelve, or "1 2" digit by digit. */
  speechFormat: NumberSpeechFormat
  /** When on, only the confirm button finalises a number. */
  manualConfirm: boolean
  /** Safety cap; a sequence never grows beyond this many digits. */
  maxDigits: number
}

export const defaultSequenceOptions: SequenceOptions = {
  timeoutMs: 1500,
  speechFormat: 'whole',
  manualConfirm: false,
  maxDigits: 16,
}

export interface SequenceFinal {
  sequenceId: string
  digits: number[]
  text: string
  speechText: string
  confidence: number
  slot: HandSlot
  at: number
}

export interface SequenceState {
  digits: number[]
  text: string
  slot: HandSlot | null
  finalised: boolean
  lastDigitAt: number | null
  /** 0..1 progress toward the inactivity timeout. */
  progress: number
  /** Mean confidence of the digits currently buffered. */
  confidence: number
  sequenceId: string
  length: number
}

/**
 * Builds one number from confirmed digit events.
 *
 * Digits append; they never replace. The buffer survives until it is
 * finalised, cleared or edited, and a completed number produces exactly one
 * final value that the caller can commit through the recognition event
 * manager. Timeout, manual confirmation, backspace and reset are explicit.
 */
export class NumberSequenceComposer {
  private options: SequenceOptions
  private digits: number[] = []
  private confidences: number[] = []
  private slot: HandSlot | null = null
  private lastDigitAt: number | null = null
  private finalised = false
  private sequenceId = ''
  private counter = 0

  constructor(options: SequenceOptions = defaultSequenceOptions) {
    this.options = { ...options }
  }

  configure(options: Partial<SequenceOptions>): void {
    this.options = { ...this.options, ...options }
  }

  push(commit: DigitCommit): void {
    // A digit after a finalised number starts a new sequence; an empty buffer
    // starts one as well.
    if (this.finalised || this.digits.length === 0) this.begin()
    if (this.digits.length >= this.options.maxDigits) return
    this.digits.push(commit.digit)
    this.confidences.push(commit.confidence)
    this.slot = commit.slot
    this.lastDigitAt = commit.at
    this.finalised = false
  }

  /** Finalises on inactivity. Manual-confirm mode leaves this to the user. */
  tick(now: number): SequenceFinal | null {
    if (this.options.manualConfirm) return null
    if (this.finalised || this.digits.length === 0 || this.lastDigitAt === null) return null
    if (now - this.lastDigitAt < this.options.timeoutMs) return null
    return this.finalise(now)
  }

  confirm(now: number): SequenceFinal | null {
    if (this.finalised || this.digits.length === 0) return null
    return this.finalise(now)
  }

  /** Removes the last digit and reopens a finalised number for editing. */
  backspace(now: number): void {
    if (this.digits.length === 0) return
    this.digits.pop()
    this.confidences.pop()
    this.finalised = false
    this.lastDigitAt = now
    if (this.digits.length === 0) {
      this.slot = null
      this.sequenceId = ''
      this.lastDigitAt = null
    }
  }

  reset(): void {
    this.digits = []
    this.confidences = []
    this.slot = null
    this.lastDigitAt = null
    this.finalised = false
    this.sequenceId = ''
  }

  snapshot(now: number): SequenceState {
    const text = this.digits.join('')
    const idle = this.lastDigitAt === null ? 0 : now - this.lastDigitAt
    let progress = 0
    if (this.finalised) progress = 1
    else if (this.lastDigitAt !== null) {
      progress = Math.min(1, Math.max(0, idle / Math.max(1, this.options.timeoutMs)))
    }
    return {
      digits: [...this.digits],
      text,
      slot: this.slot,
      finalised: this.finalised,
      lastDigitAt: this.lastDigitAt,
      progress,
      confidence: mean(this.confidences),
      sequenceId: this.sequenceId,
      length: this.digits.length,
    }
  }

  get text(): string {
    return this.digits.join('')
  }

  get isFinalised(): boolean {
    return this.finalised
  }

  private begin(): void {
    this.digits = []
    this.confidences = []
    this.slot = null
    this.finalised = false
    this.lastDigitAt = null
    this.counter += 1
    this.sequenceId = `seq_${this.counter.toString(36)}`
  }

  private finalise(now: number): SequenceFinal {
    const text = this.digits.join('')
    const confidence = mean(this.confidences)
    this.finalised = true
    return {
      sequenceId: this.sequenceId || 'seq_0',
      digits: [...this.digits],
      text,
      speechText:
        this.options.speechFormat === 'digits' ? this.digits.join(' ') : text,
      confidence,
      slot: this.slot ?? 'right',
      at: now,
    }
  }
}

function mean(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}
