import { keepSquare } from '../../axes/keepSquare.js'
import { formatTick, niceTicks } from '../../axes/ticks.js'
import type { Plot } from '../../Plot.js'
import { BasePlottable, type LegendItem, type PlottableStyle, type Range } from '../../Plottable.js'
import type { LinePattern } from '../../plottables/style.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import { measureText } from '../../text/text.js'
import type { View } from '../../View.js'
import { circleSteps, clampPx, LABEL_GAP, labelShift, lines, putOutside, RAD, radiusPx } from './geometry.js'

/** What is not set is taken from the axis */
export interface PolarLineStyle {
  label?: string
  labelColor?: string
  labelFont?: string
  lineColor?: string
  /** CSS pixels, 0 = no line */
  lineWidth?: number
  linePattern?: LinePattern
}

/** A line around the center; its label is the tick label of that radius */
export interface PolarCircle extends PolarLineStyle {
  radius: number
}

/** A line from the center outwards, with its label at the end */
export interface PolarSpoke extends PolarLineStyle {
  /** Degrees, from the zero direction of the axis */
  angle: number
  /** As a fraction of the radius of the axis (default: spokeLength of the axis) */
  length?: number
}

/** A number of equal steps, or the radii */
export type PolarCircles = number | readonly (number | PolarCircle)[]
/** How many, or the angles, or labels for spokes at equal angles */
export type PolarSpokes = number | readonly (number | string | PolarSpoke)[]

export interface PolarAxisOptions extends PlottableStyle {
  /** Radius of the outermost circle, in data units (default 1) */
  radius?: number
  /** Center in data units (default 0, 0) */
  x?: number
  y?: number
  /** Where angle 0 is: degrees, counterclockwise from the right (default 0, 90 = top) */
  rotation?: number
  /** Angles grow clockwise (default false) */
  clockwise?: boolean
  /** Default: at round numbers */
  circles?: PolarCircles
  /** Default 12, labeled with their angle */
  spokes?: PolarSpokes
  /** As a fraction of the radius (default 1) */
  spokeLength?: number
  /** 'straight' = the circles become polygons with their corners on the spokes (default 'round') */
  grid?: 'round' | 'straight'
  /** Lines of circles and spokes, CSS pixels (default 1). Their color is `color`, by default the grid color of the theme */
  lineWidth?: number
  linePattern?: LinePattern
  labelFont?: string
  labelColor?: string
  /** Angle at which the labels of the circles are placed (default 0) */
  circleLabelAngle?: number
  /** Background within the radius (default: none) */
  fillColor?: string
}

export interface PolarArrays {
  xs: Float64Array
  ys: Float64Array
}

const fill = new FloatBuffer(1024)
/** Distance between the labels of the circles and the lines next to them, CSS pixels */
const CIRCLE_GAP = 3
const isSet = (n: number) => n > 0 && n < Infinity

/**
 * Circles and spokes to place other items on (like ScottPlot PolarAxis): convert angles and radii with toXY() or toArrays()
 * and use the result as x and y of a Scatter, Marker, Arrow... It keeps the scales of its x and y axis equal.
 * Hide those with `xAxis: { visible: false, grid: false }` and the same for `yAxis` if they are not wanted.
 */
export class PolarAxis extends BasePlottable {
  x: number
  y: number
  radius: number
  rotation: number
  clockwise: boolean
  spokes: PolarSpoke[] = []
  spokeLength: number
  grid: 'round' | 'straight'
  lineWidth: number
  linePattern: LinePattern
  labelFont: string | null
  labelColor: string | null
  circleLabelAngle: number
  fillColor: string

  private rings: PolarCircle[] = []
  /** Equal steps the circles divide the radius into, 0 = round numbers, null = circles set one by one */
  private steps: number | null = 0
  /** The radius `rings` was made for */
  private ringsFor = NaN
  private corners: number[] = []
  private plot: Plot | null = null
  private release: (() => void) | null = null

