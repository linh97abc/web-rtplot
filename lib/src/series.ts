import { MinMaxPyramid } from './MinMaxPyramid.js'
import { FloatBuffer, type Renderer } from './render/Renderer.js'

/** Vertex buffer shared by all series (they draw one after another, so there is no conflict) */
const scratch = new FloatBuffer(1 << 15)

/** Describes the drawing area. All pixel coordinates are device pixels (already multiplied by devicePixelRatio). */
export interface View {
  xMin: number
  xMax: number
  yMin: number
  yMax: number
  left: number
  top: number
  width: number
  height: number
  dpr: number
  xToPx(x: number): number
  yToPx(y: number): number
  pxToX(px: number): number
}

export interface SeriesStyle {
  name?: string
  color?: string
  lineWidth?: number
  visible?: boolean
  /** Draw a dot at each sample when zoomed in far enough (default: true) */
  markers?: boolean
}

const PALETTE = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#17becf', '#bcbd22', '#7f7f7f']
let paletteIndex = 0

/**
 * Base class for every series that is an array of samples with increasing x.
 * Drawing uses min/max decimation at pixel resolution: however many points are in view,
 * the number of vertices drawn is at most ≈ 2 × the plot width in pixels.
 */
export abstract class IndexedSeries {
  name: string
  color: string
  lineWidth: number
  markers: boolean
  private _visible: boolean
  /** Callback set by Plot so it is told when a redraw is needed */
  onChange: (() => void) | null = null
  /** Number of vertices drawn in the last frame (for stats) */
  lastDrawnPoints = 0

  constructor(style: SeriesStyle = {}) {
    this.name = style.name ?? `Series ${paletteIndex + 1}`
    this.color = style.color ?? PALETTE[paletteIndex++ % PALETTE.length]
    this.lineWidth = style.lineWidth ?? 1
    this.markers = style.markers ?? true
    this._visible = style.visible ?? true
  }

  get visible() {
    return this._visible
  }
  set visible(v: boolean) {
    if (v === this._visible) return
    this._visible = v
    this.notify()
  }

  protected notify() {
    this.onChange?.()
  }

  // ---- provided by subclasses ----
  /** Index of the first sample still available (inclusive) */
  protected abstract firstIndex(): number
  /** Index after the last sample (exclusive) */
  protected abstract endIndex(): number
  protected abstract xAt(i: number): number
  protected abstract yAt(i: number): number
  /** Smallest index i such that xAt(i) >= x (clamped to [first, end]) */
  protected abstract indexCeil(x: number): number
  /** min/max of y over [a, b) */
  protected abstract minMax(a: number, b: number, out: [number, number]): boolean

  /** Number of samples currently held */
  get count() {
    return this.endIndex() - this.firstIndex()
  }

  getXRange(): [number, number] | null {
    const a = this.firstIndex(), b = this.endIndex()
    if (b <= a) return null
    return [this.xAt(a), this.xAt(b - 1)]
  }

  private tmp: [number, number] = [0, 0]

  getYRange(x0: number, x1: number): [number, number] | null {
    // include 1 extra sample on each side: when zoomed in between 2 samples, the connecting line is still in view
    const a = Math.max(this.firstIndex(), this.indexCeil(x0) - 1)
    const b = Math.min(this.endIndex(), this.indexCeil(x1) + 1)
    if (!this.minMax(a, b, this.tmp)) return null
    return [this.tmp[0], this.tmp[1]]
  }

