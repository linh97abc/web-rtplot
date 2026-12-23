/** Smallest i in [lo, hi) with at(i) >= x, or hi if there is none. at() must not decrease. */
export function lowerBound(at: (i: number) => number, lo: number, hi: number, x: number): number {
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (at(mid) < x) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Same for evenly spaced samples at x0 + i / rate. The division can be off by a few samples when x is large
 * (e.g. Unix time with a high sample rate), so the result is corrected against the positions actually used.
 */
export function evenLowerBound(x0: number, rate: number, lo: number, hi: number, x: number): number {
  let i = Math.ceil((x - x0) * rate)
  if (!(i > lo)) i = lo // also NaN
  else if (i > hi) i = hi
  while (i > lo && x0 + (i - 1) / rate >= x) i--
  while (i < hi && x0 + i / rate < x) i++
  return i
}

/**
 * Check that new x values are finite and do not decrease, starting from `last` (the newest one so far).
 * Throws before anything has been stored, so a bad batch leaves the data as it was.
 */
export function checkIncreasing(xs: ArrayLike<number>, last: number) {
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i]
    if (!(x >= last) || x === Infinity) {
      throw new RangeError(`x must be finite and must not decrease: got ${x} after ${last} (nothing was added)`)
    }
    last = x
  }
}
