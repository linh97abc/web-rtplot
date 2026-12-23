import { nextColorNumber } from '../palette.js'
import { dashOf, type LinePattern } from '../plottables/style.js'
import { BasePlottable, type LegendItem, type NearestHit, type PlottableStyle, type Range } from '../Plottable.js'
import { drawMarkers, type MarkerShape } from '../render/markers.js'
import { FloatBuffer, type Renderer } from '../render/Renderer.js'
import type { View } from '../View.js'
import { LineClipper } from './lineClip.js'

// Shared by all series (they draw one after another, so there is no conflict)
const scratch = new FloatBuffer(1 << 15)
const joins = new FloatBuffer(1 << 10)
const clipper = new LineClipper()

const clampPx = (y: number) => (y < -1e6 ? -1e6 : y > 1e6 ? 1e6 : y)

export interface SeriesStyle extends PlottableStyle {
  lineWidth?: number
  /** Default 'solid' */
  linePattern?: LinePattern
  /** Draw a marker at each sample when zoomed in far enough (default: true) */
  markers?: boolean
  /** Default 'circle' */
  markerShape?: MarkerShape
  /** Diameter in CSS pixels; default: depends on the line width */
  markerSize?: number
  /** Shown value = value × yScale + yOffset */
  yScale?: number
  yOffset?: number
}

/** A run of samples that is drawn as one line; `shift` is added to the position of its samples */
export interface SeriesPart {
  first: number
  end: number
  shift: number
}

/**
 * Base class for every series that is an array of samples with increasing positions.
 * Normally positions run along the X axis and values along the Y axis; `vertical` swaps the two.
 * In this class "x" always means the position and "y" the value; only the code that touches the View swaps.
 *
 * Drawing uses min/max decimation at pixel resolution: however many points are in view,
 * the number of vertices drawn depends only on the size of the plot in pixels.
 */
export abstract class IndexedSeries extends BasePlottable {
  lineWidth: number
  linePattern: LinePattern
  markers: boolean
  markerShape: MarkerShape
  markerSize: number | null
  private _yScale: number
  private _yOffset: number

  constructor(style: SeriesStyle = {}) {
    super(style)
    this.lineWidth = style.lineWidth ?? 1
    this.linePattern = style.linePattern ?? 'solid'
    this.markers = style.markers ?? true
    this.markerShape = style.markerShape ?? 'circle'
    this.markerSize = style.markerSize ?? null
    this._yScale = style.yScale ?? 1
    this._yOffset = style.yOffset ?? 0
  }

  protected defaultName() {
    return `Series ${nextColorNumber()}`
  }

  get yScale() { return this._yScale }
  set yScale(v: number) {
    this._yScale = v
    this.notify()
  }

  get yOffset() { return this._yOffset }
  set yOffset(v: number) {
    this._yOffset = v
    this.notify()
  }

  // ---- provided by subclasses ----
  /** Index of the first sample still available (inclusive) */
  protected abstract firstIndex(): number
  /** Index after the last sample (exclusive) */
  protected abstract endIndex(): number
  protected abstract xAt(i: number): number
  /** Stored value, before yScale and yOffset */
  protected abstract yAt(i: number): number
  /** Smallest index i such that xAt(i) >= x (clamped to [first, end]) */
  protected abstract indexCeil(x: number): number
  /** min/max of the stored values over [a, b); false if there are none */
  protected abstract minMax(a: number, b: number, out: [number, number]): boolean
  /** true → the distance between samples varies */
  protected get uneven() {
    return false
  }
  /** true → positions along the Y axis, values along the X axis */
  get vertical() {
    return false
  }
  /** What is drawn; one run of all samples unless a subclass rearranges them */
  protected parts(): SeriesPart[] {
    return [{ first: this.firstIndex(), end: this.endIndex(), shift: 0 }]
  }

  /** Number of samples currently held */
  get count() {
    return this.endIndex() - this.firstIndex()
  }

  get independent(): 'x' | 'y' {
    return this.vertical ? 'y' : 'x'
  }

  private tmp: [number, number] = [0, 0]

  private valueAt(i: number) {
    return this.yAt(i) * this._yScale + this._yOffset
  }

  /** min/max of the shown values */
  private valueMinMax(a: number, b: number, out: [number, number]): boolean {
    if (!this.minMax(a, b, out)) return false
    const k = this._yScale, o = this._yOffset
    if (k !== 1 || o !== 0) {
      const p = out[0] * k + o, q = out[1] * k + o
      out[0] = k < 0 ? q : p
      out[1] = k < 0 ? p : q
    }
    return true
  }

  // ===================== Ranges =====================

  getXRange(within?: Range, positive = false): Range | null {
    return this.vertical ? this.valueRange(within, positive) : this.positionRange(positive)
  }

