import { nextColor } from '../palette.js'
import type { DragHandle, LegendItem, Range } from '../Plottable.js'
import type { Renderer } from '../render/Renderer.js'
import type { View } from '../View.js'
import { contrastColor, dashOf, GRAB, inPlotArea, Markup, type LinePattern, type MarkupStyle } from './style.js'

export interface AxisLineOptions extends MarkupStyle {
  lineWidth?: number
  linePattern?: LinePattern
  /** Text at the line; a function receives the current position */
  label?: string | ((value: number) => string)
  /**
   * 'axis' (default): on the axis, next to the tick labels; 'opposite': the same on the other side of the plot;
   * 'start' / 'center' / 'end': inside the plot area, along the line
   */
  labelPosition?: 'axis' | 'opposite' | 'start' | 'center' | 'end'
  labelColor?: string
  /** Default: the color of the line for labels outside the plot area, none inside */
  labelBackground?: string
  /** Ends of the line, in data units along it (default: from edge to edge) */
  from?: number
  to?: number
  draggable?: boolean
  /** Adjust the position while dragging, e.g. (v) => Math.round(v) */
  snap?: (value: number) => number
  onDrag?: (value: number) => void
  onDragEnd?: (value: number) => void
}

const seg = new Float32Array(4)

/** Base of HorizontalLine and VerticalLine */
export abstract class AxisLine extends Markup {
  /** Position on the axis the line is perpendicular to */
  protected position: number
  lineWidth: number
  linePattern: LinePattern
  label: string | ((value: number) => string)
  labelPosition: NonNullable<AxisLineOptions['labelPosition']>
  labelColor: string | null
  labelBackground: string | null
  from: number
  to: number
  draggable: boolean
  snap: ((value: number) => number) | null
  onDrag: ((value: number) => void) | null
  onDragEnd: ((value: number) => void) | null

  constructor(position: number, opts: AxisLineOptions) {
    super(opts)
    this.position = position
    this.lineWidth = opts.lineWidth ?? 1.5
    this.linePattern = opts.linePattern ?? 'solid'
    this.label = opts.label ?? ''
    this.labelPosition = opts.labelPosition ?? 'axis'
    this.labelColor = opts.labelColor ?? null
    this.labelBackground = opts.labelBackground ?? null
    this.from = opts.from ?? -Infinity
    this.to = opts.to ?? Infinity
    this.draggable = opts.draggable ?? false
    this.snap = opts.snap ?? null
    this.onDrag = opts.onDrag ?? null
    this.onDragEnd = opts.onDragEnd ?? null
    this.clip = true
  }

  /** true → horizontal line at a y value */
  protected abstract readonly flat: boolean

