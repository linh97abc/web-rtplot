import { cutter } from '../../plottables/style.js'
import { FloatBuffer, type Dash, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { checkLengths, periodOf, SpecialAxis, type LabelPlacer, type Mapping, type SpecialAxisStyle, type XYArrays } from './SpecialAxis.js'

export interface SmithChartOptions extends SpecialAxisStyle {
  /** Normalized resistances with a circle (default 0.2, 0.5, 1, 2, 5, 10) */
  resistances?: readonly number[]
  /** Normalized reactances with an arc, each one drawn as +x and as -x (default 0.2, 0.5, 1, 2, 5, 10) */
  reactances?: readonly number[]
  /** Default: `gridColor` */
  resistanceColor?: string
  reactanceColor?: string
  /** Text at the circles; default: the value */
  formatResistance?: (r: number) => string
  /** Text around the chart, called with positive and negative values; default: "+j0.5" */
  formatReactance?: (x: number) => string
}

export interface ImpedanceArrays {
  resistances: Float32Array | Float64Array
  reactances: Float32Array | Float64Array
}

const TICKS = [0.2, 0.5, 1, 2, 5, 10]
/** Distance between a line and its label, CSS pixels */
const GAP = 5

const grid = new FloatBuffer(4096)
const one = { z: { resistances: new Float64Array(1), reactances: new Float64Array(1) }, p: { xs: new Float64Array(1), ys: new Float64Array(1) } }

/** What addCircle() draws */
const RESISTANCE = 0

/** Angles at which a circle is cut into pieces, sorted */
const cuts = new Float64Array(12)
let cutCount = 0

function cut(t: number, from: number, to: number) {
  if (!(t > from && t < to)) return // also NaN: no crossing
  let i = cutCount++
  for (; i > 0 && cuts[i - 1] > t; i--) cuts[i] = cuts[i - 1]
  cuts[i] = t
}

/** Where sin t = a */
function cutAlong(a: number, from: number, to: number) {
  const t = Math.asin(a)
  cut(t, from, to)
  cut(Math.PI - t, from, to)
  cut(-Math.PI - t, from, to)
}

/** Where 1 - cos t = b */
function cutAcross(b: number, from: number, to: number) {
  const t = 2 * Math.asin(Math.sqrt(b / 2))
  cut(t, from, to)
  cut(-t, from, to)
}

/**
 * Adds the visible part of a circle to `grid`. All circles of a Smith chart go through (1, 0), so they are described
 * by the angle t seen from their center, starting at that point: there is no loss of digits, even if the radius is huge.
 * `kind`: RESISTANCE = center to the left of the point, 1 / -1 = above / below it.
 */
function addCircle(m: Mapping, radius: number, kind: -1 | 0 | 1, from: number, to: number, dash?: Dash) {
  const px = radius * Math.max(Math.abs(m.kx), Math.abs(m.ky))
  if (!(px > 0.3)) return
  // the view in units of the radius: `a` along the tangent at (1, 0), where a = sin t, and `b` across it, b = 1 - cos t
  const x0 = (1 - m.xMax) / radius, x1 = (1 - m.xMin) / radius
  const y0 = (kind === -1 ? -m.yMax : m.yMin) / radius, y1 = (kind === -1 ? -m.yMin : m.yMax) / radius
  const round = kind === RESISTANCE
  const a0 = round ? y0 : x0, a1 = round ? y1 : x1, b0 = round ? x0 : y0, b1 = round ? x1 : y1

  cutCount = 0
  cutAlong(a0, from, to)
  cutAlong(a1, from, to)
  cutAcross(b0, from, to)
  cutAcross(b1, from, to)
  cuts[cutCount++] = to

  const period = periodOf(dash)
  // pieces that stay within 0.1 px of the circle
  const step = Math.min(0.5, Math.sqrt(0.8 / px))
  let last = from, start = NaN
  for (let i = 0; i <= cutCount; i++) {
    const end = i < cutCount ? cuts[i] : NaN
    const mid = (last + end) / 2, a = Math.sin(mid), b = 2 * Math.sin(mid / 2) ** 2
    const visible = i < cutCount && a >= a0 && a <= a1 && b >= b0 && b <= b1
    if (visible && start !== start) start = last
    else if (!visible && start === start) {
      // keep whole periods in the part cut off, so the dashes do not move with the view
      if (period > 0) start = Math.max(from, start - (((start - from) * px) % period) / px)
      const pieces = Math.min(5000, Math.ceil((last - start) / step))
      if (grid.length > 0) grid.push2(NaN, NaN)
      for (let k = 0; k <= pieces; k++) {
        const t = start + ((last - start) * k) / pieces
        const s = Math.sin(t / 2), along = radius * Math.sin(t), across = 2 * radius * s * s
        if (round) grid.push2(m.x(1 - across), m.y(along))
        else grid.push2(m.x(1 - along), m.y(kind * across))
      }
      start = NaN
    }
    last = end
  }
}

/**
 * Smith chart (like ScottPlot SmithChartAxis): circles of constant resistance and arcs of constant reactance on the
 * plane of the reflection coefficient, which are the ordinary x/y coordinates of the plot. Place other items on it with
 * toXY(). Hide the axes of the plot with `xAxis: { visible: false, grid: false }`, the same for `yAxis`, and `frame: false`.
 */
export class SmithChart extends SpecialAxis {
  resistances: readonly number[]
  reactances: readonly number[]
  resistanceColor: string | null
  reactanceColor: string | null
  formatResistance: (r: number) => string
  formatReactance: (x: number) => string
  protected readonly box = [-1, 1, -1, 1] as const

  constructor(opts: SmithChartOptions = {}) {
    super(opts)
    this.resistances = opts.resistances ?? TICKS
    this.reactances = opts.reactances ?? TICKS
    this.resistanceColor = opts.resistanceColor ?? null
    this.reactanceColor = opts.reactanceColor ?? null
    this.formatResistance = opts.formatResistance ?? String
    this.formatReactance = opts.formatReactance ?? ((x) => `${x < 0 ? '-' : '+'}j${Math.abs(x)}`)
  }

  // ---- conversion ----

  /**
   * Position of the normalized impedance r + jx (impedance / reference impedance): its reflection coefficient.
   * An infinite impedance (open circuit) is at (1, 0). There is no position for -1, where the result is NaN.
   */
  toXY(resistance: number, reactance = 0): { x: number; y: number } {
    one.z.resistances[0] = resistance
    one.z.reactances[0] = reactance
    this.toXYArrays(one.z.resistances, one.z.reactances, one.p)
    return { x: one.p.xs[0], y: one.p.ys[0] }
  }

  /** Normalized impedance at a position. At (1, 0) it is infinite: { resistance: Infinity, reactance: 0 }. */
  fromXY(x: number, y: number): { resistance: number; reactance: number } {
    one.p.xs[0] = x
    one.p.ys[0] = y
    this.fromXYArrays(one.p.xs, one.p.ys, one.z)
    return { resistance: one.z.resistances[0], reactance: one.z.reactances[0] }
  }

  /** toXY() for many impedances; `out` may be the result of an earlier call */
  toXYArrays(resistances: ArrayLike<number>, reactances: ArrayLike<number>, out?: XYArrays): XYArrays {
    const n = resistances.length
    const { xs, ys } = (out ??= { xs: new Float64Array(n), ys: new Float64Array(n) })
    checkLengths(n, reactances, xs, ys)
    for (let i = 0; i < n; i++) {
      const a = resistances[i] + 1, x = reactances[i]
      const d = a * a + x * x
      if (d === Infinity) {
        // infinite, or so large that it makes no difference
        xs[i] = 1
        ys[i] = 0
        continue
      }
      // 1 - 2 / (z + 1)
      const u = 1 - (2 * a) / d, w = (2 * x) / d
      const ok = u - u === 0 && w - w === 0
      xs[i] = ok ? u : NaN
      ys[i] = ok ? w : NaN
    }
    return out
  }

  /** fromXY() for many positions; `out` may be the result of an earlier call */
  fromXYArrays(xs: ArrayLike<number>, ys: ArrayLike<number>, out?: ImpedanceArrays): ImpedanceArrays {
    const n = xs.length
    const { resistances, reactances } = (out ??= { resistances: new Float64Array(n), reactances: new Float64Array(n) })
    checkLengths(n, ys, resistances, reactances)
    for (let i = 0; i < n; i++) {
      const u = xs[i], w = ys[i], a = 1 - u
      const d = a * a + w * w
      if (d === 0 || d === Infinity) {
        resistances[i] = d === 0 ? Infinity : -1
        reactances[i] = 0
        continue
      }
      resistances[i] = (a * (1 + u) - w * w) / d
      reactances[i] = (2 * w) / d
    }
    return out
  }

  // ---- drawing ----

  protected drawLines(r: Renderer, v: View, m: Mapping) {
    const rColor = this.resistanceColor ?? this.gridColor ?? v.theme.grid, xColor = this.reactanceColor ?? this.gridColor ?? v.theme.grid
    grid.reset()
    if (this.gridWidth > 0) {
      const dash = this.dashIn(v)
      const flush = (color: string) => {
        r.polyline(grid.data, grid.length / 2, color, this.gridWidth * v.dpr, dash)
        this.lastDrawnPoints += grid.length / 2
        grid.reset()
      }
      for (const z of this.resistances) if (z > 0) addCircle(m, 1 / (1 + z), RESISTANCE, -Math.PI, Math.PI, dash)
      if (rColor !== xColor && grid.length > 0) flush(rColor)
      for (const s of this.reactances) {
        const x = Math.abs(s)
        if (!(x > 0)) continue
        // from the right end to where the resistance is 0
        const end = 2 * Math.atan(x)
        addCircle(m, 1 / x, 1, 0, end, dash)
        addCircle(m, 1 / x, -1, 0, end, dash)
      }
      if (grid.length > 0) flush(xColor)
    }
    if (this.lineWidth <= 0) return
    addCircle(m, 1, RESISTANCE, -Math.PI, Math.PI)
    cutter.begin(v)
    cutter.point(grid, m.x(-1), m.y(0))
    cutter.point(grid, m.x(1), m.y(0))
    if (grid.length === 0) return
    r.polyline(grid.data, grid.length / 2, this.color || v.theme.axis, this.lineWidth * v.dpr)
    this.lastDrawnPoints += grid.length / 2
  }

  protected placeLabels(p: LabelPlacer, m: Mapping) {
    if (!this.tickLabels) return
    const font = this.labelFont ?? p.theme.font, color = this.labelColor ?? p.theme.text
    const gap = GAP * p.dpr
    // the point of the rim where the resistance is 0 and the reactance is x
    const rim = (text: string, u: number, w: number) => {
      const dx = u * m.kx, dy = w * m.ky, len = Math.hypot(dx, dy)
      p.beside(text, m.x(u), m.y(w), dx / len, dy / len, gap, font, color)
    }
    // the first ones win if there is not enough room for all
    rim('∞', 1, 0)
    rim('0', -1, 0)
    for (const s of this.reactances) {
      const x = Math.abs(s)
      if (!(x > 0 && x < Infinity)) continue
      const a = 2 * Math.atan(1 / x)
      rim(this.formatReactance(x), Math.cos(a), Math.sin(a))
      rim(this.formatReactance(-x), Math.cos(a), -Math.sin(a))
    }
    // above the horizontal line, on the inner side of each circle
    const side = Math.sign(m.kx), y = m.y(0)
    for (const z of this.resistances) {
      if (!(z > 0 && z < Infinity)) continue
      const text = this.formatResistance(z), s = p.size(text, font)
      const x = m.x(1 - 2 / (1 + z)) + side * (3 * p.dpr + s.w)
      if ((m.x(1) - x) * side > s.w) p.at(text, x, y - 2 * p.dpr - s.h, s.w, s.h, 0, font, color)
    }
  }
}
