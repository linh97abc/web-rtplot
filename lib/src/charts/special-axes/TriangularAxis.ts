import { formatTick, niceTicks } from '../../axes/ticks.js'
import { cutter } from '../../plottables/style.js'
import { FloatBuffer, type Dash, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { checkLengths, periodOf, SpecialAxis, type LabelPlacer, type Mapping, type SpecialAxisStyle, type XYArrays } from './SpecialAxis.js'

/** One side of the triangle, with the scale of one of the three parts */
export interface TriangularEdge {
  title?: string
  /** For the line, ticks, labels and title of this edge; default: the colors of the whole axis */
  color?: string
  /** CSS pixels; default: that of the whole axis */
  lineWidth?: number
  /** Grid lines that belong to the ticks of this edge */
  gridColor?: string
}

export interface TriangularAxisOptions extends SpecialAxisStyle {
  /** The three edges; a string is the title */
  bottom?: string | TriangularEdge
  left?: string | TriangularEdge
  right?: string | TriangularEdge
  /** Direction in which the values grow around the triangle (default true) */
  clockwise?: boolean
  /** Number of intervals on each edge; default: depends on the size on screen */
  divisions?: number | null
  /** Text at a tick, from its fraction 0..1 */
  format?: (fraction: number) => string
  /** Inside of the triangle; '' = not filled (default) */
  fillColor?: string
  /** Length of the tick marks in CSS pixels (default 5) */
  tickLength?: number
  /** Default: the title font of the theme */
  titleFont?: string
}

/** Parts of a composition; they add up to 1 */
export interface Fractions {
  bottom: number
  left: number
  right: number
}

export interface FractionArrays {
  bottom: Float32Array | Float64Array
  left: Float32Array | Float64Array
  right: Float32Array | Float64Array
}

/** Height of a triangle with sides of length 1 */
const H = Math.sqrt(3) / 2
/** Corners: bottom left, bottom right, top */
const CORNER_X = [0, 1, 0.5], CORNER_Y = [0, 0, H]
/** The corner where the part of the edges [bottom, left, right] is 1 */
const CLOCKWISE = [0, 2, 1], COUNTERCLOCKWISE = [1, 0, 2]

/** Distance between ticks that is aimed for, and the smallest one of labels and grid lines, CSS pixels */
const SPACING = 36, LABEL_SPACING = 20, GRID_SPACING = 4
/** Distance between tick mark and label, and between label and title, CSS pixels */
const GAP = 3, TITLE_GAP = 6

const lines = new FloatBuffer(1024)
/** A triangle has at most 7 corners after cutting it off at 4 sides */
let poly = new Float64Array(16), next = new Float64Array(16)
const corners = new FloatBuffer(16)
const one = {
  p: { xs: new Float64Array(1), ys: new Float64Array(1) },
  f: { bottom: new Float64Array(1), left: new Float64Array(1), right: new Float64Array(1) },
}

/** Smallest divisor of n that is at least `min` */
function divisor(n: number, min: number) {
  let m = 1
  while (m < n && (m < min || n % m !== 0)) m++
  return m
}

/** One line, cut off far outside the view. Its dashes stay in place when that point moves. */
function addLine(xa: number, ya: number, xb: number, yb: number, period: number) {
  const i = lines.length
  cutter.segment(lines, xa, ya, xb, yb)
  if (!(period > 0) || lines.length === i) return
  const d = lines.data, len = Math.hypot(xb - xa, yb - ya), back = Math.hypot(d[i] - xa, d[i + 1] - ya) % period
  if (!(back > 0)) return
  d[i] -= ((xb - xa) / len) * back
  d[i + 1] -= ((yb - ya) / len) * back
}

/** Cuts the `n` corners in `poly` off at one side of the view: `axis` 0 = x, 1 = y; `sign` 1 = keep what is above `limit` */
function cutPolygon(n: number, axis: 0 | 1, limit: number, sign: 1 | -1): number {
  let k = 0
  for (let i = 0; i < n; i++) {
    const p = i * 2, q = ((i + 1) % n) * 2
    const a = (poly[p + axis] - limit) * sign, b = (poly[q + axis] - limit) * sign
    if (a >= 0) {
      next[k++] = poly[p]
      next[k++] = poly[p + 1]
    }
    if (a >= 0 === b >= 0) continue
    next[k + axis] = limit
    next[k + 1 - axis] = poly[p + 1 - axis] + (poly[q + 1 - axis] - poly[p + 1 - axis]) * (a / (a - b))
    k += 2
  }
  ;[poly, next] = [next, poly]
  return k / 2
}

/**
 * Triangle for compositions of three parts (like ScottPlot TriangularAxis, also called ternary plot). Each edge has the
 * scale of one part; the tick marks point along the grid lines of their part. The corners are at (0, 0), (1, 0) and
 * (0.5, 0.866) in the x/y coordinates of the plot: place other items with toXY(). Hide the axes of the plot with
 * `xAxis: { visible: false, grid: false }`, the same for `yAxis`, and `frame: false`.
 */
export class TriangularAxis extends SpecialAxis {
  bottom: TriangularEdge
  left: TriangularEdge
  right: TriangularEdge
  /** Items placed with toXY() have to be placed again after changing this */
  clockwise: boolean
  divisions: number | null
  format: ((fraction: number) => string) | null
  fillColor: string
  tickLength: number
  titleFont: string | null
  protected readonly box = [0, 1, 0, H] as const

  constructor(opts: TriangularAxisOptions = {}) {
    super(opts)
    const edge = (e: string | TriangularEdge = {}): TriangularEdge => (typeof e === 'string' ? { title: e } : { ...e })
    this.bottom = edge(opts.bottom)
    this.left = edge(opts.left)
    this.right = edge(opts.right)
    this.clockwise = opts.clockwise ?? true
    this.divisions = opts.divisions ?? null
    this.format = opts.format ?? null
    this.fillColor = opts.fillColor ?? ''
    this.tickLength = opts.tickLength ?? 5
    this.titleFont = opts.titleFont ?? null
  }

  // ---- conversion ----

  /**
   * Position of a composition. The parts may be given in any unit, only their ratio counts; without `right`, it is
   * what is missing to 1. Negative parts are outside the triangle. NaN if the sum is not above 0.
   */
  toXY(bottom: number, left: number, right = 1 - bottom - left): { x: number; y: number } {
    const { f, p } = one
    f.bottom[0] = bottom
    f.left[0] = left
    f.right[0] = right
    this.toXYArrays(f.bottom, f.left, f.right, p)
    return { x: p.xs[0], y: p.ys[0] }
  }

  /** Composition at a position; outside the triangle, some of its parts are negative */
  fromXY(x: number, y: number): Fractions {
    const { f, p } = one
    p.xs[0] = x
    p.ys[0] = y
    this.fromXYArrays(p.xs, p.ys, f)
    return { bottom: f.bottom[0], left: f.left[0], right: f.right[0] }
  }

  /** toXY() for many compositions; `out` may be the result of an earlier call */
  toXYArrays(bottom: ArrayLike<number>, left: ArrayLike<number>, right: ArrayLike<number> | null, out?: XYArrays): XYArrays {
    const n = bottom.length
    const { xs, ys } = (out ??= { xs: new Float64Array(n), ys: new Float64Array(n) })
    checkLengths(n, left, right ?? left, xs, ys)
    const cw = this.clockwise
    for (let i = 0; i < n; i++) {
      const b = bottom[i], l = left[i], r = right ? right[i] : 1 - b - l
      const sum = b + l + r
      if (!(sum > 0 && sum < Infinity)) {
        xs[i] = ys[i] = NaN
        continue
      }
      // the parts that are 1 at the top and at the bottom right
      const top = (cw ? l : r) / sum, side = (cw ? r : b) / sum
      xs[i] = side + top / 2
      ys[i] = top * H
    }
    return out
  }

  /** fromXY() for many positions; `out` may be the result of an earlier call */
  fromXYArrays(xs: ArrayLike<number>, ys: ArrayLike<number>, out?: FractionArrays): FractionArrays {
    const n = xs.length
    const { bottom, left, right } = (out ??= { bottom: new Float64Array(n), left: new Float64Array(n), right: new Float64Array(n) })
    checkLengths(n, ys, bottom, left, right)
    const cw = this.clockwise
    for (let i = 0; i < n; i++) {
      const top = ys[i] / H, side = xs[i] - top / 2, rest = 1 - top - side
      bottom[i] = cw ? rest : side
      left[i] = cw ? top : rest
      right[i] = cw ? side : top
    }
    return out
  }

  // ---- drawing ----

  private edge(i: number) { return i === 0 ? this.bottom : i === 1 ? this.left : this.right }

  /** Corners of edge i: the scale goes from `start` to `end`, grid lines run in the direction from `start` to `opposite` */
  private corners(i: number) {
    const at = this.clockwise ? CLOCKWISE : COUNTERCLOCKWISE, next = this.clockwise ? 2 : 1
    return { start: at[(i + next) % 3], end: at[i], opposite: at[(i + 3 - next) % 3] }
  }

  /** Smallest and largest value of a part that is 1 at `corner` in the view */
  private inView(m: Mapping, corner: number): [number, number] {
    // each part changes evenly in x and y, so the extremes are in the corners of the view
    const at = (x: number, y: number) => (corner === 2 ? y / H : corner === 1 ? x - y / H / 2 : 1 - x - y / H / 2)
    const a = at(m.xMin, m.yMin), b = at(m.xMax, m.yMin), c = at(m.xMin, m.yMax), d = at(m.xMax, m.yMax)
    return [Math.max(0, Math.min(a, b, c, d)), Math.min(1, Math.max(a, b, c, d))]
  }

  /** Distance between the lines of the grid as a fraction, and how many of them there are per label */
  private steps(m: Mapping, dpr: number): { step: number; every: number } {
    const px = Math.min(Math.abs(m.kx), Math.hypot(m.kx / 2, m.ky * H)) / dpr
    const n = this.divisions === null ? 0 : Math.min(10_000, Math.floor(this.divisions))
    if (!(n >= 1)) return { step: Math.min(1, niceTicks(0, SPACING / px, 1).step || 1), every: 1 }
    const fine = divisor(n, (GRID_SPACING * n) / px)
    return { step: fine / n, every: divisor(n / fine, (LABEL_SPACING * n) / px / fine) }
  }

  /** Calls `fn` for the ticks in view on edge i: position and outward direction in pixels, and the fraction */
  private ticks(m: Mapping, i: number, step: number, fn: (x: number, y: number, dx: number, dy: number, f: number) => void) {
    const { start, end, opposite } = this.corners(i)
    const sx = CORNER_X[start], sy = CORNER_Y[start], wx = CORNER_X[end] - sx, wy = CORNER_Y[end] - sy
    const dx = (sx - CORNER_X[opposite]) * m.kx, dy = (sy - CORNER_Y[opposite]) * m.ky, len = Math.hypot(dx, dy)
    const [lo, hi] = this.inView(m, end)
    for (let k = Math.ceil(lo / step - 1e-6), last = Math.floor(hi / step + 1e-6); k <= last; k++) {
      const f = k * step
      fn(m.x(sx + wx * f), m.y(sy + wy * f), dx / len, dy / len, f)
    }
  }

  protected drawLines(r: Renderer, v: View, m: Mapping) {
    const d = v.dpr
    if (this.fillColor) this.fill(r, m)

    /** Draw the lines collected for edge i, together with those of the next edge if they have the same color */
    const flush = (i: number, color: (i: number) => string, width: number, dash?: Dash) => {
      if (lines.length === 0 || (i < 2 && color(i) === color(i + 1))) return
      r.segments(lines.data, lines.length / 4, color(i), width, dash)
      this.lastDrawnPoints += lines.length / 2
      lines.reset()
    }
    const { step } = this.steps(m, d)
    cutter.begin(v)
    lines.reset()
    if (this.gridWidth > 0) {
      const color = (i: number) => this.edge(i).gridColor ?? this.gridColor ?? v.theme.grid
      const dash = this.dashIn(v), period = periodOf(dash)
      for (let i = 0; i < 3; i++) {
        const { start, end, opposite } = this.corners(i)
        const sx = CORNER_X[start], sy = CORNER_Y[start], ox = CORNER_X[opposite], oy = CORNER_Y[opposite]
        const ex = CORNER_X[end], ey = CORNER_Y[end]
        const [lo, hi] = this.inView(m, end)
        for (let k = Math.ceil(lo / step), last = Math.floor(hi / step); k <= last; k++) {
          const f = k * step
          if (f <= 0 || f > 1 - step / 2) continue // the edges themselves
          addLine(m.x(sx + (ex - sx) * f), m.y(sy + (ey - sy) * f), m.x(ox + (ex - ox) * f), m.y(oy + (ey - oy) * f), period)
        }
        flush(i, color, this.gridWidth * d, dash)
      }
    }

    const color = (i: number) => this.edge(i).color ?? (this.color || v.theme.axis)
    if (this.tickLength > 0) {
      const length = this.tickLength * d
      for (let i = 0; i < 3; i++) {
        this.ticks(m, i, step, (x, y, dx, dy) => addLine(x, y, x + dx * length, y + dy * length, 0))
        flush(i, color, d)
      }
    }

    const width = (i: number) => this.edge(i).lineWidth ?? this.lineWidth
    const same = color(0) === color(1) && color(1) === color(2) && width(0) === width(1) && width(1) === width(2)
    for (let i = 0; i < (same ? 1 : 3); i++) {
      lines.reset()
      cutter.begin(v)
      if (same) {
        // once around and on to the second corner, so that all corners are joined
        for (let k = 0; k < 5; k++) cutter.point(lines, m.x(CORNER_X[k % 3]), m.y(CORNER_Y[k % 3]))
      } else {
        const { start, end } = this.corners(i)
        cutter.point(lines, m.x(CORNER_X[start]), m.y(CORNER_Y[start]))
        cutter.point(lines, m.x(CORNER_X[end]), m.y(CORNER_Y[end]))
      }
      if (width(i) > 0 && lines.length > 0) r.polyline(lines.data, lines.length / 2, color(i), width(i) * d)
    }
  }

  private fill(r: Renderer, m: Mapping) {
    for (let i = 0; i < 3; i++) {
      poly[i * 2] = CORNER_X[i]
      poly[i * 2 + 1] = CORNER_Y[i]
    }
    // in data coordinates: the corners may be too far away for the numbers in a FloatBuffer
    let n = cutPolygon(3, 0, m.xMin, 1)
    n = cutPolygon(n, 0, m.xMax, -1)
    n = cutPolygon(n, 1, m.yMin, 1)
    n = cutPolygon(n, 1, m.yMax, -1)
    if (n < 3) return
    corners.reset()
    for (let i = 0; i < n; i++) corners.push2(m.x(poly[i * 2]), m.y(poly[i * 2 + 1]))
    r.polygon(corners.data, n, this.fillColor)
  }

  protected placeLabels(p: LabelPlacer, m: Mapping) {
    const { step, every } = this.steps(m, p.dpr), unit = step * every
    const font = this.labelFont ?? p.theme.font, titleFont = this.titleFont ?? p.theme.titleFont ?? font
    const gap = (Math.max(0, this.tickLength) + GAP) * p.dpr
    for (let i = 0; i < 3; i++) {
      const edge = this.edge(i), color = edge.color ?? this.labelColor ?? p.theme.text
      let w = 0, h = 0
      if (this.tickLabels) {
        this.ticks(m, i, unit, (x, y, dx, dy, f) => {
          const text = this.format ? this.format(f) : formatTick(f, unit)
          if (edge.title) {
            const s = p.size(text, font)
            w = Math.max(w, s.w)
            h = Math.max(h, s.h)
          }
          p.beside(text, x, y, dx, dy, gap, font, color)
        })
      }
      if (!edge.title) continue
      const { start, end, opposite } = this.corners(i)
      const ex = (CORNER_X[end] - CORNER_X[start]) * m.kx, ey = (CORNER_Y[end] - CORNER_Y[start]) * m.ky, len = Math.hypot(ex, ey)
      const tx = (CORNER_X[start] - CORNER_X[opposite]) * m.kx, ty = (CORNER_Y[start] - CORNER_Y[opposite]) * m.ky, tick = Math.hypot(tx, ty)
      // across the edge, on the side the tick marks point to
      let nx = -ey / len, ny = ex / len
      const side = Math.sign(nx * tx + ny * ty)
      nx *= side
      ny *= side
      // how far the tick marks and labels reach in that direction
      const slope = (nx * tx + ny * ty) / tick
      const reach = w > 0
        ? (gap + (Math.abs(tx) * w + Math.abs(ty) * h) / tick) * slope + Math.abs(nx) * w + Math.abs(ny) * h
        : Math.max(0, this.tickLength) * p.dpr * slope
      const s = p.size(edge.title, titleFont), dist = reach + TITLE_GAP * p.dpr + s.h
      let angle = (Math.atan2(ey, ex) * 180) / Math.PI
      if (angle > 90) angle -= 180
      else if (angle <= -90) angle += 180
      const x = m.x((CORNER_X[start] + CORNER_X[end]) / 2), y = m.y((CORNER_Y[start] + CORNER_Y[end]) / 2)
      p.at(edge.title, x + nx * dist, y + ny * dist, s.w, s.h, angle, titleFont, color)
    }
  }
}
