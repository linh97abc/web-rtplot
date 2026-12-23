import type { LegendItem, NearestHit, Range } from '../../Plottable.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { errorMark } from './BarPlot.js'
import { Frame, OrientedPlottable, positionsOr, RangeBuilder, withAlpha, logBaseline, type OrientedStyle } from './oriented.js'
import { boxStats, describe, type BoxStats, type Statistics } from './statistics.js'

export interface BoxPlotOptions extends OrientedStyle {
  /** The values of each box; quartiles, whiskers and outliers are calculated from them */
  data?: readonly ArrayLike<number>[]
  /** Or the finished numbers, one entry per box */
  boxes?: readonly BoxStats[]
  /** Whisker length as a multiple of q3 − q1 (default 1.5), or 'range' = min and max. Only used with `data`. */
  whisker?: number | 'range'
  /** Centers of the boxes; default 0, 1, 2... Use groupLayout() to put several BoxPlots side by side. */
  positions?: ArrayLike<number>
  /** In units of the position axis (default 0.6) */
  boxWidth?: number
  /** Default: the main color, half transparent */
  fillColor?: string
  /** CSS pixels (default 1.5) */
  lineWidth?: number
  showOutliers?: boolean
  /** Mark the mean with a dot (default false) */
  showMean?: boolean
}

const rects = new FloatBuffer(512)
const segs = new FloatBuffer(512)
const dots = new FloatBuffer(512)

/** Fill, outline and median of one box plus its whiskers */
function drawBox(r: Renderer, f: Frame, b: BoxStats, position: number, width: number, color: string, fill: string, line: number) {
  const d = f.v.dpr
  const p0 = Math.round(f.pos(position - width / 2)), p1 = Math.round(f.pos(position + width / 2)), mid = f.pos(position)
  if (!f.visible(p0, p1)) return
  const q1 = Math.round(f.val(b.q1)), q3 = Math.round(f.val(b.q3)), med = f.val(b.median)
  const w = Math.max(1, Math.round(line * d))
  segs.reset()
  // each whisker with its cap at the far end only
  for (const [from, to] of [[q1, f.val(b.whiskerLow)], [q3, f.val(b.whiskerHigh)]]) {
    f.segment(segs, mid, from, mid, to)
    f.segment(segs, f.pos(position - width / 4), to, f.pos(position + width / 4), to)
  }
  r.segments(segs.data, segs.length / 4, color, w)
  rects.reset()
  f.rect(rects, p0, p1, q1, q3)
  r.rects(rects.data, 1, fill)
  rects.reset()
  f.outline(rects, p0, p1, q1, q3, w)
  f.rect(rects, p0, p1, med - w, med + w) // median: twice as thick
  r.rects(rects.data, rects.length / 4, color)
}

export class BoxPlot extends OrientedPlottable {
  boxes: readonly BoxStats[]
  positions: ArrayLike<number>
  boxWidth: number
  fillColor: string | null
  lineWidth: number
  showOutliers: boolean
  showMean: boolean

  constructor(opts: BoxPlotOptions) {
    super(opts)
    this.boxes = opts.boxes ?? (opts.data ?? []).map((d) => boxStats(d, opts.whisker))
    this.positions = positionsOr(opts.positions, this.boxes.length)
    this.boxWidth = opts.boxWidth ?? 0.6
    this.fillColor = opts.fillColor ?? null
    this.lineWidth = opts.lineWidth ?? 1.5
    this.showOutliers = opts.showOutliers ?? true
    this.showMean = opts.showMean ?? false
    this.setPadding(0.05, [0.05, 0.05])
  }

  get count() {
    return this.boxes.length
  }

  /** Redraw after changing `boxes` or the style */
  update() {
    this.notify()
  }

  protected positionRange(): Range | null {
    return centersRange(this.positions, this.boxWidth)
  }

  protected valueRange(within: Range | undefined, positive: boolean): Range | null {
    const r = new RangeBuilder(positive)
    this.boxes.forEach((b, i) => {
      if (!inRange(this.positions[i], this.boxWidth, within)) return
      for (const y of [b.whiskerLow, b.q1, b.median, b.q3, b.whiskerHigh]) r.add(y)
      if (this.showMean && b.mean !== undefined) r.add(b.mean)
      if (this.showOutliers) for (const y of Array.from(b.outliers ?? [])) r.add(y)
    })
    return r.range
  }