  draw(r: Renderer, v: View) {
    this.lastDrawnPoints = 0
    const first = this.firstIndex(), end = this.endIndex()
    if (end <= first) return
    // include 1 extra sample on each side so the line runs all the way to the edge
    const i0 = Math.max(first, this.indexCeil(v.xMin) - 1)
    const i1 = Math.min(end, this.indexCeil(v.xMax) + 1)
    const n = i1 - i0
    if (n <= 0) return
    const clampY = (y: number) => (y < -1e6 ? -1e6 : y > 1e6 ? 1e6 : y)
    const buf = scratch
    buf.reset()

    if (n <= v.width * 2) {
      // ---- few points: draw every sample directly ----
      buf.reserve(n * 2)
      for (let i = i0; i < i1; i++) {
        const y = this.yAt(i)
        buf.push2(v.xToPx(this.xAt(i)), y !== y ? NaN : clampY(v.yToPx(y))) // NaN → break the line
      }
      r.polyline(buf.data, n, this.color, this.lineWidth * v.dpr)
      this.lastDrawnPoints = n
      // zoomed in far enough (samples more than 6px apart) → draw a dot at each sample
      const spanPx = v.xToPx(this.xAt(i1 - 1)) - v.xToPx(this.xAt(i0))
      if (this.markers && n > 1 && spanPx / (n - 1) > 6 * v.dpr) {
        let k = 0
        const d = buf.data
        for (let i = 0; i < n; i++) {
          if (d[i * 2 + 1] !== d[i * 2 + 1]) continue
          d[k * 2] = d[i * 2]
          d[k * 2 + 1] = d[i * 2 + 1]
          k++
        }
        r.dots(d, k, this.color, Math.max(1.5, this.lineWidth * 1.5) * v.dpr)
      }
      return
    }

    // ---- many points: group samples into bins and draw 1 vertical bar from min to max per bin ----
    // Bins are split by SAMPLE INDEX (aligned to multiples of binSize), not by pixel column.
    // That way, when the X axis slides (streaming/pan), each bin always holds the same samples,
    // so the picture only shifts and does not jitter or distort as column boundaries move every frame.
    // binSize is a power of 2 so it stays the same when the window size changes only slightly.
    // Bars are rounded to whole pixels, so they stay sharp and do not blur or flicker between frames.
    const out = this.tmp
    const samplesPerPx = n / Math.max(1, v.xToPx(this.xAt(i1 - 1)) - v.xToPx(this.xAt(i0)))
    const binSize = Math.max(1, 2 ** Math.floor(Math.log2(Math.max(1, samplesPerPx))))
    const w = Math.max(1, Math.round(this.lineWidth * v.dpr))
    const half = w / 2
    let count = 0
    let prevTop = NaN, prevBot = NaN // pixel coordinates of the previous bar
    for (let b = Math.floor(i0 / binSize) * binSize; b < i1; b += binSize) {
      const a = Math.max(b, first)
      const e = Math.min(b + binSize, end)
      if (e <= a || !this.minMax(a, e, out)) continue
      const x = Math.round(v.xToPx(this.xAt(a)) - half)
      let top = clampY(v.yToPx(out[1]))
      let bot = clampY(v.yToPx(out[0]))
      // connect to the previous bar: if there is a gap, extend this bar to the nearest edge of the previous one
      const curTop = top, curBot = bot
      if (prevTop === prevTop) {
        if (top > prevBot) top = prevBot
        if (bot < prevTop) bot = prevTop
      }
      prevTop = curTop
      prevBot = curBot
      const y = Math.round(top - half)
      buf.push4(x, y, w, Math.max(w, Math.round(bot + half) - y))
      count++
    }
    r.rects(buf.data, count, this.color)
    this.lastDrawnPoints = count * 2
  }
}

export interface SignalOptions extends SeriesStyle {
  /** The y data. Prefer Float32Array / Float64Array for large data */
  ys: ArrayLike<number>
  /** Sample rate (samples per x unit). Ignored if xs is given */
  sampleRate?: number
  /** x of the first sample (when using sampleRate) */
  xOffset?: number
  /** Increasing array of x values (for unevenly sampled data) */
  xs?: ArrayLike<number>
}

/**
 * Static signal, up to tens of millions of points (similar to ScottPlot Signal / SignalXY).
 * Builds a MinMaxPyramid once; after that each frame reads only a few thousand values.
 */
