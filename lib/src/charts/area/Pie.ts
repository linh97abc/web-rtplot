import { nextColor } from '../../palette.js'
import { BasePlottable, type LegendItem, type PlottableStyle, type Range } from '../../Plottable.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { contrastColor, toRgb } from './color.js'

export interface PieSlice {
  value: number
  label?: string
  /** Default: the next palette color */
  color?: string
  /** Distance moved out of the pie, as a fraction of the radius */
  explode?: number
  labelColor?: string
}

export type PieLabel = 'label' | 'percent' | 'value' | 'none' | ((slice: PieSlice, fraction: number) => string)

export interface PieOptions extends Omit<PlottableStyle, 'color'> {
  slices: readonly (PieSlice | number)[]
  /** Center and radius in data units (default 0, 0, 1). The pie is round even if the axes have different scales. */
  x?: number
  y?: number
  radius?: number
  /** Size of the hole of a donut, 0..1 of the radius (default 0) */
  donut?: number
  /** Degrees, clockwise; the first slice starts at the top (default 0) */
  rotation?: number
  /** For all slices without a value of their own */
  explode?: number
  /** Text of each slice (default 'label') */
  labels?: PieLabel
  /** Distance of the labels from the center, as a fraction of the radius. Above 1 = outside. Default: inside the slice */
  labelDistance?: number
  labelFont?: string
  /** Lines around the slices; default: the background color of the plot, 1.5 px wide */
  lineColor?: string
  lineWidth?: number
  /** Text in the middle of a donut */
  centerText?: string
}

const buf = new FloatBuffer(1024)

/**
 * Pie or donut chart (like ScottPlot Pie). The plot still has axes: hide them with
 * `xAxis: { visible: false, grid: false }` and the same for `yAxis` if they are not wanted.
 */
export class Pie extends BasePlottable {
  slices: PieSlice[]
  x: number
  y: number
  radius: number
  donut: number
  rotation: number
  explode: number
  labels: PieLabel
  labelDistance: number | null
  labelFont: string | null
  lineColor: string | null
  lineWidth: number
  centerText: string

  constructor(opts: PieOptions) {
    super(opts)
    this.slices = opts.slices.map((s) => {
      const slice = typeof s === 'number' ? { value: s } : { ...s }
      slice.color ??= nextColor()
      return slice
    })
    this.x = opts.x ?? 0
    this.y = opts.y ?? 0
    this.radius = opts.radius ?? 1
    this.donut = opts.donut ?? 0
    this.rotation = opts.rotation ?? 0
    this.explode = opts.explode ?? 0
    this.labels = opts.labels ?? 'label'
    this.labelDistance = opts.labelDistance ?? null
    this.labelFont = opts.labelFont ?? null
    this.lineColor = opts.lineColor ?? null
    this.lineWidth = opts.lineWidth ?? 1.5
    this.centerText = opts.centerText ?? ''
  }

  protected defaultColor() { return '#888888' }

  /** Call after changing slices or settings */
  update() { this.notify() }

  get count() { return this.slices.length }

  private get total() { return this.slices.reduce((s, p) => s + Math.max(0, p.value || 0), 0) }

  private get reach() {
    const out = Math.max(this.explode, ...this.slices.map((s) => s.explode ?? 0))
    // labels outside need some room
    return this.radius * (Math.max(1, (this.labelDistance ?? 0) + 0.15) + out)
  }
  getXRange(): Range { return [this.x - this.reach, this.x + this.reach] }
  getYRange(): Range { return [this.y - this.reach, this.y + this.reach] }
  paddingX = 0.03
  paddingY = 0.03

  private circle(v: View) {
    const cx = v.xToPx(this.x), cy = v.yToPx(this.y)
    const rx = Math.abs(v.xToPx(this.x + this.radius) - cx), ry = Math.abs(v.yToPx(this.y + this.radius) - cy)
    return { cx, cy, r: Math.min(rx, ry) }
  }

