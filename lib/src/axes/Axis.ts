import type { ViewMode } from '../signals/viewModes.js'
import { linearScale, resolveScale, type Scale, type ScaleName } from './scale.js'
import { FixedTicks, type TickGenerator } from './ticks.js'

export type Edge = 'left' | 'right' | 'bottom' | 'top'

export interface Limits {
  min: number
  max: number
}

export interface GridLineStyle {
  /** Default: the grid color of the theme */
  color?: string
  /** CSS pixels; default: one device pixel */
  width?: number
  /** Lengths of dash, gap... in CSS pixels */
  dash?: readonly number[]
}

export interface GridStyle extends GridLineStyle {
  /** Lines at the minor ticks too (default false) */
  minor?: boolean | GridLineStyle
  /** Draw the lines on top of the data (default false) */
  above?: boolean
  /** Fill every other space between major ticks with this color, or alternate between two colors */
  fill?: string | readonly [string, string]
}

export interface AxisOptions {
  edge: Edge
  label?: string
  visible?: boolean
  /** Color of the line, ticks and labels; default: the colors of the theme */
  color?: string
  scale?: ScaleName | Scale
  inverted?: boolean
  /** Default: chosen from the scale */
  ticks?: TickGenerator
  /** Draw grid lines at the major ticks (default false; true for the primary axes); give a style to change their look */
  grid?: boolean | GridStyle
  /** Draw the small lines at the ticks (default true) */
  tickMarks?: boolean
  /** Draw the text at the ticks (default true) */
  tickLabels?: boolean
  /** Rotation of the tick labels in degrees, clockwise (default 0) */
  tickRotation?: number
  /** CSS fonts; default: the font of the theme */
  tickFont?: string
  labelFont?: string
  /** Fixed width (left/right) or height (top/bottom) in CSS pixels; default: fits the labels */
  size?: number
}

/**
 * One axis: limits in data units, scale and appearance. It holds no pixel positions, because the same
 * axis can be drawn at several sizes (screen, export); those are in Layout.
 */
export class Axis {
  readonly edge: Edge
  /** true for bottom/top (x axes), false for left/right (y axes) */
  readonly horizontal: boolean
  label: string
  visible: boolean
  color: string | null
  scale: Scale
  /** true → values grow to the left / downwards */
  inverted: boolean
  ticks: TickGenerator | null
  grid: boolean
  gridStyle: GridStyle
  tickMarks: boolean
  tickLabels: boolean
  tickRotation: number
  tickFont: string | null
  labelFont: string | null
  size: number | null

  min = 0
  max = 1
  /** true → the limits follow the data */
  auto = true
  /** Replaces plain auto-scaling, e.g. to follow streaming data. Only active while `auto` is true. */
  viewMode: ViewMode | null = null
  /** true → the next auto-scale fits exactly (skips the anti-jitter hysteresis used while streaming) */
  forceFit = true

  constructor(opts: AxisOptions) {
    this.edge = opts.edge
    this.horizontal = opts.edge === 'bottom' || opts.edge === 'top'
    this.label = opts.label ?? ''
    this.visible = opts.visible ?? true
    this.color = opts.color ?? null
    this.scale = resolveScale(opts.scale ?? 'linear')
    this.inverted = opts.inverted ?? false
    this.ticks = opts.ticks ?? null
    this.grid = !!opts.grid
    this.gridStyle = typeof opts.grid === 'object' ? opts.grid : {}
    this.tickMarks = opts.tickMarks ?? true
    this.tickLabels = opts.tickLabels ?? true
    this.tickRotation = opts.tickRotation ?? 0
    this.tickFont = opts.tickFont ?? null
    this.labelFont = opts.labelFont ?? null
    this.size = opts.size ?? null
  }

  get isLog() {
    return this.scale.kind === 'log10'
  }

  /** Put ticks at fixed positions, with one label per value. Set `ticks` to null to go back to automatic ticks. */
  setTicks(values: ArrayLike<number>, labels?: ArrayLike<string>) {
    this.ticks = new FixedTicks({ values, labels })
  }

  /** Set fixed limits (turns auto-scale off). Give them in any order; use `inverted` to flip the axis. */
  setLimits(min: number, max: number) {
    this.auto = false
    this.min = Math.min(min, max)
    this.max = Math.max(min, max)
  }

  /** Make the limits valid for the scale; called before every draw */
  validate() {
    const [min, max] = this.scale.validLimits(this.min, this.max)
    this.min = min
    this.max = max
  }

  /** Set the limits to a data range plus padding (fractions of the range, measured in scale space) */
  fit(lo: number, hi: number, padLow = 0, padHigh = padLow) {
    const s = this.scale
    if (s === linearScale) {
      const span = hi - lo || Math.abs(hi) || 1
      this.min = lo - span * padLow
      this.max = hi + span * padHigh
      return
    }
    const [a, b] = s.validLimits(lo, hi)
    const u0 = s.forward(a), u1 = s.forward(b)
    this.min = s.inverse(u0 - (u1 - u0) * padLow)
    this.max = s.inverse(u1 + (u1 - u0) * padHigh)
  }

  /** `from` shifted by `t` × its length (in scale space) towards larger values */
  panned(from: Limits, t: number): Limits {
    const s = this.scale
    if (s === linearScale) {
      const d = (from.max - from.min) * t
      return { min: from.min + d, max: from.max + d }
    }
    const u0 = s.forward(from.min), u1 = s.forward(from.max), d = (u1 - u0) * t
    return { min: s.inverse(u0 + d), max: s.inverse(u1 + d) }
  }

  /** `from` scaled by `factor` (> 1 = zoom out) while the data value `anchor` stays in place */
  zoomed(from: Limits, anchor: number, factor: number): Limits {
    const s = this.scale
    const a = s.forward(anchor)
    return {
      min: s.inverse(a - (a - s.forward(from.min)) * factor),
      max: s.inverse(a + (s.forward(from.max) - a) * factor),
    }
  }
}