  constructor(opts: PolarAxisOptions = {}) {
    super({ layer: 'background', ...opts })
    this.x = opts.x ?? 0
    this.y = opts.y ?? 0
    this.radius = opts.radius ?? 1
    this.rotation = opts.rotation ?? 0
    this.clockwise = opts.clockwise ?? false
    this.spokeLength = opts.spokeLength ?? 1
    this.grid = opts.grid ?? 'round'
    this.lineWidth = opts.lineWidth ?? 1
    this.linePattern = opts.linePattern ?? 'solid'
    this.labelFont = opts.labelFont ?? null
    this.labelColor = opts.labelColor ?? null
    this.circleLabelAngle = opts.circleLabelAngle ?? 0
    this.fillColor = opts.fillColor ?? ''
    this.setCircles(opts.circles)
    this.setSpokes(opts.spokes ?? 12)
    this.paddingX = this.paddingY = 0.02
  }

  protected defaultColor() { return '' }
  getLegendItems(): LegendItem[] { return [] }

  onAdd(plot: Plot) {
    this.plot = plot
    this.release = keepSquare(plot, this)
  }
  onRemove() {
    this.release?.()
    this.plot = this.release = null
  }

  /** Call after changing settings, circles or spokes */
  update() { this.notify() }

  /**
   * The circles, e.g. to style them one by one. Those made from a number of steps or at round numbers are made again
   * when the radius changes.
   */
  get circles(): PolarCircle[] {
    if (this.steps !== null && this.ringsFor !== this.radius) {
      this.ringsFor = this.radius
      this.rings = isSet(this.radius) ? this.makeRings(this.radius, this.steps) : []
    }
    return this.rings
  }
  set circles(c: PolarCircle[]) {
    this.rings = c
    this.steps = null
  }

  private makeRings(radius: number, steps: number): PolarCircle[] {
    if (steps > 0) {
      return Array.from({ length: steps }, (_, i) => {
        const r = (radius * (i + 1)) / steps
        return { radius: r, label: String(+r.toPrecision(3)) }
      })
    }
    const { ticks, step } = niceTicks(0, radius, 5)
    const rings: PolarCircle[] = ticks.filter((t) => t > 0).map((t) => ({ radius: t, label: formatTick(t, step) }))
    if (!(rings[rings.length - 1]?.radius >= radius * (1 - 1e-9))) rings.push({ radius })
    return rings
  }

  /** @param labels tick labels, for radii given as numbers (default: the radius). Without arguments: at round numbers */
  setCircles(circles?: PolarCircles, labels?: readonly string[]) {
    if (circles === undefined || typeof circles === 'number') {
      this.steps = circles === undefined ? 0 : Math.max(0, Math.floor(circles))
      this.ringsFor = NaN
      if (circles !== undefined && this.steps === 0) this.circles = []
    } else {
      this.circles = circles.map((c, i) => (typeof c === 'number' ? { radius: c, label: labels?.[i] ?? String(+c.toPrecision(6)) } : c))
    }
    this.notify()
  }

  setSpokes(spokes: PolarSpokes) {
    const at = (angle: number): PolarSpoke => ({ angle, label: `${+angle.toFixed(1)}°` })
    if (typeof spokes === 'number') {
      const n = Math.max(0, Math.floor(spokes))
      this.spokes = Array.from({ length: n }, (_, i) => at((360 * i) / n))
    } else {
      this.spokes = spokes.map((s, i) => (typeof s === 'number' ? at(s) : typeof s === 'string' ? { angle: (360 * i) / spokes.length, label: s } : s))
    }
    this.notify()
  }

  // ---- conversion ----

  /** Direction on screen in radians, counterclockwise from the right */
  private direction(angle: number) { return (this.rotation + (this.clockwise ? -angle : angle)) * RAD }

  /** x of a position in data units. The angle is in degrees; a negative radius is on the opposite side. */
  xOf(angle: number, radius: number): number { return this.x + radius * Math.cos(this.direction(angle)) }
  yOf(angle: number, radius: number): number { return this.y + radius * Math.sin(this.direction(angle)) }

