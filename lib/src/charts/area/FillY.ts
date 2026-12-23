import type { Scale } from '../../axes/scale.js'
import { linearScale } from '../../axes/scale.js'
import type { Plot } from '../../Plot.js'
import { BasePlottable, type LegendItem, type PlottableStyle, type Range } from '../../Plottable.js'
import { dashOf, type LinePattern } from '../../plottables/style.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { withAlpha } from './color.js'
import { lowerBound } from './matrix.js'
import { sampleRange, scaleOf } from './sampling.js'

/** One edge of the area: a value per x, a constant, or a function of x */
export type FillEdge = ArrayLike<number> | number | ((x: number) => number)

export interface FillYOptions extends PlottableStyle {
  /** Increasing. Default: from sampleRate / xOffset, or - when both edges are functions or constants - the visible range */
  xs?: ArrayLike<number>
  sampleRate?: number
  xOffset?: number
  /** Limits for edges without xs */
  x?: Range
  /** Upper (or first) edge */
  y1: FillEdge
  /** Lower (or second) edge (default 0) */
  y2?: FillEdge
  /** Default: `color` with 35% opacity */
  fillColor?: string
  /** Another color where y1 < y2 */
  fillColorBelow?: string
  /** Width of the lines along the edges in CSS pixels (default 1, 0 = none). Constant edges get no line. */
  lineWidth?: number
  lineColor?: string
  /** Default 'solid' */
  linePattern?: LinePattern
}

/** Very large values would become Infinity as 32-bit floats */
const clampPx = (p: number) => (p < -1e6 ? -1e6 : p > 1e6 ? 1e6 : p)

const area = new FloatBuffer(4096), below = new FloatBuffer(4096), line = new FloatBuffer(4096)

/** Filled area between two curves, or between a curve and a constant (like ScottPlot FillY). NaN and Infinity leave a gap. */
export class FillY extends BasePlottable {
  xs: ArrayLike<number> | null
  sampleRate: number
  xOffset: number
  x: Range | null
  y1: FillEdge
  y2: FillEdge
  fillColor: string | null
  fillColorBelow: string | null
  lineWidth: number
  lineColor: string | null
  linePattern: LinePattern
  private plot: Plot | null = null

  constructor(opts: FillYOptions) {
    super(opts)
    this.xs = opts.xs ?? null
    this.sampleRate = opts.sampleRate ?? 1
    this.xOffset = opts.xOffset ?? 0
    this.x = opts.x ?? null
    this.y1 = opts.y1
    this.y2 = opts.y2 ?? 0
    this.fillColor = opts.fillColor ?? null
    this.fillColorBelow = opts.fillColorBelow ?? null
    this.lineWidth = opts.lineWidth ?? 1
    this.lineColor = opts.lineColor ?? null
    this.linePattern = opts.linePattern ?? 'solid'
    for (const y of [this.y1, this.y2]) {
      if (typeof y === 'object' && y.length !== this.length) throw new Error('xs, y1 and y2 must have the same length')
    }
  }

  onAdd(plot: Plot) { this.plot = plot }
  onRemove() { this.plot = null }

  /** Call after changing the data in place */
  update() { this.notify() }

  /** Number of samples; 0 if the edges are only functions */
  private get length(): number {
    if (this.xs) return this.xs.length
    for (const y of [this.y1, this.y2]) if (typeof y === 'object') return y.length
    return 0
  }
  get count() { return this.length }

  private xAt(i: number) { return this.xs ? this.xs[i] : this.xOffset + i / this.sampleRate }
  private value(e: FillEdge, i: number, x: number) { return typeof e === 'number' ? e : typeof e === 'function' ? e(x) : e[i] }

  /** Samples needed to show [x0, x1], including one more on each side */
  private span(x0: number, x1: number): [number, number] {
    const n = this.length
    const at = (x: number) => (this.xs ? lowerBound(this.xs, x) : Math.max(0, Math.min(n, Math.ceil((x - this.xOffset) * this.sampleRate))))
    return [Math.max(0, at(x0) - 1), Math.min(n, at(x1) + 1)]
  }

  /** Visit the points of a range; functions are evaluated at `steps` places, evenly spaced on `scale` */
  private visit(x0: number, x1: number, steps: number, scale: Scale, fn: (x: number, a: number, b: number) => void) {
    if (this.length > 0) {
      const [i0, i1] = this.span(x0, x1)
      for (let i = i0; i < i1; i++) {
        const x = this.xAt(i)
        fn(x, this.value(this.y1, i, x), this.value(this.y2, i, x))
      }
      return
    }
    if (this.x) {
      x0 = Math.max(x0, Math.min(...this.x))
      x1 = Math.min(x1, Math.max(...this.x))
    }
    if (!(x1 > x0)) return
    for (const x of sampleRange(x0, x1, steps, scale)) fn(x, this.value(this.y1, 0, x), this.value(this.y2, 0, x))
  }

  getXRange(): Range | null {
    const n = this.length
    if (n > 0) return [this.xAt(0), this.xAt(n - 1)]
    return this.x && [Math.min(...this.x), Math.max(...this.x)]
  }

  getYRange(within?: Range, positive?: boolean): Range | null {
    let lo = Infinity, hi = -Infinity
    const [x0, x1] = within ?? this.getXRange() ?? [0, 0]
    this.visit(x0, x1, 200, scaleOf(this, this.plot), (_, a, b) => {
      for (const y of [a, b]) {
        if (!isFinite(y) || (positive && y <= 0)) continue
        if (y < lo) lo = y
        if (y > hi) hi = y
      }
    })
    return lo <= hi ? [lo, hi] : null
  }

