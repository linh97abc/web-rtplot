import { BasePlottable, type LegendItem, type PlottableStyle, type Range } from '../../Plottable.js'
import { dashOf, type LinePattern } from '../../plottables/style.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { withAlpha } from './color.js'

export interface ShapeStyle extends PlottableStyle {
  /** Default: `color` with 30% opacity; '' = not filled */
  fillColor?: string
  /** Default: `color` */
  lineColor?: string
  /** CSS pixels, 0 = no outline (default 1.5) */
  lineWidth?: number
  /** Default 'solid' */
  linePattern?: LinePattern
}

/** Very large values would become Infinity as 32-bit floats */
const clampPx = (p: number) => (p < -1e9 ? -1e9 : p > 1e9 ? 1e9 : p)

const buf = new FloatBuffer(2048), out = new FloatBuffer(2048)

/** Base of all shapes. Everything is in data coordinates, so a circle is only round if both axes have the same scale. */
export abstract class Shape extends BasePlottable {
  fillColor: string | null
  lineColor: string | null
  lineWidth: number
  linePattern: LinePattern

  constructor(opts: ShapeStyle) {
    super(opts)
    this.fillColor = opts.fillColor ?? null
    this.lineColor = opts.lineColor ?? null
    this.lineWidth = opts.lineWidth ?? 1.5
    this.linePattern = opts.linePattern ?? 'solid'
  }

  /** Call after changing position, size or style */
  update() { this.notify() }

  /** Corners [x0, y0, x1, y1...]; `steps` = how many pieces a full circle should have */
  protected abstract outline(steps: number): ArrayLike<number>
  /** false = a line instead of an area */
  protected get closed() { return true }

  private range(axis: 0 | 1): Range | null {
    const p = this.outline(360)
    let lo = Infinity, hi = -Infinity
    for (let i = axis; i < p.length; i += 2) {
      lo = Math.min(lo, p[i])
      hi = Math.max(hi, p[i])
    }
    return lo <= hi ? [lo, hi] : null
  }
  getXRange() { return this.range(0) }
  getYRange() { return this.range(1) }

  protected get fill(): string { return this.fillColor ?? withAlpha(this.color, 0.3) }

  protected fillShape(r: Renderer, _v: View, count: number) {
    r.polygon(buf.data, count, this.fill)
  }

  draw(r: Renderer, v: View) {
    const size = (get: Range, toPx: (n: number) => number) => Math.abs(clampPx(toPx(get[1])) - clampPx(toPx(get[0])))
    // smooth at any zoom: about 0.1 px between the arc and the straight pieces
    const xr = this.getXRange(), yr = this.getYRange()
    this.lastDrawnPoints = 0
    if (!xr || !yr) return // nothing, or NaN somewhere
    const px = Math.max(size(xr, v.xToPx), size(yr, v.yToPx))
    const steps = Math.min(720, Math.max(36, Math.ceil(Math.sqrt(px) * 5)))
    const p = this.outline(steps), n = p.length / 2
    this.lastDrawnPoints = n
    if (n < 2) return
    buf.reset()
    for (let i = 0; i < n; i++) buf.push2(clampPx(v.xToPx(p[i * 2])), clampPx(v.yToPx(p[i * 2 + 1])))
    if (this.closed && this.fillColor !== '') this.fillShape(r, v, n)
    if (this.lineWidth <= 0) return
    out.reset()
    for (let i = 0; i < n; i++) out.push2(buf.data[i * 2], buf.data[i * 2 + 1])
    // go on to the second point, so the first corner is joined like the others
    if (this.closed) out.push4(buf.data[0], buf.data[1], buf.data[2], buf.data[3])
    r.polyline(out.data, this.linePattern !== 'solid' && this.closed ? n + 1 : out.length / 2, this.lineColor ?? this.color, this.lineWidth * v.dpr, dashOf(this.linePattern, this.lineWidth, v.dpr))
  }

  getLegendItems(): LegendItem[] {
    if (!this.name) return []
    const line = this.lineColor ?? this.color
    return [this.closed && this.fillColor !== ''
      ? { label: this.name, fill: { color: this.fill, border: this.lineWidth > 0 ? line : undefined } }
      : { label: this.name, line: { color: line, width: this.lineWidth, dash: dashOf(this.linePattern, this.lineWidth, 1) } }]
  }
}

export interface RectangleOptions extends ShapeStyle {
  x: Range
  y: Range
}

export class Rectangle extends Shape {
  x: Range
  y: Range