  draw(r: Renderer, v: View) {
    const f = new Frame(v, this.horizontal)
    const fill = this.fillColor ?? withAlpha(this.color, 0.35)
    dots.reset()
    let means = 0
    this.boxes.forEach((b, i) => {
      if (b.median !== b.median) return // no data
      drawBox(r, f, b, this.positions[i], this.boxWidth, this.color, fill, this.lineWidth)
      if (this.showMean && b.mean !== undefined) {
        f.point(dots, f.pos(this.positions[i]), f.val(b.mean))
        means++
      }
    })
    r.dots(dots.data, means, this.color, 3.5 * v.dpr)
    dots.reset()
    if (this.showOutliers) this.boxes.forEach((b, i) => {
      const o = b.outliers ?? [], p = f.pos(this.positions[i])
      for (let k = 0; k < o.length; k++) f.point(dots, p, f.val(o[k]))
    })
    r.dots(dots.data, dots.length / 2, this.color, 2.5 * v.dpr)
    this.lastDrawnPoints = this.boxes.length + dots.length / 2
  }

  /** The box under the mouse (index = box); x or y is its median */
  nearest(px: number, py: number, v: View): NearestHit | null {
    const f = new Frame(v, this.horizontal)
    return nearestBox(f, px, py, this.positions, this.boxWidth, this.boxes.map((b) => [b.whiskerLow, b.whiskerHigh, b.median]))
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, fill: { color: this.fillColor ?? withAlpha(this.color, 0.35), border: this.color } }] : []
  }
}

function centersRange(positions: ArrayLike<number>, width: number): Range | null {
  const r = new RangeBuilder()
  for (let i = 0; i < positions.length; i++) {
    r.add(positions[i] - width / 2)
    r.add(positions[i] + width / 2)
  }
  return r.range
}

const inRange = (p: number, width: number, within?: Range) => !within || (p + width / 2 >= within[0] && p - width / 2 <= within[1])

function nearestBox(f: Frame, px: number, py: number, positions: ArrayLike<number>, width: number, spans: [number, number, number][]): NearestHit | null {
  const mp = f.horizontal ? py : px, mv = f.horizontal ? px : py
  const gap = (m: number, a: number, b: number) => Math.max(0, Math.min(a, b) - m, m - Math.max(a, b))
  let best: NearestHit | null = null
  spans.forEach(([lo, hi, value], index) => {
    const p = positions[index]
    const distance = Math.hypot(gap(mp, f.exactPos(p - width / 2), f.exactPos(p + width / 2)), gap(mv, f.exactVal(lo), f.exactVal(hi)))
    if (!(distance < (best?.distance ?? Infinity))) return
    const a = f.exactPos(p), b = f.exactVal(value)
    best = f.horizontal ? { index, x: value, y: p, px: b, py: a, distance } : { index, x: p, y: value, px: a, py: b, distance }
  })
  return best
}

// ---- populations ----

export interface PopulationPlotOptions extends OrientedStyle {
  /** The values of each population */
  data: readonly ArrayLike<number>[]
  positions?: ArrayLike<number>
  /** 'box' (default), 'bar' = mean with an error bar, or 'none' = only the points */
  summary?: 'box' | 'bar' | 'none'
  /** Error bar of 'bar': standard deviation (default) or standard error of the mean */
  error?: 'stdDev' | 'stdErr'
  whisker?: number | 'range'
  showPoints?: boolean
  /** 'over' = points on top of the summary (default), 'beside' = summary left, points right */
  arrangement?: 'over' | 'beside'
  /** Total width in units of the position axis (default 0.8) */
  width?: number
  /** Radius in CSS pixels (default 2.5) */
  pointSize?: number
  pointColor?: string
  fillColor?: string
  lineWidth?: number
}

/** Shows all values of several populations as scattered points, together with a box or bar that sums them up */
export class PopulationPlot extends OrientedPlottable {
  readonly data: readonly ArrayLike<number>[]
  positions: ArrayLike<number>
  summary: 'box' | 'bar' | 'none'
  error: 'stdDev' | 'stdErr'
  showPoints: boolean
  arrangement: 'over' | 'beside'
  width: number
  pointSize: number
  pointColor: string | null
  fillColor: string | null
  lineWidth: number
  readonly statistics: Statistics[]
  private readonly boxes: BoxStats[]

  constructor(opts: PopulationPlotOptions) {
    super(opts)
    this.data = opts.data
    this.positions = positionsOr(opts.positions, opts.data.length)
    this.summary = opts.summary ?? 'box'
    this.error = opts.error ?? 'stdDev'
    this.showPoints = opts.showPoints ?? true
    this.arrangement = opts.arrangement ?? 'over'
    this.width = opts.width ?? 0.8
    this.pointSize = opts.pointSize ?? 2.5
    this.pointColor = opts.pointColor ?? null
    this.fillColor = opts.fillColor ?? null
    this.lineWidth = opts.lineWidth ?? 1.5
    this.statistics = opts.data.map(describe)
    this.boxes = opts.data.map((d) => boxStats(d, opts.whisker))
    const s = this.statistics
    // bars stand on the axis; space is only needed where they or the points can reach
    const bar = this.summary === 'bar'
    this.setPadding(0.05, [bar && s.every((q) => !(this.low(q) < 0)) ? 0 : 0.05, bar && s.every((q) => !(this.high(q) > 0)) ? 0 : 0.05])
  }

