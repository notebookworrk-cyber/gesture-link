/**
 * Hand-inference worker.
 *
 * MediaPipe's hand landmarker is synchronous and, on a two-core laptop, takes
 * tens of milliseconds per frame. Running it on the main thread blocks input,
 * painting and the cursor for the whole call — measured at ~80 ms per frame on
 * the reference hardware. This worker owns the model instead, receives frames
 * as transferable `ImageBitmap`s and posts plain landmark arrays back.
 *
 * The worker never queues more than one frame: the main thread only submits
 * when the previous result has arrived, so a slow pass cannot build a backlog.
 */
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import type { Landmark } from './types'

export interface WorkerHand {
  landmarks: Landmark[]
  worldLandmarks: Landmark[]
  handedness: 'Left' | 'Right'
  score: number
}

export type HandWorkerRequest =
  | {
      type: 'init'
      wasmRoot: string
      candidates: string[]
      delegate: 'GPU' | 'CPU'
      maxHands: number
      detectionConfidence: number
      trackingConfidence: number
    }
  | { type: 'frame'; bitmap: ImageBitmap; timestamp: number }
  | { type: 'close' }

export type HandWorkerResponse =
  | { type: 'ready'; delegate: 'GPU' | 'CPU' }
  | { type: 'error'; message: string }
  | { type: 'result'; timestamp: number; ms: number; hands: WorkerHand[] }

const scope = self as unknown as {
  postMessage: (message: HandWorkerResponse) => void
  onmessage: ((event: MessageEvent<HandWorkerRequest>) => void) | null
}

let landmarker: HandLandmarker | null = null
let lastTimestamp = 0

interface CreateOptions {
  modelAssetPath: string
  delegate: 'GPU' | 'CPU'
}

async function create(
  wasmRoot: string,
  options: CreateOptions,
  limits: { maxHands: number; detectionConfidence: number; trackingConfidence: number },
): Promise<HandLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(wasmRoot)
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: options.modelAssetPath,
      delegate: options.delegate,
    },
    runningMode: 'VIDEO',
    numHands: limits.maxHands,
    minHandDetectionConfidence: limits.detectionConfidence,
    minHandPresenceConfidence: limits.trackingConfidence,
    minTrackingConfidence: limits.trackingConfidence,
  })
}

async function handleInit(request: Extract<HandWorkerRequest, { type: 'init' }>): Promise<void> {
  landmarker?.close()
  landmarker = null
  lastTimestamp = 0
  const limits = {
    maxHands: request.maxHands,
    detectionConfidence: request.detectionConfidence,
    trackingConfidence: request.trackingConfidence,
  }
  let lastError: unknown = null
  for (const modelAssetPath of request.candidates) {
    try {
      landmarker = await create(request.wasmRoot, { modelAssetPath, delegate: request.delegate }, limits)
      scope.postMessage({ type: 'ready', delegate: request.delegate })
      return
    } catch (error) {
      lastError = error
      if (request.delegate === 'GPU') {
        try {
          landmarker = await create(request.wasmRoot, { modelAssetPath, delegate: 'CPU' }, limits)
          scope.postMessage({ type: 'ready', delegate: 'CPU' })
          return
        } catch (cpuError) {
          lastError = cpuError
        }
      }
    }
  }
  scope.postMessage({
    type: 'error',
    message: lastError instanceof Error ? lastError.message : 'The hand model could not be loaded.',
  })
}

scope.onmessage = (event) => {
  const request = event.data
  if (request.type === 'init') {
    void handleInit(request)
    return
  }
  if (request.type === 'close') {
    landmarker?.close()
    landmarker = null
    return
  }
  if (request.type === 'frame') {
    const { bitmap, timestamp } = request
    if (!landmarker) {
      bitmap.close()
      return
    }
    // detectForVideo requires strictly increasing timestamps.
    lastTimestamp = Math.max(timestamp, lastTimestamp + 0.01)
    const started = performance.now()
    try {
      const result = landmarker.detectForVideo(bitmap, lastTimestamp)
      const hands: WorkerHand[] = []
      for (let index = 0; index < result.landmarks.length; index += 1) {
        const category = result.handedness[index]?.[0]
        hands.push({
          landmarks: result.landmarks[index] ?? [],
          worldLandmarks: result.worldLandmarks[index] ?? result.landmarks[index] ?? [],
          handedness: category?.categoryName === 'Left' ? 'Left' : 'Right',
          score: category?.score ?? 0,
        })
      }
      scope.postMessage({
        type: 'result',
        timestamp,
        ms: performance.now() - started,
        hands,
      })
    } catch (error) {
      scope.postMessage({
        type: 'error',
        message: error instanceof Error ? error.message : 'Hand inference failed.',
      })
    } finally {
      bitmap.close()
    }
  }
}

