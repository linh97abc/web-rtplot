import { nextColorNumber } from '../palette.js'
import { BasePlottable, type DragHandle, type LegendItem, type NearestHit, type PlottableStyle, type Range } from '../Plottable.js'
import { drawMarkers, EXTENT, type MarkerShape } from '../render/markers.js'
import { FloatBuffer, parseColor, type Renderer } from '../render/Renderer.js'
import type { View } from '../View.js'
import { connect, fillStrip, Path, reduceColumns, writePath, type Box, type ConnectStyle } from './path.js'
import { PointGrid } from './PointGrid.js'
import { cursorFor, dashOf, GRAB, inPlotArea, withAlpha, type Draggable, type LinePattern } from './style.js'

export interface ScatterOptions extends PlottableStyle {
  /** Any order; NaN in x or y leaves a gap in the line */
  xs: ArrayLike<number>
  ys: ArrayLike<number>
  /** CSS pixels; 0 = no line (default 1.5) */
  lineWidth?: number
  lineColor?: string
  linePattern?: LinePattern
  connect?: ConnectStyle
  /** For connect = 'smooth': 0 = straight, 0.5 = normal, more = rounder */
  tension?: number
  /** For connect = 'smooth': false keeps the curve between neighboring points (default true) */
  overshoot?: boolean
  /** Default 'circle' */
  marker?: MarkerShape | 'none'
  /** Diameter in CSS pixels (default 5) */
  markerSize?: number
  markerColor?: string
  /** Width of the strokes of open and line markers, CSS pixels (default 1.5) */
  markerLineWidth?: number
  /** One color per point: CSS colors, or RGBA bytes (4 per point) */
  colors?: readonly string[] | Uint8Array | null
  /** One marker size per point, CSS pixels */
  sizes?: ArrayLike<number> | null
  /** Fill the area between the line and this y value */
  fillTo?: number | null
  /** Default: the line color at 25% opacity */
  fillColor?: string
  /** Separate colors for the parts with y above / below fillTo; '' = not filled */
  fillAbove?: string
  fillBelow?: string
  /** What is shown is x * xScale + xOffset, y * yScale + yOffset */
  xOffset?: number
  yOffset?: number
  xScale?: number
  yScale?: number
  /** Only show the points from minIndex to maxIndex (inclusive) */
  minIndex?: number
  maxIndex?: number
  /** Points can be moved with the mouse; xs and ys must be writable */
  draggable?: Draggable
  /** After a point has moved, with its new values in xs / ys */
  onDrag?: (index: number, x: number, y: number) => void
  onDragEnd?: (index: number, x: number, y: number) => void
}

// buffers shared by all scatters (they draw one after another)
const points = new Path()
const curve = new Path()
const stripBuf = new FloatBuffer(1 << 12)
const shared: Vertices = { key: '', sizes: null, line: new FloatBuffer(1 << 12), markers: new FloatBuffer(1 << 12) }

/** What draw() passes to the renderer */
interface Vertices {
  /** Describes the view and the data they were made for */
  key: string
  sizes: ArrayLike<number> | null
  line: FloatBuffer
  markers: FloatBuffer
}

/** From this many visible points on, the vertices are kept, so redrawing the same view (moving mouse) is fast */
const KEEP_FROM = 50_000

/** nearest() looks this far around the mouse, CSS pixels */
const REACH = 50

/**
 * Points in any order, with lines and/or markers between them. For evenly sampled or very long signals
 * SignalSeries is faster. The arrays are not copied: after changing them in place call update().
 */
export class Scatter extends BasePlottable {
  xs: ArrayLike<number>
  ys: ArrayLike<number>
  lineWidth: number
  lineColor: string | null
  linePattern: LinePattern
  connect: ConnectStyle
  tension: number
  overshoot: boolean
  marker: MarkerShape | 'none'
  markerSize: number
  markerColor: string | null
  markerLineWidth: number
  sizes: ArrayLike<number> | null
  fillTo: number | null
  fillColor: string | null
  fillAbove: string | null
  fillBelow: string | null
  xOffset: number
  yOffset: number
  xScale: number
  yScale: number
  minIndex: number
  maxIndex: number
  draggable: Draggable
  onDrag: ((index: number, x: number, y: number) => void) | null
  onDragEnd: ((index: number, x: number, y: number) => void) | null
  private rgba: Uint8Array | null = null
  /** x never decreases → the visible part can be found by binary search */
  private sorted = false
  /** Counts changes of the data */
  private version = 0
  private grid: { key: string; grid: PointGrid } | null = null
  private ranges = new Map<string, Range | null>()

