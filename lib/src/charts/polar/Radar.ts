import { nextColor } from '../../palette.js'
import type { LegendItem } from '../../Plottable.js'
import { dashOf, type LinePattern } from '../../plottables/style.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { withAlpha } from '../area/color.js'
import { clampPx, lines } from './geometry.js'
import { PolarChart, type PolarChartOptions } from './PolarChart.js'

export interface RadarSeries {
  /** One value per spoke. Values below 0 are drawn as 0, NaN leaves a gap. */
  values: ArrayLike<number>
  /** Shown in the legend */
  name?: string
  /** Default: the next palette color */
  color?: string
  /** Default: `color` with 25% opacity; '' = not filled */
  fillColor?: string
  /** Default: `color` */
  lineColor?: string
  /** CSS pixels, 0 = no outline (default 2) */
  lineWidth?: number
  linePattern?: LinePattern
  visible?: boolean
}

export interface RadarOptions extends PolarChartOptions {
  series: readonly (RadarSeries | ArrayLike<number>)[]
  /** Text at the end of each spoke */
  labels?: readonly string[]
  /** Lines of equal value: polygons (default) or circles */
  grid?: 'straight' | 'round'
}

const buf = new FloatBuffer(256)
const isList = (s: RadarSeries | ArrayLike<number>): s is ArrayLike<number> => 'length' in s

/**
 * Radar chart (like ScottPlot Radar): each series is a closed shape with one corner per spoke. The plot still has axes:
 * hide them with `xAxis: { visible: false, grid: false }` and the same for `yAxis` if they are not wanted.
 */
export class Radar extends PolarChart {
  /** Change values or styles at any time, then call update() */
  series: RadarSeries[]
  labels: readonly string[]

  constructor(opts: RadarOptions) {
    super(opts, { grid: opts.grid ?? 'straight' })
    this.series = opts.series.map((s) => {
      const series = isList(s) ? { values: s } : { ...s }
      series.color ??= nextColor()
      return series
    })
    this.labels = opts.labels ?? []
  }

  get grid() { return this.axis.grid }
  set grid(g: 'straight' | 'round') { this.axis.grid = g }

  /** Replace the values of one series */
  setValues(series: number, values: ArrayLike<number>) {
    this.series[series].values = values
    this.notify()
  }

  get count() { return this.series.reduce((n, s) => n + s.values.length, 0) }

  private get spokeCount() {
    let n = this.labels.length
    for (const s of this.series) n = Math.max(n, s.values.length)
    return n
  }

  protected largest() {
    let max = 0
    for (const { values, visible } of this.series) {
      if (visible === false) continue
      for (let i = 0; i < values.length; i++) if (values[i] > max && values[i] < Infinity) max = values[i]
    }
    return max
  }

  protected placeSpokes() {
    const n = this.spokeCount
    this.axis.spokes.length = n
    for (let i = 0; i < n; i++) this.setSpoke(i, (360 * i) / n, this.labels[i] ?? '')
  }

  protected drawData(r: Renderer, v: View) {
    const { axis } = this, n = this.spokeCount
    const cx = v.xToPx(axis.x), cy = v.yToPx(axis.y)
    this.lastDrawnPoints = 0
    for (const s of this.series) {
      if (s.visible === false || n === 0) continue
      // triangles from the center to each side: fills any shape without cutting it up first
      buf.reset()
      for (let i = 0; i <= n; i++) {
        const value = s.values[i % n] ?? NaN, radius = value > 0 ? value : value <= 0 ? 0 : NaN
        const angle = (360 * (i % n)) / n
        buf.push4(clampPx(v.xToPx(axis.xOf(angle, radius))), clampPx(v.yToPx(axis.yOf(angle, radius))), cx, cy)
      }
      this.lastDrawnPoints += n
      const fill = this.fillOf(s)
      if (fill && n > 2) r.strip(buf.data, n + 1, fill)
      const width = s.lineWidth ?? 2, d = buf.data
      if (width <= 0) continue
      lines.begin(r, v)
      lines.style(s.lineColor ?? s.color!, width, s.linePattern ?? 'solid')
      if (n === 1) lines.point(cx, cy)
      for (let i = 0; i <= n; i++) lines.point(d[i * 4], d[i * 4 + 1])
      // go on to the second point, so the first corner is joined like the others
      if (n > 2 && (s.linePattern ?? 'solid') === 'solid') lines.point(d[4], d[5])
      lines.flush()
    }
  }

  private fillOf(s: RadarSeries) { return s.fillColor ?? withAlpha(s.color!, 0.25) }

  getLegendItems(): LegendItem[] {
    return this.series.filter((s) => s.name && s.visible !== false).map((s) => {
      const fill = this.fillOf(s), color = s.lineColor ?? s.color!, width = s.lineWidth ?? 2
      return fill
        ? { label: s.name!, fill: { color: fill, border: width > 0 ? color : undefined } }
        : { label: s.name!, line: { color, width, dash: dashOf(s.linePattern ?? 'solid', width, 1) } }
    })
  }
}
