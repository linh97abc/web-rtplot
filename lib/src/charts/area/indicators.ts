/**
 * Simple moving average over the last `period` values. The result has the same length;
 * the first period - 1 values are NaN (drawn as a gap).
 */
export function movingAverage(values: ArrayLike<number>, period: number): Float64Array<ArrayBuffer> {
  return bollingerBands(values, period, 0).middle
}

export interface Bands {
  middle: Float64Array<ArrayBuffer>
  upper: Float64Array<ArrayBuffer>
  lower: Float64Array<ArrayBuffer>
}

/** Moving average plus / minus `deviations` standard deviations (of the same `period` values) */
export function bollingerBands(values: ArrayLike<number>, period = 20, deviations = 2): Bands {
  const n = values.length
  if (!(period >= 1)) throw new Error('period must be at least 1')
  const p = Math.floor(period)
  const middle = new Float64Array(n).fill(NaN), upper = new Float64Array(n).fill(NaN), lower = new Float64Array(n).fill(NaN)
  for (let i = p - 1; i < n; i++) {
    // summed again for each value: a running sum would keep a NaN forever and collect rounding errors
    let sum = 0
    for (let k = i - p + 1; k <= i; k++) sum += values[k]
    const mean = sum / p
    let sq = 0
    if (deviations !== 0) for (let k = i - p + 1; k <= i; k++) sq += (values[k] - mean) ** 2
    const d = Math.sqrt(sq / p) * deviations
    middle[i] = mean
    upper[i] = mean + d
    lower[i] = mean - d
  }
  return { middle, upper, lower }
}