  /** (angle in degrees, radius) → data coordinates */
  toXY(angle: number, radius: number): { x: number; y: number } {
    return { x: this.xOf(angle, radius), y: this.yOf(angle, radius) }
  }

  /** Data coordinates → angle in degrees (0 ≤ angle < 360) and radius */
  toPolar(x: number, y: number): { angle: number; radius: number } {
    const dx = x - this.x, dy = y - this.y
    const turn = Math.atan2(dy, dx) / RAD - this.rotation
    const angle = (((this.clockwise ? -turn : turn) % 360) + 360) % 360
    return { angle: angle === 360 ? 0 : angle, radius: Math.hypot(dx, dy) }
  }

  /**
   * Many positions at once, for the xs and ys of a Scatter.
   * @param out arrays to write to, if they are long enough; for data that changes all the time
   */
  toArrays(angles: ArrayLike<number>, radii: ArrayLike<number>, out?: PolarArrays): PolarArrays {
    const n = Math.min(angles.length, radii.length)
    const to = out && out.xs.length >= n && out.ys.length >= n ? out : { xs: new Float64Array(n), ys: new Float64Array(n) }
    for (let i = 0; i < n; i++) {
      const a = this.direction(angles[i])
      to.xs[i] = this.x + radii[i] * Math.cos(a)
      to.ys[i] = this.y + radii[i] * Math.sin(a)
    }
    return to
  }

  /** A polygon needs 3 corners */
  private get isStraight() { return this.grid === 'straight' && this.spokes.length > 2 }

  // ---- limits ----

