import type { Landmark } from './types'
import type { Delegate, TrackerOptions } from './handTracker'
import { handModelCandidates, wasmRoot } from './handTracker'
import type { HandWorkerRequest, HandWorkerResponse, WorkerHand } from './handWorker'

/** The subset of a landmarker result the engine consumes. */
export interface HandDetectResult {
  landmarks: Landmark[][]
  worldLandmarks: Landmark[][]
  handedness: Array<Array<{ categoryName?: string; score?: number }>>
}

export interface WorkerHandTrackerEvents {
  onResult: (result: HandDetectResult, timestamp: number, ms: number) => void
  onError: (message: string) => void
}

const LOAD_TIMEOUT_MS = 12000

export function workerInferenceSupported(): boolean {
  return typeof Worker !== 'undefined' && typeof createImageBitmap === 'function'
}

/**
 * Main-thread proxy for the inference worker.
 *
 * `submit` is deliberately fire-and-forget: it returns false while a frame is
 * still in flight so the caller can skip work instead of building a backlog.
 * Results arrive through `onResult`, already shaped like a MediaPipe result so
 * the engine's post-processing code stays unchanged.
 */
export class WorkerHandTracker {
  private worker: Worker | null = null
  private activeDelegate: Delegate = 'CPU'
  private pending = false
  private disposed = false
  private readonly events: WorkerHandTrackerEvents

  constructor(events: WorkerHandTrackerEvents) {
    this.events = events
  }

  get delegate(): Delegate {
    return this.activeDelegate
  }

  get loaded(): boolean {
    return this.worker !== null
  }

  get busy(): boolean {
    return this.pending
  }

  async load(options: TrackerOptions): Promise<Delegate> {
    this.close()
    this.disposed = false
    const worker = new Worker(new URL('./handWorker.ts', import.meta.url), {
      type: 'module',
    })
    this.worker = worker

    const ready = new Promise<Delegate>((resolve, reject) => {
      let settled = false
      const timer = setTimeout(() => reject(new Error('The inference worker did not start in time.')), LOAD_TIMEOUT_MS)
      const settle = (delegate: Delegate) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(delegate)
      }
      const fail = (message: string) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(new Error(message))
      }
      worker.onmessage = (event: MessageEvent<HandWorkerResponse>) => {
        const message = event.data
        if (message.type === 'ready') {
          settle(message.delegate)
          return
        }
        if (message.type === 'error') {
          if (settled) this.events.onError(message.message)
          else fail(message.message)
          return
        }
        if (message.type === 'result') {
          this.pending = false
          this.events.onResult(toDetectResult(message.hands), message.timestamp, message.ms)
        }
      }
      worker.onerror = (event) => {
        if (settled) this.events.onError(event.message || 'The inference worker crashed.')
        else fail(event.message || 'The inference worker crashed.')
      }
    })

    const init: HandWorkerRequest = {
      type: 'init',
      wasmRoot: wasmRoot(),
      candidates: handModelCandidates(),
      delegate: options.delegate,
      maxHands: options.maxHands,
      detectionConfidence: options.detectionConfidence,
      trackingConfidence: options.trackingConfidence,
    }
    worker.postMessage(init)

    try {
      this.activeDelegate = await ready
      return this.activeDelegate
    } catch (error) {
      this.close()
      throw error
    }
  }

  /** Queues a frame. Returns false when the previous frame is still in flight. */
  submit(bitmap: ImageBitmap, timestamp: number): boolean {
    const worker = this.worker
    if (!worker || this.pending || this.disposed) {
      bitmap.close()
      return false
    }
    this.pending = true
    const frame: HandWorkerRequest = { type: 'frame', bitmap, timestamp }
    worker.postMessage(frame, [bitmap])
    return true
  }

  close(): void {
    this.disposed = true
    this.pending = false
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'close' } satisfies HandWorkerRequest)
      } catch {
        // The worker may already be gone.
      }
      this.worker.terminate()
      this.worker = null
    }
  }
}

function toDetectResult(hands: WorkerHand[]): HandDetectResult {
  return {
    landmarks: hands.map((hand) => hand.landmarks),
    worldLandmarks: hands.map((hand) => hand.worldLandmarks),
    handedness: hands.map((hand) => [{ categoryName: hand.handedness, score: hand.score }]),
  }
}
