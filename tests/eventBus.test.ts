import { describe, expect, it, vi } from 'vitest'
import { SignEventManager } from '@/recognition/SignEventManager'
import {
  defaultRecognitionSettings,
  type PredictionSource,
  type RecognitionCandidate,
  type RecognitionEvent,
} from '@/recognition/types'
import { SpeechEventManager } from '@/speech/SpeechEventManager'
import type { SpeechOptions } from '@/speech/types'

const manager = () => new SignEventManager({ ...defaultRecognitionSettings })

function candidate(
  key: string,
  patch: Partial<RecognitionCandidate> = {},
): RecognitionCandidate {
  return {
    key,
    text: key,
    confidence: 0.9,
    source: 'count',
    hands: ['right'],
    ...patch,
  }
}

/**
 * Feeds the neutral updates the reader sends every frame while a sequence, a
 * gesture or a face is being read. Only these re-arm duplicate suppression.
 */
function release(instance: SignEventManager, from: number, to: number): void {
  for (let now = from; now <= to; now += 40) instance.update(null, 0, now)
}

const SPEECH: SpeechOptions = { lang: 'en-US', rate: 1, pitch: 1, volume: 1 }

function event(id: string, patch: Partial<RecognitionEvent> = {}): RecognitionEvent {
  return {
    id,
    key: `key:${id}`,
    text: id,
    confidence: 0.9,
    source: 'model',
    hands: [],
    startedAt: 0,
    committedAt: 0,
    durationMs: 0,
    ...patch,
  }
}

describe('unified event output', () => {
  it('commits a manual event from every source through one path', () => {
    const sources: PredictionSource[] = [
      'count',
      'shape',
      'model',
      'two-hand',
      'number',
      'number-sequence',
      'gesture',
      'face',
    ]
    const instance = manager()
    const committed: RecognitionEvent[] = []
    let now = 0
    for (const source of sources) {
      const emitted = instance.commitManual(
        candidate(`source:${source}`, { source }),
        now,
      )
      expect(emitted, source).not.toBeNull()
      committed.push(emitted!)
      now += 300
      release(instance, now - 280, now)
    }
    expect(committed.map((entry) => entry.source)).toEqual(sources)
  })

  it('carries speech text and hands through the event', () => {
    const instance = manager()
    const emitted = instance.commitManual(
      candidate('sequence:s1:123', {
        text: '123',
        speechText: '1 2 3',
        source: 'number-sequence',
        hands: ['left'],
      }),
      0,
    )
    expect(emitted?.text).toBe('123')
    expect(emitted?.speechText).toBe('1 2 3')
    expect(emitted?.hands).toEqual(['left'])
  })

  it('rejects a repeat of the same manual commit until a release arrives', () => {
    const instance = manager()
    const gesture = candidate('gesture:hello', { source: 'gesture' })
    expect(instance.commitManual(gesture, 0)).not.toBeNull()
    expect(instance.commitManual(gesture, 120)).toBeNull()

    release(instance, 120, 420)
    expect(instance.commitManual(gesture, 420)).not.toBeNull()
  })

  it('blocks a different manual source during the same release window', () => {
    const instance = manager()
    expect(instance.commitManual(candidate('face:yes', { source: 'face' }), 0)).not.toBeNull()
    expect(
      instance.commitManual(candidate('face:no', { source: 'face' }), 100),
    ).toBeNull()

    release(instance, 100, 400)
    expect(
      instance.commitManual(candidate('face:no', { source: 'face' }), 400),
    ).not.toBeNull()
  })

  it('notifies subscribers exactly once per committed manual event', () => {
    const instance = manager()
    const listener = vi.fn()
    instance.subscribe(listener)
    instance.commitManual(candidate('gesture:help', { source: 'gesture' }), 0)
    instance.commitManual(candidate('gesture:help', { source: 'gesture' }), 50)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(instance.debug.eventCount).toBe(1)
  })
})

describe('speech from committed events only', () => {
  it('speaks a committed event once', () => {
    const speech = new SpeechEventManager(SPEECH)
    const committed = event('evt_1')
    const first = speech.consume(committed, 'word', false)
    expect(first?.text).toBe('evt_1')
    expect(first?.recognitionId).toBe('evt_1')
    expect(speech.queueState.pending).toBe(1)

    expect(speech.consume(committed, 'word', false)).toBeNull()
    expect(speech.queueState.pending).toBe(1)
  })

  it('speaks the digit-by-digit text when the event provides it', () => {
    const speech = new SpeechEventManager(SPEECH)
    const first = speech.consume(
      event('evt_2', { text: '123', speechText: '1 2 3' }),
      'word',
      false,
    )
    expect(first?.text).toBe('1 2 3')
  })

  it('deduplicates manual speech on the recognition id', () => {
    const speech = new SpeechEventManager(SPEECH)
    expect(speech.manual(event('evt_3'))).not.toBeNull()
    expect(speech.manual(event('evt_3'))).toBeNull()
  })

  it('buffers sentence mode and speaks only at a boundary', () => {
    const speech = new SpeechEventManager(SPEECH)
    expect(speech.consume(event('a', { text: 'HELLO' }), 'sentence', false)).toBeNull()
    expect(speech.queueState.pending).toBe(0)

    const sentence = speech.consume(event('b', { text: 'WORLD.' }), 'sentence', false)
    expect(sentence?.text).toBe('HELLO WORLD.')
    expect(sentence?.source).toBe('sentence')
  })

  it('keeps automatic speech silent until the user allows it', () => {
    const speech = new SpeechEventManager(SPEECH)
    const committed = event('evt_4')
    expect(speech.consume(committed, 'auto', false)).toBeNull()
    expect(speech.queueState.pending).toBe(0)

    // A rejected auto event was not marked as seen, so enabling the switch can
    // still speak it.
    expect(speech.consume(committed, 'auto', true)?.text).toBe('evt_4')
  })
})
