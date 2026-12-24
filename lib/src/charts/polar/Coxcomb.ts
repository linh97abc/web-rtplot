import { nextColor } from '../../palette.js'
import type { LegendItem } from '../../Plottable.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { contrastColor, toRgb } from '../area/color.js'
import { circleSteps, clampPx, lines, radiusPx } from './geometry.js'
import { PolarChart, type PolarChartOptions } from './PolarChart.js'

export interface CoxcombSlice {
  /** Radius of the slice. Values below 0 and NaN are drawn as 0. */
  value: number
  label?: string
  /** Default: the next palette color */
  color?: string
  labelColor?: string
}

export type CoxcombLabel = 'label' | 'value' | 'none' | ((slice: CoxcombSlice) => string)

export interface CoxcombOptions extends PolarChartOptions {
  slices: readonly (CoxcombSlice | number)[]
  /** Text of each slice (default 'label') */
  labels?: CoxcombLabel
  /** Distance of the labels from the center, as a fraction of the radius of their slice. Default: outside the outermost circle */
  labelDistance?: number
  labelFont?: string
  /** Lines around the slices; default: the background color of the plot, 1.5 px wide */
  lineColor?: string
  lineWidth?: number
}

const buf = new FloatBuffer(1024)
const radiusOf = (s: CoxcombSlice) => (s.value > 0 && s.value < Infinity ? s.value : 0)

/**
 * Slices of equal angle whose radius shows the value (like ScottPlot Coxcomb). The first one starts at the top.
 * The plot still has axes: hide them with `xAxis: { visible: false, grid: false }` and the same for `yAxis`.
 */
export class Coxcomb extends PolarChart {
  /** Change them at any time, then call update() */
  slices: CoxcombSlice[] = []
  labels: CoxcombLabel
  labelDistance: number | null
  labelFont: string | null
  lineColor: string | null
  lineWidth: number

  constructor(opts: CoxcombOptions) {
    super(opts, {})
    this.setSlices(opts.slices)
    this.labels = opts.labels ?? 'label'
    this.labelDistance = opts.labelDistance ?? null
    this.labelFont = opts.labelFont ?? null
    this.lineColor = opts.lineColor ?? null
    this.lineWidth = opts.lineWidth ?? 1.5
  }

  /** Replace all slices */
  setSlices(slices: readonly (CoxcombSlice | number)[]) {
    this.slices = slices.map((s) => {
      const slice = typeof s === 'number' ? { value: s } : { ...s }
      slice.color ??= nextColor()
      return slice
    })
    this.notify()
  }

  /** New values for the slices there are */
  setValues(values: ArrayLike<number>) {
    for (let i = 0; i < Math.min(values.length, this.slices.length); i++) this.slices[i].value = values[i]
    this.notify()
  }

  get count() { return this.slices.length }

  protected largest() {
    let max = 0
    for (const s of this.slices) max = Math.max(max, radiusOf(s))
    return max
  }

  protected placeSpokes() {
    const n = this.slices.length
    this.axis.spokes.length = n
    for (let i = 0; i < n; i++) {
      const slice = this.slices[i]
      const s = this.setSpoke(i, (360 * (i + 0.5)) / n, this.labelDistance === null ? this.labelOf(slice) : '')
      s.lineWidth = 0
      s.labelColor = slice.labelColor
      s.labelFont = this.labelFont ?? undefined
    }
  }

  /** Index of the slice at (px, py) in device pixels, or -1. Get the view from plot.viewOf(coxcomb). */
  sliceAt(px: number, py: number, v: View): number {
    const n = this.slices.length
    const { angle, radius } = this.axis.toPolar(v.pxToX(px), v.pxToY(py))
    const i = Math.min(n - 1, Math.floor((angle * n) / 360))
    return i >= 0 && radius <= radiusOf(this.slices[i]) ? i : -1
  }

  protected drawData(r: Renderer, v: View) {
    const { axis, slices } = this, n = slices.length, step = 360 / n
    const cx = v.xToPx(axis.x), cy = v.yToPx(axis.y)
    const pieces = (radius: number) => Math.max(1, Math.ceil(circleSteps(radiusPx(v, axis.x, axis.y, radius)) / n))
    this.lastDrawnPoints = 0
    for (let i = 0; i < n; i++) {
      const radius = radiusOf(slices[i])
      if (radius === 0) continue
      buf.reset()
      const m = pieces(radius)
      for (let j = 0; j <= m; j++) {
        const a = step * (i + j / m)
        buf.push4(clampPx(v.xToPx(axis.xOf(a, radius))), clampPx(v.yToPx(axis.yOf(a, radius))), cx, cy)
      }
      r.strip(buf.data, m + 1, slices[i].color!)
      this.lastDrawnPoints += m + 1
    }
    if (this.lineWidth > 0) {
      lines.begin(r, v)
      lines.style(this.lineColor ?? v.theme.plotBackground, this.lineWidth, 'solid')
      for (let i = 0; i < n; i++) {
        const radius = radiusOf(slices[i])
        if (radius === 0) continue
        const m = pieces(radius)
        lines.lift()
        if (n > 1) lines.point(cx, cy)
        for (let j = 0; j <= m; j++) {
          const a = step * (i + j / m)
          lines.point(v.xToPx(axis.xOf(a, radius)), v.yToPx(axis.yOf(a, radius)))
        }
        if (n > 1) lines.point(cx, cy)
      }
      lines.flush()
    }
    if (this.labelDistance !== null) this.drawLabels(v, this.labelDistance)
  }

  private drawLabels(v: View, distance: number) {
    const { axis, slices } = this
    for (let i = 0; i < slices.length; i++) {
      const s = slices[i], text = this.labelOf(s)
      if (!text) continue
      const a = (360 * (i + 0.5)) / slices.length, radius = radiusOf(s) * distance
      v.text(text, v.xToPx(axis.xOf(a, radius)), v.yToPx(axis.yOf(a, radius)), {
        h: 'center', v: 'middle', font: this.labelFont ?? undefined,
        color: s.labelColor ?? (distance >= 1 ? v.theme.text : contrastColor(...toRgb(s.color!))),
      })
    }
  }

  private labelOf(s: CoxcombSlice): string {
    switch (this.labels) {
      case 'none': return ''
      case 'label': return s.label ?? ''
      case 'value': return String(s.value)
      default: return this.labels(s)
    }
  }

  getLegendItems(): LegendItem[] {
    return this.slices.filter((s) => s.label).map((s) => ({ label: s.label!, fill: { color: s.color! } }))
  }
}
