import type { DragHandle, LegendItem, Range } from '../Plottable.js'
import { FloatBuffer, type Renderer } from '../render/Renderer.js'
import type { View } from '../View.js'
import { cutter, dashOf, distanceToSegment, drawLine, GRAB, inPlotArea, Markup, type LinePattern, type MarkupStyle } from './style.js'

export interface LineSegmentOptions extends MarkupStyle {
  x1: number
  y1: number
  x2: number
  y2: number
  lineWidth?: number
  linePattern?: LinePattern
  /** The ends can be moved with the mouse, and the line as a whole */
  draggable?: boolean
  onDrag?: (x1: number, y1: number, x2: number, y2: number) => void
  onDragEnd?: (x1: number, y1: number, x2: number, y2: number) => void
}

/** Straight line between two points in data coordinates */
export class LineSegment extends Markup {
  x1: number
  y1: number
  x2: number
  y2: number
  lineWidth: number
  linePattern: LinePattern
  draggable: boolean
  onDrag: ((x1: number, y1: number, x2: number, y2: number) => void) | null
  onDragEnd: ((x1: number, y1: number, x2: number, y2: number) => void) | null

  constructor(opts: LineSegmentOptions) {
    super(opts)
    this.x1 = opts.x1
    this.y1 = opts.y1
    this.x2 = opts.x2
    this.y2 = opts.y2
    this.lineWidth = opts.lineWidth ?? 1.5
    this.linePattern = opts.linePattern ?? 'solid'
    this.draggable = opts.draggable ?? false
    this.onDrag = opts.onDrag ?? null
    this.onDragEnd = opts.onDragEnd ?? null
    this.paddingX = 0.05
  }

  getXRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('x', [this.x1, this.x2], positive)
  }
  getYRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('y', [this.y1, this.y2], positive)
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, line: { color: this.color, width: this.lineWidth, dash: dashOf(this.linePattern, this.lineWidth, 1) } }] : []
  }

  /** The two ends in pixels */
  protected ends(v: View): [number, number, number, number] {
    return [v.xToPx(this.x1), v.yToPx(this.y1), v.xToPx(this.x2), v.yToPx(this.y2)]
  }

  /** Where the line can be grabbed to move it as a whole */
  protected body(v: View): [number, number, number, number] {
    return this.ends(v)
  }

  draw(r: Renderer, v: View) {
    drawLine(r, v, ...this.ends(v), this.colorIn(v), this.lineWidth * v.dpr, dashOf(this.linePattern, this.lineWidth, v.dpr))
  }

  hit(px: number, py: number, v: View): DragHandle | null {
    if (!this.draggable || !inPlotArea(px, py, v)) return null
    const [xa, ya, xb, yb] = this.ends(v)
    const near = Math.max(GRAB, this.lineWidth / 2 + 2) * v.dpr
    const da = Math.hypot(xa - px, ya - py), db = Math.hypot(xb - px, yb - py)
    const first = da <= near * 1.5 && da <= db, second = !first && db <= near * 1.5
    if (!first && !second && !(distanceToSegment(px, py, ...this.body(v)) <= near)) return null
    const call = (f: typeof this.onDrag) => f?.(this.x1, this.y1, this.x2, this.y2)
    const { x1, y1, x2, y2 } = this
    return this.holdWhile({
      cursor: first || second ? 'crosshair' : 'move',
      drag: (e) => {
        const ex = e.px - px, ey = e.py - py
        if (!second) {
          this.x1 = e.view.pxToX(xa + ex)
          this.y1 = e.view.pxToY(ya + ey)
        }
        if (!first) {
          this.x2 = e.view.pxToX(xb + ex)
          this.y2 = e.view.pxToY(yb + ey)
        }
        call(this.onDrag)
      },
      end: () => call(this.onDragEnd),
      cancel: () => {
        Object.assign(this, { x1, y1, x2, y2 })
        call(this.onDrag)
        call(this.onDragEnd)
      },
    })
  }
}

export interface ArrowOptions extends LineSegmentOptions {
  /** Length and width of the head in CSS pixels (default: from the line width) */
  headLength?: number
  headWidth?: number
  /** Draw a head at (x1, y1) as well */
  both?: boolean
}

const head = new Float32Array(6)

