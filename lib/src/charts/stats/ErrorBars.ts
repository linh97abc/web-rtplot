import { BasePlottable, type LegendItem, type NearestHit, type PlottableStyle, type Range } from '../../Plottable.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { errorMark } from './BarPlot.js'
import { errorAt, Frame, OrientedPlottable, positionsOr, RangeBuilder, itemAt, logBaseline, type ErrorValues, type OrientedStyle, type PerItem } from './oriented.js'

export interface ErrorBarsOptions extends PlottableStyle {
  xs: ArrayLike<number>
  ys: ArrayLike<number>
  /** One number, one per point, or { low, high } for different sizes on both sides */
  xErrors?: ErrorValues
  yErrors?: ErrorValues
  /** Length of the caps to each side in CSS pixels (default 4, 0 = none) */
  capSize?: number
  lineWidth?: number
  /** Radius of a dot at each point in CSS pixels; default 0, for use on top of a scatter plot */
  pointSize?: number
}

const segs = new FloatBuffer(1024)
const dots = new FloatBuffer(512)

/** Error bars at free positions (for those on bars see BarOptions.errors) */
export class ErrorBars extends BasePlottable {
  xs: ArrayLike<number>
  ys: ArrayLike<number>
  xErrors: ErrorValues | null
  yErrors: ErrorValues | null
  capSize: number
  lineWidth: number
  pointSize: number

  constructor(opts: ErrorBarsOptions) {
    super(opts)
    if (opts.xs.length !== opts.ys.length) throw new Error('xs and ys must have the same length')
    this.xs = opts.xs
    this.ys = opts.ys
    this.xErrors = opts.xErrors ?? null
    this.yErrors = opts.yErrors ?? null
    this.capSize = opts.capSize ?? 4
    this.lineWidth = opts.lineWidth ?? 1.5
    this.pointSize = opts.pointSize ?? 0
    this.paddingX = 0.05
  }

  get count() {
    return this.xs.length
  }

  /** Redraw after changing the data or the style */
  update() {
    this.notify()
  }

  private range(of: ArrayLike<number>, errors: ErrorValues | null, other: ArrayLike<number>, within?: Range, positive?: boolean) {
    const r = new RangeBuilder(positive)
    for (let i = 0; i < of.length; i++) {
      if (within && !(other[i] >= within[0] && other[i] <= within[1])) continue
      const [lo, hi] = errorAt(errors, i)
      r.add(of[i])
      r.add(of[i] - lo)
      r.add(of[i] + hi)
    }
    return r.range
  }

  getXRange(within?: Range, positive?: boolean) {
    return this.range(this.xs, this.xErrors, this.ys, within, positive)
  }
  getYRange(within?: Range, positive?: boolean) {
    return this.range(this.ys, this.yErrors, this.xs, within, positive)
  }

  draw(r: Renderer, v: View) {
    const vertical = new Frame(v, false), horizontal = new Frame(v, true), cap = this.capSize * v.dpr
    segs.reset()
    dots.reset()
    let n = 0
    for (let i = 0; i < this.xs.length; i++) {
      const x = this.xs[i], y = this.ys[i]
      if (x !== x || y !== y) continue
      const px = vertical.pos(x), py = horizontal.pos(y)
      n++
      if (this.yErrors !== null) {
        const [lo, hi] = errorAt(this.yErrors, i)
        if (lo + hi > 0) errorMark(vertical, segs, px, vertical.val(y - lo), vertical.val(y + hi), cap)
      }
      if (this.xErrors !== null) {
        const [lo, hi] = errorAt(this.xErrors, i)
        if (lo + hi > 0) errorMark(horizontal, segs, py, horizontal.val(x - lo), horizontal.val(x + hi), cap)
      }
      if (this.pointSize > 0) dots.push2(px, py)
    }
    r.segments(segs.data, segs.length / 4, this.color, this.lineWidth * v.dpr)
    if (dots.length) r.dots(dots.data, dots.length / 2, this.color, this.pointSize * v.dpr)
    this.lastDrawnPoints = n
  }

