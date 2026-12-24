import type { Layout } from '../../axes/layout.js'
import { keepSquare } from '../../axes/keepSquare.js'
import type { Plot } from '../../Plot.js'
import { BasePlottable, type LegendItem, type PlottableStyle, type Range } from '../../Plottable.js'
import { dashOf, type LinePattern } from '../../plottables/style.js'
import type { Dash, Renderer } from '../../render/Renderer.js'
import { measureText } from '../../text/text.js'
import type { PlotTheme } from '../../theme.js'
import type { View } from '../../View.js'

/** `color` = outline and tick marks (default: the axis color of the theme) */
export interface SpecialAxisStyle extends PlottableStyle {
  /** Width of the outline in CSS pixels, 0 = none (default 1.5) */
  lineWidth?: number
  /** Default: the grid color of the theme */
  gridColor?: string
  /** CSS pixels, 0 = no grid (default 1) */
  gridWidth?: number
  /** Default 'solid' */
  gridPattern?: LinePattern
  /** Text at the ticks (default true) */
  tickLabels?: boolean
  labelFont?: string
  labelColor?: string
}

/** Positions for a Scatter. Pass them in again to have them overwritten instead of creating new arrays. */
export interface XYArrays {
  xs: Float32Array | Float64Array
  ys: Float32Array | Float64Array
}

export function checkLengths(n: number, ...arrays: ArrayLike<number>[]) {
  for (const a of arrays) if (a.length !== n) throw new Error('All arrays must have the same length')
}

/** Length after which a dash pattern repeats, 0 = no dashes */
export const periodOf = (dash?: Dash) => (dash ? dash.reduce((s, k) => s + k, 0) * (dash.length % 2 ? 2 : 1) : 0)

/** Data → device pixels, for linear axes. Relative to the edge of the view, which stays exact when zoomed in far. */
export class Mapping {
  x0 = 0
  y0 = 0
  xRef = 0
  yRef = 0
  /** Pixels per unit; negative if pixels shrink with growing values */
  kx = 1
  ky = -1
  /** The part of the data that is in view, with some pixels around it */
  xMin = 0
  xMax = 0
  yMin = 0
  yMax = 0

  fromView(v: View, margin: number) {
    this.xRef = v.xMin
    this.yRef = v.yMin
    this.x0 = v.xToPx(v.xMin)
    this.y0 = v.yToPx(v.yMin)
    this.kx = (v.xToPx(v.xMax) - this.x0) / (v.xMax - v.xMin)
    this.ky = (v.yToPx(v.yMax) - this.y0) / (v.yMax - v.yMin)
    const mx = margin / Math.abs(this.kx), my = margin / Math.abs(this.ky)
    this.xMin = v.xMin - mx
    this.xMax = v.xMax + mx
    this.yMin = v.yMin - my
    this.yMax = v.yMax + my
  }

  /** Any position, everything in view */
  fromScale(kx: number, ky: number) {
    this.x0 = this.y0 = this.xRef = this.yRef = 0
    this.xMin = this.yMin = -10
    this.xMax = this.yMax = 10
    this.kx = kx
    this.ky = ky
  }

  x(x: number) { return this.x0 + (x - this.xRef) * this.kx }
  y(y: number) { return this.y0 + (y - this.yRef) * this.ky }
}

/** Puts texts next to points, or only finds out how much room they need */
export class LabelPlacer {
  dpr = 1
  theme!: PlotTheme
  /** Box around everything placed so far, in pixels */
  left = 0
  right = 0
  top = 0
  bottom = 0
  private v: View | null = null
  private clip = true
  /** Center, half width and half height of the labels so far */
  private taken: number[] = []

  /** Only measure, starting with this box */
  measure(theme: PlotTheme, dpr: number, xa: number, xb: number, ya: number, yb: number) {
    this.v = null
    this.taken.length = 0
    this.theme = theme
    this.dpr = dpr
    this.left = Math.min(xa, xb)
    this.right = Math.max(xa, xb)
    this.top = Math.min(ya, yb)
    this.bottom = Math.max(ya, yb)
  }

  draw(v: View, clip: boolean) {
    this.v = v
    this.theme = v.theme
    this.dpr = v.dpr
    this.clip = clip
    this.taken.length = 0
  }

  /** Half the width and height of a text */
  size(text: string, font: string): { w: number; h: number } {
    const s = measureText(text, font)
    return { w: (s.width * this.dpr) / 2, h: (s.height * this.dpr) / 2 }
  }

  /** Next to (x, y) in the direction (dx, dy) of length 1, `gap` pixels away. Left out if it would cover another label. */
  beside(text: string, x: number, y: number, dx: number, dy: number, gap: number, font: string, color: string) {
    if (!text) return
    const { w, h } = this.size(text, font)
    const d = gap + Math.abs(dx) * w + Math.abs(dy) * h
    this.at(text, x + dx * d, y + dy * d, w, h, 0, font, color)
  }

  /** Centered at (x, y); w and h are half the size of the text before it is turned by `rotation` degrees */
  at(text: string, x: number, y: number, w: number, h: number, rotation: number, font: string, color: string) {
    if (!text) return
    const a = (rotation * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a))
    const bw = w * c + h * s, bh = w * s + h * c
    const { v, taken } = this
    if (v && this.clip && !(x + bw > v.left && x - bw < v.left + v.width && y + bh > v.top && y - bh < v.top + v.height)) return
    if (rotation === 0) {
      const gap = 2 * this.dpr
      for (let i = 0; i < taken.length; i += 4) {
        if (Math.abs(taken[i] - x) < taken[i + 2] + bw + gap && Math.abs(taken[i + 1] - y) < taken[i + 3] + bh) return
      }
      taken.push(x, y, bw, bh)
    }
    if (!v) {
      this.left = Math.min(this.left, x - bw)
      this.right = Math.max(this.right, x + bw)
      this.top = Math.min(this.top, y - bh)
      this.bottom = Math.max(this.bottom, y + bh)
      return
    }
    v.text(text, x, y, { h: 'center', v: 'middle', rotation, font, color, clip: this.clip })
  }
}

