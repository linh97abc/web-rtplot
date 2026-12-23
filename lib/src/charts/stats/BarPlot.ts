import type { LegendItem, NearestHit, Range } from '../../Plottable.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { TextStyle } from '../../text/text.js'
import type { View } from '../../View.js'
import {
  contrastColor, errorAt, Frame, itemAt, logBaseline, OrientedPlottable, positionsOr, RangeBuilder, writeColor,
  type ErrorValues, type OrientedStyle, type PerItem,
} from './oriented.js'

export type Hatch = 'diagonal' | 'cross' | 'horizontal' | 'vertical'

export interface BarStyle extends OrientedStyle {
  /** Width of a bar in units of the position axis (default 0.8) */
  barWidth?: number
  borderColor?: string
  /** CSS pixels; default 1 if there is a borderColor */
  borderWidth?: number
  /** Lines drawn over the fill */
  hatch?: Hatch
  hatchColor?: string
}

export interface BarOptions extends BarStyle {
  /** Where the bars end */
  values: ArrayLike<number>
  /** Centers of the bars; default 0, 1, 2... */
  positions?: ArrayLike<number>
  /** Where the bars start (default 0). One per bar gives a range chart. */
  bases?: PerItem
  /** Color of each bar; repeated if there are fewer colors than bars */
  colors?: readonly string[]
  /** Error bars at the ends of the bars */
  errors?: ErrorValues
  errorColor?: string
  /** true = the value, or a text or function per bar */
  labels?: boolean | readonly string[] | ((value: number, index: number) => string)
  /** 'outside' = beyond the end of the bar (default), 'inside' = just before it, 'center' = in the middle */
  labelPosition?: 'outside' | 'inside' | 'center'
  labelStyle?: TextStyle
}

const fills = new FloatBuffer(1024)
const lines = new FloatBuffer(1024)
const caps = new FloatBuffer(256)

/** The value without rounding errors such as 0.30000000000000004: 6 digits, or all digits of large integers */
function formatValue(v: number): string {
  const digits = Math.floor(Math.log10(Math.abs(v))) + 1
  return String(+v.toPrecision(Math.max(6, Math.min(15, isFinite(digits) ? digits : 0))))
}

/** Labels are left out if more bars than this are in view */
const MAX_LABELS = 500

/** Bars at positions along one axis. See groupedBars() and stackedBars() for several series. */
export class BarPlot extends OrientedPlottable {
  values: ArrayLike<number>
  positions: ArrayLike<number>
  bases: PerItem
  barWidth: number
  borderColor: string | null
  borderWidth: number
  hatch: Hatch | null
  hatchColor: string
  colors: readonly string[] | null
  errors: ErrorValues | null
  errorColor: string | null
  labels: BarOptions['labels']
  labelPosition: 'outside' | 'inside' | 'center'
  labelStyle: TextStyle
  /** Set by stackedBars(): the bases are the ends of other bars */
  stacked = false

  constructor(opts: BarOptions) {
    super(opts)
    this.values = opts.values
    this.positions = positionsOr(opts.positions, opts.values.length)
    this.bases = opts.bases ?? 0
    this.barWidth = opts.barWidth ?? 0.8
    this.borderColor = opts.borderColor ?? null
    this.borderWidth = opts.borderWidth ?? 1
    this.hatch = opts.hatch ?? null
    this.hatchColor = opts.hatchColor ?? 'rgba(255, 255, 255, 0.6)'
    this.colors = opts.colors?.length ? opts.colors : null
    this.errors = opts.errors ?? null
    this.errorColor = opts.errorColor ?? null
    this.labels = opts.labels ?? false
    this.labelPosition = opts.labelPosition ?? 'outside'
    this.labelStyle = opts.labelStyle ?? {}
    this.update()
  }

  get count() {
    return this.values.length
  }

