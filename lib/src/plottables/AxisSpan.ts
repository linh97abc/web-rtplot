import { nextColor } from '../palette.js'
import type { DragHandle, LegendItem, Range } from '../Plottable.js'
import type { Renderer } from '../render/Renderer.js'
import type { View } from '../View.js'
import { dashOf, GRAB, inPlotArea, Markup, withAlpha, type LinePattern, type MarkupStyle } from './style.js'

export interface AxisSpanOptions extends MarkupStyle {
  /** Default: the color at 20% opacity */
  fillColor?: string
  /** Width of the two border lines, CSS pixels (default 0 = none) */
  lineWidth?: number
  linePattern?: LinePattern
  /** Move the whole span with the mouse */
  draggable?: boolean
  /** Move one edge with the mouse (default: same as draggable) */
  resizable?: boolean
  /** Adjust positions while dragging, e.g. (v) => Math.round(v) */
  snap?: (value: number) => number
  /** The edges in ascending order */
  onDrag?: (low: number, high: number) => void
  onDragEnd?: (low: number, high: number) => void
}

const rect = new Float32Array(4)
const segs = new Float32Array(8)

/** Base of HorizontalSpan and VerticalSpan */
export abstract class AxisSpan extends Markup {
  protected a: number
  protected b: number
  fillColor: string | null
  lineWidth: number
  linePattern: LinePattern
  draggable: boolean
  resizable: boolean
  snap: ((value: number) => number) | null
  onDrag: ((low: number, high: number) => void) | null
  onDragEnd: ((low: number, high: number) => void) | null

  constructor(a: number, b: number, opts: AxisSpanOptions) {
    super({ layer: 'background', ...opts })
    this.a = a
    this.b = b
    this.fillColor = opts.fillColor ?? null
    this.lineWidth = opts.lineWidth ?? 0
    this.linePattern = opts.linePattern ?? 'solid'
    this.draggable = opts.draggable ?? false
    this.resizable = opts.resizable ?? this.draggable
    this.snap = opts.snap ?? null
    this.onDrag = opts.onDrag ?? null
    this.onDragEnd = opts.onDragEnd ?? null
  }

  /** true → between two y values */
  protected abstract readonly flat: boolean

  protected defaultColor() {
    return nextColor()
  }

  private get fill() {
    return this.fillColor ?? withAlpha(this.color, 0.2)
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, fill: { color: this.fill, border: this.lineWidth > 0 ? this.color : undefined } }] : []
  }

  draw(r: Renderer, v: View) {
    const { flat } = this
    const p = flat ? v.yToPx(this.a) : v.xToPx(this.a), q = flat ? v.yToPx(this.b) : v.xToPx(this.b)
    if (p !== p || q !== q) return
    const w = this.lineWidth * v.dpr
    const [min, max] = flat ? [v.top, v.top + v.height] : [v.left, v.left + v.width]
    const lo = Math.max(min - w - 1, Math.min(p, q)), hi = Math.min(max + w + 1, Math.max(p, q))
    if (!(hi >= lo)) return
    rect.set(flat ? [v.left, lo, v.width, hi - lo] : [lo, v.top, hi - lo, v.height])
    r.rects(rect, 1, this.fill)
    if (w > 0) {
      for (const [k, at] of [lo, hi].entries()) segs.set(flat ? [v.left, at, v.left + v.width, at] : [at, v.top, at, v.top + v.height], k * 4)
      r.segments(segs, 2, this.color, w, dashOf(this.linePattern, this.lineWidth, v.dpr))
    }
  }

  hit(px: number, py: number, v: View): DragHandle | null {
    if (!(this.draggable || this.resizable) || !inPlotArea(px, py, v)) return null
    const { flat } = this
    const toPx = (value: number, view: View) => (flat ? view.yToPx(value) : view.xToPx(value))
    const m = flat ? py : px
    const da = toPx(this.a, v) - m, db = toPx(this.b, v) - m
    const near = GRAB * v.dpr
    const edge = !this.resizable || Math.min(Math.abs(da), Math.abs(db)) > near ? null : Math.abs(da) < Math.abs(db) ? 'a' : 'b'
    if (!edge && !(this.draggable && da * db <= 0)) return null
    // the span keeps its size on screen while it is moved (on a log axis the size in data units changes)
    const startA = this.a, startB = this.b
    const call = (f: typeof this.onDrag) => f?.(Math.min(this.a, this.b), Math.max(this.a, this.b))
    return this.holdWhile({
      cursor: edge ? (flat ? 'ns-resize' : 'ew-resize') : 'move',
      drag: (e) => {
        const at = flat ? e.py : e.px
        const value = (off: number) => (flat ? e.view.pxToY(at + off) : e.view.pxToX(at + off))
        const snap = this.snap ?? ((x: number) => x)
        if (edge) this[edge] = snap(value(edge === 'a' ? da : db))
        else {
          this.a = snap(value(da))
          this.b = v.linearX && v.linearY ? this.a + (startB - startA) : snap(value(db))
        }
        call(this.onDrag)
      },
      end: () => call(this.onDragEnd),
      cancel: () => {
        this.a = startA
        this.b = startB
        call(this.onDrag)
        call(this.onDragEnd)
      },
    })
  }
}

/** Shaded range of x values (x1 to x2), over the whole height of the plot */
export class HorizontalSpan extends AxisSpan {
  constructor(opts: AxisSpanOptions & { x1: number; x2: number }) {
    super(opts.x1, opts.x2, opts)
  }
  protected get flat() {
    return false
  }
  get x1() { return this.a }
  set x1(x: number) { this.a = x; this.notify() }
  get x2() { return this.b }
  set x2(x: number) { this.b = x; this.notify() }
  getXRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('x', [this.a, this.b], positive)
  }
}

/** Shaded range of y values (y1 to y2), over the whole width of the plot */
export class VerticalSpan extends AxisSpan {
  constructor(opts: AxisSpanOptions & { y1: number; y2: number }) {
    super(opts.y1, opts.y2, opts)
  }
  protected get flat() {
    return true
  }
  get y1() { return this.a }
  set y1(y: number) { this.a = y; this.notify() }
  get y2() { return this.b }
  set y2(y: number) { this.b = y; this.notify() }
  getYRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('y', [this.a, this.b], positive)
  }
}