  /** Half the range to show, so that the labels fit into a plot area of the current size */
  private reach(horizontal: boolean): number {
    let reach = this.radius
    const layout = this.plot?.layout
    const room = layout ? (horizontal ? layout.plot.w : layout.plot.h) / layout.dpr / 2 : 0
    /** `end` = distance from the center in data units, `px` = what the label needs beyond it */
    const include = (end: number, px: number) => {
      // very small plots: rather cut the labels off than show no circle
      const need = px > 0 ? (end * room) / Math.max(room * 0.25, room - px) : end
      if (need > reach) reach = need
    }
    const measure = (text: string, font?: string) => measureText(text, font ?? this.labelFont ?? this.plot!.theme.font)
    for (const s of this.spokes) {
      const a = this.direction(s.angle), u = Math.abs(horizontal ? Math.cos(a) : Math.sin(a))
      const end = u * this.radius * (s.length ?? this.spokeLength)
      if (!s.label || !(room > 1)) include(end, 0)
      else {
        const size = measure(s.label, s.labelFont), px = horizontal ? size.width : size.height
        include(end, labelShift(u, px, LABEL_GAP) + px / 2)
      }
    }
    const { circles } = this, outer = circles[circles.length - 1]
    if (outer?.label && this.isStraight && room > 1) {
      // centered beside the corner, so it sticks out
      const a = this.direction(this.circleLabelAngle), c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a))
      const { width, height } = measure(outer.label, outer.labelFont), side = (s * width + c * height) / 2 + CIRCLE_GAP
      include(outer.radius * (horizontal ? c : s), horizontal ? s * side + width / 2 : c * side + height / 2)
    }
    return reach
  }
  getXRange(): Range | null {
    if (!isSet(this.radius)) return null
    const r = this.reach(true)
    return [this.x - r, this.x + r]
  }
  getYRange(): Range | null {
    if (!isSet(this.radius)) return null
    const r = this.reach(false)
    return [this.y - r, this.y + r]
  }

  // ---- drawing ----

  /** Pixel positions along a circle or, with a straight grid, at its corners. The first one is not repeated. */
  private outline(v: View, radius: number, put: (px: number, py: number) => void): void {
    const { corners } = this
    const straight = corners.length > 2, n = straight ? corners.length : circleSteps(radiusPx(v, this.x, this.y, radius))
    for (let i = 0; i < n; i++) {
      const a = straight ? corners[i] : (2 * Math.PI * i) / n
      put(v.xToPx(this.x + radius * Math.cos(a)), v.yToPx(this.y + radius * Math.sin(a)))
    }
  }

  draw(r: Renderer, v: View) {
    this.lastDrawnPoints = 0
    if (!isSet(this.radius)) return
    this.corners.length = 0
    if (this.isStraight) {
      for (const s of this.spokes) if (isFinite(s.angle)) this.corners.push(this.direction(s.angle))
      this.corners.sort((a, b) => a - b)
    }
    const cx = v.xToPx(this.x), cy = v.yToPx(this.y)
    if (this.fillColor) {
      fill.reset()
      const put = (px: number, py: number) => fill.push4(clampPx(px), clampPx(py), cx, cy)
      this.outline(v, this.radius, put)
      fill.push4(fill.data[0], fill.data[1], cx, cy)
      r.strip(fill.data, fill.length / 4, this.fillColor)
    }
    const color = this.color || v.theme.grid
    const style = (s: PolarLineStyle) => lines.style(s.lineColor ?? color, s.lineWidth ?? this.lineWidth, s.linePattern ?? this.linePattern)
    lines.begin(r, v)
    for (const c of this.circles) {
      if (!isSet(c.radius)) continue
      style(c)
      let n = 0, x0 = 0, y0 = 0, x1 = 0, y1 = 0
      this.outline(v, c.radius, (px, py) => {
        if (n === 0) {
          x0 = px
          y0 = py
        } else if (n === 1) {
          x1 = px
          y1 = py
        }
        n++
        lines.point(px, py)
      })
      lines.point(x0, y0)
      // go on to the second point, so the first corner is joined like the others
      if ((c.linePattern ?? this.linePattern) === 'solid') lines.point(x1, y1)
    }
    for (const s of this.spokes) {
      const length = this.radius * (s.length ?? this.spokeLength)
      style(s)
      lines.point(cx, cy)
      lines.point(v.xToPx(this.xOf(s.angle, length)), v.yToPx(this.yOf(s.angle, length)))
    }
    lines.flush()
    this.drawLabels(v, cx, cy)
  }

  private drawLabels(v: View, cx: number, cy: number) {
    const font = this.labelFont ?? undefined, color = this.labelColor ?? undefined
    for (const s of this.spokes) {
      if (!s.label) continue
      const length = this.radius * (s.length ?? this.spokeLength)
      const px = v.xToPx(this.xOf(s.angle, length)), py = v.yToPx(this.yOf(s.angle, length))
      const d = Math.hypot(px - cx, py - cy)
      if (d > 0) putOutside(v, s.label, px, py, (px - cx) / d, (py - cy) / d, s.labelFont ?? font, s.labelColor ?? color)
    }
    // next to the spoke, on the side to which the angles grow
    const a = this.circleLabelAngle, gap = CIRCLE_GAP * v.dpr
    const straight = this.isStraight
    let last = 0
    for (const c of this.circles) {
      if (!c.label || !isSet(c.radius)) continue
      const px = v.xToPx(this.xOf(a, c.radius)), py = v.yToPx(this.yOf(a, c.radius))
      const d = Math.hypot(px - cx, py - cy)
      if (!(d > 0)) continue
      const f = c.labelFont ?? font, s = v.measureText(c.label, f)
      const ux = (px - cx) / d, uy = (py - cy) / d
      // half the size of the text along the spoke and across it
      const along = (Math.abs(ux) * s.width + Math.abs(uy) * s.height) / 2, across = (Math.abs(uy) * s.width + Math.abs(ux) * s.height) / 2
      if (Math.abs(d - last) < 2 * along + v.dpr) continue // no room
      last = d
      const qx = v.xToPx(this.xOf(a + 90, c.radius)) - cx, qy = v.yToPx(this.yOf(a + 90, c.radius)) - cy, q = Math.hypot(qx, qy)
      // inside the circle; the sides of a polygon would run through the text there
      const back = straight ? 0 : along + gap, side = across + gap
      v.text(c.label, px - ux * back + (qx / q) * side, py - uy * back + (qy / q) * side, { h: 'center', v: 'middle', font: f, color: c.labelColor ?? color })
    }
  }
}