  /** Replace the values (same number of bars unless positions are given too) and redraw */
  setValues(values: ArrayLike<number>, positions?: ArrayLike<number>) {
    this.positions = positions || values.length !== this.positions.length ? positionsOr(positions, values.length) : this.positions
    this.values = values
    this.update()
  }

  /** Redraw after changing the data or the style */
  update() {
    let up = false, down = false, floating = false
    for (let i = 0; i < this.values.length; i++) {
      const [lo, hi] = errorAt(this.errors, i)
      if (this.values[i] + hi > 0) up = true
      if (this.values[i] - lo < 0) down = true
      if (itemAt(this.bases, i) !== 0) floating = !this.stacked
    }
    const space = this.labels && this.labelPosition === 'outside' ? 0.1 : 0.05
    // the bars stand on the axis: no space at 0 if they all go the same way
    this.setPadding(0.03, [down || floating ? space : 0, up || floating ? space : 0])
    this.notify()
  }

  /** Bars with a missing (NaN) value, base or position are left out */
  private isMissing(i: number) {
    const sum = this.values[i] + itemAt(this.bases, i) + this.positions[i]
    return sum !== sum
  }

  protected positionRange(): Range | null {
    const r = new RangeBuilder(), h = this.barWidth / 2
    for (let i = 0; i < this.positions.length; i++) {
      r.add(this.positions[i] - h)
      r.add(this.positions[i] + h)
    }
    return r.range
  }

  protected valueRange(within: Range | undefined, positive: boolean): Range | null {
    const r = new RangeBuilder(positive), h = this.barWidth / 2
    for (let i = 0; i < this.values.length; i++) {
      const p = this.positions[i], value = this.values[i]
      if (this.isMissing(i) || (within && (p + h < within[0] || p - h > within[1]))) continue
      const [lo, hi] = errorAt(this.errors, i)
      r.add(itemAt(this.bases, i))
      r.add(value)
      r.add(value - lo)
      r.add(value + hi)
    }
    const q = r.range
    return q && positive ? [logBaseline(q[0]), q[1]] : q
  }

  private colorOf(i: number) {
    return this.colors ? this.colors[i % this.colors.length] : this.color
  }

  private labelOf(i: number): string {
    const l = this.labels
    if (typeof l === 'function') return l(this.values[i], i)
    if (typeof l === 'object') return l[i] ?? ''
    return l ? formatValue(this.values[i]) : ''
  }

  draw(r: Renderer, v: View) {
    const f = new Frame(v, this.horizontal), n = this.values.length, h = this.barWidth / 2, d = v.dpr
    const shown: number[] = []
    fills.reset()
    lines.reset()
    caps.reset()
    const spacing = 7 * d
    // pixel edges: [position from, to, base, end] of bar i
    const edges = (i: number) => {
      const p = this.positions[i]
      let a = Math.round(f.pos(p - h)), b = Math.round(f.pos(p + h))
      if (a === b) b = a + 1 // at least 1 pixel wide
      return [a, b, Math.round(f.val(itemAt(this.bases, i))), Math.round(f.val(this.values[i]))] as const
    }
    for (let i = 0; i < n; i++) {
      if (this.isMissing(i)) continue
      const [a, b, v0, v1] = edges(i)
      if (!f.visible(a, b)) continue
      shown.push(i)
      f.rect(fills, a, b, v0, v1)
      if (this.hatch) hatchLines(lines, fills.data, fills.length - 4, this.hatch, spacing)
    }
    this.lastDrawnPoints = shown.length
    if (this.colors) {
      const bytes = new Uint8Array(shown.length * 4)
      shown.forEach((i, k) => writeColor(bytes, k, this.colorOf(i)))
      r.rects(fills.data, shown.length, bytes)
    } else r.rects(fills.data, shown.length, this.color)
    if (lines.length) r.segments(lines.data, lines.length / 4, this.hatchColor, 1.5 * d)

    if (this.borderColor) {
      fills.reset()
      const w = Math.max(1, Math.round(this.borderWidth * d))
      for (const i of shown) {
        const [a, b, v0, v1] = edges(i)
        f.outline(fills, a, b, v0, v1, w)
      }
      r.rects(fills.data, fills.length / 4, this.borderColor)
    }

    if (this.errors !== null) {
      for (const i of shown) {
        const [a, b] = edges(i), [lo, hi] = errorAt(this.errors, i)
        if (lo + hi > 0) errorMark(f, caps, f.pos(this.positions[i]), f.val(this.values[i] - lo), f.val(this.values[i] + hi), Math.min(8 * d, Math.abs(b - a) / 2))
      }
      r.segments(caps.data, caps.length / 4, this.errorColor ?? v.theme.text, 1.5 * d)
    }

    if (this.labels && shown.length <= MAX_LABELS) for (const i of shown) this.drawLabel(f, i)
  }

