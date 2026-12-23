import type { DragHandle, Range } from '../Plottable.js'
import { FloatBuffer, type Renderer } from '../render/Renderer.js'
import type { HAlign, TextStyle, VAlign } from '../text/text.js'
import type { View } from '../View.js'
import { drawArrowHead } from './LineSegment.js'
import { clipPolygon } from './path.js'
import {
  alignmentFractions, contrastColor, cursorFor, cutter, drawLine, GRAB, inPlotArea, Markup, type Alignment, type Draggable, type MarkupStyle,
} from './style.js'

export interface TextBoxStyle extends MarkupStyle {
  text: string
  /** CSS font shorthand with a size in px */
  font?: string
  background?: string
  border?: string
  borderWidth?: number
  /** CSS pixels */
  padding?: number
  /** Corner radius, CSS pixels */
  radius?: number
}

/** Base of everything with a text box */
export abstract class TextBox extends Markup {
  text: string
  font: string | null
  background: string
  border: string
  borderWidth: number
  padding: number
  radius: number

  constructor(opts: TextBoxStyle) {
    super(opts)
    this.text = opts.text
    this.font = opts.font ?? null
    this.background = opts.background ?? ''
    this.border = opts.border ?? ''
    this.borderWidth = opts.borderWidth ?? 1
    this.padding = opts.padding ?? (this.background || this.border ? 4 : 0)
    this.radius = opts.radius ?? 0
  }

  getLegendItems() {
    return []
  }

  protected textStyle(v: View): TextStyle {
    return {
      color: this.colorIn(v), font: this.font ?? v.theme.font, background: this.background, border: this.border,
      borderWidth: this.borderWidth, padding: this.padding, radius: this.radius,
    }
  }

  /** Size of the box in device pixels */
  protected boxSize(v: View): [number, number] {
    const s = v.measureText(this.text, this.font ?? v.theme.font)
    const extra = 2 * (this.padding + (this.border ? this.borderWidth : 0)) * v.dpr
    return [s.width + extra, s.height + extra]
  }
}

export interface TextLabelOptions extends TextBoxStyle {
  x: number
  y: number
  /** Which point of the text is placed at (x, y) (default: left, bottom) */
  h?: HAlign
  v?: VAlign
  /** Shift in CSS pixels, to the right / downwards */
  offsetX?: number
  offsetY?: number
  /** Degrees, clockwise */
  rotation?: number
  draggable?: Draggable
  onDrag?: (x: number, y: number) => void
  onDragEnd?: (x: number, y: number) => void
}

/** Text at a position in data coordinates */
export class TextLabel extends TextBox {
  x: number
  y: number
  h: HAlign
  v: VAlign
  offsetX: number
  offsetY: number
  rotation: number
  draggable: Draggable
  onDrag: ((x: number, y: number) => void) | null
  onDragEnd: ((x: number, y: number) => void) | null

  constructor(opts: TextLabelOptions) {
    super(opts)
    this.x = opts.x
    this.y = opts.y
    this.h = opts.h ?? 'left'
    this.v = opts.v ?? 'bottom'
    this.offsetX = opts.offsetX ?? 0
    this.offsetY = opts.offsetY ?? 0
    this.rotation = opts.rotation ?? 0
    this.draggable = opts.draggable ?? false
    this.onDrag = opts.onDrag ?? null
    this.onDragEnd = opts.onDragEnd ?? null
    this.paddingX = 0.05
  }

  getXRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('x', [this.x], positive)
  }
  getYRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('y', [this.y], positive)
  }

  private anchor(v: View): [number, number] {
    return [v.xToPx(this.x) + this.offsetX * v.dpr, v.yToPx(this.y) + this.offsetY * v.dpr]
  }

  draw(_r: Renderer, v: View) {
    const [x, y] = this.anchor(v)
    v.text(this.text, x, y, { ...this.textStyle(v), h: this.h, v: this.v, rotation: this.rotation })
  }

  hit(px: number, py: number, v: View): DragHandle | null {
    if (!this.draggable || !inPlotArea(px, py, v)) return null
    const [ax, ay] = this.anchor(v)
    const [w, h] = this.boxSize(v)
    // the mouse in the coordinate system of the text (rotated around the anchor)
    const a = (-this.rotation * Math.PI) / 180, dx = px - ax, dy = py - ay
    const tx = dx * Math.cos(a) - dy * Math.sin(a), ty = dx * Math.sin(a) + dy * Math.cos(a)
    const left = this.h === 'left' ? 0 : this.h === 'right' ? -w : -w / 2
    const top = this.v === 'top' ? 0 : this.v === 'bottom' ? -h : -h / 2
    const m = 2 * v.dpr
    if (tx < left - m || tx > left + w + m || ty < top - m || ty > top + h + m) return null
    const ox = v.xToPx(this.x) - px, oy = v.yToPx(this.y) - py
    const { x, y } = this
    return this.holdWhile({
      cursor: cursorFor(this.draggable),
      drag: (e) => {
        if (this.draggable !== 'y') this.x = e.view.pxToX(e.px + ox)
        if (this.draggable !== 'x') this.y = e.view.pxToY(e.py + oy)
        this.onDrag?.(this.x, this.y)
      },
      end: () => this.onDragEnd?.(this.x, this.y),
      cancel: () => {
        this.x = x
        this.y = y
        this.onDrag?.(x, y)
        this.onDragEnd?.(x, y)
      },
    })
  }
}

