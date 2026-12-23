/**
 * Maps data values to "scale space", in which pixels are evenly spaced.
 * forward() must be increasing; the direction on screen is set by Axis.inverted instead.
 */
export interface Scale {
  readonly kind: string
  forward(v: number): number
  inverse(u: number): number
  /** Turn arbitrary limits into valid ones (finite, min < max, inside the domain of the scale, not too close for float64) */
  validLimits(min: number, max: number): [number, number]
}

/** Largest limits, so that max - min and the zoom arithmetic stay finite; on a log axis also the largest exponent */
const MAX_EXPONENT = 300
const HUGE = 10 ** MAX_EXPONENT

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

/**
 * Widen [a, b] around its center to a few hundred distinguishable values. With fewer, pixels would share
 * the same value and zooming out again would be lost in rounding.
 */
function resolvable(a: number, b: number, magnitude: number): [number, number] {
  const least = magnitude * 2 ** -44
  if (b - a >= least) return [a, b]
  const c = a + (b - a) / 2
  return [c - least / 2, c + least / 2]
}

export const linearScale: Scale = {
  kind: 'linear',
  forward: (v) => v,
  inverse: (u) => u,
  validLimits: (min, max) => {
    if (min !== min || max !== max) return [0, 1]
    min = clamp(min, -HUGE, HUGE)
    max = clamp(max, -HUGE, HUGE)
    if (!(max > min)) max = min + 1
    return resolvable(min, max, Math.max(Math.abs(min), Math.abs(max), 1 / HUGE))
  },
}

/** Decades shown below the maximum when the lower limit is not positive */
const LOG_FALLBACK_DECADES = 6

export const log10Scale: Scale = {
  kind: 'log10',
  // values ≤ 0 → -Infinity: below every limit
  forward: (v) => (v > 0 ? Math.log10(v) : v !== v ? NaN : -Infinity),
  // never 0 or Infinity, however far the axis is zoomed out
  inverse: (u) => 10 ** clamp(u, -MAX_EXPONENT, MAX_EXPONENT),
  validLimits: (min, max) => {
    if (!(max > 0)) return [1, 10]
    max = clamp(max, 10 / HUGE, HUGE)
    if (!(min > 0)) min = max / 10 ** LOG_FALLBACK_DECADES
    min = clamp(min, 1 / HUGE, HUGE / 10)
    if (!(max > min)) max = min * 10
    const u0 = Math.log10(min), u1 = Math.log10(max)
    const [a, b] = resolvable(u0, u1, Math.max(Math.abs(u0), Math.abs(u1), 1))
    return a === u0 && b === u1 ? [min, max] : [10 ** a, 10 ** b]
  },
}

export type ScaleName = 'linear' | 'log10'

export function resolveScale(s: ScaleName | Scale): Scale {
  return s === 'linear' ? linearScale : s === 'log10' ? log10Scale : s
}

/** Mapping between data values and device pixels along one axis */
export interface Projection {
  linear: boolean
  toPx(v: number): number
  fromPx(px: number): number
}

const FAR = 1e6
const clampPx = (p: number) => (p < -FAR ? -FAR : p > FAR ? FAR : p)

/** `p0` = pixel of `min`, `p1` = pixel of `max` */
export function createProjection(scale: Scale, min: number, max: number, p0: number, p1: number): Projection {
  if (scale === linearScale) {
    const k = (p1 - p0) / (max - min)
    return { linear: true, toPx: (v) => p0 + (v - min) * k, fromPx: (px) => min + (px - p0) / k }
  }
  const u0 = scale.forward(min)
  const k = (p1 - p0) / (scale.forward(max) - u0)
  return {
    linear: false,
    toPx: (v) => clampPx(p0 + (scale.forward(v) - u0) * k),
    fromPx: (px) => scale.inverse(u0 + (px - p0) / k),
  }
}
