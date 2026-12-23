import type { LegendItem, NearestHit, Range } from '../../Plottable.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import type { Histogram } from './Histogram.js'
import { Frame, logBaseline, OrientedPlottable, withAlpha, type OrientedStyle } from './oriented.js'

export type HistogramMode = 'count' | 'probability' | 'density' | 'cumulative' | 'cumulativeProbability'

export interface HistogramPlotOptions extends OrientedStyle {
  histogram: Histogram
  /** What the height means (default 'count') */
  mode?: HistogramMode
  /** 'bars' (default), or 'steps' = one outline around all bins, good for comparing several histograms */
  style?: 'bars' | 'steps'
  /** Opacity of the fill, 0..1; default 1 for bars and 0.3 for steps */
  fillOpacity?: number
  /** Outline of the bars; default: only a thin gap between them, null = neither */
  borderColor?: string | null
  /** Outline of 'steps' in CSS pixels (default 1.5) */
  lineWidth?: number
}

const buf = new FloatBuffer(2048)

/** Shows a Histogram and follows its changes */
export class HistogramPlot extends OrientedPlottable {
  readonly histogram: Histogram
  mode: HistogramMode
  style: 'bars' | 'steps'
  fillOpacity: number
  borderColor: string | null | undefined
  lineWidth: number
  private heights: Float64Array = new Float64Array(0)
  /** What `heights` was calculated from; the histogram may change while this plot is not attached */
  private heightsOf: HistogramMode | null = null
  private heightsVersion = -1
  private unsubscribe: (() => void) | null = null

  constructor(opts: HistogramPlotOptions) {
    super(opts)
    this.histogram = opts.histogram
    this.mode = opts.mode ?? 'count'
    this.style = opts.style ?? 'bars'
    this.fillOpacity = opts.fillOpacity ?? (this.style === 'bars' ? 1 : 0.3)
    this.borderColor = opts.borderColor
    this.lineWidth = opts.lineWidth ?? 1.5
    this.setPadding(0.03, [0, 0.05])
  }

  onAdd() {
    this.unsubscribe?.()
    this.unsubscribe = this.histogram.onChange(() => this.update())
  }
  onRemove() {
    this.unsubscribe?.()
    this.unsubscribe = null
  }

  /** Redraw after changing `mode` or the style */
  update() {
    this.heightsOf = null
    this.notify()
  }

  get count() {
    return this.histogram.binCount
  }

  /** Height of every bin in the current mode */
  get values(): Float64Array {
    const h = this.histogram
    if (this.heightsOf !== this.mode || this.heightsVersion !== h.version) {
      this.heights = this.mode === 'count' ? h.counts.slice() : h[this.mode]()
      this.heightsOf = this.mode
      this.heightsVersion = h.version
    }
    return this.heights
  }

  protected positionRange(): Range | null {
    const e = this.histogram.edges
    return [e[0], e[e.length - 1]]
  }

  protected valueRange(within: Range | undefined, positive: boolean): Range | null {
    const e = this.histogram.edges, values = this.values
    let lo = Infinity, hi = 0
    for (let i = 0; i < values.length; i++) {
      if (within && (e[i + 1] < within[0] || e[i] > within[1])) continue
      if (values[i] > hi) hi = values[i]
      if (values[i] > 0 && values[i] < lo) lo = values[i]
    }
    if (hi === 0) return positive ? null : [0, 1]
    return [positive ? logBaseline(lo) : 0, hi]
  }

  draw(r: Renderer, v: View) {
    const f = new Frame(v, this.horizontal), e = this.histogram.edges, values = this.values, n = values.length
    const base = Math.round(f.val(0))
    const fill = this.fillOpacity >= 1 ? this.color : withAlpha(this.color, this.fillOpacity)
    this.lastDrawnPoints = 0
    buf.reset()
    // several bins per pixel: join them into one bar as high as the highest, so that no peak disappears
    const bars: [number, number, number][] = []
    for (let i = 0; i < n; i++) {
      const a = Math.round(f.pos(e[i])), b = Math.round(f.pos(e[i + 1]))
      if (!f.visible(a, b)) continue
      const top = Math.round(f.val(values[i]))
      const last = bars[bars.length - 1]
      if (a === b && last && last[1] === b) {
        if ((top - last[2]) * f.valueDir > 0) last[2] = top
      } else bars.push([a, b, top])
    }
    this.lastDrawnPoints = bars.length
    if (bars.length === 0) return
    if (this.fillOpacity > 0) {
      for (const [a, b, top] of bars) f.rect(buf, a, b === a ? a + 1 : b, base, top)
      r.rects(buf.data, bars.length, fill)
    }
    buf.reset()
    if (this.style === 'steps') {
      f.point(buf, bars[0][0], base)
      for (const [a, b, top] of bars) {
        f.point(buf, a, top)
        f.point(buf, b, top)
      }
      f.point(buf, bars[bars.length - 1][1], base)
      r.polyline(buf.data, buf.length / 2, this.color, this.lineWidth * v.dpr)
      return
    }
    const border = this.borderColor
    // on narrow bars the border or gap would hide the fill
    if (border === null || Math.abs(bars.at(-1)![1] - bars[0][0]) / bars.length < 4 * v.dpr) return
    const w = Math.max(1, Math.round(v.dpr / 2))
    for (const [a, b, top] of bars) {
      if (top === base) continue
      if (border === undefined) f.rect(buf, a, a + Math.sign(b - a) * w, base, top)
      else f.outline(buf, a, b, base, top, w)
    }
    r.rects(buf.data, buf.length / 4, border ?? v.theme.plotBackground)
  }

  nearest(px: number, py: number, v: View): NearestHit | null {
    const f = new Frame(v, this.horizontal), h = this.histogram, values = this.values
    const mp = this.horizontal ? py : px, mv = this.horizontal ? px : py
    const p = this.horizontal ? v.pxToY(py) : v.pxToX(px)
    const i = p < h.edges[0] ? 0 : p > h.edges[h.binCount] ? h.binCount - 1 : h.indexOf(p)
    if (i < 0) return null
    const center = (h.edges[i] + h.edges[i + 1]) / 2
    const a = f.exactPos(h.edges[i]), b = f.exactPos(h.edges[i + 1]), base = f.exactVal(0), end = f.exactVal(values[i])
    const gap = (m: number, s: number, t: number) => Math.max(0, Math.min(s, t) - m, m - Math.max(s, t))
    const distance = Math.hypot(gap(mp, a, b), gap(mv, base, end))
    return this.horizontal
      ? { index: i, x: values[i], y: center, px: end, py: f.exactPos(center), distance }
      : { index: i, x: center, y: values[i], px: f.exactPos(center), py: end, distance }
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, fill: { color: withAlpha(this.color, this.fillOpacity), border: this.style === 'steps' ? this.color : undefined } }] : []
  }
}