  private drawLabel(f: Frame, i: number) {
    const v = f.v, text = this.labelOf(i)
    const value = this.values[i], base = itemAt(this.bases, i), [lo, hi] = errorAt(this.errors, i)
    const up = value >= base, where = this.labelPosition
    const p = f.pos(this.positions[i])
    const dir = up ? f.valueDir : -f.valueDir // direction in pixels from the base to the end
    const outside = where === 'outside'
    let q = f.visibleCenter(base, value), align = 0 // -1: text before q, 0: centered on q, 1: text after q
    if (where !== 'center') {
      q = f.val(outside ? (up ? value + hi : value - lo) : value) + (outside ? dir : -dir) * 4 * v.dpr
      align = outside ? dir : -dir
    }
    if (q === null) return
    const style: TextStyle = { color: outside ? undefined : contrastColor(this.colorOf(i)), ...this.labelStyle }
    if (this.horizontal) v.text(text, q, p, { h: align > 0 ? 'left' : align < 0 ? 'right' : 'center', v: 'middle', ...style })
    else v.text(text, p, q, { h: 'center', v: align > 0 ? 'top' : align < 0 ? 'bottom' : 'middle', ...style })
  }

  nearest(px: number, py: number, v: View): NearestHit | null {
    const f = new Frame(v, this.horizontal), h = this.barWidth / 2
    const mp = this.horizontal ? py : px, mv = this.horizontal ? px : py
    // distance to a range of pixels, 0 inside
    const gap = (m: number, a: number, b: number) => Math.max(0, Math.min(a, b) - m, m - Math.max(a, b))
    let best: NearestHit | null = null
    for (let i = 0; i < this.values.length; i++) {
      if (this.isMissing(i)) continue
      const p = this.positions[i], value = this.values[i], end = f.exactVal(value)
      const distance = Math.hypot(gap(mp, f.exactPos(p - h), f.exactPos(p + h)), gap(mv, f.exactVal(itemAt(this.bases, i)), end))
      if (!(distance < (best?.distance ?? Infinity))) continue
      best = this.horizontal
        ? { index: i, x: value, y: p, px: end, py: f.exactPos(p), distance }
        : { index: i, x: p, y: value, px: f.exactPos(p), py: end, distance }
    }
    return best
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, fill: { color: this.colorOf(0), border: this.borderColor ?? undefined } }] : []
  }
}

/** Append hatch lines inside the rectangle at `at`. All bars share one pattern, so it continues across them. */
function hatchLines(out: FloatBuffer, rect: Float32Array, at: number, kind: Hatch, step: number) {
  const x0 = rect[at], y0 = rect[at + 1], x1 = x0 + rect[at + 2], y1 = y0 + rect[at + 3]
  if (kind === 'horizontal') {
    for (let y = Math.ceil(y0 / step) * step; y < y1; y += step) out.push4(x0, y, x1, y)
    return
  }
  if (kind === 'vertical') {
    for (let x = Math.ceil(x0 / step) * step; x < x1; x += step) out.push4(x, y0, x, y1)
    return
  }
  step *= Math.SQRT2
  // x + y = c rises to the right
  for (let c = Math.ceil((x0 + y0) / step) * step; c < x1 + y1; c += step) {
    const xa = Math.max(x0, c - y1), xb = Math.min(x1, c - y0)
    if (xb > xa) out.push4(xa, c - xa, xb, c - xb)
  }
  if (kind !== 'cross') return
  for (let c = Math.ceil((x0 - y1) / step) * step; c < x1 - y0; c += step) {
    const xa = Math.max(x0, c + y0), xb = Math.min(x1, c + y1)
    if (xb > xa) out.push4(xa, xa - c, xb, xb - c)
  }
}