export class SignalSeries extends IndexedSeries {
  readonly ys: ArrayLike<number>
  readonly xs: ArrayLike<number> | null
  readonly sampleRate: number
  readonly xOffset: number
  private pyramid: MinMaxPyramid

  constructor(opts: SignalOptions) {
    super(opts)
    this.ys = opts.ys
    this.xs = opts.xs ?? null
    this.sampleRate = opts.sampleRate ?? 1
    this.xOffset = opts.xOffset ?? 0
    if (this.xs && this.xs.length !== this.ys.length) throw new Error('xs and ys must have the same length')
    this.pyramid = new MinMaxPyramid(this.ys)
  }

  protected firstIndex() { return 0 }
  protected endIndex() { return this.ys.length }
  protected xAt(i: number) { return this.xs ? this.xs[i] : this.xOffset + i / this.sampleRate }
  protected yAt(i: number) { return this.ys[i] }

  protected indexCeil(x: number) {
    const n = this.ys.length
    if (!this.xs) {
      const i = Math.ceil((x - this.xOffset) * this.sampleRate - 1e-9)
      return i < 0 ? 0 : i > n ? n : i
    }
    // binary search
    let lo = 0, hi = n
    const xs = this.xs
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (xs[mid] < x) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  protected minMax(a: number, b: number, out: [number, number]) {
    return this.pyramid.query(a, b, out)
  }
}

export interface StreamOptions extends SeriesStyle {
  /** Maximum number of samples kept in the ring buffer */
  capacity: number
  sampleRate: number
  xOffset?: number
}

/**
 * Streaming signal with a fixed-size ring buffer (similar to ScottPlot DataStreamer/DataLogger).
 * push() is very cheap; the oldest samples are overwritten when full. Plot redraws on the next frame.
 */
export class StreamSeries extends IndexedSeries {
  readonly capacity: number
  readonly sampleRate: number
  readonly xOffset: number
  private buf: Float32Array
  /** Total number of samples pushed so far (global index) */
  private total = 0

  constructor(opts: StreamOptions) {
    super(opts)
    this.capacity = opts.capacity
    this.sampleRate = opts.sampleRate
    this.xOffset = opts.xOffset ?? 0
    this.buf = new Float32Array(opts.capacity)
  }

  push(values: number | ArrayLike<number>) {
    const cap = this.capacity, buf = this.buf
    if (typeof values === 'number') {
      buf[this.total % cap] = values
      this.total++
    } else {
      const len = values.length
      const start = len > cap ? len - cap : 0
      if (start > 0) this.total += start
      for (let i = start; i < len; i++) {
        buf[this.total % cap] = values[i]
        this.total++
      }
    }
    this.notify()
  }

  clear() {
    this.total = 0
    this.notify()
  }

  /** x of the newest sample */
  get latestX() {
    return this.total > 0 ? this.xAt(this.total - 1) : this.xOffset
  }

  protected firstIndex() { return Math.max(0, this.total - this.capacity) }
  protected endIndex() { return this.total }
  protected xAt(i: number) { return this.xOffset + i / this.sampleRate }
  protected yAt(i: number) { return this.buf[i % this.capacity] }

  protected indexCeil(x: number) {
    const i = Math.ceil((x - this.xOffset) * this.sampleRate - 1e-9)
    const f = this.firstIndex(), e = this.total
    return i < f ? f : i > e ? e : i
  }

  protected minMax(a: number, b: number, out: [number, number]) {
    if (b <= a) return false
    const cap = this.capacity, buf = this.buf
    let lo = Infinity, hi = -Infinity
    // walk the ring buffer as 2 contiguous segments
    let s = a % cap
    let remaining = b - a
    while (remaining > 0) {
      const run = Math.min(remaining, cap - s)
      for (let i = s, e = s + run; i < e; i++) {
        const v = buf[i]
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
      remaining -= run
      s = 0
    }
    out[0] = lo
    out[1] = hi
    return lo <= hi
  }
}

export type Series = IndexedSeries
