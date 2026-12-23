import type { LegendItem, Range } from '../../Plottable.js'
import { BasePlottable, type PlottableStyle } from '../../Plottable.js'
import { FloatBuffer, type Dash, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { Frame, OrientedPlottable, withAlpha, type OrientedStyle } from './oriented.js'
import { kernelDensity, linearRegression, type Density, type KdeOptions, type LinearFit } from './statistics.js'

const line = new FloatBuffer(1024)

export interface KdePlotOptions extends OrientedStyle, KdeOptions {
  values: ArrayLike<number>
  /** Multiplies the density, e.g. number of values × bin size to match a histogram of counts (default 1) */
  scale?: number
  lineWidth?: number
  /** Opacity of the area under the curve, 0..1 (default 0.25) */
  fillOpacity?: number
}

/** Smooth density curve of a set of values (kernel density estimate) */
export class KdePlot extends OrientedPlottable {
  density: Density
  scale: number
  lineWidth: number
  fillOpacity: number
  private options: KdeOptions

  constructor(opts: KdePlotOptions) {
    super(opts)
    const { kernel, bandwidth, points, range } = opts
    this.options = { kernel, bandwidth, points, range }
    this.density = kernelDensity(opts.values, this.options)
    this.scale = opts.scale ?? 1
    this.lineWidth = opts.lineWidth ?? 2
    this.fillOpacity = opts.fillOpacity ?? 0.25
    this.setPadding(0, [0, 0.05])
  }

  get count() {
    return this.density.xs.length
  }

  /** Calculate the curve again, with new values and optionally other settings */
  setValues(values: ArrayLike<number>, opts: KdeOptions = {}) {
    this.options = { ...this.options, ...opts }
    this.density = kernelDensity(values, this.options)
    this.notify()
  }

  /** Redraw after changing the style */
  update() {
    this.notify()
  }

  protected positionRange(): Range | null {
    const { xs } = this.density
    return xs.length ? [xs[0], xs[xs.length - 1]] : null
  }

  protected valueRange(within: Range | undefined, positive: boolean): Range | null {
    const { xs, ys } = this.density
    let hi = 0
    for (let i = 0; i < xs.length; i++) {
      if (!within || (xs[i] >= within[0] && xs[i] <= within[1])) hi = Math.max(hi, ys[i])
      // the curve also crosses the edges of the view between 2 points
      if (within && i > 0) for (const x of within) {
        if (x > xs[i - 1] && x < xs[i]) hi = Math.max(hi, ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]))
      }
    }
    if (hi === 0) return null
    // the tails go down to almost 0, which would take up most of a log axis
    return [positive ? hi * this.scale * 1e-4 : 0, hi * this.scale]
  }

  draw(r: Renderer, v: View) {
    const { xs, ys } = this.density, f = new Frame(v, this.horizontal)
    const ps = xs.map((x) => f.exactPos(x)), vs = ys.map((y) => f.exactVal(y * this.scale))
    if (this.fillOpacity > 0) {
      line.reset()
      const base = f.val(0)
      f.cutLine(ps, vs, (p, value) => {
        f.point(line, p, base)
        f.point(line, p, value)
      })
      r.strip(line.data, line.length / 4, withAlpha(this.color, this.fillOpacity))
    }
    line.reset()
    f.cutLine(ps, vs, (p, value) => f.point(line, p, value))
    this.lastDrawnPoints = line.length / 2
    if (this.lineWidth > 0) r.polyline(line.data, this.lastDrawnPoints, this.color, this.lineWidth * v.dpr)
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, line: { color: this.color, width: this.lineWidth } }] : []
  }
}

export interface RegressionLineOptions extends PlottableStyle {
  /** The points to fit a line to */
  xs: ArrayLike<number>
  ys: ArrayLike<number>
  /** true → across the whole plot; false (default) → only from the smallest to the largest x */
  extend?: boolean
  lineWidth?: number
  /** Dash pattern in CSS pixels; default [8, 4], [] = solid */
  dash?: Dash
}

/** Straight line fitted to points; slope, offset and r² are in `fit` */
export class RegressionLine extends BasePlottable {
  fit: LinearFit
  extend: boolean
  lineWidth: number
  dash: Dash
  private range: Range | null = null

  constructor(opts: RegressionLineOptions) {
    super(opts)
    this.extend = opts.extend ?? false
    this.lineWidth = opts.lineWidth ?? 2
    this.dash = opts.dash ?? [8, 4]
    this.fit = linearRegression(opts.xs, opts.ys)
    this.setPoints(opts.xs, opts.ys)
  }

  setPoints(xs: ArrayLike<number>, ys: ArrayLike<number>) {
    this.fit = linearRegression(xs, ys)
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < xs.length; i++) {
      if (!isFinite(xs[i]) || !isFinite(ys[i])) continue
      if (xs[i] < lo) lo = xs[i]
      if (xs[i] > hi) hi = xs[i]
    }
    this.range = hi > lo ? [lo, hi] : null
    this.notify()
  }

  getXRange(): Range | null {
    return this.range
  }
  getYRange(within?: Range, positive = false): Range | null {
    if (!this.range) return null
    const lo = Math.max(this.range[0], within?.[0] ?? -Infinity), hi = Math.min(this.range[1], within?.[1] ?? Infinity)
    if (lo > hi) return null // not in view
    const a = this.fit.predict(lo), b = this.fit.predict(hi)
    return positive && Math.min(a, b) <= 0 ? null : [Math.min(a, b), Math.max(a, b)]
  }

  draw(r: Renderer, v: View) {
    if (!this.range) return
    const lo = this.extend ? v.xMin : Math.max(v.xMin, this.range[0])
    const hi = this.extend ? v.xMax : Math.min(v.xMax, this.range[1])
    if (!(hi > lo)) return
    // evenly spaced in pixels; on a log axis the line is a curve
    const n = v.linearX && v.linearY ? 2 : 200
    const p0 = v.xToPx(lo), p1 = v.xToPx(hi)
    const ps = Float64Array.from({ length: n }, (_, i) => p0 + ((p1 - p0) * i) / (n - 1))
    const vs = ps.map((p) => v.yToPx(this.fit.predict(v.pxToX(p))))
    line.reset()
    new Frame(v, false).cutLine(ps, vs, (p, y) => line.push2(p, y))
    r.polyline(line.data, line.length / 2, this.color, this.lineWidth * v.dpr, this.dash.length ? this.dash.map((d) => d * v.dpr) : undefined)
    this.lastDrawnPoints = line.length / 2
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, line: { color: this.color, width: this.lineWidth, dash: this.dash } }] : []
  }
}
