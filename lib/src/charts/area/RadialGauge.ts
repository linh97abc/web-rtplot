import { nextColor } from '../../palette.js'
import { BasePlottable, type LegendItem, type PlottableStyle, type Range } from '../../Plottable.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import { fontSize, scaleFont } from '../../text/text.js'
import type { View } from '../../View.js'
import { contrastColor, toRgb, withAlpha } from './color.js'

export interface GaugeItem {
  value: number
  /** Shown in the legend, and on the ring with `labels: 'label'` */
  label?: string
  /** Default: the next palette color */
  color?: string
  labelColor?: string
}

export type GaugeLabel = 'value' | 'label' | 'percent' | 'none' | ((item: GaugeItem, fraction: number) => string)

/**
 * 'stacked': one ring per value, all from the same angle. 'sequential': each one starts where the previous one ends.
 * 'single': like sequential, but all on one ring
 */
export type GaugeMode = 'stacked' | 'sequential' | 'single'

export interface RadialGaugeOptions extends Omit<PlottableStyle, 'color'> {
  gauges: readonly (GaugeItem | number)[]
  /** Center and radius in data units (default 0, 0, 1). The rings are round even if the axes have different scales. */
  x?: number
  y?: number
  radius?: number
  /** Default 'stacked' */
  mode?: GaugeMode
  /** Where the first value is (default 'inside-out') */
  order?: 'inside-out' | 'outside-in'
  /**
   * Values at the two ends of the angular range; values outside are cut off. Default: from the values, including 0.
   * Set them for live data, or the scale changes with the largest value.
   */
  min?: number
  max?: number
  /** Where 0 is, in degrees clockwise from the top (default 0). Negative values go the other way from there. */
  startAngle?: number
  /** Degrees from `min` to `max` (default 360) */
  angularRange?: number
  /** Direction of larger values (default true) */
  clockwise?: boolean
  /** Size of the hole, 0..1 of the radius (default 0.25, or 0.7 with only one ring) */
  hole?: number
  /** Space between the rings as a fraction of their width (default 0.3) */
  spacing?: number
  /** Ends of the rings (default 'round') */
  caps?: 'round' | 'flat'
  /** Text on each ring (default 'value') */
  labels?: GaugeLabel
  /** Place along the filled part, from 0 = its start to 1 = its end (default 1) */
  labelPosition?: number
  /** Default: the font of the theme, sized to the rings */
  labelFont?: string
  /** Strength of the rings behind the values, 0 = none (default 0.15) */
  backgroundOpacity?: number
  /** Default: the color of the ring; in 'single' mode the text color of the theme */
  backgroundColor?: string
  /** Background rings are full circles even if the angular range is smaller (default false) */
  circularBackground?: boolean
  /** Text in the hole, made smaller if it does not fit */
  centerText?: string
  centerFont?: string
}

const TURN = 2 * Math.PI, RAD = Math.PI / 180
const clamp = (n: number, lo: number, hi: number) => (n < lo ? lo : n > hi ? hi : n)
const buf = new FloatBuffer(1024)

/**
 * Concentric rings, one per value (like ScottPlot RadialGaugePlot). For live data call setValues(), or change `gauges`
 * and call update(). The plot still has axes: hide them with `xAxis: { visible: false, grid: false }` and the same for `yAxis`.
 */
export class RadialGauge extends BasePlottable {
  gauges: GaugeItem[]
  x: number
  y: number
  radius: number
  mode: GaugeMode
  order: 'inside-out' | 'outside-in'
  min: number | null
  max: number | null
  startAngle: number
  angularRange: number
  clockwise: boolean
  hole: number | null
  spacing: number
  caps: 'round' | 'flat'
  labels: GaugeLabel
  labelPosition: number
  labelFont: string | null
  backgroundOpacity: number
  backgroundColor: string | null
  circularBackground: boolean
  centerText: string
  centerFont: string | null
  paddingX = 0.03
  paddingY = 0.03

  constructor(opts: RadialGaugeOptions) {
    super(opts)
    this.gauges = opts.gauges.map((g) => (typeof g === 'number' ? { value: g } : { ...g }))
    for (const g of this.gauges) g.color ??= nextColor()
    this.x = opts.x ?? 0
    this.y = opts.y ?? 0
    this.radius = opts.radius ?? 1
    this.mode = opts.mode ?? 'stacked'
    this.order = opts.order ?? 'inside-out'
    this.min = opts.min ?? null
    this.max = opts.max ?? null
    this.startAngle = opts.startAngle ?? 0
    this.angularRange = opts.angularRange ?? 360
    this.clockwise = opts.clockwise ?? true
    this.hole = opts.hole ?? null
    this.spacing = opts.spacing ?? 0.3
    this.caps = opts.caps ?? 'round'
    this.labels = opts.labels ?? 'value'
    this.labelPosition = opts.labelPosition ?? 1
    this.labelFont = opts.labelFont ?? null
    this.backgroundOpacity = opts.backgroundOpacity ?? 0.15
    this.backgroundColor = opts.backgroundColor ?? null
    this.circularBackground = opts.circularBackground ?? false
    this.centerText = opts.centerText ?? ''
    this.centerFont = opts.centerFont ?? null
  }

