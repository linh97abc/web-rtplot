import { BasePlottable, type PlottableStyle, type Range } from '../../Plottable.js'
import { parseColor, type FloatBuffer } from '../../render/Renderer.js'
import type { View } from '../../View.js'

export interface OrientedStyle extends PlottableStyle {
  /** false (default): values go up; true: values go to the right and the items are stacked along y */
  horizontal?: boolean
}

/**
 * Base class for charts with items at positions along one axis and their values along the other.
 * Subclasses work with positions and values; which of them is x follows from `horizontal`.
 */
export abstract class OrientedPlottable extends BasePlottable {
  readonly horizontal: boolean

  constructor(style: OrientedStyle) {
    super(style)
    this.horizontal = style.horizontal ?? false
  }

  get independent(): 'x' | 'y' {
    return this.horizontal ? 'y' : 'x'
  }

  protected abstract positionRange(positive: boolean): Range | null
  /** @param within positions in view (undefined = all) */
  protected abstract valueRange(within: Range | undefined, positive: boolean): Range | null

  getXRange(within?: Range, positive = false): Range | null {
    return this.horizontal ? this.valueRange(within, positive) : this.positionRange(positive)
  }
  getYRange(within?: Range, positive = false): Range | null {
    return this.horizontal ? this.positionRange(positive) : this.valueRange(within, positive)
  }

  /** Space around the data when auto-scaling, as fractions of the range */
  protected setPadding(position: number, value: [number, number]) {
    this.paddingX = this.horizontal ? value : position
    this.paddingY = this.horizontal ? position : value
  }
}

/** Collects the range of values; on a log axis only what is > 0 counts */
export class RangeBuilder {
  private lo = Infinity
  private hi = -Infinity
  private positive: boolean

  constructor(positive = false) {
    this.positive = positive
  }

  add(v: number) {
    if (!isFinite(v) || (this.positive && v <= 0)) return
    if (v < this.lo) this.lo = v
    if (v > this.hi) this.hi = v
  }

  get range(): Range | null {
    return this.lo <= this.hi ? [this.lo, this.hi] : null
  }
}

/** Lower limit for bars on a log axis: the power of 10 below the smallest value, so that every bar is visible */
export function logBaseline(min: number): number {
  return 10 ** Math.floor(Math.log10(min) - 0.1)
}

/** Maps (position, value) to pixels. Results are limited to slightly outside the plot area. */
export class Frame {
  readonly v: View
  readonly horizontal: boolean
  /** +1 if larger values have larger pixel coordinates, otherwise -1 */
  readonly valueDir: 1 | -1
  private loP: number
  private hiP: number
  private loV: number
  private hiV: number

  constructor(v: View, horizontal: boolean) {
    this.v = v
    this.horizontal = horizontal
    // far enough that borders and round ends stay out of sight
    const m = 50 * v.dpr
    const x: Range = [v.left - m, v.left + v.width + m], y: Range = [v.top - m, v.top + v.height + m]
    ;[this.loP, this.hiP] = horizontal ? y : x
    ;[this.loV, this.hiV] = horizontal ? x : y
    this.valueDir = horizontal ? (v.xToPx(v.xMax) > v.xToPx(v.xMin) ? 1 : -1) : v.yToPx(v.yMax) > v.yToPx(v.yMin) ? 1 : -1
  }

  /** Without the limits: for distances, and for points that are connected by sloping lines */
  exactPos(p: number): number {
    return this.horizontal ? this.v.yToPx(p) : this.v.xToPx(p)
  }
  exactVal(value: number): number {
    return this.horizontal ? this.v.xToPx(value) : this.v.yToPx(value)
  }

  pos(p: number): number {
    const q = this.exactPos(p)
    return q < this.loP ? this.loP : q > this.hiP ? this.hiP : q
  }

  val(value: number): number {
    const q = this.exactVal(value)
    return q < this.loV ? this.loV : q > this.hiV ? this.hiV : q
  }

  /** Pixel in the middle of the part of a bar that is in view, or null if there is none */
  visibleCenter(from: number, to: number): number | null {
    const m = 50 * this.v.dpr, lo = this.loV + m, hi = this.hiV - m
    const a = this.val(from), b = this.val(to)
    if (Math.max(a, b) < lo || Math.min(a, b) > hi) return null
    const cut = (q: number) => Math.max(lo, Math.min(hi, q))
    return (cut(a) + cut(b)) / 2
  }

  /** Is anything between these two position pixels in view? */
  visible(p0: number, p1: number): boolean {
    return Math.max(p0, p1) > this.loP && Math.min(p0, p1) < this.hiP
  }

