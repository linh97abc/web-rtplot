import type { Plot } from '../Plot.js'
import { BasePlottable, type DragHandle, type PlottableStyle } from '../Plottable.js'
import { FloatBuffer, parseColor, type Dash, type Renderer } from '../render/Renderer.js'
import { LineClipper } from '../signals/lineClip.js'
import type { View } from '../View.js'

/** Name of a pattern, or lengths of dash, gap, dash, gap... in CSS pixels */
export type LinePattern = 'solid' | 'dashed' | 'densely-dashed' | 'dotted' | 'dash-dot' | readonly number[]

const PATTERNS: Record<string, readonly number[]> = {
  'dashed': [8, 4],
  'densely-dashed': [5, 2],
  'dotted': [2, 3],
  'dash-dot': [10, 3, 2, 3],
}

/** The pattern in device pixels for the renderer. Named patterns grow with thick lines. */
export function dashOf(pattern: LinePattern, lineWidth: number, dpr: number): number[] | undefined {
  if (typeof pattern !== 'string') return pattern.length > 0 ? pattern.map((k) => k * dpr) : undefined
  const k = dpr * Math.max(1, lineWidth / 1.5)
  return PATTERNS[pattern]?.map((n) => n * k)
}

/** The color with its opacity multiplied by `alpha` */
export function withAlpha(color: string, alpha: number): string {
  const [r, g, b, a] = parseColor(color)
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a * alpha})`
}

/** Black or white, whichever is easier to read on `background` */
export function contrastColor(background: string): string {
  const [r, g, b] = parseColor(background)
  return r * 0.299 + g * 0.587 + b * 0.114 > 0.6 ? '#000000' : '#ffffff'
}

/** Position within a rectangle */
export type Alignment =
  | 'upper-left' | 'upper-center' | 'upper-right'
  | 'middle-left' | 'middle-center' | 'middle-right'
  | 'lower-left' | 'lower-center' | 'lower-right'

/** Position along each direction: 0 = left/top, 0.5 = center, 1 = right/bottom */
export function alignmentFractions(a: Alignment): [number, number] {
  const [v, h] = a.split('-')
  return [h === 'left' ? 0 : h === 'right' ? 1 : 0.5, v === 'upper' ? 0 : v === 'lower' ? 1 : 0.5]
}

/** Which directions an item can be dragged in */
export type Draggable = boolean | 'x' | 'y'

export const cursorFor = (d: Draggable) => (d === 'x' ? 'ew-resize' : d === 'y' ? 'ns-resize' : 'move')

/** Is (px, py) in the plot area? */
export const inPlotArea = (px: number, py: number, v: View) =>
  px >= v.left && px <= v.left + v.width && py >= v.top && py <= v.top + v.height

/** Distance from a point to a line segment, all in the same unit */
export function distanceToSegment(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0, dy = y1 - y0
  const len2 = dx * dx + dy * dy
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / len2)) : 0
  return Math.hypot(px - x0 - t * dx, py - y0 - t * dy)
}

/** Cuts lines off far outside the view, before their positions become too large for Float32 */
export const cutter = new LineClipper()
const piece = new FloatBuffer(4)

/** One line between two points in pixels, which may be any distance outside the view */
export function drawLine(
  r: Renderer, v: View, xa: number, ya: number, xb: number, yb: number, color: string, width: number, dash?: Dash,
) {
  piece.reset()
  cutter.begin(v)
  cutter.segment(piece, xa, ya, xb, yb)
  if (piece.length === 0) return
  const d = piece.data
  if (dash?.length) {
    // the pattern begins at (xa, ya): keep a whole number of periods in the part cut off, so it does not move with the view
    const period = dash.reduce((s, k) => s + k, 0) * (dash.length % 2 ? 2 : 1)
    const back = Math.hypot(d[0] - xa, d[1] - ya) % period, len = Math.hypot(xb - xa, yb - ya)
    if (back > 0) {
      d[0] -= ((xb - xa) / len) * back
      d[1] -= ((yb - ya) / len) * back
    }
  }
  r.segments(d, 1, color, width, dash)
}

/** How close the mouse must be to grab something, in CSS pixels */
export const GRAB = 5

export interface MarkupStyle extends PlottableStyle {
  /** false → auto-scale ignores this item (default true) */
  autoscale?: boolean
}

/** Base of items placed by hand (lines, text, arrows...): without a color they use the text color of the theme */
export abstract class Markup extends BasePlottable {
  autoscale: boolean

  constructor(style: MarkupStyle = {}) {
    super(style)
    this.autoscale = style.autoscale ?? true
  }

  protected defaultColor() {
    return ''
  }

  protected colorIn(v: View) {
    return this.color || v.theme.text
  }

  /** Being dragged */
  private held = false
  private ranges: { x: number[]; y: number[] } = { x: [], y: [] }

  /** Removed while it was being dragged: there will be no end() or cancel() */
  onRemove(_plot?: Plot) {
    this.held = false
  }

  /**
   * Wraps the handle of a draggable item. Until the item is released, auto-scale keeps seeing it where it was:
   * if the axes followed the item, it would run away from the mouse.
   */
  protected holdWhile(h: DragHandle): DragHandle {
    return {
      ...h,
      drag: (e) => {
        if (!this.held) {
          // remembers both ranges
          this.getXRange()
          this.getYRange()
          this.held = true
        }
        h.drag?.(e)
      },
      end: (e) => {
        this.held = false
        h.end?.(e)
      },
      cancel: h.cancel && ((e) => {
        this.held = false
        h.cancel!(e)
      }),
    }
  }

  /** Smallest range around the values, or null if auto-scale should ignore this item */
  protected rangeOf(axis: 'x' | 'y', values: number[], positive = false) {
    if (this.held) values = this.ranges[axis]
    else this.ranges[axis] = values
    if (!this.autoscale) return null
    const ok = values.filter((x) => isFinite(x) && (!positive || x > 0))
    return ok.length > 0 ? ([Math.min(...ok), Math.max(...ok)] as [number, number]) : null
  }
}