  nearest(px: number, py: number, v: View): NearestHit | null {
    return nearestPoint(px, py, this.xs, this.ys, v)
  }
}

function nearestPoint(px: number, py: number, xs: ArrayLike<number>, ys: ArrayLike<number>, v: View): NearestHit | null {
  let best: NearestHit | null = null
  for (let i = 0; i < xs.length; i++) {
    const sx = v.xToPx(xs[i]), sy = v.yToPx(ys[i]), distance = Math.hypot(sx - px, sy - py)
    if (distance < (best?.distance ?? Infinity)) best = { index: i, x: xs[i], y: ys[i], px: sx, py: sy, distance }
  }
  return best
}

// ---- lollipop ----

export interface LollipopOptions extends OrientedStyle {
  values: ArrayLike<number>
  /** Default 0, 1, 2... */
  positions?: ArrayLike<number>
  /** Where the stems start (default 0) */
  bases?: PerItem
  lineWidth?: number
  /** Radius of the dots in CSS pixels (default 5) */
  pointSize?: number
}

/** A dot at each value, connected to the baseline by a thin line */
export class LollipopPlot extends OrientedPlottable {
  values: ArrayLike<number>
  positions: ArrayLike<number>
  bases: PerItem
  lineWidth: number
  pointSize: number

  constructor(opts: LollipopOptions) {
    super(opts)
    this.values = opts.values
    this.positions = positionsOr(opts.positions, opts.values.length)
    this.bases = opts.bases ?? 0
    this.lineWidth = opts.lineWidth ?? 1.5
    this.pointSize = opts.pointSize ?? 5
    this.update()
  }

  get count() {
    return this.values.length
  }

  /** Redraw after changing the data or the style */
  update() {
    let up = false, down = false
    for (let i = 0; i < this.values.length; i++) {
      const b = itemAt(this.bases, i)
      if (this.values[i] > b || b > 0) up = true
      if (this.values[i] < b || b < 0) down = true
    }
    this.setPadding(0.05, [down ? 0.08 : 0, up ? 0.08 : 0])
    this.notify()
  }

  protected positionRange(): Range | null {
    const r = new RangeBuilder()
    for (let i = 0; i < this.positions.length; i++) r.add(this.positions[i])
    return r.range
  }

  protected valueRange(within: Range | undefined, positive: boolean): Range | null {
    const r = new RangeBuilder(positive)
    for (let i = 0; i < this.values.length; i++) {
      const p = this.positions[i]
      if (within && !(p >= within[0] && p <= within[1])) continue
      r.add(this.values[i])
      r.add(itemAt(this.bases, i))
    }
    const q = r.range
    return q && positive ? [logBaseline(q[0]), q[1]] : q
  }

  draw(r: Renderer, v: View) {
    const f = new Frame(v, this.horizontal)
    segs.reset()
    dots.reset()
    for (let i = 0; i < this.values.length; i++) {
      const p = f.pos(this.positions[i]), end = f.val(this.values[i]), base = f.val(itemAt(this.bases, i))
      if (p !== p || end !== end || base !== base || !f.visible(p, p)) continue
      f.segment(segs, p, base, p, end)
      f.point(dots, p, end)
    }
    r.segments(segs.data, segs.length / 4, this.color, this.lineWidth * v.dpr)
    r.dots(dots.data, dots.length / 2, this.color, this.pointSize * v.dpr)
    this.lastDrawnPoints = dots.length / 2
  }

  nearest(px: number, py: number, v: View): NearestHit | null {
    return this.horizontal ? nearestPoint(px, py, this.values, this.positions, v) : nearestPoint(px, py, this.positions, this.values, v)
  }

  getLegendItems(): LegendItem[] {
    if (!this.name) return []
    return [{ label: this.name, line: { color: this.color, width: this.lineWidth }, marker: { color: this.color, size: this.pointSize * 2 } }]
  }
}