/** Triangle with its tip at (x, y), pointing along the unit vector (ux, uy). Far outside any canvas nothing is drawn. */
export function drawArrowHead(r: Renderer, x: number, y: number, ux: number, uy: number, length: number, width: number, color: string) {
  if (!(Math.abs(x) < 1e5 && Math.abs(y) < 1e5)) return
  const bx = x - ux * length, by = y - uy * length, h = width / 2
  head.set([x, y, bx - uy * h, by + ux * h, bx + uy * h, by - ux * h])
  r.polygon(head, 3, color)
}

/** Arrow from (x1, y1) to its tip at (x2, y2) */
export class Arrow extends LineSegment {
  headLength: number | null
  headWidth: number | null
  both: boolean

  constructor(opts: ArrowOptions) {
    super({ lineWidth: 2, ...opts })
    this.headLength = opts.headLength ?? null
    this.headWidth = opts.headWidth ?? null
    this.both = opts.both ?? false
  }

  draw(r: Renderer, v: View) {
    const [xa, ya, xb, yb] = this.ends(v)
    const len = Math.hypot(xb - xa, yb - ya)
    if (!(len > 0)) return
    const ux = (xb - xa) / len, uy = (yb - ya) / len
    const heads = this.both ? 2 : 1
    const length = Math.min(len / heads, (this.headLength ?? this.lineWidth * 3 + 6) * v.dpr)
    const width = (this.headWidth ?? this.lineWidth * 3 + 4) * v.dpr
    const color = this.colorIn(v)
    // the line ends where the head starts
    const a = this.both ? length : 0, b = len - length
    if (b > a) {
      const dash = dashOf(this.linePattern, this.lineWidth, v.dpr)
      drawLine(r, v, xa + ux * a, ya + uy * a, xa + ux * b, ya + uy * b, color, this.lineWidth * v.dpr, dash)
    }
    drawArrowHead(r, xb, yb, ux, uy, length, width, color)
    if (this.both) drawArrowHead(r, xa, ya, -ux, -uy, length, width, color)
  }
}

export interface BracketOptions extends LineSegmentOptions {
  label?: string
  font?: string
  /** Length of the two arms in CSS pixels (default 8); negative = on the other side */
  size?: number
}

const bracket = new FloatBuffer(16)

/** Bracket between two points with a label, to mark a range. The arms point to the two points. */
export class Bracket extends LineSegment {
  label: string
  font: string | null
  size: number

  constructor(opts: BracketOptions) {
    super(opts)
    this.label = opts.label ?? ''
    this.font = opts.font ?? null
    this.size = opts.size ?? 8
  }

  /** The arms as a vector; upwards for a bracket from left to right */
  private arm([xa, ya, xb, yb]: [number, number, number, number], v: View): [number, number] {
    const k = (this.size * v.dpr) / (Math.hypot(xb - xa, yb - ya) || 1)
    return [(yb - ya) * k, -(xb - xa) * k]
  }

  protected body(v: View): [number, number, number, number] {
    const e = this.ends(v), [nx, ny] = this.arm(e, v)
    return [e[0] + nx, e[1] + ny, e[2] + nx, e[3] + ny]
  }

  draw(r: Renderer, v: View) {
    const [xa, ya, xb, yb] = this.ends(v)
    if (!(Math.hypot(xb - xa, yb - ya) > 0)) return
    const [nx, ny] = this.arm([xa, ya, xb, yb], v)
    bracket.reset()
    cutter.begin(v)
    for (const [x, y] of [[xa, ya], [xa + nx, ya + ny], [xb + nx, yb + ny], [xb, yb]]) cutter.point(bracket, x, y)
    r.polyline(bracket.data, bracket.length / 2, this.colorIn(v), this.lineWidth * v.dpr, dashOf(this.linePattern, this.lineWidth, v.dpr))
    if (!this.label) return
    let rotation = (Math.atan2(yb - ya, xb - xa) * 180) / Math.PI
    let below = this.size < 0
    if (rotation > 90 || rotation <= -90) { // keep the text upright
      rotation += rotation > 0 ? -180 : 180
      below = !below
    }
    const k = 1 + 4 / Math.max(1, Math.abs(this.size))
    v.text(this.label, (xa + xb) / 2 + nx * k, (ya + yb) / 2 + ny * k, {
      color: this.colorIn(v), font: this.font ?? v.theme.font, h: 'center', v: below ? 'top' : 'bottom', rotation,
    })
  }
}