  constructor(opts: ScatterOptions) {
    super(opts)
    this.xs = opts.xs
    this.ys = opts.ys
    this.lineWidth = opts.lineWidth ?? 1.5
    this.lineColor = opts.lineColor ?? null
    this.linePattern = opts.linePattern ?? 'solid'
    this.connect = opts.connect ?? 'straight'
    this.tension = opts.tension ?? 0.5
    this.overshoot = opts.overshoot ?? true
    this.marker = opts.marker ?? 'circle'
    this.markerSize = opts.markerSize ?? 5
    this.markerColor = opts.markerColor ?? null
    this.markerLineWidth = opts.markerLineWidth ?? 1.5
    this.sizes = opts.sizes ?? null
    this.fillTo = opts.fillTo ?? null
    this.fillColor = opts.fillColor ?? null
    this.fillAbove = opts.fillAbove ?? null
    this.fillBelow = opts.fillBelow ?? null
    this.xOffset = opts.xOffset ?? 0
    this.yOffset = opts.yOffset ?? 0
    this.xScale = opts.xScale ?? 1
    this.yScale = opts.yScale ?? 1
    this.minIndex = opts.minIndex ?? 0
    this.maxIndex = opts.maxIndex ?? Infinity
    this.draggable = opts.draggable ?? false
    this.onDrag = opts.onDrag ?? null
    this.onDragEnd = opts.onDragEnd ?? null
    this.paddingX = 0.05
    this.setColors(opts.colors ?? null)
    this.update()
  }

  protected defaultName() {
    return `Series ${nextColorNumber()}`
  }

  /** Replace the data (null keeps the current array) */
  setData(xs: ArrayLike<number> | null, ys: ArrayLike<number> | null) {
    this.xs = xs ?? this.xs
    this.ys = ys ?? this.ys
    this.update()
  }

  /** Call after changing values in xs or ys */
  update() {
    const xs = this.xs, n = xs.length
    if (n !== this.ys.length) throw new Error('xs and ys must have the same length')
    this.sorted = true
    for (let i = 1; i < n; i++) {
      if (!(xs[i] >= xs[i - 1])) {
        this.sorted = false
        break
      }
    }
    if (n === 1 && xs[0] !== xs[0]) this.sorted = false
    this.version++
    this.grid = null
    this.ranges.clear()
    this.notify()
  }

  /** One color per point (CSS colors or RGBA bytes), or null */
  setColors(colors: readonly string[] | Uint8Array | null) {
    this.version++
    if (colors === null || colors instanceof Uint8Array) this.rgba = colors
    else {
      this.rgba = new Uint8Array(colors.length * 4)
      colors.forEach((c, i) => this.rgba!.set(parseColor(c).map((k) => Math.round(k * 255)), i * 4))
    }
    this.notify()
  }

  get count() {
    return this.xs.length
  }

  private get first() {
    return Math.max(0, Math.floor(this.minIndex))
  }
  /** Exclusive */
  private get end() {
    return Math.min(this.xs.length, Math.floor(this.maxIndex) + 1)
  }

  /** Points first..end that matter for x values in [lo, hi], plus `extra` on each side */
  private slice(lo: number, hi: number, extra: number): [number, number] {
    const { first, end, xs } = this
    if (!this.sorted || !(this.xScale > 0)) return [first, end]
    lo = (lo - this.xOffset) / this.xScale
    hi = (hi - this.xOffset) / this.xScale
    let a = first, b = end
    while (a < b) {
      const m = (a + b) >>> 1
      if (xs[m] < lo) a = m + 1
      else b = m
    }
    const i0 = a
    b = end
    while (a < b) {
      const m = (a + b) >>> 1
      if (xs[m] <= hi) a = m + 1
      else b = m
    }
    return [Math.max(first, i0 - extra), Math.min(end, a + extra)]
  }