  protected defaultColor() {
    return nextColor()
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, line: { color: this.color, width: this.lineWidth, dash: dashOf(this.linePattern, this.lineWidth, 1) } }] : []
  }

  /** Both ends in pixels: position across the line, start and end along it (start = left or bottom) */
  private ends(v: View): [number, number, number] {
    const { flat } = this
    const clamp = (p: number, a: number, b: number) => Math.max(a, Math.min(b, p))
    const right = v.left + v.width, bottom = v.top + v.height
    const lo = Math.max(this.from, flat ? v.xMin : v.yMin), hi = Math.min(this.to, flat ? v.xMax : v.yMax)
    if (!(lo < hi)) return [NaN, 0, 0]
    const a = flat ? clamp(v.xToPx(lo), v.left, right) : clamp(v.yToPx(lo), v.top, bottom)
    const b = flat ? clamp(v.xToPx(hi), v.left, right) : clamp(v.yToPx(hi), v.top, bottom)
    const [start, end] = flat === a < b ? [a, b] : [b, a]
    return [flat ? v.yToPx(this.position) : v.xToPx(this.position), start, end]
  }

  draw(r: Renderer, v: View) {
    const [at, start, end] = this.ends(v)
    const { flat } = this
    const [min, max] = flat ? [v.top, v.top + v.height] : [v.left, v.left + v.width]
    const w = this.lineWidth * v.dpr
    if (!(at >= min - w && at <= max + w)) return
    if (w > 0) {
      // lines of a whole number of pixels stay sharp on the pixel grid
      const p = Math.round(w) % 2 ? Math.floor(at) + 0.5 : Math.round(at)
      seg.set(flat ? [start, p, end, p] : [p, start, p, end])
      r.segments(seg, 1, this.color, w, dashOf(this.linePattern, this.lineWidth, v.dpr))
    }
    const text = typeof this.label === 'function' ? this.label(this.position) : this.label
    if (text && at >= min - 0.5 && at <= max + 0.5) this.drawLabel(v, text, at, start, end)
  }

  private drawLabel(v: View, text: string, at: number, start: number, end: number) {
    const { flat, labelPosition: pos } = this, d = v.dpr
    if (pos === 'axis' || pos === 'opposite') {
      const background = this.labelBackground ?? this.color
      const color = this.labelColor ?? (background ? contrastColor(background) : v.theme.text)
      const style = { color, background, padding: 2, radius: 2, clip: false } as const
      const edge = (flat ? v.yAxis : v.xAxis).edge
      const far = (edge === 'right' || edge === 'top') !== (pos === 'opposite') // right or top side
      // next to its own axis, which may not be the first one on that edge
      const off = (pos === 'axis' ? (flat ? v.yAxisOffset : v.xAxisOffset) : 0) + 4 * d
      if (flat) v.text(text, far ? v.left + v.width + off : v.left - off, at, { ...style, h: far ? 'left' : 'right', v: 'middle' })
      else v.text(text, at, far ? v.top - off : v.top + v.height + off, { ...style, h: 'center', v: far ? 'bottom' : 'top' })
      return
    }
    const gap = (this.lineWidth / 2 + 2) * d
    const along = pos === 'start' ? start : pos === 'end' ? end : (start + end) / 2
    const dir = pos === 'start' ? 1 : pos === 'end' ? -1 : 0
    const style = { color: this.labelColor ?? this.color, background: this.labelBackground ?? '', padding: 2 }
    const h = dir > 0 ? 'left' : dir < 0 ? 'right' : 'center'
    // next to the line: above a horizontal one, on the left of a vertical one (rotated)
    if (flat) v.text(text, along + dir * 4 * d, at - gap, { ...style, h, v: 'bottom' })
    else v.text(text, at - gap, along - dir * 4 * d, { ...style, h, v: 'bottom', rotation: -90 })
  }

  hit(px: number, py: number, v: View): DragHandle | null {
    if (!this.draggable || !inPlotArea(px, py, v)) return null
    const { flat } = this
    const [at, start, end] = this.ends(v)
    const p = flat ? px : py, off = at - (flat ? py : px)
    if (!(Math.abs(off) <= Math.max(GRAB, this.lineWidth / 2) * v.dpr) || p < Math.min(start, end) || p > Math.max(start, end)) return null
    const before = this.position
    return this.holdWhile({
      cursor: flat ? 'ns-resize' : 'ew-resize',
      drag: (e) => {
        const value = flat ? e.view.pxToY(e.py + off) : e.view.pxToX(e.px + off)
        this.position = this.snap ? this.snap(value) : value
        this.onDrag?.(this.position)
      },
      end: () => this.onDragEnd?.(this.position),
      cancel: () => {
        this.position = before
        this.onDrag?.(before)
        this.onDragEnd?.(before)
      },
    })
  }
}

/** Horizontal line at y, over the whole width of the plot */
export class HorizontalLine extends AxisLine {
  constructor(opts: AxisLineOptions & { y: number }) {
    super(opts.y, opts)
    this.paddingY = 0.05
  }
  protected get flat() {
    return true
  }
  get y() {
    return this.position
  }
  set y(y: number) {
    this.position = y
    this.notify()
  }
  getYRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('y', [this.position], positive)
  }
}

/** Vertical line at x, over the whole height of the plot */
export class VerticalLine extends AxisLine {
  constructor(opts: AxisLineOptions & { x: number }) {
    super(opts.x, opts)
  }
  protected get flat() {
    return false
  }
  get x() {
    return this.position
  }
  set x(x: number) {
    this.position = x
    this.notify()
  }
  getXRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('x', [this.position], positive)
  }
}