  /** Start and end of each slice in radians, clockwise from the top */
  private *angles(): Generator<{ slice: PieSlice; a0: number; a1: number; fraction: number }> {
    const total = this.total
    if (!(total > 0)) return
    let a = (this.rotation * Math.PI) / 180
    for (const slice of this.slices) {
      const fraction = Math.max(0, slice.value || 0) / total
      const a1 = a + fraction * 2 * Math.PI
      yield { slice, a0: a, a1, fraction }
      a = a1
    }
  }

  /** Index of the slice at (px, py) in device pixels, or -1. Get the view from plot.viewOf(pie). */
  sliceAt(px: number, py: number, v: View): number {
    const { cx, cy, r } = this.circle(v)
    let i = 0
    for (const { slice, a0, a1 } of this.angles()) {
      const e = (slice.explode ?? this.explode) * r, mid = (a0 + a1) / 2
      const dx = px - cx - Math.sin(mid) * e, dy = py - cy + Math.cos(mid) * e
      const dist = Math.hypot(dx, dy)
      const turn = 2 * Math.PI
      const a = ((((Math.atan2(dx, -dy) - a0) % turn) + turn) % turn) + a0
      if (dist <= r && dist >= r * this.donut && a < a1) return i
      i++
    }
    return -1
  }

  draw(r: Renderer, v: View) {
    const { cx, cy, r: radius } = this.circle(v)
    const inner = radius * Math.min(1, Math.max(0, this.donut))
    const border = this.lineColor ?? v.theme.plotBackground
    const single = this.slices.filter((s) => s.value > 0).length === 1
    this.lastDrawnPoints = 0
    for (const { slice, a0, a1, fraction } of this.angles()) {
      if (fraction === 0) continue
      const mid = (a0 + a1) / 2, e = (slice.explode ?? this.explode) * radius
      const ox = cx + Math.sin(mid) * e, oy = cy - Math.cos(mid) * e
      const n = Math.max(2, Math.ceil(((a1 - a0) * Math.sqrt(radius)) / 0.8))
      buf.reset()
      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n, s = Math.sin(a), c = -Math.cos(a)
        buf.push4(ox + s * radius, oy + c * radius, ox + s * inner, oy + c * inner)
      }
      r.strip(buf.data, n + 1, slice.color!)
      this.lastDrawnPoints += n + 1
      if (this.lineWidth > 0) {
        buf.reset()
        const arc = (q: number, back: boolean) => {
          for (let i = 0; i <= n; i++) {
            const a = a0 + ((a1 - a0) * (back ? n - i : i)) / n
            buf.push2(ox + Math.sin(a) * q, oy - Math.cos(a) * q)
          }
        }
        arc(radius, false)
        if (single) buf.push2(NaN, NaN)
        if (inner > 0) arc(inner, true)
        else if (!single) buf.push2(ox, oy)
        if (!single) buf.push2(buf.data[0], buf.data[1])
        r.polyline(buf.data, buf.length / 2, border, this.lineWidth * v.dpr)
      }
      const text = this.labelOf(slice, fraction)
      if (!text) continue
      const distance = this.labelDistance ?? (this.donut > 0 ? (1 + this.donut) / 2 : 0.65)
      const lx = ox + Math.sin(mid) * radius * distance, ly = oy - Math.cos(mid) * radius * distance
      const outside = distance > 1
      const side = Math.sin(mid)
      v.text(text, lx, ly, {
        h: !outside || Math.abs(side) < 0.2 ? 'center' : side > 0 ? 'left' : 'right',
        v: 'middle',
        font: this.labelFont ?? undefined,
        color: slice.labelColor ?? (outside ? v.theme.text : contrastColor(...toRgb(slice.color!))),
        clip: !outside,
      })
    }
    if (this.centerText) v.text(this.centerText, cx, cy, { h: 'center', v: 'middle', font: this.labelFont ?? undefined })
  }

  private labelOf(s: PieSlice, fraction: number): string {
    switch (this.labels) {
      case 'none': return ''
      case 'label': return s.label ?? ''
      case 'value': return String(s.value)
      case 'percent': return `${(fraction * 100).toFixed(1)}%`
      default: return this.labels(s, fraction)
    }
  }

  getLegendItems(): LegendItem[] {
    return this.slices.filter((s) => s.label).map((s) => ({ label: s.label!, fill: { color: s.color! } }))
  }
}