  /** Append the rectangle between 2 position pixels and 2 value pixels, given in any order */
  rect(buf: FloatBuffer, p0: number, p1: number, v0: number, v1: number) {
    const p = Math.min(p0, p1), dp = Math.abs(p1 - p0), q = Math.min(v0, v1), dv = Math.abs(v1 - v0)
    if (this.horizontal) buf.push4(q, p, dv, dp)
    else buf.push4(p, q, dp, dv)
  }

  /** Append the outline of that rectangle as 4 thin rectangles inside it */
  outline(buf: FloatBuffer, p0: number, p1: number, v0: number, v1: number, width: number) {
    const pa = Math.min(p0, p1), pb = Math.max(p0, p1), va = Math.min(v0, v1), vb = Math.max(v0, v1)
    const wp = Math.min(width, pb - pa), wv = Math.min(width, vb - va)
    this.rect(buf, pa, pb, va, va + wv)
    this.rect(buf, pa, pb, vb - wv, vb)
    this.rect(buf, pa, pa + wp, va + wv, vb - wv)
    this.rect(buf, pb - wp, pb, va + wv, vb - wv)
  }

  segment(buf: FloatBuffer, p0: number, v0: number, p1: number, v1: number) {
    if (this.horizontal) buf.push4(v0, p0, v1, p1)
    else buf.push4(p0, v0, p1, v1)
  }

  /**
   * Cut a line at the limits. Moving its points there one by one (as pos() and val() do) would change the
   * slope of the parts in view. `ps` and `vs` are exact pixels with increasing or decreasing `ps`;
   * calls `emit` with the points of the cut line. Parts beyond the value limits run along the limit,
   * so the result can also be filled.
   */
  cutLine(ps: ArrayLike<number>, vs: ArrayLike<number>, emit: (p: number, value: number) => void) {
    const clamp = (q: number) => Math.max(this.loV, Math.min(this.hiV, q))
    let first = true
    for (let i = 1; i < ps.length; i++) {
      const p0 = ps[i - 1], v0 = vs[i - 1], dp = ps[i] - p0, dv = vs[i] - v0
      // part of the segment inside the position limits, as fractions of its length
      let t0 = 0, t1 = 1
      if (dp !== 0) {
        const a = (this.loP - p0) / dp, b = (this.hiP - p0) / dp
        t0 = Math.max(t0, Math.min(a, b))
        t1 = Math.min(t1, Math.max(a, b))
      } else if (p0 < this.loP || p0 > this.hiP) continue
      if (!(t0 <= t1)) continue
      const cuts = [t0]
      if (dv !== 0) for (const t of [(this.loV - v0) / dv, (this.hiV - v0) / dv].sort((a, b) => a - b)) if (t > t0 && t < t1) cuts.push(t)
      cuts.push(t1)
      for (const t of first ? cuts : cuts.slice(1)) emit(t === 1 ? ps[i] : p0 + dp * t, clamp(t === 1 ? vs[i] : v0 + dv * t))
      first = false
    }
  }

  point(buf: FloatBuffer, p: number, value: number) {
    if (this.horizontal) buf.push2(value, p)
    else buf.push2(p, value)
  }
}

/** One value for all items or one per item */
export type PerItem = number | ArrayLike<number>

export const itemAt = (v: PerItem, i: number) => (typeof v === 'number' ? v : v[i])

/** Size of errors: the same on both sides, or separate ones below and above */
export type ErrorValues = PerItem | { low: PerItem; high: PerItem }

export function errorAt(e: ErrorValues | null, i: number): [number, number] {
  if (e === null) return [0, 0]
  const [lo, hi] = typeof e === 'object' && 'low' in e ? [itemAt(e.low, i), itemAt(e.high, i)] : [itemAt(e, i), itemAt(e, i)]
  return [Math.abs(lo) || 0, Math.abs(hi) || 0] // missing or NaN → no error
}

// ---- colors ----

export function withAlpha(color: string, alpha: number): string {
  const [r, g, b, a] = parseColor(color)
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a * alpha})`
}

/** Black or white, whichever is easier to read on this color */
export function contrastColor(color: string): string {
  const [r, g, b] = parseColor(color)
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.6 ? '#000000' : '#ffffff'
}

/** Colors as RGBA bytes for Renderer.rects and dots */
export function writeColor(out: Uint8Array, i: number, color: string) {
  const c = parseColor(color)
  for (let k = 0; k < 4; k++) out[i * 4 + k] = Math.round(c[k] * 255)
}

/** Positions 0, 1, 2... if none are given */
export function positionsOr(positions: ArrayLike<number> | undefined, n: number): ArrayLike<number> {
  if (!positions) return Float64Array.from({ length: n }, (_, i) => i)
  if (positions.length !== n) throw new Error('there must be one position per item')
  return positions
}
