import type { Plot } from '../../Plot.js'
import { BasePlottable, type PlottableStyle, type Range, type LegendItem } from '../../Plottable.js'
import { dashOf, type LinePattern } from '../../plottables/style.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { sampleRange, scaleOf } from './sampling.js'

export interface FunctionOptions extends PlottableStyle {
  fn: (x: number) => number
  /** Only draw between these limits. Without them the function is ignored when X is auto-scaled. */
  x?: Range
  lineWidth?: number
  /** Default 'solid' */
  linePattern?: LinePattern
}

const buf = new FloatBuffer(8192)

/** A function of x, evaluated only where it is visible, so it stays exact at any zoom (like ScottPlot Function) */
export class FunctionPlot extends BasePlottable {
  private _fn: (x: number) => number
  x: Range | null
  lineWidth: number
  linePattern: LinePattern
  private plot: Plot | null = null

  constructor(opts: FunctionOptions) {
    super(opts)
    this._fn = opts.fn
    this.x = opts.x ?? null
    this.lineWidth = opts.lineWidth ?? 1.5
    this.linePattern = opts.linePattern ?? 'solid'
  }

  onAdd(plot: Plot) { this.plot = plot }
  onRemove() { this.plot = null }

  get fn() { return this._fn }
  set fn(f: (x: number) => number) {
    this._fn = f
    this.notify()
  }

  getXRange(): Range | null { return this.x && [Math.min(...this.x), Math.max(...this.x)] }

  getYRange(within?: Range, positive?: boolean): Range | null {
    const own = this.getXRange()
    const x0 = Math.max(within?.[0] ?? -Infinity, own?.[0] ?? -Infinity), x1 = Math.min(within?.[1] ?? Infinity, own?.[1] ?? Infinity)
    if (!(x1 >= x0) || !isFinite(x1 - x0)) return null
    let lo = Infinity, hi = -Infinity
    for (const x of sampleRange(x0, x1, 500, scaleOf(this, this.plot))) {
      const y = this._fn(x)
      if (!isFinite(y) || (positive && y <= 0)) continue
      if (y < lo) lo = y
      if (y > hi) hi = y
    }
    return lo <= hi ? [lo, hi] : null
  }

  draw(r: Renderer, v: View) {
    const own = this.getXRange()
    let a = v.left, b = v.left + v.width
    if (own) {
      const p = v.xToPx(own[0]), q = v.xToPx(own[1])
      a = Math.max(a, Math.min(p, q))
      b = Math.min(b, Math.max(p, q))
    }
    this.lastDrawnPoints = 0
    if (!(b > a)) return
    const n = Math.max(2, Math.ceil(b - a))
    buf.reset()
    for (let i = 0; i <= n; i++) {
      const px = a + ((b - a) * i) / n
      const y = this._fn(v.pxToX(px))
      const py = isFinite(y) ? v.yToPx(y) : NaN
      buf.push2(px, py < -1e6 ? -1e6 : py > 1e6 ? 1e6 : py)
    }
    r.polyline(buf.data, n + 1, this.color, this.lineWidth * v.dpr, dashOf(this.linePattern, this.lineWidth, v.dpr))
    this.lastDrawnPoints = n + 1
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, line: { color: this.color, width: this.lineWidth, dash: dashOf(this.linePattern, this.lineWidth, 1) } }] : []
  }
}