  private low(s: Statistics) {
    return Math.min(s.mean - s[this.error], s.min)
  }
  private high(s: Statistics) {
    return Math.max(s.mean + s[this.error], s.max)
  }

  get count() {
    return this.statistics.reduce((n, s) => n + s.count, 0)
  }

  /** Redraw after changing the style */
  update() {
    this.notify()
  }

  protected positionRange(): Range | null {
    return centersRange(this.positions, this.width)
  }

  protected valueRange(within: Range | undefined, positive: boolean): Range | null {
    const r = new RangeBuilder(positive)
    this.statistics.forEach((s, i) => {
      if (!inRange(this.positions[i], this.width, within)) return
      const b = this.boxes[i]
      if (this.summary === 'bar') {
        r.add(0)
        r.add(s.mean)
        r.add(s.mean - s[this.error])
        r.add(s.mean + s[this.error])
      } else if (this.summary === 'box') {
        r.add(b.whiskerLow)
        r.add(b.whiskerHigh)
      }
      if (this.showPoints || this.summary === 'none') {
        r.add(s.min)
        r.add(s.max)
        if (positive && s.min <= 0) for (let k = 0; k < this.data[i].length; k++) r.add(this.data[i][k])
      }
    })
    const q = r.range
    return q && positive && this.summary === 'bar' ? [logBaseline(q[0]), q[1]] : q
  }

  draw(r: Renderer, v: View) {
    const f = new Frame(v, this.horizontal), d = v.dpr
    const beside = this.arrangement === 'beside' && this.showPoints && this.summary !== 'none'
    const w = beside ? this.width * 0.45 : this.width
    const shift = beside ? this.width * 0.275 : 0
    const fill = this.fillColor ?? withAlpha(this.color, 0.35)
    this.lastDrawnPoints = 0
    for (let i = 0; i < this.data.length; i++) {
      const s = this.statistics[i], p = this.positions[i]
      if (s.count === 0) continue
      const center = p - shift, a = Math.round(f.pos(center - w / 2)), b = Math.round(f.pos(center + w / 2))
      const points = () => this.drawPoints(r, f, i, p + shift, w * 0.8)
      // on top of a bar the points would hide the error bar
      if (this.summary === 'box') drawBox(r, f, this.boxes[i], center, w, this.color, fill, this.lineWidth)
      if (this.summary === 'bar' && f.visible(a, b)) {
        rects.reset()
        const base = Math.round(f.val(0)), end = Math.round(f.val(s.mean))
        f.rect(rects, a, b, base, end)
        r.rects(rects.data, 1, fill)
        rects.reset()
        f.outline(rects, a, b, base, end, Math.max(1, Math.round(this.lineWidth * d)))
        r.rects(rects.data, 4, this.color)
      }
      points()
      if (this.summary === 'bar') {
        segs.reset()
        const e = s[this.error]
        errorMark(f, segs, f.pos(center), f.val(s.mean - e), f.val(s.mean + e), Math.min(8 * d, Math.abs(b - a) / 4))
        r.segments(segs.data, segs.length / 4, v.theme.text, 2 * d)
      }
    }
  }

  private drawPoints(r: Renderer, f: Frame, i: number, center: number, width: number) {
    if (!this.showPoints && this.summary !== 'none') return
    const values = this.data[i]
    dots.reset()
    // evenly spread but irregular (golden ratio sequence), and the same in every frame
    for (let k = 0, t = 0.5; k < values.length; k++, t = (t + 0.6180339887) % 1) {
      if (isFinite(values[k])) f.point(dots, f.pos(center + (t - 0.5) * width), f.val(values[k]))
    }
    const n = dots.length / 2
    r.dots(dots.data, n, this.pointColor ?? withAlpha(this.color, 0.6), this.pointSize * f.v.dpr)
    this.lastDrawnPoints += n
  }

  /** The population under the mouse (index = population); x or y is its mean ('bar') or median */
  nearest(px: number, py: number, v: View): NearestHit | null {
    const f = new Frame(v, this.horizontal)
    return nearestBox(f, px, py, this.positions, this.width,
      this.statistics.map((s) => [s.min, s.max, this.summary === 'bar' ? s.mean : s.median]))
  }

  getLegendItems(): LegendItem[] {
    if (!this.name) return []
    if (this.summary === 'none') return [{ label: this.name, marker: { color: this.pointColor ?? this.color, size: this.pointSize * 2 } }]
    return [{ label: this.name, fill: { color: this.fillColor ?? withAlpha(this.color, 0.35), border: this.color } }]
  }
}