  getYRange(within?: Range, positive?: boolean): Range | null
  /** Range of y for x0 ≤ x ≤ x1 */
  getYRange(x0: number, x1: number): Range | null
  getYRange(a?: Range | number, b: boolean | number = false): Range | null {
    const within: Range | undefined = typeof a === 'number' ? [a, Number(b)] : a
    const positive = b === true
    return this.vertical ? this.positionRange(positive) : this.valueRange(within, positive)
  }

  protected positionRange(positive: boolean): Range | null {
    let lo = Infinity, hi = -Infinity
    for (const { first, end, shift } of this.parts()) {
      const a = positive ? Math.max(first, this.indexCeil(Number.MIN_VALUE - shift)) : first
      if (end <= a) continue
      lo = Math.min(lo, this.xAt(a) + shift)
      hi = Math.max(hi, this.xAt(end - 1) + shift)
    }
    return lo <= hi ? [lo, hi] : null
  }

  private valueRange(within: Range | undefined, positive: boolean): Range | null {
    let lo = Infinity, hi = -Infinity
    const parts = this.parts()
    for (const { first, end, shift } of parts) {
      let a = first, b = end
      if (within) {
        // a part next to the view has no line into it
        if (parts.length > 1 && (this.xAt(end - 1) + shift < within[0] || this.xAt(first) + shift > within[1])) continue
        // include 1 extra sample on each side: when zoomed in between 2 samples, the connecting line is still in view
        a = Math.max(a, this.indexCeil(within[0] - shift) - 1)
        b = Math.min(b, this.indexCeil(within[1] - shift) + 1)
      }
      if (b <= a || !this.valueMinMax(a, b, this.tmp)) continue
      let min = this.tmp[0]
      const max = this.tmp[1]
      if (positive && min <= 0) {
        if (max <= 0) continue
        min = this.minPositive(a, b, max)
      }
      if (min < lo) lo = min
      if (max > hi) hi = max
    }
    return lo <= hi ? [lo, hi] : null
  }

  /** Smallest value > 0 over [a, b). Looks at every n-th sample when there are very many. */
  private minPositive(a: number, b: number, hi: number): number {
    let lo = hi
    const step = Math.max(1, Math.floor((b - a) / 200_000))
    for (let i = a; i < b; i += step) {
      const y = this.valueAt(i)
      if (y > 0 && y < lo) lo = y
    }
    return lo
  }

  // ===================== Mouse =====================

  nearest(px: number, py: number, v: View): NearestHit | null {
    // samples within REACH px along the position axis, but at most MAX_SCAN of them
    const REACH = 20 * v.dpr, MAX_SCAN = 4000
    const swap = this.vertical
    const toX = swap ? v.yToPx : v.xToPx, toY = swap ? v.xToPx : v.yToPx, fromPx = swap ? v.pxToY : v.pxToX
    const p = swap ? py : px, q = swap ? px : py
    const xa = fromPx(p - REACH), xb = fromPx(p + REACH), xm = fromPx(p)
    let index = -1, best = Infinity, bestShift = 0
    for (const { first, end, shift } of this.parts()) {
      const mid = this.indexCeil(xm - shift)
      const i0 = Math.max(first, mid - MAX_SCAN / 2, this.indexCeil(Math.min(xa, xb) - shift) - 1)
      const i1 = Math.min(end, mid + MAX_SCAN / 2, this.indexCeil(Math.max(xa, xb) - shift) + 1)
      for (let i = i0; i < i1; i++) {
        const d = Math.hypot(toX(this.xAt(i) + shift) - p, toY(this.valueAt(i)) - q)
        if (d < best) {
          best = d
          index = i
          bestShift = shift
        }
      }
    }
    if (index < 0) return null
    const pos = this.xAt(index) + bestShift, val = this.valueAt(index)
    const x = swap ? val : pos, y = swap ? pos : val
    return { index, x, y, px: v.xToPx(x), py: v.yToPx(y), distance: best }
  }

  pointsIn(x: Range, y: Range): number[] {
    const [p0, p1] = this.vertical ? y : x
    const [q0, q1] = this.vertical ? x : y
    const found: number[] = []
    for (const { first, end, shift } of this.parts()) {
      for (let i = Math.max(first, this.indexCeil(p0 - shift)); i < end && this.xAt(i) + shift <= p1; i++) {
        const value = this.valueAt(i)
        if (value >= q0 && value <= q1) found.push(i)
      }
    }
    return found
  }

  // ===================== Drawing =====================

