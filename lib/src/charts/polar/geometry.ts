import { cutter, dashOf, type LinePattern } from '../../plottables/style.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { TextSize } from '../../text/text.js'
import type { View } from '../../View.js'

export const RAD = Math.PI / 180

/** Very large values would become Infinity as 32-bit floats */
export const clampPx = (p: number) => (p < -1e9 ? -1e9 : p > 1e9 ? 1e9 : p)

/** Pieces of a full circle that look round, also when zoomed in: about 0.1 px between the arc and the straight pieces */
export const circleSteps = (radiusPx: number) => Math.min(10_000, Math.max(36, Math.ceil(Math.sqrt(2 * radiusPx) * 5) || 0))

/** Radius in device pixels, the larger one if the axes have different scales */
export const radiusPx = (v: View, x: number, y: number, radius: number) =>
  Math.max(Math.abs(v.xToPx(x + radius) - v.xToPx(x)), Math.abs(v.yToPx(y + radius) - v.yToPx(y)))

const buf = new FloatBuffer(4096)

/** Collects lines and draws neighbors of the same style with one call */
class LineBatch {
  private r!: Renderer
  private v!: View
  private color = ''
  private width = 0
  private pattern: LinePattern = 'solid'

  begin(r: Renderer, v: View) {
    this.r = r
    this.v = v
    this.width = 0
    buf.reset()
    cutter.begin(v)
  }

  /** Width in CSS pixels */
  style(color: string, width: number, pattern: LinePattern) {
    if (color === this.color && width === this.width && pattern === this.pattern) {
      this.lift()
      return
    }
    this.flush()
    this.color = color
    this.width = width
    this.pattern = pattern
  }

  /** Next point in device pixels */
  point(px: number, py: number) { cutter.point(buf, px, py) }

  /** The next point starts a new line */
  lift() { cutter.point(buf, NaN, NaN) }

  /** Number of points drawn */
  flush(): number {
    const n = buf.length / 2, { v } = this
    if (n > 0 && this.width > 0) this.r.polyline(buf.data, n, this.color, this.width * v.dpr, dashOf(this.pattern, this.width, v.dpr))
    buf.reset()
    cutter.begin(v)
    return n
  }
}

/** Shared by all items (they draw one after another) */
export const lines = new LineBatch()

/** Distance between a label and what it belongs to, CSS pixels */
export const LABEL_GAP = 6

/**
 * How far the center of a label is from its point along one direction, for a label placed outside a circle.
 * `u` = that component of the unit vector pointing outwards, `size` = size of the text in the same direction.
 * It changes smoothly with the angle, so labels do not jump when the circle turns.
 */
export const labelShift = (u: number, size: number, gap: number) => u * gap + (Math.max(-1, Math.min(1, u * 1.4)) * size) / 2

/** Text outside of the point (px, py), in the direction of the unit vector (ux, uy) */
export function putOutside(v: View, text: string, px: number, py: number, ux: number, uy: number, font: string | undefined, color: string | undefined) {
  const s: TextSize = v.measureText(text, font), gap = LABEL_GAP * v.dpr
  v.text(text, px + labelShift(ux, s.width, gap), py + labelShift(uy, s.height, gap), { h: 'center', v: 'middle', font, color })
}