  protected defaultColor() { return '#888888' }

  /** Call after changing `gauges` or settings */
  update() { this.notify() }

  /** New values for the gauges, which keep their labels and colors. More values than before add gauges, fewer remove some. */
  setValues(values: ArrayLike<number>) {
    this.gauges.length = Math.min(this.gauges.length, values.length)
    for (let i = 0; i < values.length; i++) {
      if (i < this.gauges.length) this.gauges[i].value = values[i]
      else this.gauges.push({ value: values[i], color: nextColor() })
    }
    this.notify()
  }

  get count() { return this.gauges.length }

  getXRange(): Range { return [this.x - this.radius, this.x + this.radius] }
  getYRange(): Range { return [this.y - this.radius, this.y + this.radius] }

  /** Start and end of each gauge, and the ends of the scale, as angles in radians clockwise from the top */
  private angles() {
    let at = 0, lo = 0, hi = 0
    const spans = this.gauges.map((g) => {
      const value = g.value === g.value ? clamp(g.value, -1e300, 1e300) : 0
      const from = this.mode === 'stacked' ? 0 : at
      at = from + value
      lo = Math.min(lo, at)
      hi = Math.max(hi, at)
      return [from, at]
    })
    const min = this.min ?? lo, max = this.max ?? hi
    const range = clamp(this.angularRange, 0, 360) * RAD
    const perUnit = max > min ? (this.clockwise ? range : -range) / (max - min) : 0
    // `min` and `max` can both be on the same side of 0
    const zero = clamp(0, min, max)
    const angle = (v: number) => this.startAngle * RAD + (clamp(v, min, max) - zero) * perUnit
    return {
      min, max,
      arcs: spans.map(([a, b]) => ({ a0: angle(a), a1: angle(b) })),
      // without any scale the empty rings are still there
      from: angle(min), to: max > min ? angle(max) : this.startAngle * RAD + (this.clockwise ? range : -range),
    }
  }

  private circle(v: View) {
    const cx = v.xToPx(this.x), cy = v.yToPx(this.y)
    const rx = Math.abs(v.xToPx(this.x + this.radius) - cx), ry = Math.abs(v.yToPx(this.y + this.radius) - cy)
    const r = Math.min(rx, ry), rings = this.mode === 'single' ? 1 : this.gauges.length
    const hole = r * clamp(this.hole ?? (rings === 1 ? 0.7 : 0.25), 0, 1), spacing = Math.max(0, this.spacing)
    const width = (r - hole) / (rings + (rings - 1) * spacing)
    /** Radius of the middle of a ring */
    const middle = (i: number) => {
      const k = this.mode === 'single' ? 0 : this.order === 'inside-out' ? i : rings - 1 - i
      return hole + width * (0.5 + k * (1 + spacing))
    }
    return { cx, cy, hole, width, middle }
  }

  /** Index of the gauge whose ring is at (px, py) in device pixels, or -1. Get the view from plot.viewOf(gauge). */
  gaugeAt(px: number, py: number, v: View): number {
    const { cx, cy, width, middle } = this.circle(v)
    const dist = Math.hypot(px - cx, py - cy), a = Math.atan2(px - cx, cy - py)
    if (this.mode !== 'single') return this.gauges.findIndex((_, i) => Math.abs(dist - middle(i)) <= width / 2)
    if (Math.abs(dist - middle(0)) > width / 2) return -1
    return this.angles().arcs.findIndex(({ a0, a1 }) => {
      const from = Math.min(a0, a1)
      return ((((a - from) % TURN) + TURN) % TURN) < Math.abs(a1 - a0)
    })
  }

  /** Ring segment between two angles as one shape, so a semi-transparent color is even */
  private ring(r: Renderer, cx: number, cy: number, radius: number, width: number, a0: number, a1: number, round: boolean, color: string) {
    const h = width / 2, sweep = Math.abs(a1 - a0), dir = a1 < a0 ? -1 : 1
    if (sweep >= TURN - 1e-6) {
      round = false
      a1 = a0 + dir * TURN
    }
    buf.reset()
    /** Pair of points across the ring: `ahead` = distance along the tangent, `half` = half the width there */
    const pair = (a: number, ahead: number, half: number) => {
      const s = Math.sin(a), c = Math.cos(a), x = cx + s * radius + c * ahead, y = cy - c * radius + s * ahead
      buf.push4(x + s * half, y - c * half, x - s * half, y + c * half)
    }
    const steps = round ? Math.max(4, Math.min(24, Math.ceil(Math.sqrt(h) * 2))) : 0
    for (let i = steps; i > 0; i--) pair(a0, -dir * h * Math.sin((i / steps) * (Math.PI / 2)), h * Math.cos((i / steps) * (Math.PI / 2)))
    const n = Math.max(2, Math.ceil((Math.min(sweep, TURN) * Math.sqrt(radius + h)) / 0.8))
    for (let i = 0; i <= n; i++) pair(a0 + ((a1 - a0) * i) / n, 0, h)
    for (let i = 1; i <= steps; i++) pair(a1, dir * h * Math.sin((i / steps) * (Math.PI / 2)), h * Math.cos((i / steps) * (Math.PI / 2)))
    r.strip(buf.data, buf.length / 4, color)
    this.lastDrawnPoints += buf.length / 4
  }