  /** Dash lengths in pixels, or undefined for a solid line */
  private dash(dpr: number) {
    return dashOf(this.linePattern, this.lineWidth, dpr)
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, line: { color: this.color, width: this.lineWidth, dash: this.dash(1) } }] : []
  }

  draw(r: Renderer, v: View) {
    this.lastDrawnPoints = 0
    const swap = this.vertical
    const xMin = swap ? v.yMin : v.xMin, xMax = swap ? v.yMax : v.xMax
    const visible: { i0: number; i1: number; part: SeriesPart }[] = []
    let n = 0
    for (const part of this.parts()) {
      const { first, end, shift } = part
      // include 1 extra sample on each side so the line runs all the way to the edge
      const i0 = Math.max(first, this.indexCeil(xMin - shift) - 1)
      const i1 = Math.min(end, this.indexCeil(xMax - shift) + 1)
      if (i1 <= i0) continue
      visible.push({ i0, i1, part })
      n += i1 - i0
    }
    // the same method for all parts, so that they look alike
    const few = n <= (swap ? v.height : v.width) * 2
    const path = this.dash(v.dpr) !== undefined || !(swap ? v.linearY : v.linearX)
    for (const { i0, i1, part } of visible) {
      if (few) this.drawSamples(r, v, i0, i1, part.shift)
      else if (path) this.drawColumns(r, v, i0, i1, part.shift)
      else this.drawBars(r, v, i0, i1, part)
    }
  }

  /** Few points: draw every sample directly */
  private drawSamples(r: Renderer, v: View, i0: number, i1: number, shift: number) {
    const swap = this.vertical
    const toX = swap ? v.yToPx : v.xToPx, toY = swap ? v.xToPx : v.yToPx
    const buf = scratch, n = i1 - i0
    buf.reset()
    buf.reserve(n * 2)
    clipper.begin(v)
    for (let i = i0; i < i1; i++) {
      const p = toX(this.xAt(i) + shift), q = toY(this.valueAt(i)) // NaN → break the line
      if (swap) clipper.point(buf, q, p)
      else clipper.point(buf, p, q)
    }
    r.polyline(buf.data, buf.length / 2, this.color, this.lineWidth * v.dpr, this.dash(v.dpr))
    this.lastDrawnPoints += n

    // zoomed in far enough (samples more than 6px or a marker apart) → draw a marker at each sample
    if (!this.markers) return
    const size = (this.markerSize ?? Math.max(3, this.lineWidth * 3)) * v.dpr
    const length = swap ? v.height : v.width
    const spanPx = Math.min(length, Math.abs(toX(this.xAt(i1 - 1) + shift) - toX(this.xAt(i0) + shift)))
    const spacing = Math.max(6 * v.dpr, size + 2 * v.dpr)
    if (n > 3 && spanPx / (n - 1) <= spacing) return
    buf.reset()
    let k = 0
    for (let i = i0; i < i1; i++) {
      const p = toX(this.xAt(i) + shift), q = toY(this.valueAt(i))
      const x = swap ? q : p, y = swap ? p : q
      if (!(x > v.left - size && x < v.left + v.width + size && y > v.top - size && y < v.top + v.height + size)) continue
      buf.push2(x, y)
      k++
    }
    drawMarkers(r, this.markerShape, buf.data, k, this.color, size, Math.max(1, this.lineWidth) * v.dpr)
  }

  /**
   * Many points: group samples into bins and draw 1 bar from min to max per bin.
   * Bins are split by SAMPLE INDEX (aligned to multiples of binSize), not by pixel column.
   * That way, when the X axis slides (streaming/pan), each bin always holds the same samples,
   * so the picture only shifts and does not jitter or distort as column boundaries move every frame.
   * binSize is a power of 2 so it stays the same when the window size changes only slightly.
   * Bars are rounded to whole pixels, so they stay sharp and do not blur or flicker between frames.
   *
   * Unevenly spaced samples: a bin that covers more than a pixel is split further, and bars that do not
   * touch are connected by a line from the last sample of one to the first sample of the next.
   */
  private drawBars(r: Renderer, v: View, i0: number, i1: number, { first, end, shift }: SeriesPart) {
    const swap = this.vertical, uneven = this.uneven
    const toX = swap ? v.yToPx : v.xToPx, toY = swap ? v.xToPx : v.yToPx
    const buf = scratch, out = this.tmp
    buf.reset()
    joins.reset()
    clipper.begin(v)
    const length = swap ? v.height : v.width
    const spanPx = Math.min(length + 2, Math.abs(toX(this.xAt(i1 - 1) + shift) - toX(this.xAt(i0) + shift)))
    const samplesPerPx = (i1 - i0) / Math.max(1, spanPx)
    const binSize = Math.max(1, 2 ** Math.floor(Math.log2(Math.max(1, samplesPerPx))))
    const w = Math.max(1, Math.round(this.lineWidth * v.dpr))
    const half = w / 2
    let count = 0
    // previous bar: position, pixel range along the value axis and index after its last sample
    let prevX = NaN, prevTop = NaN, prevBot = NaN, prevEnd = -1

    const bar = (a: number, e: number) => {
      const xa = toX(this.xAt(a) + shift)
      if (uneven && e - a > 1 && Math.abs(toX(this.xAt(e - 1) + shift) - xa) > 1.5) {
        const mid = a + ((e - a) >> 1)
        bar(a, mid)
        bar(mid, e)
        return
      }
      if (!this.valueMinMax(a, e, out)) {
        prevTop = NaN // only NaN → gap in the line
        return
      }
      const x = Math.round(xa - half)
      const pa = clampPx(toY(out[0])), pb = clampPx(toY(out[1]))
      let top = Math.min(pa, pb), bot = Math.max(pa, pb)
      const curTop = top, curBot = bot
      if (prevTop === prevTop) {
        if (Math.abs(x - prevX) > w) {
          const xp = toX(this.xAt(prevEnd - 1) + shift), yp = toY(this.valueAt(prevEnd - 1)), ya = toY(this.valueAt(a))
          if (swap) clipper.segment(joins, yp, xp, ya, xa)
          else clipper.segment(joins, xp, yp, xa, ya)
        } else {
          // connect to the previous bar: if there is a gap, extend this bar to the nearest edge of the previous one
          if (top > prevBot) top = prevBot
          if (bot < prevTop) bot = prevTop
        }
      }
      prevX = x
      prevTop = curTop
      prevBot = curBot
      prevEnd = e
      const y = Math.round(top - half)
      const h = Math.max(w, Math.round(bot + half) - y)
      if (swap) buf.push4(y, x, h, w)
      else buf.push4(x, y, w, h)
      count++
    }

    for (let b = Math.floor(i0 / binSize) * binSize; b < i1; b += binSize) {
      // whole bins also at the edges of the view, so that they do not change while the view slides
      const a = Math.max(b, first), e = Math.min(b + binSize, end)
      if (e > a) bar(a, e)
    }
    r.rects(buf.data, count, this.color)
    if (joins.length) r.segments(joins.data, joins.length / 4, this.color, this.lineWidth * v.dpr)
    this.lastDrawnPoints += count * 2 + joins.length / 2
  }

  /**
   * Many points on a non-linear axis (the number of samples per pixel varies along it) or with a dashed line
   * (needs a continuous path): take one pixel column at a time and connect its first, lowest, highest and last sample.
   */
  private drawColumns(r: Renderer, v: View, i0: number, i1: number, shift: number) {
    const swap = this.vertical
    const toX = swap ? v.yToPx : v.xToPx, toY = swap ? v.xToPx : v.yToPx, fromPx = swap ? v.pxToY : v.pxToX
    const buf = scratch, out = this.tmp
    buf.reset()
    clipper.begin(v)
    let count = 0
    const add = (p: number, y: number) => {
      const q = clampPx(toY(y))
      if (swap) clipper.point(buf, q, p)
      else clipper.point(buf, p, q)
      count++
    }
    // from the pixel of the lower limit to that of the upper one. Taken from the plot area, not from toX(limits):
    // these are always finite, so the loop below ends whatever the limits are.
    const low = Math.round(swap ? v.top : v.left), high = Math.round(swap ? v.top + v.height : v.left + v.width)
    const forward = swap ? v.yAxis.inverted : !v.xAxis.inverted
    const start = forward ? low : high, stop = forward ? high : low
    const step = forward ? 1 : -1
    let edge = start
    let a = i0
    while (a < i1) {
      edge += step
      // the last column also takes the sample beyond the plot area
      const past = (edge - stop) * step > 0
      const b = past ? i1 : Math.min(i1, this.indexCeil(fromPx(edge) - shift))
      if (b - a <= 4) for (let i = a; i < b; i++) add(toX(this.xAt(i) + shift), this.valueAt(i))
      else {
        const p = toX(this.xAt(a) + shift)
        const ya = this.valueAt(a), yb = this.valueAt(b - 1)
        add(p, ya)
        if (this.valueMinMax(a, b, out)) {
          const lo = out[0], hi = out[1]
          // follow the direction of the signal, so that the path does not go back and forth
          add(p, ya > yb ? hi : lo)
          add(p, ya > yb ? lo : hi)
        }
        add(toX(this.xAt(b - 1) + shift), yb)
      }
      a = Math.max(a, b)
    }
    r.polyline(buf.data, buf.length / 2, this.color, this.lineWidth * v.dpr, this.dash(v.dpr))
    this.lastDrawnPoints += count
  }
}