  /** Range of one coordinate over the points whose other coordinate lies within a range */
  private scan(axis: 'x' | 'y', within: Range | undefined, positive: boolean): Range | null {
    const { xs, ys, xOffset, yOffset, xScale, yScale } = this
    const key = `${axis}|${within}|${positive}|${xOffset}|${yOffset}|${xScale}|${yScale}|${this.minIndex}|${this.maxIndex}|${xs.length}`
    const known = this.ranges.get(key)
    if (known !== undefined) return known
    // like for signals: with sorted x, one more point on each side, because its line is still in view
    const bySlice = axis === 'y' && within !== undefined && this.sorted && xScale > 0 && this.lineWidth > 0
    const [i0, i1] = axis === 'y' && within ? this.slice(within[0], within[1], bySlice ? 1 : 0) : [this.first, this.end]
    let lo = Infinity, hi = -Infinity
    for (let i = i0; i < i1; i++) {
      const x = xs[i] * xScale + xOffset, y = ys[i] * yScale + yOffset
      const p = axis === 'x' ? x : y, q = axis === 'x' ? y : x
      if (p !== p || q !== q || (positive && !(p > 0))) continue
      if (within && !bySlice && (q < within[0] || q > within[1])) continue
      if (p < lo) lo = p
      if (p > hi) hi = p
    }
    const r: Range | null = lo <= hi ? [lo, hi] : null
    if (this.ranges.size > 8) this.ranges.clear()
    this.ranges.set(key, r)
    return r
  }

  /** While a point is dragged: the ranges before that, so the axes stay in place under the mouse */
  private held: { x: Range | null; y: Range | null } | null = null

  /** Removed while a point was being dragged: there will be no end() or cancel() */
  onRemove() {
    this.held = null
  }

  getXRange(within?: Range, positive = false): Range | null {
    if (this.held) return this.held.x
    return this.scan('x', within, positive)
  }

  getYRange(within?: Range, positive = false): Range | null {
    if (this.held) return this.held.y
    const r = this.scan('y', within, positive)
    const f = this.fillTo
    if (!r || f === null || !isFinite(f) || (positive && f <= 0)) return r
    return [Math.min(r[0], f), Math.max(r[1], f)]
  }

  getLegendItems(): LegendItem[] {
    if (!this.name) return []
    const item: LegendItem = { label: this.name }
    if (this.lineWidth > 0) {
      item.line = { color: this.lineColor ?? this.color, width: this.lineWidth, dash: dashOf(this.linePattern, this.lineWidth, 1) }
    } else if (this.fillTo !== null) item.fill = { color: this.fillColor ?? withAlpha(this.color, 0.25) }
    if (this.marker !== 'none') item.marker = { color: this.markerColor ?? this.color, shape: this.marker, size: this.markerSize }
    return [item]
  }

  private kept: Vertices | null = null

  draw(r: Renderer, v: View) {
    this.lastDrawnPoints = 0
    // 2 extra points on each side: the shape of a smooth curve depends on them
    const [i0, i1] = this.slice(v.xMin, v.xMax, 2)
    if (i1 <= i0) return
    const lines = this.lineWidth > 0, fills = this.fillTo !== null, marks = this.marker !== 'none'
    const w = this.lineWidth * v.dpr
    const dash = dashOf(this.linePattern, this.lineWidth, v.dpr)

    let vertices = shared, ready = false
    if (i1 - i0 >= KEEP_FROM && !fills) {
      const key = [
        i0, i1, this.version, v.xMin, v.xMax, v.yMin, v.yMax, v.xToPx(v.xMin), v.xToPx(v.xMax), v.yToPx(v.yMin), v.yToPx(v.yMax),
        v.xAxis.scale.kind, v.yAxis.scale.kind, v.dpr, this.xOffset, this.yOffset, this.xScale, this.yScale,
        this.lineWidth, dash, this.connect, this.tension, this.overshoot, marks, this.markerSize, this.markerLineWidth,
      ].join()
      ready = this.kept?.key === key && this.kept.sizes === this.sizes
      this.kept ??= { key, sizes: null, line: new FloatBuffer(16), markers: new FloatBuffer(16) }
      this.kept.key = key
      this.kept.sizes = this.sizes
      vertices = this.kept
    } else this.kept = null
    const { line, markers } = vertices

    if (!ready) {
      line.reset()
      markers.reset()
      this.project(v, i0, i1)
      if (marks) this.collectMarkers(v, i0, markers)
      if (lines || fills) {
        let path = points
        // with several points per pixel a curve looks the same as straight lines, but takes much longer
        const dense = this.connect === 'smooth' && this.sorted && points.count > v.width * 4
        if (this.connect !== 'straight' && !dense) {
          connect(points, this.connect, this.tension, this.overshoot, curve)
          path = curve
        }
        if (path.count > v.width * 2) reduceColumns(path)
        if (fills) {
          writePath(path, line, null)
          this.drawFill(r, v, line)
        }
        const box: Box = { left: v.left - w, top: v.top - w, right: v.left + v.width + w, bottom: v.top + v.height + w }
        if (lines) writePath(path, line, dash ? null : box) // leaving out parts would make the dashes jump
      }
    }

    if (lines) {
      r.polyline(line.data, line.length / 2, this.lineColor ?? this.color, w, dash)
      this.lastDrawnPoints = line.length / 2
    }
    const n = markers.length / 2
    if (marks && n > 0) {
      const color = this.rgba ? this.markerColors : this.markerColor ?? this.color
      drawMarkers(r, this.marker, markers.data, n, color, this.sizes ? this.markerSizes : this.markerSize * v.dpr, this.markerLineWidth * v.dpr)
      this.lastDrawnPoints = Math.max(this.lastDrawnPoints, n)
    }
  }

