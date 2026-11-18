export interface AdaptiveState {
  width: number
  /** Consecutive reports above the urgent budget, used to skip the cooldown. */
  slowFrames: number
  cooldownUntil: number
}

export interface AdaptiveInput extends AdaptiveState {
  /** Widths available to the selected quality preset, ascending or descending. */
  widths: readonly number[]
  maxWidth: number
  inferenceMs: number
  now: number
  budgetMs: number
  urgentBudgetMs: number
  urgentFrames: number
  cooldownMs: number
}

/**
 * Decides whether to drop the inference width for the next frames.
 *
 * Normal slow frames wait out the cooldown, so a single spike does not change
 * resolution. Several consecutive very slow frames are urgent: on a weak
 * machine waiting through a long cooldown is exactly the lag the user feels,
 * so they step down immediately. A width is never raised here and never
 * exceeds the selected preset.
 */
export function nextAdaptiveState(input: AdaptiveInput): AdaptiveState | null {
  const urgent = input.inferenceMs >= input.urgentBudgetMs
  const slowFrames = urgent ? Math.min(input.slowFrames + 1, input.urgentFrames) : 0
  const canStep =
    urgent
      ? slowFrames >= input.urgentFrames
      : input.inferenceMs >= input.budgetMs && input.now >= input.cooldownUntil
  const changed = (frames: number): AdaptiveState => ({
    width: input.width,
    slowFrames: frames,
    cooldownUntil: input.cooldownUntil,
  })
  if (!canStep) return slowFrames === input.slowFrames ? null : changed(slowFrames)

  const next = input.widths
    .filter((width) => width < input.maxWidth && width < input.width)
    .sort((a, b) => b - a)[0]
  if (next === undefined) {
    return slowFrames === input.slowFrames ? null : changed(slowFrames)
  }
  return {
    width: next,
    slowFrames: 0,
    cooldownUntil: input.now + input.cooldownMs,
  }
}
