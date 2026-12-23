import { formatTick, niceTicks } from '../../axes/ticks.js'
import { BasePlottable, type LegendItem, type PlottableStyle, type Range } from '../../Plottable.js'
import { dashOf, type LinePattern } from '../../plottables/style.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { resolveColormap, type ColorSource, type Colormap, type ColormapName } from './colormaps.js'
import { delaunay, gridContour, meshContour, type Lines } from './contourMath.js'
import { finiteRange, toMatrix, type MatrixInput } from './matrix.js'

export interface ContourStyle extends PlottableStyle {
  /** Values to draw a line for, or roughly how many (default 10, at round values) */
  levels?: number | readonly number[]
  /** Color the lines by level. Default: all in `color` */
  colormap?: Colormap | ColormapName
  /** Values of the first and last color; default: the range of the data */
  range?: Range
  lineWidth?: number
  /** Default 'solid' */
  linePattern?: LinePattern
  /** Write the level on the lines. Pass a function to format it. */
  labels?: boolean | ((level: number) => string)
}

export interface ContourOptions extends ContourStyle, MatrixInput {
  /**
   * Position of each column and row. Default: the column number, with row 0 at the top (same as Heatmap).
   * To draw on top of a heatmap pass its `xs` and `ys`.
   */
  xs?: ArrayLike<number>
  ys?: ArrayLike<number>
}

export interface ContourPointsOptions extends ContourStyle {
  xs: ArrayLike<number>
  ys: ArrayLike<number>
  zs: ArrayLike<number>
}

const buf = new FloatBuffer(4096)

/** Lines of equal value (like ScottPlot ContourLines), from a grid or from scattered points */
export class ContourLines extends BasePlottable implements ColorSource {
  lineWidth: number
  linePattern: LinePattern
  labels: NonNullable<ContourStyle['labels']>
  private map: Colormap | null
  private _levels: number | readonly number[]
  private range: Range | null
  private dataRange: Range = [0, 1]
  private xRange: Range | null = null
  private yRange: Range | null = null
  private trace: (level: number) => Lines = () => []
  private cache: { level: number; lines: Lines }[] | null = null
  private points = 0

  constructor(opts: ContourOptions | ContourPointsOptions) {
    super(opts)
    this.lineWidth = opts.lineWidth ?? 1
    this.linePattern = opts.linePattern ?? 'solid'
    this.labels = opts.labels ?? false
    this.map = opts.colormap ? resolveColormap(opts.colormap) : null
    this._levels = opts.levels ?? 10
    this.range = opts.range ?? null
    this.paddingX = 0
    this.paddingY = 0
    this.setData(opts)
  }

  /** Replace the data */
  setData(opts: Pick<ContourOptions, 'values' | 'columns' | 'xs' | 'ys'> | Pick<ContourPointsOptions, 'xs' | 'ys' | 'zs'>) {
    let values: ArrayLike<number>
    if ('zs' in opts) {
      const { xs, ys, zs } = opts
      if (xs.length !== zs.length || ys.length !== zs.length) throw new Error('xs, ys and zs must have the same length')
      const mesh = delaunay(xs, ys)
      values = zs
      this.xRange = finiteRange(xs)
      this.yRange = finiteRange(ys)
      this.trace = (level) => meshContour(xs, ys, zs, mesh, level)
    } else {
      const m = toMatrix(opts)
      const xs = opts.xs ?? Array.from({ length: m.columns }, (_, i) => i)
      const ys = opts.ys ?? Array.from({ length: m.rows }, (_, i) => m.rows - 1 - i)
      if (xs.length !== m.columns || ys.length !== m.rows) throw new Error('xs / ys must have one position per column / row')
      values = m.data
      this.xRange = finiteRange(xs)
      this.yRange = finiteRange(ys)
      this.trace = (level) => gridContour(m.data, m.columns, xs, ys, level)
    }
    this.points = values.length
    this.dataRange = finiteRange(values) ?? [0, 1]
    this.cache = null
    this.notify()
  }

  get count() { return this.points }

  get levels(): readonly number[] {
    const l = this._levels
    if (typeof l !== 'number') return l
    const [lo, hi] = this.dataRange
    return niceTicks(lo, hi, l).ticks.filter((v) => v > lo && v < hi)
  }
  set levels(l: number | readonly number[]) {
    this._levels = l
    this.cache = null
    this.notify()
  }

  get colormap(): Colormap { return this.map ?? resolveColormap('viridis') }
  set colormap(c: Colormap | ColormapName) {
    this.map = resolveColormap(c)
    this.notify()
  }

  getColorRange(): Range {
    const [lo, hi] = this.range ?? this.dataRange
    return hi > lo ? [lo, hi] : [lo, lo + 1]
  }

  getXRange(): Range | null { return this.xRange }
  getYRange(): Range | null { return this.yRange }