  /** Points i0..i1 to pixels, in `points` */
  private project(v: View, i0: number, i1: number) {
    const { xs, ys, xOffset, yOffset, xScale, yScale } = this
    points.reset()
    points.reserve(i1 - i0)
    const d = points.data
    // calling xToPx for each of a million points is noticeably slower than this
    const x0 = v.xToPx(v.xMin), kx = (v.xToPx(v.xMax) - x0) / (v.xMax - v.xMin)
    const y0 = v.yToPx(v.yMin), ky = (v.yToPx(v.yMax) - y0) / (v.yMax - v.yMin)
    for (let i = i0, k = 0; i < i1; i++, k += 2) {
      const x = xs[i] * xScale + xOffset, y = ys[i] * yScale + yOffset
      const px = v.linearX ? x0 + (x - v.xMin) * kx : v.xToPx(x)
      const py = v.linearY ? y0 + (y - v.yMin) * ky : v.yToPx(y)
      const gap = px !== px || py !== py
      d[k] = gap ? NaN : px
      d[k + 1] = gap ? NaN : py
    }
    points.count = i1 - i0
  }

  private markerColors = new Uint8Array(0)
  private markerSizes = new Float32Array(0)

  /** The visible ones of `points`, with their colors and sizes */
  private collectMarkers(v: View, i0: number, out: FloatBuffer) {
    const d = points.data, n = points.count
    const { sizes, rgba } = this
    if (sizes && this.markerSizes.length < n) this.markerSizes = new Float32Array(n)
    if (rgba && this.markerColors.length < n * 4) this.markerColors = new Uint8Array(n * 4)
    const { left, top } = v, right = left + v.width, bottom = top + v.height
    let m = (this.markerSize * EXTENT * v.dpr) / 2 + this.markerLineWidth * v.dpr
    for (let i = 0, k = 0; i < n; i++) {
      const x = d[i * 2], y = d[i * 2 + 1]
      if (sizes) m = (sizes[i0 + i] * EXTENT * v.dpr) / 2 + this.markerLineWidth * v.dpr
      if (!(x >= left - m && x <= right + m && y >= top - m && y <= bottom + m)) continue
      out.push2(x, y)
      if (sizes) this.markerSizes[k] = sizes[i0 + i] * v.dpr
      if (rgba) {
        const a = k * 4, b = (i0 + i) * 4, c = this.markerColors
        c[a] = rgba[b]
        c[a + 1] = rgba[b + 1]
        c[a + 2] = rgba[b + 2]
        c[a + 3] = rgba[b + 3]
      }
      k++
    }
  }

