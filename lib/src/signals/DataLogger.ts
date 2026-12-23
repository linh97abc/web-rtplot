import type { Range } from '../Plottable.js'
import type { SeriesStyle } from './IndexedSeries.js'
import { LiveSeries } from './LiveSeries.js'
import { MinMaxPyramid } from './MinMaxPyramid.js'
import { checkIncreasing, evenLowerBound, lowerBound } from './search.js'
import { FollowMode, FullMode, JumpMode } from './viewModes.js'

const BITS = 15
/** Samples per chunk */
const CHUNK = 1 << BITS

interface Chunk {
  ys: Float32Array | Float64Array
  xs: Float64Array | null
  pyramid: MinMaxPyramid
  /** Samples of this chunk that the pyramid and min/max already include */
  synced: number
  min: number
  max: number
}

export interface DataLoggerOptions extends SeriesStyle {
  /** Samples per x unit. Leave it out to pass the x of every sample to push() */
  sampleRate?: number
  /** Without x values: x of the first sample */
  xOffset?: number
  /** Store values as Float64 (default true). false saves 4 bytes per sample, but keeps only about 7 digits */
  float64?: boolean
}

/**
 * Growing series that keeps every sample (similar to ScottPlot DataLogger); the only limit is memory, about
 * 18 bytes per sample with x values and 10 without. Data is stored in chunks, so adding never copies old data.
 */
export class DataLogger extends LiveSeries {
  /** null → every sample has its own x */
  readonly sampleRate: number | null
  readonly xOffset: number
  private readonly float64: boolean
  private chunks: Chunk[] = []
  private total = 0

  constructor(opts: DataLoggerOptions = {}) {
    super(opts)
    this.sampleRate = opts.sampleRate ?? null
    this.xOffset = opts.xOffset ?? 0
    this.float64 = opts.float64 ?? true
  }

  /**
   * Add one sample or many. `xs` is needed when there is no sampleRate: one x per value, not decreasing;
   * otherwise a RangeError is thrown and nothing is added.
   */
  push(values: number | ArrayLike<number>, xs?: number | ArrayLike<number>) {
    const ys = typeof values === 'number' ? [values] : values
    const px = typeof xs === 'number' ? [xs] : xs
    const len = ys.length
    if (this.sampleRate === null) {
      if (px?.length !== len) throw new Error('A logger without sampleRate needs one x per value')
      checkIncreasing(px, this.total > 0 ? this.latestX : -Infinity)
    } else if (px !== undefined) throw new Error('A logger with a sampleRate computes x itself; leave out sampleRate to pass x values')
    for (let i = 0; i < len;) {
      const k = this.total & (CHUNK - 1)
      if (k === 0) this.chunks.push(this.newChunk())
      const c = this.chunks[this.chunks.length - 1]
      const n = Math.min(CHUNK - k, len - i)
      for (let j = 0; j < n; j++) c.ys[k + j] = ys[i + j]
      if (c.xs) for (let j = 0; j < n; j++) c.xs[k + j] = px![i + j]
      this.total += n
      i += n
    }
    this.notify()
  }

  private newChunk(): Chunk {
    const ys = this.float64 ? new Float64Array(CHUNK) : new Float32Array(CHUNK)
    return {
      ys, xs: this.sampleRate === null ? new Float64Array(CHUNK) : null,
      pyramid: new MinMaxPyramid(ys, false), synced: 0, min: Infinity, max: -Infinity,
    }
  }

  clear() {
    this.chunks = []
    this.total = 0
    this.notify()
  }

  /** x of the newest sample (xOffset if there is none) */
  get latestX() {
    return this.total > 0 ? this.xAt(this.total - 1) : this.xOffset
  }

  /** Always show all data */
  viewFull() {
    this.setViewMode(new FullMode())
  }

  /** Show `window` x units; when the data reaches the end, jump ahead so that `free` (a fraction) of the window is empty */
  viewJump(window: number, free = 0.5) {
    this.setViewMode(new JumpMode(window, free))
  }

  /** Show the newest `window` x units and move along with the data */
  viewSlide(window: number) {
    this.setViewMode(new FollowMode(window))
  }

  protected get uneven() { return this.sampleRate === null }

  protected firstIndex() { return 0 }
  protected endIndex() { return this.total }
  protected xAt(i: number) {
    if (this.sampleRate !== null) return this.xOffset + i / this.sampleRate
    return this.chunks[i >>> BITS].xs![i & (CHUNK - 1)]
  }
  protected yAt(i: number) { return this.chunks[i >>> BITS].ys[i & (CHUNK - 1)] }

  protected indexCeil(x: number) {
    if (this.sampleRate !== null) return evenLowerBound(this.xOffset, this.sampleRate, 0, this.total, x)
    return lowerBound((i) => this.xAt(i), 0, this.total, x)
  }

  protected minMax(a: number, b: number, out: Range) {
    let lo = Infinity, hi = -Infinity
    for (let k = a >>> BITS; k * CHUNK < b; k++) {
      const c = this.chunks[k], base = k * CHUNK
      this.sync(c, Math.min(CHUNK, this.total - base))
      const from = Math.max(0, a - base), to = Math.min(CHUNK, b - base)
      let min = c.min, max = c.max
      if (from > 0 || to < c.synced) {
        if (!c.pyramid.query(from, to, out)) continue
        min = out[0]
        max = out[1]
      }
      if (min < lo) lo = min
      if (max > hi) hi = max
    }
    out[0] = lo
    out[1] = hi
    return lo <= hi
  }

  /** Bring the min/max of a chunk that holds `n` samples up to date */
  private sync(c: Chunk, n: number) {
    if (c.synced === n) return
    c.pyramid.update(c.synced, n)
    const all: Range = [0, 0]
    if (c.pyramid.query(0, n, all)) [c.min, c.max] = all
    c.synced = n
  }
}