  draw(r: Renderer, v: View) {
    this.lastDrawnPoints = 0
    area.reset()
    below.reset()
    const split = this.fillColorBelow !== null
    // one step per CSS pixel; dense samples are merged into one pair per device pixel
    const steps = Math.max(2, Math.ceil(v.width / v.dpr))
    const dense = this.length > 0 && this.span(v.xMin, v.xMax).reduce((a, b) => b - a) > v.width * 3
    let px0 = NaN, pa = 0, pb = 0 // previous point
    let col = NaN, lo = 0, hi = 0 // merged samples: smallest / largest pixel of the column
    const push = (to: FloatBuffer, x: number, a: number, b: number) => to.push4(x, a, x, b)
    const flush = () => {
      if (col === col) push(area, col, lo, hi)
    }
    let gap = false // missing values since the last column
    this.visit(v.xMin, v.xMax, steps, v.linearX ? linearScale : v.xAxis.scale, (x, a, b) => {
      const px = v.xToPx(x), ya = clampPx(v.yToPx(a)), yb = clampPx(v.yToPx(b))
      const ok = isFinite(a) && isFinite(b)
      if (dense && !split) {
        if (!ok) {
          gap = true
          return
        }
        const c = Math.round(px)
        if (c !== col) {
          flush()
          // gaps narrower than a pixel cannot be seen
          if (gap && Math.abs(c - col) > 1) push(area, c, NaN, NaN)
          gap = false
          col = c
          lo = Infinity
          hi = -Infinity
        }
        lo = Math.min(lo, ya, yb)
        hi = Math.max(hi, ya, yb)
        return
      }
      if (!split) {
        push(area, px, ok ? ya : NaN, ok ? yb : NaN)
        return
      }
      if (!ok) {
        push(area, px, NaN, NaN)
        push(below, px, NaN, NaN)
        px0 = NaN
        return
      }
      const up = a >= b
      if (px0 === px0 && pa >= pb !== up) {
        // the curves cross between the two samples
        const la = v.yToPx(pa), lb = v.yToPx(pb)
        const t = (la - lb) / (la - lb - (ya - yb))
        const cx = px0 + (px - px0) * t, cy = la + (ya - la) * t
        push(area, cx, cy, cy)
        push(below, cx, cy, cy)
      }
      push(area, px, up ? ya : NaN, yb)
      push(below, px, up ? NaN : ya, yb)
      px0 = px
      pa = a
      pb = b
    })
    if (dense && !split) flush()
    const fill = this.fillColor ?? withAlpha(this.color, 0.35)
    r.strip(area.data, area.length / 4, fill)
    if (split) r.strip(below.data, below.length / 4, this.fillColorBelow!)
    this.lastDrawnPoints = area.length / 2
    if (this.lineWidth > 0) {
      for (const [k, edge] of [this.y1, this.y2].entries()) {
        if (typeof edge === 'number') continue
        this.drawEdge(r, v, steps, dense, k === 0)
      }
    }
  }

  private drawEdge(r: Renderer, v: View, steps: number, dense: boolean, first: boolean) {
    line.reset()
    let col = NaN, lo = 0, hi = 0, gap = false
    this.visit(v.xMin, v.xMax, steps, v.linearX ? linearScale : v.xAxis.scale, (x, a, b) => {
      const value = first ? a : b
      const px = v.xToPx(x), y = isFinite(value) ? clampPx(v.yToPx(value)) : NaN
      if (!dense) {
        line.push2(px, y)
        return
      }
      if (y !== y) {
        gap = true
        return
      }
      const c = Math.round(px)
      if (c !== col) {
        if (col === col) line.push4(col, lo, col, hi)
        if (gap && Math.abs(c - col) > 1) line.push2(NaN, NaN)
        gap = false
        col = c
        lo = hi = y
      }
      lo = Math.min(lo, y)
      hi = Math.max(hi, y)
    })
    if (dense && col === col) line.push4(col, lo, col, hi)
    r.polyline(line.data, line.length / 2, this.lineColor ?? this.color, this.lineWidth * v.dpr, dashOf(this.linePattern, this.lineWidth, v.dpr))
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, fill: { color: this.fillColor ?? withAlpha(this.color, 0.35), border: this.lineWidth > 0 ? this.lineColor ?? this.color : undefined } }] : []
  }
}

export interface StackedAreaInput {
  name?: string
  ys: ArrayLike<number>
  color?: string
}

/** One FillY per series, each on top of the previous one. Add all of them to the plot. NaN and Infinity count as 0. */
export function stackedAreas(xs: ArrayLike<number>, series: readonly StackedAreaInput[], style: Omit<FillYOptions, 'xs' | 'y1' | 'y2' | 'name' | 'color'> = {}): FillY[] {
  let base = new Float64Array(xs.length)
  return series.map(({ name, ys, color }) => {
    const low = base
    const top = low.map((b, i) => b + (isFinite(ys[i]) ? ys[i] : 0))
    base = top
    const f = new FillY({ ...style, name, color, xs, y1: top, y2: low })
    f.fillColor ??= withAlpha(f.color, 0.6)
    return f
  })
}