  constructor(opts: RectangleOptions) {
    super(opts)
    this.x = opts.x
    this.y = opts.y
  }

  protected outline() {
    const [x0, x1] = this.x, [y0, y1] = this.y
    return [x0, y0, x1, y0, x1, y1, x0, y1]
  }
}

export interface PolygonOptions extends ShapeStyle {
  /** Corners; the outline must not cross itself. Corners that are not finite are skipped. */
  points: readonly (readonly [number, number])[]
}

export class Polygon extends Shape {
  points: readonly (readonly [number, number])[]

  constructor(opts: PolygonOptions) {
    super(opts)
    this.points = opts.points
  }

  protected outline() { return this.points.filter(([x, y]) => isFinite(x) && isFinite(y)).flat() }
}

export interface EllipseOptions extends ShapeStyle {
  /** Center */
  x: number
  y: number
  radiusX: number
  /** Default: same as radiusX (a circle) */
  radiusY?: number
  /** Degrees, counterclockwise */
  rotation?: number
}

const RAD = Math.PI / 180

export class Ellipse extends Shape {
  x: number
  y: number
  radiusX: number
  radiusY: number
  rotation: number

  constructor(opts: EllipseOptions) {
    super(opts)
    this.x = opts.x
    this.y = opts.y
    this.radiusX = opts.radiusX
    this.radiusY = opts.radiusY ?? opts.radiusX
    this.rotation = opts.rotation ?? 0
  }

  /** Append points of the arc from `start` over `sweep` degrees, `k` = scale of the radii */
  protected arc(to: number[], start: number, sweep: number, pieces: number, k = 1) {
    const cr = Math.cos(this.rotation * RAD), sr = Math.sin(this.rotation * RAD)
    for (let i = 0; i <= pieces; i++) {
      const a = (start + (sweep * i) / pieces) * RAD
      const x = Math.cos(a) * this.radiusX * k, y = Math.sin(a) * this.radiusY * k
      to.push(this.x + x * cr - y * sr, this.y + x * sr + y * cr)
    }
  }

  protected outline(steps: number) {
    const p: number[] = []
    this.arc(p, 0, 360, steps)
    p.length -= 2 // the last point is the first one again
    return p
  }
}

export interface CircleOptions extends ShapeStyle {
  x: number
  y: number
  radius: number
}

export class Circle extends Ellipse {
  constructor(opts: CircleOptions) {
    super({ ...opts, radiusX: opts.radius })
  }
}

export interface ArcOptions extends EllipseOptions {
  /** Degrees, counterclockwise from the direction of the X axis */
  startAngle: number
  /** Degrees; negative = clockwise */
  sweepAngle: number
}

/** Part of the outline of an ellipse */
export class Arc extends Ellipse {
  startAngle: number
  sweepAngle: number

  constructor(opts: ArcOptions) {
    super(opts)
    this.startAngle = opts.startAngle
    this.sweepAngle = Math.max(-360, Math.min(360, opts.sweepAngle))
  }

  protected get pieces() { return Math.abs(this.sweepAngle) / 360 }
  protected get closed() { return false }

  protected outline(steps: number) {
    const p: number[] = []
    this.arc(p, this.startAngle, this.sweepAngle, Math.max(1, Math.ceil(steps * this.pieces)))
    return p
  }
}

export interface SectorOptions extends ArcOptions {
  /** Size of the hole, 0..1 of the radius: > 0 makes a ring segment (default 0) */
  innerRadius?: number
}

/** Slice of an ellipse, or of a ring */
export class Sector extends Arc {
  innerRadius: number

  constructor(opts: SectorOptions) {
    super(opts)
    this.innerRadius = opts.innerRadius ?? 0
  }

  protected get closed() { return true }

  protected outline(steps: number) {
    const n = Math.max(1, Math.ceil(steps * this.pieces))
    const p: number[] = []
    this.arc(p, this.startAngle, this.sweepAngle, n)
    // the inner edge has as many points as the outer one, so fillShape can pair them
    this.arc(p, this.startAngle + this.sweepAngle, -this.sweepAngle, n, this.innerRadius)
    return p
  }

  protected fillShape(r: Renderer, _v: View, count: number) {
    out.reset()
    const d = buf.data
    for (let i = 0, k = count - 1; i < count / 2; i++, k--) out.push4(d[i * 2], d[i * 2 + 1], d[k * 2], d[k * 2 + 1])
    r.strip(out.data, count / 2, this.fill)
  }
}