  draw(r: Renderer, v: View) {
    this.lastDrawnPoints = 0
    this.cache ??= this.levels.map((level) => ({ level, lines: this.trace(level) }))
    const [lo, hi] = this.getColorRange()
    const levels = this.cache.map((c) => c.level)
    const step = levels.length > 1 ? Math.min(...levels.slice(1).map((l, i) => Math.abs(l - levels[i]) || Infinity)) : Math.abs(levels[0]) || 1
    const fmt = typeof this.labels === 'function' ? this.labels : (l: number) => formatTick(l, step)
    for (const { level, lines } of this.cache) {
      const color = this.map ? this.map.color((level - lo) / (hi - lo)) : this.color
      const label = this.labels ? fmt(level) : ''
      buf.reset()
      for (const line of lines) {
        const from = buf.length
        for (let i = 0; i < line.length; i += 2) buf.push2(v.xToPx(line[i]), v.yToPx(line[i + 1]))
        if (label) this.cutForLabel(v, from, label, color)
        buf.push2(NaN, NaN)
      }
      const n = buf.length / 2
      if (n > 0) r.polyline(buf.data, n, color, this.lineWidth * v.dpr, dashOf(this.linePattern, this.lineWidth, v.dpr))
      this.lastDrawnPoints += n
    }
  }

  /** Put a label into a gap in the middle of the visible part of the line stored in `buf` from `from` on */
  private cutForLabel(v: View, from: number, label: string, color: string) {
    const d = buf.data, end = buf.length
    const inside = (i: number) => d[i] >= v.left && d[i] <= v.left + v.width && d[i + 1] >= v.top && d[i + 1] <= v.top + v.height
    // the longest visible piece
    let a = -1, best = 0, bestA = 0, bestB = 0, len = 0
    for (let i = from; i < end; i += 2) {
      if (!inside(i)) {
        a = -1
        continue
      }
      if (a < 0) {
        a = i
        len = 0
      } else len += Math.hypot(d[i] - d[i - 2], d[i + 1] - d[i - 1])
      if (len > best) {
        best = len
        bestA = a
        bestB = i
      }
    }
    const size = v.measureText(label)
    const gap = size.width / 2 + 3 * v.dpr
    if (best < gap * 10) return // too short: the label would hide most of it
    // the point halfway
    let rest = best / 2, i = bestA + 2
    for (; i < bestB; i += 2) {
      const l = Math.hypot(d[i] - d[i - 2], d[i + 1] - d[i - 1])
      if (l >= rest) break
      rest -= l
    }
    const l = Math.hypot(d[i] - d[i - 2], d[i + 1] - d[i - 1]) || 1
    const x = d[i - 2] + ((d[i] - d[i - 2]) * rest) / l, y = d[i - 1] + ((d[i + 1] - d[i - 1]) * rest) / l
    if (x - gap < v.left || x + gap > v.left + v.width || y - gap < v.top || y + gap > v.top + v.height) return
    // where the line enters and leaves a circle around the label
    const cross = (p: number, q: number) => { // p inside, q outside
      let t0 = 0, t1 = 1
      for (let k = 0; k < 20; k++) {
        const t = (t0 + t1) / 2
        if (Math.hypot(d[p] + (d[q] - d[p]) * t - x, d[p + 1] + (d[q + 1] - d[p + 1]) * t - y) < gap) t0 = t
        else t1 = t
      }
      return [d[p] + (d[q] - d[p]) * t0, d[p + 1] + (d[q + 1] - d[p + 1]) * t0]
    }
    const far = (k: number) => Math.hypot(d[k] - x, d[k + 1] - y) >= gap
    let p = i - 2, q = i
    while (p > from && !far(p)) p -= 2
    while (q < end - 2 && !far(q)) q += 2
    if (!far(p) || !far(q)) return
    // the label point lies on segment (i - 2, i): use it as the inner end when that whole segment is outside
    const inner = (near: number, outer: number) => {
      if (!far(near)) return cross(near, outer)
      const dx = d[outer] - x, dy = d[outer + 1] - y, k = gap / (Math.hypot(dx, dy) || 1)
      return [x + dx * k, y + dy * k]
    }
    const e0 = inner(p + 2 < i ? p + 2 : p, p), e1 = inner(q - 2 > i - 2 ? q - 2 : q, q)
    const tail = d.slice(q, end)
    buf.length = p + 2
    buf.push2(e0[0], e0[1])
    buf.push2(NaN, NaN)
    buf.push2(e1[0], e1[1])
    for (let k = 0; k < tail.length; k += 2) buf.push2(tail[k], tail[k + 1])
    let angle = (Math.atan2(e1[1] - e0[1], e1[0] - e0[0]) * 180) / Math.PI
    if (angle > 90) angle -= 180
    else if (angle < -90) angle += 180
    v.text(label, x, y, { h: 'center', v: 'middle', rotation: angle, color })
  }

  getLegendItems(): LegendItem[] {
    if (!this.name) return []
    const color = this.map ? this.map.color(0.6) : this.color
    return [{ label: this.name, line: { color, width: this.lineWidth, dash: dashOf(this.linePattern, this.lineWidth, 1) } }]
  }
}