  draw(r: Renderer, v: View) {
    this.lastDrawnPoints = 0
    const { cx, cy, hole, width, middle } = this.circle(v)
    if (!isFinite(cx + cy + hole + width)) return
    if (width > 0.01) this.drawRings(r, v, cx, cy, width, middle)
    if (!this.centerText) return
    const font = this.centerFont ?? v.theme.font
    const k = hole > 0 ? Math.min(1, (hole * 1.8) / v.measureText(this.centerText, font).width) : 1
    v.text(this.centerText, cx, cy, { h: 'center', v: 'middle', font: k < 1 ? scaleFont(font, k) : font })
  }

  private drawRings(r: Renderer, v: View, cx: number, cy: number, width: number, middle: (i: number) => number) {
    const { min, max, arcs, from, to } = this.angles()
    const single = this.mode === 'single', round = this.caps === 'round', opacity = clamp(this.backgroundOpacity, 0, 1)
    if (opacity > 0) {
      const end = this.circularBackground ? from + TURN : to
      for (let i = 0; i < (single ? 1 : arcs.length); i++) {
        const color = this.backgroundColor ?? (single ? v.theme.text : this.gauges[i].color!)
        this.ring(r, cx, cy, middle(i), width, from, end, round, withAlpha(color, opacity))
      }
    }
    // on one ring the caps reach over the neighbor: draw backwards, so every gauge ends round
    for (let k = 0; k < arcs.length; k++) {
      const i = single ? arcs.length - 1 - k : k, { a0, a1 } = arcs[i]
      if (a0 !== a1) this.ring(r, cx, cy, middle(i), width, a0, a1, round, this.gauges[i].color!)
    }
    if (this.labels === 'none') return
    for (let i = 0; i < arcs.length; i++) {
      const g = this.gauges[i]
      if (g.value !== g.value) continue
      const text = this.labelOf(g, max > min ? g.value / (max - min) : 0)
      if (text) this.drawLabel(v, cx, cy, middle(i), width, arcs[i], g, text, single)
    }
  }

  /** Along the ring at the end of the filled part, or behind it if there is not enough room */
  private drawLabel(v: View, cx: number, cy: number, radius: number, width: number, { a0, a1 }: { a0: number; a1: number }, g: GaugeItem, text: string, single: boolean) {
    let font = this.labelFont ?? v.theme.font
    let w = v.measureText(text, font).width
    if (!this.labelFont) {
      const size = fontSize(font)
      // the text is straight: on a small ring it must be short enough not to leave the curve
      const px = Math.floor(Math.min(20, (width / v.dpr) * 0.65, ((radius * 1.3) / Math.max(1, w)) * size))
      if (px < 6) return
      font = scaleFont(font, px / size)
      w *= px / size
    }
    const dir = a1 !== a0 ? Math.sign(a1 - a0) : this.clockwise ? 1 : -1
    const cap = this.caps === 'round' ? width / 2 : 0
    const sweep = Math.abs(a1 - a0), half = w / 2 / radius
    // half a cap may be written on
    const inset = Math.max(0, w / 2 + 3 * v.dpr - cap / 2) / radius
    const fits = sweep >= 2 * inset && sweep > 0
    if (!fits && single) return
    const a = fits ? a0 + dir * (inset + (sweep - 2 * inset) * clamp(this.labelPosition, 0, 1))
      : a1 + dir * (half + ((sweep > 0 ? cap : 0) + 3 * v.dpr) / radius)
    let rotation = (((a / RAD) % 360) + 360) % 360
    if (rotation > 90.001 && rotation < 269.999) rotation -= 180 // keep the text upright
    v.text(text, cx + Math.sin(a) * radius, cy - Math.cos(a) * radius, {
      h: 'center', v: 'middle', font, rotation, color: g.labelColor ?? (fits ? contrastColor(...toRgb(g.color!)) : v.theme.text),
    })
  }

  private labelOf(g: GaugeItem, fraction: number): string {
    switch (this.labels) {
      case 'none': return ''
      case 'label': return g.label ?? ''
      case 'value': return String(+g.value.toFixed(2))
      case 'percent': return `${+(fraction * 100).toFixed(1)}%`
      default: return this.labels(g, fraction)
    }
  }

  getLegendItems(): LegendItem[] {
    return this.gauges.filter((g) => g.label).map((g) => ({ label: g.label!, fill: { color: g.color! } }))
  }
}