const map = new Mapping()
const placer = new LabelPlacer()

/** Space kept free around the labels, CSS pixels */
const AIR = 4

/**
 * Base of axis systems that are drawn inside the plot area. They keep the same scale on both axes as long as they
 * are part of a plot, and auto-scale leaves room for their labels.
 */
export abstract class SpecialAxis extends BasePlottable {
  lineWidth: number
  gridColor: string | null
  gridWidth: number
  gridPattern: LinePattern
  tickLabels: boolean
  labelFont: string | null
  labelColor: string | null
  private plot: Plot | null = null
  private release: (() => void) | null = null
  /** Result of fit(), which is needed for x and for y */
  private fitted: { layout: Layout | null; flipX: boolean; flipY: boolean; x: Range; y: Range } = {
    layout: null, flipX: false, flipY: false, x: [0, 1], y: [0, 1],
  }

  constructor(opts: SpecialAxisStyle) {
    super({ ...opts, layer: opts.layer ?? 'background' })
    this.lineWidth = opts.lineWidth ?? 1.5
    this.gridColor = opts.gridColor ?? null
    this.gridWidth = opts.gridWidth ?? 1
    this.gridPattern = opts.gridPattern ?? 'solid'
    this.tickLabels = opts.tickLabels ?? true
    this.labelFont = opts.labelFont ?? null
    this.labelColor = opts.labelColor ?? null
    // the ranges already include the space needed
    this.paddingX = 0
    this.paddingY = 0
  }

  protected defaultColor() { return '' }

  /** Call after changing settings */
  update() {
    this.fitted.layout = null
    this.notify()
  }

  onAdd(plot: Plot) {
    this.plot = plot
    this.fitted.layout = null
    this.release = keepSquare(plot, this)
  }

  onRemove() {
    this.release?.()
    this.release = this.plot = null
  }

  /** Extent of the shape without labels: x from, x to, y from, y to */
  protected abstract readonly box: readonly [number, number, number, number]
  protected abstract drawLines(r: Renderer, v: View, m: Mapping): void
  /** Also used without drawing, to find out how much room the labels need */
  protected abstract placeLabels(p: LabelPlacer, m: Mapping): void

  draw(r: Renderer, v: View) {
    this.lastDrawnPoints = 0
    if (!v.linearX || !v.linearY) return
    map.fromView(v, (Math.max(this.lineWidth, this.gridWidth) + 2) * v.dpr)
    this.drawLines(r, v, map)
    const [x0, x1, y0, y1] = this.box
    // labels may only reach beyond the plot area (into its margins) while the whole shape is in view
    const whole = x0 >= v.xMin && x1 <= v.xMax && y0 >= v.yMin && y1 <= v.yMax
    placer.draw(v, !whole)
    this.placeLabels(placer, map)
  }

  protected dashIn(v: View) { return dashOf(this.gridPattern, this.gridWidth, v.dpr) }

  /** Limits at which the shape is as large as possible with all of its labels in view */
  private fit() {
    const { plot, fitted } = this
    const [x0, x1, y0, y1] = this.box, w = x1 - x0, h = y1 - y0
    if (!plot) {
      fitted.x = [x0 - w * 0.12, x1 + w * 0.12]
      fitted.y = [y0 - h * 0.12, y1 + h * 0.12]
      return
    }
    const { layout } = plot, flipX = (this.xAxis ?? plot.xAxis).inverted, flipY = (this.yAxis ?? plot.yAxis).inverted
    if (fitted.layout === layout && fitted.flipX === flipX && fitted.flipY === flipY) return
    Object.assign(fitted, { layout, flipX, flipY })
    const { plot: area, theme, dpr } = layout
    const largest = Math.min(area.w / w, area.h / h)
    let k = largest
    // some labels are placed relative to the size of the shape, which depends on them
    for (let i = 0; ; i++) {
      map.fromScale(flipX ? -k : k, flipY ? k : -k)
      placer.measure(theme, dpr, map.x(x0), map.x(x1), map.y(y0), map.y(y1))
      this.placeLabels(placer, map)
      if (i === 3) break
      const extraW = placer.right - placer.left - w * k + 2 * AIR * dpr, extraH = placer.bottom - placer.top - h * k + 2 * AIR * dpr
      // in a tiny plot, rather cut off labels than let the shape disappear
      k = Math.max(largest * 0.35, Math.min((area.w - extraW) / w, (area.h - extraH) / h))
    }
    const air = AIR * dpr
    const range = (a: number, b: number): Range => (a < b ? [a, b] : [b, a])
    fitted.x = range((placer.left - air) / map.kx, (placer.right + air) / map.kx)
    fitted.y = range((placer.top - air) / map.ky, (placer.bottom + air) / map.ky)
  }

  getXRange(): Range {
    this.fit()
    return this.fitted.x
  }
  getYRange(): Range {
    this.fit()
    return this.fitted.y
  }

  getLegendItems(): LegendItem[] { return [] }
}
