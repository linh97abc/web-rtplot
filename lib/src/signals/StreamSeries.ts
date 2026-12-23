import type { Range } from '../Plottable.js'
import type { SeriesPart, SeriesStyle } from './IndexedSeries.js'
import { LiveSeries } from './LiveSeries.js'
import { MinMaxPyramid } from './MinMaxPyramid.js'
import { checkIncreasing, evenLowerBound, lowerBound } from './search.js'
import { FollowMode, WipeMode } from './viewModes.js'

export interface StreamOptions extends SeriesStyle {
  /** Maximum number of samples kept in the ring buffer */
  capacity: number
  /** Samples per x unit. Leave it out to pass the x of every sample to push() */
  sampleRate?: number
  /** Without x values: x of the first sample */
  xOffset?: number
  /** Store values as Float64 instead of Float32 (twice the memory; for more than about 7 significant digits) */
  float64?: boolean
}

export interface WipeOptions {
  /** Empty space in front of the write position, as a fraction of the window (default 0.03) */
  gap?: number
}

/**
 * Streaming signal with a fixed-size ring buffer (similar to ScottPlot DataStreamer).
 * push() is very cheap; the oldest samples are overwritten when full. Plot redraws on the next frame.
 */
export class StreamSeries extends LiveSeries {
  readonly capacity: number
  /** null → every sample has its own x */
  readonly sampleRate: number | null
  readonly xOffset: number
  private buf: Float32Array | Float64Array
  private xBuf: Float64Array | null
  /** min/max over the slots of the ring buffer */
  private pyramid: MinMaxPyramid
  /** Total number of samples pushed so far (global index) */
  private total = 0
  /** The pyramid is up to date for samples before this one; the rest is added when it is needed */
  private synced = 0
  private wipe: { window: number; gap: number } | null = null

  constructor(opts: StreamOptions) {
    super(opts)
    this.capacity = Math.max(1, Math.floor(opts.capacity))
    this.sampleRate = opts.sampleRate ?? null
    this.xOffset = opts.xOffset ?? 0
    this.buf = opts.float64 ? new Float64Array(this.capacity) : new Float32Array(this.capacity)
    this.xBuf = this.sampleRate === null ? new Float64Array(this.capacity) : null
    this.pyramid = new MinMaxPyramid(this.buf, false)
  }

  /**
   * Add one sample or many. `xs` is needed when there is no sampleRate: one x per value, not decreasing;
   * otherwise a RangeError is thrown and nothing is added.
   */
  push(values: number | ArrayLike<number>, xs?: number | ArrayLike<number>) {
    const ys = typeof values === 'number' ? [values] : values
    const len = ys.length, cap = this.capacity
    const start = len > cap ? len - cap : 0
    if (this.xBuf) {
      const px = typeof xs === 'number' ? [xs] : xs
      if (px?.length !== len) throw new Error('A stream without sampleRate needs one x per value')
      checkIncreasing(px, this.total > 0 ? this.latestX : -Infinity)
      for (let i = start; i < len; i++) this.xBuf[(this.total + i) % cap] = px[i]
    } else if (xs !== undefined) throw new Error('A stream with a sampleRate computes x itself; leave out sampleRate to pass x values')
    const buf = this.buf
    for (let i = start, k = (this.total + start) % cap; i < len; i++) {
      buf[k] = ys[i]
      if (++k === cap) k = 0
    }
    this.total += len
    this.notify()
  }

  clear() {
    this.total = 0
    this.synced = 0
    this.notify()
  }

  /** x of the newest sample (xOffset if there is none) */
  get latestX() {
    return this.total > 0 ? this.xAt(this.total - 1) : this.xOffset
  }

  /** Show the newest `window` x units and scroll with the data */
  viewScroll(window: number) {
    this.wipe = null
    this.setViewMode(new FollowMode(window))
  }

  /**
   * Like an oscilloscope or ECG monitor: the axis stays at xOffset … xOffset + window, and new samples
   * overwrite the old ones from left to right, with a gap in front of the write position.
   */
  viewWipe(window: number, opts: WipeOptions = {}) {
    if (!(window > 0)) throw new RangeError('window must be > 0')
    this.wipe = { window, gap: opts.gap ?? 0.03 }
    this.setViewMode(new WipeMode())
  }

  protected parts(): SeriesPart[] {
    if (!this.wipe || this.total === 0) return super.parts()
    const { window, gap } = this.wipe
    const latest = this.latestX
    const start = this.xOffset + Math.floor((latest - this.xOffset) / window) * window // of the current sweep
    const split = this.indexCeil(start)
    const old = this.indexCeil(latest - window * (1 - gap))
    const shift = this.xOffset - start
    const parts = [{ first: split, end: this.total, shift }]
    if (old < split) parts.push({ first: old, end: split, shift: shift + window })
    return parts
  }

  protected positionRange(positive: boolean): Range | null {
    if (!this.wipe) return super.positionRange(positive)
    return [this.xOffset, this.xOffset + this.wipe.window]
  }

  protected get uneven() { return this.xBuf !== null }

  protected firstIndex() { return Math.max(0, this.total - this.capacity) }
  protected endIndex() { return this.total }
  protected xAt(i: number) { return this.xBuf ? this.xBuf[i % this.capacity] : this.xOffset + i / this.sampleRate! }
  protected yAt(i: number) { return this.buf[i % this.capacity] }

  protected indexCeil(x: number) {
    const f = this.firstIndex(), e = this.total, xs = this.xBuf, cap = this.capacity
    if (!xs) return evenLowerBound(this.xOffset, this.sampleRate!, f, e, x)
    return lowerBound((i) => xs[i % cap], f, e, x)
  }

  protected minMax(a: number, b: number, out: Range) {
    if (b <= a) return false
    const cap = this.capacity
    if (this.synced < this.total) {
      this.eachRun(Math.max(this.synced, this.firstIndex()), this.total, (s, e) => this.pyramid.update(s, e))
      this.synced = this.total
    }
    const s = a % cap
    if (s + (b - a) <= cap) return this.pyramid.query(s, s + (b - a), out)
    // wraps around the end of the ring buffer
    const p = this.pyramid.query(s, cap, out)
    const lo = out[0], hi = out[1]
    const q = this.pyramid.query(0, s + (b - a) - cap, out)
    if (p) {
      out[0] = q ? Math.min(lo, out[0]) : lo
      out[1] = q ? Math.max(hi, out[1]) : hi
    }
    return p || q
  }

  /** Call fn for the 1 or 2 contiguous runs of slots that hold the samples [a, b) */
  private eachRun(a: number, b: number, fn: (from: number, to: number) => void) {
    const cap = this.capacity, s = a % cap, e = s + (b - a)
    fn(s, Math.min(cap, e))
    if (e > cap) fn(0, e - cap)
  }
}
