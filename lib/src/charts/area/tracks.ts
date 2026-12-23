/**
 * Move the line in front of track `index` by `by` (all in fractions of the whole). Only the tracks on both sides
 * of the line change; neither becomes smaller than `min`, unless it was already.
 */
export function resizeTracks(sizes: readonly number[], index: number, by: number, min: number): number[] {
  const a = sizes[index - 1], b = sizes[index]
  const low = Math.min(0, min - a), high = Math.max(0, b - min)
  const d = Math.max(low, Math.min(high, by))
  const out = [...sizes]
  out[index - 1] = a + d
  out[index] = b - d
  return out
}