export interface AnnotationOptions extends TextBoxStyle {
  /** Default 'upper-left' */
  alignment?: Alignment
  /** Distance from the edges of the plot area in CSS pixels (default 8) */
  margin?: number
}

/** Text at a fixed place in the plot area, whatever the axis limits are */
export class Annotation extends TextBox {
  alignment: Alignment
  margin: number

  constructor(opts: AnnotationOptions) {
    super({ layer: 'foreground', ...opts })
    this.alignment = opts.alignment ?? 'upper-left'
    this.margin = opts.margin ?? 8
  }

  draw(_r: Renderer, v: View) {
    const [fx, fy] = alignmentFractions(this.alignment), m = this.margin * v.dpr
    v.text(this.text, v.left + m + (v.width - 2 * m) * fx, v.top + m + (v.height - 2 * m) * fy, {
      ...this.textStyle(v),
      h: fx === 0 ? 'left' : fx === 1 ? 'right' : 'center',
      v: fy === 0 ? 'top' : fy === 1 ? 'bottom' : 'middle',
    })
  }
}

export interface CalloutOptions extends TextBoxStyle {
  /** What the callout points to */
  tipX: number
  tipY: number
  /** Center of the text box */
  textX: number
  textY: number
  /** Default: the color */
  lineColor?: string
  lineWidth?: number
  /** The text box and the tip can be moved with the mouse */
  draggable?: boolean
  onDrag?: (item: Callout) => void
  onDragEnd?: (item: Callout) => void
}

/** Text box with an arrow to a point */
export class Callout extends TextBox {
  tipX: number
  tipY: number
  textX: number
  textY: number
  lineColor: string | null
  lineWidth: number
  draggable: boolean
  onDrag: ((item: Callout) => void) | null
  onDragEnd: ((item: Callout) => void) | null

  constructor(opts: CalloutOptions) {
    super({ background: '#fff4cc', border: '#c9a227', padding: 5, radius: 3, ...opts })
    this.tipX = opts.tipX
    this.tipY = opts.tipY
    this.textX = opts.textX
    this.textY = opts.textY
    this.lineColor = opts.lineColor ?? null
    this.lineWidth = opts.lineWidth ?? 1.5
    this.draggable = opts.draggable ?? false
    this.onDrag = opts.onDrag ?? null
    this.onDragEnd = opts.onDragEnd ?? null
    this.paddingX = 0.05
  }

  getXRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('x', [this.tipX, this.textX], positive)
  }
  getYRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('y', [this.tipY, this.textY], positive)
  }

  /** Text stays readable on the box in any theme */
  protected colorIn(v: View) {
    return this.color || (this.background ? contrastColor(this.background) : v.theme.text)
  }

  /** Text box [center x, center y, width, height] and tip, in pixels */
  protected geometry(v: View) {
    const [w, h] = this.boxSize(v)
    return { cx: v.xToPx(this.textX), cy: v.yToPx(this.textY), w, h, tx: v.xToPx(this.tipX), ty: v.yToPx(this.tipY) }
  }

  draw(r: Renderer, v: View) {
    const { cx, cy, w, h, tx, ty } = this.geometry(v)
    const color = this.lineColor ?? (this.border || this.colorIn(v))
    // from the edge of the box to the tip
    const dx = tx - cx, dy = ty - cy
    const t = Math.min(1, w / 2 / Math.abs(dx || 1e-9), h / 2 / Math.abs(dy || 1e-9))
    const len = Math.hypot(dx, dy) * (1 - t)
    if (len > 1) {
      const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy)
      const head = Math.min(len, (this.lineWidth * 3 + 5) * v.dpr)
      if (len > head) drawLine(r, v, cx + dx * t, cy + dy * t, tx - ux * head, ty - uy * head, color, this.lineWidth * v.dpr)
      drawArrowHead(r, tx, ty, ux, uy, head, (this.lineWidth * 3 + 4) * v.dpr, color)
    }
    v.text(this.text, cx, cy, { ...this.textStyle(v), h: 'center', v: 'middle' })
  }

  hit(px: number, py: number, v: View): DragHandle | null {
    if (!this.draggable || !inPlotArea(px, py, v)) return null
    const { cx, cy, w, h, tx, ty } = this.geometry(v)
    const box = Math.abs(px - cx) <= w / 2 + v.dpr && Math.abs(py - cy) <= h / 2 + v.dpr
    if (!box && Math.hypot(px - tx, py - ty) > GRAB * 2 * v.dpr) return null
    const ox = (box ? cx : tx) - px, oy = (box ? cy : ty) - py
    const { textX, textY, tipX, tipY } = this
    return this.holdWhile({
      cursor: box ? 'move' : 'crosshair',
      drag: (e) => {
        const x = e.view.pxToX(e.px + ox), y = e.view.pxToY(e.py + oy)
        if (box) {
          this.textX = x
          this.textY = y
        } else {
          this.tipX = x
          this.tipY = y
        }
        this.onDrag?.(this)
      },
      end: () => this.onDragEnd?.(this),
      cancel: () => {
        Object.assign(this, { textX, textY, tipX, tipY })
        this.onDrag?.(this)
        this.onDragEnd?.(this)
      },
    })
  }
}

export interface TooltipOptions extends CalloutOptions {
  /** Width of the tail where it meets the box, CSS pixels (default 12) */
  tailWidth?: number
}

const outline = new FloatBuffer(32)

/** Outline of a box with a tail to (tx, ty); without a tail if the tip is inside or not a number. Corners [x, y, ...] */
export function bubbleOutline(cx: number, cy: number, w: number, h: number, tx: number, ty: number, tail: number): number[] {
  const l = cx - w / 2, r = cx + w / 2, t = cy - h / 2, b = cy + h / 2
  const dx = tx - cx, dy = ty - cy
  const corners = [l, t, r, t, r, b, l, b]
  if (!isFinite(dx + dy) || (Math.abs(dx) <= w / 2 && Math.abs(dy) <= h / 2)) return corners
  // the side facing the tip
  const flat = Math.abs(dy) * w > Math.abs(dx) * h // top or bottom
  const half = Math.min(tail, (flat ? w : h) * 0.8) / 2
  const mid = flat ? cx + (dx * h) / 2 / Math.abs(dy) : cy + (dy * w) / 2 / Math.abs(dx)
  const m = flat ? Math.max(l + half, Math.min(r - half, mid)) : Math.max(t + half, Math.min(b - half, mid))
  if (flat && dy < 0) corners.splice(2, 0, m - half, t, tx, ty, m + half, t)
  else if (!flat && dx > 0) corners.splice(4, 0, r, m - half, tx, ty, r, m + half)
  else if (flat) corners.splice(6, 0, m + half, b, tx, ty, m - half, b)
  else corners.push(l, m + half, tx, ty, l, m - half)
  return corners
}

/** Speech bubble whose tail ends at a point */
export class Tooltip extends Callout {
  tailWidth: number

  constructor(opts: TooltipOptions) {
    super({ padding: 7, ...opts })
    this.tailWidth = opts.tailWidth ?? 12
  }

  draw(r: Renderer, v: View) {
    const { cx, cy, w, h, tx, ty } = this.geometry(v)
    if (!isFinite(cx + cy)) return
    const c = bubbleOutline(cx, cy, w, h, tx, ty, this.tailWidth * v.dpr)
    if (this.background) {
      const area = clipPolygon(c, v)
      if (area.length > 0) r.polygon(Float32Array.from(area), area.length / 2, this.background)
    }
    if (this.border) {
      outline.reset()
      cutter.begin(v)
      // closed, plus one more step for the join at the first corner
      for (let i = 0; i < c.length + 4; i += 2) cutter.point(outline, c[i % c.length], c[(i + 1) % c.length])
      r.polyline(outline.data, outline.length / 2, this.border, this.borderWidth * v.dpr)
    }
    v.text(this.text, cx, cy, { ...this.textStyle(v), background: '', border: '', borderWidth: 0, h: 'center', v: 'middle', padding: 0 })
  }
}
