import type { Range } from '../Plottable.js'
import { IndexedSeries, type SeriesStyle } from './IndexedSeries.js'
import { MinMaxPyramid } from './MinMaxPyramid.js'
import { evenLowerBound, lowerBound } from './search.js'

export interface SignalOptions extends SeriesStyle {
  /** The y data. Prefer Float32Array / Float64Array for large data */
  ys: ArrayLike<number>
  /** Sample rate (samples per x unit). Ignored if xs is given */
  sampleRate?: number
  /** Added to every x; without xs this is the x of the first sample */
  xOffset?: number
  /** Increasing array of x values (for unevenly sampled data) */
  xs?: ArrayLike<number>
  /** Swap the axes: xs along the Y axis, ys along the X axis */
  vertical?: boolean
  /** Only show the samples from minRenderIndex to maxRenderIndex (both inclusive) */
  minRenderIndex?: number
  maxRenderIndex?: number
}

/**
 * Static signal, up to tens of millions of points (similar to ScottPlot Signal / SignalXY).
 * Builds a MinMaxPyramid once; after that each frame reads only a few thousand values.
 * After changing `ys` in place, call update() for the changed part; use setData() to replace the arrays.
 */
export class SignalSeries extends IndexedSeries {
  private _ys: ArrayLike<number>
  private _xs: ArrayLike<number> | null
  private _sampleRate: number
  private _xOffset: number
  private _vertical: boolean
  private _minIndex: number
  private _maxIndex: number
  private pyramid: MinMaxPyramid

  constructor(opts: SignalOptions) {
    super(opts)
    this._ys = opts.ys
    this._xs = opts.xs ?? null
    this._sampleRate = opts.sampleRate ?? 1
    this._xOffset = opts.xOffset ?? 0
    this._vertical = opts.vertical ?? false
    this._minIndex = opts.minRenderIndex ?? 0
    this._maxIndex = opts.maxRenderIndex ?? Infinity
    checkLengths(this._ys, this._xs)
    this.pyramid = new MinMaxPyramid(this._ys)
  }

  get ys() { return this._ys }
  get xs() { return this._xs }

  /** Replace the data. Without `xs` the samples are evenly spaced (see sampleRate). */
  setData(ys: ArrayLike<number>, xs?: ArrayLike<number> | null) {
    checkLengths(ys, xs ?? null)
    this._ys = ys
    this._xs = xs ?? null
    this.pyramid = new MinMaxPyramid(ys)
    this.notify()
  }

  /** Call after changing ys[from..to) (default: everything) and/or xs in place. The cost is proportional to the range. */
  update(from = 0, to = this._ys.length) {
    // a plain array may have changed its length
    if (this._ys.length !== this.pyramid.length) this.setData(this._ys, this._xs)
    else {
      this.pyramid.update(from, to)
      this.notify()
    }
  }

  get sampleRate() { return this._sampleRate }
  set sampleRate(v: number) {
    this._sampleRate = v
    this.notify()
  }

  get xOffset() { return this._xOffset }
  set xOffset(v: number) {
    this._xOffset = v
    this.notify()
  }

  get vertical() { return this._vertical }
  set vertical(v: boolean) {
    this._vertical = v
    this.notify()
  }

  get minRenderIndex() { return this._minIndex }
  set minRenderIndex(v: number) {
    this._minIndex = v
    this.notify()
  }

  /** Inclusive; Infinity = up to the last sample */
  get maxRenderIndex() { return this._maxIndex }
  set maxRenderIndex(v: number) {
    this._maxIndex = v
    this.notify()
  }

  protected get uneven() { return this._xs !== null }

  protected firstIndex() { return Math.max(0, Math.min(this.pyramid.length, Math.ceil(this._minIndex))) }
  protected endIndex() { return Math.max(this.firstIndex(), Math.min(this.pyramid.length, Math.floor(this._maxIndex) + 1)) }
  protected xAt(i: number) { return this._xs ? this._xs[i] + this._xOffset : this._xOffset + i / this._sampleRate }
  protected yAt(i: number) { return this._ys[i] }

  protected indexCeil(x: number) {
    const lo = this.firstIndex(), hi = this.endIndex()
    if (!this._xs) return evenLowerBound(this._xOffset, this._sampleRate, lo, hi, x)
    const xs = this._xs, offset = this._xOffset
    return lowerBound((i) => xs[i] + offset, lo, hi, x)
  }

  protected minMax(a: number, b: number, out: Range) {
    return this.pyramid.query(a, b, out)
  }
}

function checkLengths(ys: ArrayLike<number>, xs: ArrayLike<number> | null) {
  if (xs && xs.length !== ys.length) throw new Error('xs and ys must have the same length')
}
