import type { Plot } from '../Plot.js'
import type { NearestHit, Plottable } from '../Plottable.js'
import type { Axis } from '../axes/Axis.js'
import { drawMarkers, type MarkerShape } from '../render/markers.js'
import type { Renderer } from '../render/Renderer.js'
import type { View } from '../View.js'
import { contrastColor, dashOf, Markup, type LinePattern, type MarkupStyle } from './style.js'

export interface CrosshairOptions extends MarkupStyle {
  x?: number
  y?: number
  lineWidth?: number
  linePattern?: LinePattern
  /** Follow the mouse; hidden while the mouse is outside the plot area */
  followMouse?: boolean
  /** With followMouse: jump to the nearest data point of these items (hidden if there is none) */
  snapTo?: Plottable | readonly Plottable[]
  /** Show the position on the axes (default true); functions replace the format of the axis */
  labels?: boolean
  formatX?: (x: number) => string
  formatY?: (y: number) => string
  /** Marker at the crossing (default: only with snapTo) */
  marker?: MarkerShape | 'none'
  markerSize?: number
}

const seg = new Float32Array(8)

/** A vertical and a horizontal line, at a fixed position or at the mouse. Auto-scale ignores it. */
export class Crosshair extends Markup {
  x: number
  y: number
  lineWidth: number
  linePattern: LinePattern
  followMouse: boolean
  snapTo: readonly Plottable[]
  labels: boolean
  formatX: ((x: number) => string) | null
  formatY: ((y: number) => string) | null
  marker: MarkerShape | 'none'
  markerSize: number
  /** The data point it is at (only with snapTo) */
  target: (NearestHit & { item: Plottable }) | null = null
  private plot: Plot | null = null

  constructor(opts: CrosshairOptions = {}) {
    super({ layer: 'foreground', ...opts })
    this.x = opts.x ?? 0
    this.y = opts.y ?? 0
    this.lineWidth = opts.lineWidth ?? 1
    this.linePattern = opts.linePattern ?? 'solid'
    this.followMouse = opts.followMouse ?? false
    this.snapTo = !opts.snapTo ? [] : 'draw' in opts.snapTo ? [opts.snapTo] : opts.snapTo
    this.labels = opts.labels ?? true
    this.formatX = opts.formatX ?? null
    this.formatY = opts.formatY ?? null
    this.marker = opts.marker ?? (this.snapTo.length > 0 ? 'open-circle' : 'none')
    this.markerSize = opts.markerSize ?? 9
  }

  onAdd(plot: Plot) {
    this.plot = plot
  }
  onRemove() {
    super.onRemove()
    this.plot = null
  }

  /** Move to the mouse; false = nothing to show */
  private follow(): boolean {
    const { plot } = this, mouse = plot?.interaction.mouse
    if (!plot || !mouse) return false
    // positions on screen, also while drawing an export at another size
    const l = plot.layout, px = mouse.x * l.dpr, py = mouse.y * l.dpr
    if (px < l.plot.x || px > l.plot.x + l.plot.w || py < l.plot.y || py > l.plot.y + l.plot.h) return false
    if (this.snapTo.length === 0) {
      const p = plot.pxToData(mouse.x, mouse.y, this.xAxis, this.yAxis)
      this.x = p.x
      this.y = p.y
      return true
    }
    this.target = null
    for (const item of this.snapTo) {
      const h = item.visible ? item.nearest?.(px, py, plot.viewOf(item)) : null
      if (h && h.distance < (this.target?.distance ?? Infinity)) this.target = { ...h, item }
    }
    if (!this.target) return false
    // the item may use other axes than the crosshair
    const p = plot.pxToData(this.target.px / l.dpr, this.target.py / l.dpr, this.xAxis, this.yAxis)
    this.x = p.x
    this.y = p.y
    return true
  }

  private format(axis: Axis, value: number, custom: ((v: number) => string) | null): string {
    if (custom) return custom(value)
    return this.plot?.layout.slots.find((s) => s.axis === axis)?.ticks.format(value) ?? String(value)
  }

  draw(r: Renderer, v: View) {
    if (this.followMouse && !this.follow()) return
    const x = v.xToPx(this.x), y = v.yToPx(this.y), d = v.dpr
    const inX = x >= v.left && x <= v.left + v.width, inY = y >= v.top && y <= v.top + v.height
    const color = this.colorIn(v)
    const px = Math.floor(x) + 0.5, py = Math.floor(y) + 0.5
    let n = 0
    if (inX) seg.set([px, v.top, px, v.top + v.height], n++ * 4)
    if (inY) seg.set([v.left, py, v.left + v.width, py], n++ * 4)
    if (n > 0) r.segments(seg, n, color, this.lineWidth * d, dashOf(this.linePattern, this.lineWidth, d))
    if (inX && inY && this.marker !== 'none') {
      drawMarkers(r, this.marker, Float32Array.of(x, y), 1, this.target?.item.color || color, this.markerSize * d, 2 * d)
    }
    if (!this.labels) return
    const style = { color: contrastColor(color), background: color, padding: 2, radius: 2, clip: false }
    if (inX) {
      const top = v.xAxis.edge === 'top', off = v.xAxisOffset + 4 * d
      v.text(this.format(v.xAxis, this.x, this.formatX), x, top ? v.top - off : v.top + v.height + off, { ...style, h: 'center', v: top ? 'bottom' : 'top' })
    }
    if (inY) {
      const right = v.yAxis.edge === 'right', off = v.yAxisOffset + 4 * d
      v.text(this.format(v.yAxis, this.y, this.formatY), right ? v.left + v.width + off : v.left - off, y, { ...style, h: right ? 'left' : 'right', v: 'middle' })
    }
  }
}