/** Append an error bar between 2 value pixels, with caps reaching `cap` pixels to both sides */
export function errorMark(f: Frame, out: FloatBuffer, p: number, v0: number, v1: number, cap: number) {
  f.segment(out, p, v0, p, v1)
  if (cap > 0) {
    f.segment(out, p - cap, v0, p + cap, v0)
    f.segment(out, p - cap, v1, p + cap, v1)
  }
}

// ---- several series ----

export type BarSeries = Omit<BarOptions, 'positions' | 'barWidth' | 'bases' | 'horizontal'>

export interface BarSeriesOptions {
  series: readonly BarSeries[]
  /** Centers of the groups or stacks; default 0, 1, 2... */
  positions?: ArrayLike<number>
  horizontal?: boolean
}

/** Positions of `seriesCount` items next to each other around each group position */
export function groupLayout(positions: ArrayLike<number>, seriesCount: number, groupWidth = 0.8, gap = 0) {
  const slot = groupWidth / seriesCount
  return {
    /** Width of one item */
    width: slot * (1 - gap),
    /** Positions of series k */
    positionsOf: (k: number) => Float64Array.from(positions, (p) => p + (k - (seriesCount - 1) / 2) * slot),
  }
}

/** One BarPlot per series, side by side: `for (const b of groupedBars({ series })) plot.add(b)` */
export function groupedBars(opts: BarSeriesOptions & {
  /** Width of a whole group (default 0.8) */
  groupWidth?: number
  /** Space between the bars of a group, as a fraction of a bar (default 0) */
  gap?: number
}): BarPlot[] {
  const n = Math.max(0, ...opts.series.map((s) => s.values.length))
  const g = groupLayout(positionsOr(opts.positions, n), opts.series.length, opts.groupWidth, opts.gap)
  return opts.series.map((s, k) =>
    new BarPlot({ ...s, positions: g.positionsOf(k).subarray(0, s.values.length), barWidth: g.width, horizontal: opts.horizontal }))
}

/** One BarPlot per series, on top of each other. Negative values are stacked downwards from 0. */
export function stackedBars(opts: BarSeriesOptions & { barWidth?: number }): BarPlot[] {
  const n = Math.max(0, ...opts.series.map((s) => s.values.length))
  const positions = Float64Array.from(positionsOr(opts.positions, n))
  const up = new Float64Array(n), down = new Float64Array(n)
  return opts.series.map((s) => {
    const m = s.values.length, bases = new Float64Array(m), ends = new Float64Array(m)
    for (let i = 0; i < m; i++) {
      const value = s.values[i], sum = value < 0 ? down : up
      bases[i] = sum[i]
      ends[i] = isFinite(value) ? (sum[i] += value) : NaN // missing: no bar, and the next one starts here
    }
    const l = s.labels
    const b = new BarPlot({
      ...s, values: ends, bases, positions: positions.subarray(0, m), barWidth: opts.barWidth, horizontal: opts.horizontal,
      labelPosition: s.labelPosition ?? 'center',
      // show the value of the part, not of the stack below it
      labels: l === true ? (_, i) => formatValue(s.values[i]) : typeof l === 'function' ? (_, i) => l(s.values[i], i) : l,
    })
    b.stacked = true
    b.update()
    return b
  })
}