  private drawFill(r: Renderer, v: View, line: FloatBuffer) {
    const base = v.yToPx(this.fillTo!)
    const plain = this.fillColor ?? withAlpha(this.lineColor ?? this.color, 0.25)
    const parts: [-1 | 0 | 1, string][] = []
    if (this.fillAbove === null && this.fillBelow === null) parts.push([0, plain])
    else {
      const up = v.yToPx(v.yMax) < v.yToPx(v.yMin) ? -1 : 1 // direction of larger values on screen
      parts.push([up, this.fillAbove ?? plain], [up === 1 ? -1 : 1, this.fillBelow ?? plain])
    }
    for (const [side, color] of parts) {
      if (!color) continue
      fillStrip(line, base, side, stripBuf)
      r.strip(stripBuf.data, stripBuf.length / 4, color)
    }
  }

  nearest(px: number, py: number, v: View): NearestHit | null {
    const fx = v.xAxis.scale, fy = v.yAxis.scale
    const { xs, ys, xOffset, yOffset, xScale, yScale, first, end } = this
    // built on first use; panning and zooming do not change it
    const key = `${fx.kind}|${fy.kind}|${xOffset}|${yOffset}|${xScale}|${yScale}|${first}|${end}`
    if (this.grid?.key !== key) {
      const us = new Float64Array(Math.max(0, end - first)), vs = new Float64Array(us.length)
      for (let i = 0; i < us.length; i++) {
        us[i] = fx.forward(xs[first + i] * xScale + xOffset)
        vs[i] = fy.forward(ys[first + i] * yScale + yOffset)
      }
      this.grid = { key, grid: new PointGrid(us, vs) }
    }
    const pu = v.width / (fx.forward(v.xMax) - fx.forward(v.xMin)), pv = v.height / (fy.forward(v.yMax) - fy.forward(v.yMin))
    const k = this.grid.grid.nearest(fx.forward(v.pxToX(px)), fy.forward(v.pxToY(py)), pu, pv, REACH * v.dpr)
    if (k < 0) return null
    const index = first + k
    const x = xs[index] * xScale + xOffset, y = ys[index] * yScale + yOffset
    const sx = v.xToPx(x), sy = v.yToPx(y)
    return { index, x, y, px: sx, py: sy, distance: Math.hypot(sx - px, sy - py) }
  }

  /** Indices of the points inside a rectangle in data coordinates (as shown, with scale and offset), ascending */
  pointsIn(x: Range, y: Range): number[] {
    const { xs, ys, xOffset, yOffset, xScale, yScale } = this
    const x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y)
    // with sorted x only the points in that x range are looked at; otherwise all, which takes a few ms per million
    const [i0, i1] = this.slice(x0, x1, 0)
    const found: number[] = []
    for (let i = i0; i < i1; i++) {
      const px = xs[i] * xScale + xOffset, py = ys[i] * yScale + yOffset
      if (px >= x0 && px <= x1 && py >= y0 && py <= y1) found.push(i)
    }
    return found
  }

  hit(px: number, py: number, v: View): DragHandle | null {
    if (!this.draggable || !inPlotArea(px, py, v)) return null
    const h = this.nearest(px, py, v)
    if (!h) return null
    const size = this.sizes ? this.sizes[h.index] : this.markerSize
    if (h.distance > Math.max(GRAB, size / 2 + 2) * v.dpr) return null
    const i = h.index, dx = h.px - px, dy = h.py - py
    const { xs, ys } = this, x0 = xs[i], y0 = ys[i]
    const call = (f: typeof this.onDrag) =>
      f?.(i, this.xs[i] * this.xScale + this.xOffset, this.ys[i] * this.yScale + this.yOffset)
    return {
      cursor: cursorFor(this.draggable),
      drag: (e) => {
        this.held ??= {
          x: this.getXRange(undefined, v.xAxis.isLog),
          y: this.getYRange([v.xMin, v.xMax], v.yAxis.isLog),
        }
        if (this.draggable !== 'y') (this.xs as number[])[i] = (e.view.pxToX(e.px + dx) - this.xOffset) / this.xScale
        if (this.draggable !== 'x') (this.ys as number[])[i] = (e.view.pxToY(e.py + dy) - this.yOffset) / this.yScale
        this.update()
        call(this.onDrag)
      },
      end: () => {
        this.held = null
        call(this.onDragEnd)
      },
      cancel: () => {
        this.held = null
        ;(xs as number[])[i] = x0
        ;(ys as number[])[i] = y0
        this.update()
        call(this.onDrag)
        call(this.onDragEnd)
      },
    }
  }
}
