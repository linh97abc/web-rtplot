import type { DragHandle, LegendItem, NearestHit, Range } from '../Plottable.js'
import { drawMarkers, type MarkerShape } from '../render/markers.js'
import type { Renderer } from '../render/Renderer.js'
import type { View } from '../View.js'
import { cursorFor, GRAB, inPlotArea, Markup, type Draggable, type MarkupStyle } from './style.js'
import { nextColor } from '../palette.js'

export interface MarkerOptions extends MarkupStyle {
  x: number
  y: number
  shape?: MarkerShape
  /** Diameter in CSS pixels (default 10) */
  size?: number
  /** Stroke width of open and line shapes, CSS pixels (default 1.5) */
  lineWidth?: number
  draggable?: Draggable
  onDrag?: (x: number, y: number) => void
  onDragEnd?: (x: number, y: number) => void
}

const pos = new Float32Array(2)

/** A single marker. For many of them use a Scatter with lineWidth 0. */
export class Marker extends Markup {
  x: number
  y: number
  shape: MarkerShape
  size: number
  lineWidth: number
  draggable: Draggable
  onDrag: ((x: number, y: number) => void) | null
  onDragEnd: ((x: number, y: number) => void) | null

  constructor(opts: MarkerOptions) {
    super(opts)
    this.x = opts.x
    this.y = opts.y
    this.shape = opts.shape ?? 'circle'
    this.size = opts.size ?? 10
    this.lineWidth = opts.lineWidth ?? 1.5
    this.draggable = opts.draggable ?? false
    this.onDrag = opts.onDrag ?? null
    this.onDragEnd = opts.onDragEnd ?? null
    this.paddingX = 0.05
  }

  protected defaultColor() {
    return nextColor()
  }

  moveTo(x: number, y: number) {
    this.x = x
    this.y = y
    this.notify()
  }

  getXRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('x', [this.x], positive)
  }
  getYRange(_within?: Range, positive?: boolean) {
    return this.rangeOf('y', [this.y], positive)
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, marker: { color: this.color, shape: this.shape, size: this.size } }] : []
  }

  draw(r: Renderer, v: View) {
    pos[0] = v.xToPx(this.x)
    pos[1] = v.yToPx(this.y)
    const reach = this.size * v.dpr
    if (!(Math.abs(pos[0] - v.left - v.width / 2) < v.width / 2 + reach && Math.abs(pos[1] - v.top - v.height / 2) < v.height / 2 + reach)) return
    drawMarkers(r, this.shape, pos, 1, this.color, this.size * v.dpr, this.lineWidth * v.dpr)
  }

  nearest(px: number, py: number, v: View): NearestHit | null {
    const sx = v.xToPx(this.x), sy = v.yToPx(this.y)
    return { index: 0, x: this.x, y: this.y, px: sx, py: sy, distance: Math.hypot(sx - px, sy - py) }
  }

  hit(px: number, py: number, v: View): DragHandle | null {
    if (!this.draggable || !inPlotArea(px, py, v)) return null
    const dx = v.xToPx(this.x) - px, dy = v.yToPx(this.y) - py
    if (Math.hypot(dx, dy) > Math.max(GRAB, this.size / 2 + 2) * v.dpr) return null
    const { x, y } = this
    return this.holdWhile({
      cursor: cursorFor(this.draggable),
      drag: (e) => {
        if (this.draggable !== 'y') this.x = e.view.pxToX(e.px + dx)
        if (this.draggable !== 'x') this.y = e.view.pxToY(e.py + dy)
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
