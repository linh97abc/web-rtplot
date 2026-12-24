import { keepSquare } from '../../axes/keepSquare.js'
import type { Plot } from '../../Plot.js'
import { BasePlottable, type PlottableStyle, type Range } from '../../Plottable.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { clampPx, putOutside } from './geometry.js'
import { PolarAxis } from './PolarAxis.js'

export interface PhasorPoint {
  /** Degrees */
  angle: number
  /** Length of the arrow in data units; negative = in the opposite direction */
  radius: number
  /** Text at the tip */
  label?: string
  /** Default: the color of the item */
  color?: string
}

export interface PhasorOptions extends PlottableStyle {
  points?: readonly PhasorPoint[]
  /** Its center, rotation and direction are used, also when they change. Default: center 0, 0 and angles counterclockwise from the right */
  axis?: PolarAxis
  /** CSS pixels (default 2) */
  lineWidth?: number
  /** Length and width of the heads in CSS pixels (default: from the line width) */
  headLength?: number
  headWidth?: number
  labelFont?: string
  /** Default: the text color of the theme */
  labelColor?: string
}

const buf = new FloatBuffer(256)
const plain = new PolarAxis()

/** Arrows from the center of a PolarAxis, with labels (like ScottPlot Phasor) */
export class Phasor extends BasePlottable {
  /** Change them at any time, then call update() */
  points: PhasorPoint[]
  axis: PolarAxis | null
  lineWidth: number
  headLength: number | null
  headWidth: number | null
  labelFont: string | null
  labelColor: string | null
  private release: (() => void) | null = null

  constructor(opts: PhasorOptions = {}) {
    super(opts)
    this.points = [...(opts.points ?? [])]
    this.axis = opts.axis ?? null
    this.lineWidth = opts.lineWidth ?? 2
    this.headLength = opts.headLength ?? null
    this.headWidth = opts.headWidth ?? null
    this.labelFont = opts.labelFont ?? null
    this.labelColor = opts.labelColor ?? null
    this.paddingX = this.paddingY = 0.05
  }

  /** Call after changing points or settings */
  update() { this.notify() }

  /** Replace all arrows */
  setPoints(points: readonly PhasorPoint[]) {
    this.points = [...points]
    this.notify()
  }

  onAdd(plot: Plot) { this.release = keepSquare(plot, this) }
  onRemove() {
    this.release?.()
    this.release = null
  }

  get count() { return this.points.length }

  private get polar() { return this.axis ?? plain }

  private range(horizontal: boolean): Range | null {
    const { polar } = this
    const c = horizontal ? polar.x : polar.y
    let lo = c, hi = c
    for (const { angle, radius } of this.points) {
      const p = horizontal ? polar.xOf(angle, radius) : polar.yOf(angle, radius)
      if (!isFinite(p)) continue
      if (p < lo) lo = p
      if (p > hi) hi = p
    }
    return this.points.length > 0 ? [lo, hi] : null
  }
  getXRange() { return this.range(true) }
  getYRange() { return this.range(false) }

  draw(r: Renderer, v: View) {
    const { polar, points } = this
    const cx = clampPx(v.xToPx(polar.x)), cy = clampPx(v.yToPx(polar.y))
    const half = (this.lineWidth / 2) * v.dpr
    const headLength = (this.headLength ?? this.lineWidth * 3 + 6) * v.dpr, headHalf = ((this.headWidth ?? this.lineWidth * 3 + 4) / 2) * v.dpr
    this.lastDrawnPoints = 0
    buf.reset()
    let color = this.color
    const flush = () => {
      if (buf.length > 0) r.strip(buf.data, buf.length / 4, color)
      buf.reset()
    }
    for (const p of points) {
      const x = clampPx(v.xToPx(polar.xOf(p.angle, p.radius))), y = clampPx(v.yToPx(polar.yOf(p.angle, p.radius)))
      const len = Math.hypot(x - cx, y - cy)
      if (!(len > 0)) continue
      // neighbors of the same color are drawn together
      const own = p.color ?? this.color
      if (own !== color) flush()
      color = own
      const ux = (x - cx) / len, uy = (y - cy) / len
      const head = Math.min(len, headLength), bx = x - ux * head, by = y - uy * head
      // pairs of points to the left and right of the arrow, from the center to the tip
      if (len > head) {
        buf.push4(cx + uy * half, cy - ux * half, cx - uy * half, cy + ux * half)
        buf.push4(bx + uy * half, by - ux * half, bx - uy * half, by + ux * half)
      }
      buf.push4(bx + uy * headHalf, by - ux * headHalf, bx - uy * headHalf, by + ux * headHalf)
      buf.push4(x, y, x, y)
      buf.push4(NaN, NaN, NaN, NaN)
      this.lastDrawnPoints++
    }
    flush()
    for (const p of points) {
      if (!p.label) continue
      const x = v.xToPx(polar.xOf(p.angle, p.radius)), y = v.yToPx(polar.yOf(p.angle, p.radius))
      // from the angle, so a length of 0 has a direction as well
      const sign = p.radius < 0 ? -1 : 1
      const dx = v.xToPx(polar.xOf(p.angle, sign)) - v.xToPx(polar.x), dy = v.yToPx(polar.yOf(p.angle, sign)) - v.yToPx(polar.y)
      const d = Math.hypot(dx, dy)
      if (d > 0) putOutside(v, p.label, x, y, dx / d, dy / d, this.labelFont ?? undefined, this.labelColor ?? undefined)
    }
  }
}
